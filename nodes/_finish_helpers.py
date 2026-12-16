"""Color transfer, midtone film grain, frequency detail restore, and alpha cutout."""

from __future__ import annotations

import math
import numpy as np
from PIL import Image, ImageFilter

COLOR_METHODS = ("lab", "rgb", "mkl", "histogram", "kept")
REFERENCE_MODES = ("reference", "first_frame")


def _rgb_to_lab(rgb):
    import torch

    lin = torch.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055).clamp_min(0.0) ** 2.4)
    mat = torch.tensor(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ],
        dtype=rgb.dtype,
        device=rgb.device,
    )
    xyz = lin @ mat.t()
    white = torch.tensor([0.95047, 1.00000, 1.08883], dtype=rgb.dtype, device=rgb.device)
    xyz = xyz / white
    eps = 216.0 / 24389.0
    kappa = 24389.0 / 27.0
    f = torch.where(xyz > eps, xyz.clamp_min(0.0) ** (1.0 / 3.0), (kappa * xyz + 16.0) / 116.0)
    l = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return torch.stack((l, a, b), dim=-1)


def _lab_to_rgb(lab):
    import torch

    fy = (lab[..., 0] + 16.0) / 116.0
    fx = lab[..., 1] / 500.0 + fy
    fz = fy - lab[..., 2] / 200.0
    f = torch.stack((fx, fy, fz), dim=-1)
    eps = 6.0 / 29.0
    xyz = torch.where(f > eps, f**3, 3.0 * (eps**2) * (f - 4.0 / 29.0))
    white = torch.tensor([0.95047, 1.00000, 1.08883], dtype=lab.dtype, device=lab.device)
    xyz = xyz * white
    inv = torch.tensor(
        [
            [3.2404542, -1.5371385, -0.4985314],
            [-0.9692660, 1.8760108, 0.0415560],
            [0.0556434, -0.2040259, 1.0572252],
        ],
        dtype=lab.dtype,
        device=lab.device,
    )
    lin = (xyz @ inv.t()).clamp(0.0, 1.0)
    srgb = torch.where(lin <= 0.0031308, lin * 12.92, 1.055 * (lin.clamp_min(1e-8) ** (1.0 / 2.4)) - 0.055)
    return srgb.clamp(0.0, 1.0)


def apply_color_transfer(image, reference, method: str, strength: float, reference_mode: str, mask=None, invert_mask: bool = False):
    import torch

    src = image[..., :3].float()
    b, h, w, _ = src.shape
    if reference_mode == "first_frame" or reference is None:
        ref = src[:1].expand(b, h, w, 3)
    else:
        ref = reference[..., :3].float()
        if ref.shape[0] == 1 and b > 1:
            ref = ref.expand(b, -1, -1, -1)

    m = None
    if mask is not None:
        m = mask.float()
        if m.ndim == 2:
            m = m.unsqueeze(0)
        if m.shape[1] != h or m.shape[2] != w:
            m = torch.nn.functional.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False)[:, 0]
        if m.shape[0] == 1 and b > 1:
            m = m.expand(b, h, w)
        if invert_mask:
            m = 1.0 - m
        m = m.clamp(0.0, 1.0).unsqueeze(-1)

    if method == "lab":
        src_c = _rgb_to_lab(src)
        ref_c = _rgb_to_lab(ref)
        s_mean = src_c.mean(dim=(1, 2), keepdim=True)
        s_std = src_c.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
        r_mean = ref_c.mean(dim=(1, 2), keepdim=True)
        r_std = ref_c.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
        out_rgb = _lab_to_rgb((src_c - s_mean) * (r_std / s_std).clamp(0.25, 4.0) + r_mean)
    elif method == "kept":
        # Kept-region linear regression transfer (ideal for edit color drift removal).
        src_c = _rgb_to_lab(src)
        ref_c = _rgb_to_lab(ref)
        diff = (src_c - ref_c).abs().mean(dim=-1, keepdim=True)
        thresh = torch.quantile(diff.reshape(b, -1), 0.35, dim=1).view(b, 1, 1, 1)
        w_kept = (diff <= thresh).float()
        w_sum = w_kept.sum(dim=(1, 2), keepdim=True).clamp_min(1.0)
        delta = ((ref_c - src_c) * w_kept).sum(dim=(1, 2), keepdim=True) / w_sum
        out_rgb = _lab_to_rgb(src_c + delta)
    elif method == "mkl":
        out_frames = []
        for i in range(b):
            s_flat = src[i].reshape(-1, 3)
            r_flat = ref[min(i, ref.shape[0] - 1)].reshape(-1, 3)
            s_mu, r_mu = s_flat.mean(0, keepdim=True), r_flat.mean(0, keepdim=True)
            cs = torch.cov((s_flat - s_mu).t()) + torch.eye(3, device=src.device) * 1e-4
            cr = torch.cov((r_flat - r_mu).t()) + torch.eye(3, device=src.device) * 1e-4
            es, vs = torch.linalg.eigh(cs)
            cs_sqrt = vs @ torch.diag(es.clamp_min(1e-6).sqrt()) @ vs.t()
            cs_inv_sqrt = vs @ torch.diag(es.clamp_min(1e-6).rsqrt()) @ vs.t()
            mid = cs_sqrt @ cr @ cs_sqrt
            em, vm = torch.linalg.eigh(mid)
            mid_sqrt = vm @ torch.diag(em.clamp_min(1e-6).sqrt()) @ vm.t()
            T = cs_inv_sqrt @ mid_sqrt @ cs_inv_sqrt
            mapped = ((s_flat - s_mu) @ T + r_mu).reshape(h, w, 3).clamp(0.0, 1.0)
            out_frames.append(mapped)
        out_rgb = torch.stack(out_frames)
    elif method == "histogram":
        out_frames = []
        for i in range(b):
            s_i = src[i]
            r_i = ref[min(i, ref.shape[0] - 1)]
            chans = []
            for c_idx in range(3):
                sv = s_i[..., c_idx].reshape(-1)
                rv = r_i[..., c_idx].reshape(-1)
                s_order = torch.argsort(sv)
                r_sorted, _ = torch.sort(rv)
                if r_sorted.numel() != sv.numel():
                    r_sorted = torch.nn.functional.interpolate(r_sorted.view(1, 1, -1), size=sv.numel(), mode="linear", align_corners=True).view(-1)
                matched = torch.empty_like(sv)
                matched[s_order] = r_sorted
                chans.append(matched.reshape(h, w))
            out_frames.append(torch.stack(chans, dim=-1))
        out_rgb = torch.stack(out_frames)
    else:  # rgb
        s_mean = src.mean(dim=(1, 2), keepdim=True)
        s_std = src.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
        r_mean = ref.mean(dim=(1, 2), keepdim=True)
        r_std = ref.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
        out_rgb = ((src - s_mean) * (r_std / s_std).clamp(0.25, 4.0) + r_mean).clamp(0.0, 1.0)

    alpha = float(strength) * (m if m is not None else 1.0)
    result = (src + (out_rgb - src) * alpha).clamp(0.0, 1.0)
    if image.shape[-1] == 4:
        result = torch.cat([result, image[..., 3:4]], dim=-1)
    return (result,)


def apply_film_grain(image, amount: float, size: float, roughness: float, color: float, moving: bool, seed: int, mask=None):
    import torch
    import torch.nn.functional as F

    src = image[..., :3].float()
    b, h, w, _ = src.shape
    gen = torch.Generator(device="cpu").manual_seed(int(seed) & 0x7FFFFFFF)
    gh = max(2, int(round(h / max(0.5, float(size)))))
    gw = max(2, int(round(w / max(0.5, float(size)))))

    frames_n = b if moving else 1
    coarse_l = torch.randn((frames_n, 1, gh, gw), generator=gen)
    coarse_c = torch.randn((frames_n, 3, gh, gw), generator=gen)
    fine_l = torch.randn((frames_n, 1, h, w), generator=gen)
    fine_c = torch.randn((frames_n, 3, h, w), generator=gen)

    up_l = F.interpolate(coarse_l, size=(h, w), mode="bilinear", align_corners=False)
    up_c = F.interpolate(coarse_c, size=(h, w), mode="bilinear", align_corners=False)

    r = max(0.0, min(1.0, float(roughness)))
    mono = (up_l * (1.0 - r) + fine_l * r).expand(-1, 3, -1, -1)
    chroma = up_c * (1.0 - r) + fine_c * r
    c_mix = max(0.0, min(1.0, float(color)))
    noise = (mono * (1.0 - c_mix) + chroma * c_mix).movedim(1, -1).to(src.device)
    if not moving and b > 1:
        noise = noise.expand(b, h, w, 3)

    lum = 0.299 * src[..., 0:1] + 0.587 * src[..., 1:2] + 0.114 * src[..., 2:3]
    midtone_weight = (1.0 - (lum - 0.5).abs() * 1.8).clamp(0.15, 1.0)
    delta = noise * float(amount) * 0.14 * midtone_weight

    if mask is not None:
        m = mask.float().to(src.device)
        if m.ndim == 2:
            m = m.unsqueeze(0)
        if m.shape[1] != h or m.shape[2] != w:
            m = F.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False)[:, 0]
        if m.shape[0] == 1 and b > 1:
            m = m.expand(b, h, w)
        delta = delta * m.clamp(0.0, 1.0).unsqueeze(-1)

    out = (src + delta).clamp(0.0, 1.0)
    if image.shape[-1] == 4:
        out = torch.cat([out, image[..., 3:4]], dim=-1)
    return (out,)


def apply_detail_restore(edited, original, detail_size: int, strength: float, color_detail: bool, mask=None):
    import torch
    import torch.nn.functional as F

    ed = edited[..., :3].float()
    orig = original[..., :3].float().to(ed.device)
    b, h, w, _ = ed.shape
    if orig.shape[0] == 1 and b > 1:
        orig = orig.expand(b, -1, -1, -1)
    if orig.shape[1] != h or orig.shape[2] != w:
        orig = F.interpolate(orig.movedim(-1, 1), size=(h, w), mode="bilinear", align_corners=False).movedim(1, -1)

    k = max(3, int(detail_size) * 2 + 1)
    pad = k // 2
    low_ed = F.avg_pool2d(F.pad(ed.movedim(-1, 1), (pad,) * 4, mode="replicate"), k, stride=1).movedim(1, -1)
    low_or = F.avg_pool2d(F.pad(orig.movedim(-1, 1), (pad,) * 4, mode="replicate"), k, stride=1).movedim(1, -1)

    high_orig = orig - low_or
    if not color_detail:
        lum_high = (0.299 * high_orig[..., 0:1] + 0.587 * high_orig[..., 1:2] + 0.114 * high_orig[..., 2:3]).expand(-1, -1, -1, 3)
        high_orig = lum_high

    high_ed = ed - low_ed
    res = ed + (high_orig - high_ed) * float(strength)
    if mask is not None:
        m = mask.float().to(ed.device)
        if m.ndim == 2:
            m = m.unsqueeze(0)
        if m.shape[1] != h or m.shape[2] != w:
            m = F.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False)[:, 0]
        if m.shape[0] == 1 and b > 1:
            m = m.expand(b, h, w)
        m = m.clamp(0.0, 1.0).unsqueeze(-1)
        res = ed * (1.0 - m) + res * m

    res = res.clamp(0.0, 1.0)
    if edited.shape[-1] == 4:
        res = torch.cat([res, edited[..., 3:4]], dim=-1)
    return (res,)


def apply_alpha_cutout(image, mask, keep: str, grow: int, feather: int, clean_edges: bool):
    import torch
    import torch.nn.functional as F

    rgb = image[..., :3].float()
    b, h, w, _ = rgb.shape
    m = mask.float().to(rgb.device)
    if m.ndim == 2:
        m = m.unsqueeze(0)
    if m.shape[1] != h or m.shape[2] != w:
        m = F.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False)[:, 0]
    if m.shape[0] == 1 and b > 1:
        m = m.expand(b, h, w)
    if keep == "black":
        m = 1.0 - m

    out_masks = []
    for i in range(b):
        arr = np.clip(m[i].detach().cpu().numpy(), 0.0, 1.0)
        pil = Image.fromarray(np.round(arr * 255.0).astype(np.uint8), mode="L")
        if grow != 0:
            k = max(3, abs(int(grow)) * 2 + 1)
            if k % 2 == 0:
                k += 1
            pil = pil.filter(ImageFilter.MaxFilter(k) if grow > 0 else ImageFilter.MinFilter(k))
        if feather > 0:
            pil = pil.filter(ImageFilter.GaussianBlur(radius=float(feather) * 0.5))
        out_masks.append(torch.from_numpy(np.asarray(pil, dtype=np.float32) / 255.0))

    alpha = torch.stack(out_masks).to(rgb.device).clamp(0.0, 1.0)
    clean_rgb = rgb
    if clean_edges:
        # Replace fringe halo color along semi-transparent edges with nearest solid foreground color.
        solid = (alpha > 0.85).float().unsqueeze(-1)
        fg_sum = F.avg_pool2d(F.pad((rgb * solid).movedim(-1, 1), (4, 4, 4, 4), mode="replicate"), 9, stride=1).movedim(1, -1)
        w_sum = F.avg_pool2d(F.pad(solid.movedim(-1, 1), (4, 4, 4, 4), mode="replicate"), 9, stride=1).movedim(1, -1).clamp_min(1e-4)
        fg_est = (fg_sum / w_sum).clamp(0.0, 1.0)
        edge = ((alpha > 0.01) & (alpha < 0.85)).float().unsqueeze(-1)
        clean_rgb = torch.where(edge > 0.5, fg_est, rgb)

    rgba = torch.cat([clean_rgb, alpha.unsqueeze(-1)], dim=-1).clamp(0.0, 1.0)
    return (rgba, alpha)
