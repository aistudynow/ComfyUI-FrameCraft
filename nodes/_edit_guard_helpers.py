"""Edit Guard: preserve untouched regions and remove subtle global tint drift during edits."""

from __future__ import annotations

import torch
import torch.nn.functional as F

LOCK_MODES = ("auto", "always", "off")


def _box_blur(x: torch.Tensor, radius: int) -> torch.Tensor:
    if radius <= 0:
        return x
    size = 2 * radius + 1
    return F.avg_pool2d(F.pad(x, (radius,) * 4, mode="replicate"), size, stride=1)


def _rgb_to_lab_luma_ab(rgb: torch.Tensor) -> torch.Tensor:
    """Fast differentiable RGB -> opponent L/a/b proxy for tint measurement."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    rg = r - g
    yb = 0.5 * (r + g) - b
    return torch.stack((luma, rg, yb), dim=-1)


def remove_global_tint(edited: torch.Tensor, source: torch.Tensor, kept_mask: torch.Tensor | None = None):
    """Estimate and remove subtle color/tint shift on untouched pixels."""
    b, h, w, _ = edited.shape
    src = source[:1, ..., :3].to(device=edited.device, dtype=torch.float32)
    if src.shape[1] != h or src.shape[2] != w:
        src = F.interpolate(src.movedim(-1, 1), size=(h, w), mode="bilinear", align_corners=False).movedim(1, -1)
    ed = edited[..., :3].float()

    diff = (ed - src).abs().mean(dim=-1, keepdim=True)
    if kept_mask is not None:
        km = kept_mask.to(device=edited.device, dtype=torch.float32)
        if km.ndim == 3:
            km = km.unsqueeze(-1)
        weights = (1.0 - km).clamp(0.0, 1.0)
    else:
        thresh = torch.quantile(diff.reshape(b, -1), 0.35, dim=1).view(b, 1, 1, 1)
        weights = (diff <= thresh).float()

    w_sum = weights.sum(dim=(1, 2), keepdim=True)
    if (w_sum < 64.0).all():
        return edited, None

    shift = ((src - ed) * weights).sum(dim=(1, 2), keepdim=True) / w_sum.clamp_min(1.0)
    mag = shift.abs().max().item()
    if mag < 0.004 or mag > 0.12:
        return edited, None
    corrected = (ed + shift).clamp(0.0, 1.0).to(dtype=edited.dtype)
    if edited.shape[-1] == 4:
        corrected = torch.cat([corrected, edited[..., 3:4]], dim=-1)
    mean_shift = tuple(float(shift[0, 0, 0, i].item() * 100.0) for i in range(3))
    return corrected, mean_shift


class EditGuardState:
    """Tracks per-step edit localization during sampling."""

    def __init__(self, mode: str = "auto", tolerance: float = 1.0):
        self.mode = mode
        self.tolerance = max(0.1, float(tolerance))
        self.source: torch.Tensor | None = None
        self.latent: torch.Tensor | None = None
        self.user_mask: torch.Tensor | None = None
        self.edit_mask: torch.Tensor | None = None
        self.status = "active" if mode != "off" else "off"
        self.steps = 0

    def step(self, args: dict) -> torch.Tensor:
        denoised = args["denoised"]
        if self.mode == "off" or self.latent is None:
            return denoised
        self.steps += 1
        ref = self.latent.to(device=denoised.device, dtype=denoised.dtype)
        if ref.shape[0] == 1 and denoised.shape[0] > 1:
            ref = ref.expand(denoised.shape[0], *ref.shape[1:])
        if ref.shape[-2:] != denoised.shape[-2:]:
            return denoised

        if self.user_mask is not None:
            um = self.user_mask.to(device=denoised.device, dtype=torch.float32)
            if um.ndim == 3:
                um = um.unsqueeze(1)
            um = F.interpolate(um, size=denoised.shape[-2:], mode="bilinear", align_corners=False)
            self.edit_mask = um.clamp(0.0, 1.0)
            return ref * (1.0 - um) + denoised * um

        delta = (denoised.float() - ref.float()).abs().mean(dim=1, keepdim=True)
        quiet = torch.quantile(delta.flatten(1), 0.15, dim=1).view(-1, 1, 1, 1).clamp_min(1e-4)
        norm = delta / (quiet * self.tolerance)

        if self.mode == "auto" and self.steps >= 2:
            # Step aside automatically if > 82% of pixels exceed threshold (global restyle).
            changed_ratio = float((norm > 2.2).float().mean().item())
            if changed_ratio > 0.82:
                self.status = "stepped_aside"
                return denoised

        radius = max(1, round(min(denoised.shape[-2:]) / 48))
        soft = _box_blur((norm > 2.5).float(), radius).clamp(0.0, 1.0)
        self.edit_mask = soft
        self.status = "locked"
        return ref * (1.0 - soft.to(denoised.dtype)) + denoised * soft.to(denoised.dtype)

    def pixel_mask(self, height: int, width: int) -> torch.Tensor | None:
        if self.status in ("off", "stepped_aside"):
            return None
        if self.user_mask is not None:
            m = self.user_mask.float()
            if m.ndim == 3:
                m = m.unsqueeze(1)
            return F.interpolate(m, size=(height, width), mode="bilinear", align_corners=False)[:, 0].clamp(0.0, 1.0)
        if self.edit_mask is None:
            return None
        m = self.edit_mask.float()
        if m.ndim == 5:
            m = m.mean(dim=2)
        return F.interpolate(m, size=(height, width), mode="bilinear", align_corners=False)[:, 0].clamp(0.0, 1.0)


def restore_pixels(edited: torch.Tensor, source: torch.Tensor, edit_mask: torch.Tensor, feather: int):
    h, w = edited.shape[1], edited.shape[2]
    src = source.to(device=edited.device, dtype=edited.dtype)
    if src.shape[0] == 1 and edited.shape[0] > 1:
        src = src.expand(edited.shape[0], -1, -1, -1)
    if src.shape[1] != h or src.shape[2] != w:
        src = F.interpolate(src.movedim(-1, 1), size=(h, w), mode="bilinear", align_corners=False).movedim(1, -1)

    m = edit_mask.to(device=edited.device, dtype=torch.float32).unsqueeze(1)
    if feather > 0:
        m = _box_blur(m, max(1, feather // 2)).clamp(0.0, 1.0)
    m_hw = m.movedim(1, -1)
    restored = src[..., :3] * (1.0 - m_hw) + edited[..., :3] * m_hw
    if edited.shape[-1] == 4:
        restored = torch.cat([restored, edited[..., 3:4]], dim=-1)
    return restored.clamp(0.0, 1.0), m[:, 0].clamp(0.0, 1.0)


def describe_guard(state: EditGuardState) -> str:
    if state.status == "off":
        return "Edit Guard is off; full model output returned."
    if state.status == "stepped_aside":
        return "Edit Guard detected a full-frame style or lighting change and stepped aside cleanly."
    if state.edit_mask is not None:
        kept_pct = max(0.0, min(100.0, (1.0 - float(state.edit_mask.mean().item())) * 100.0))
        return f"Edit Guard kept {kept_pct:.1f}% of original pixels untouched."
    return "Edit Guard active."
