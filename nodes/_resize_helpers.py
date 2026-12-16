"""Image and mask resizing, alignment, and aspect-ratio math."""

from __future__ import annotations

import math
from ._media_helpers import parse_color_rgb

TARGET_MODES = ("megapixels", "width+height", "longest_edge", "shortest_edge", "scale_factor")
PROPORTION_MODES = ("fit", "stretch", "cover_crop", "pad")
INTERPOLATION_MODES = ("lanczos", "bicubic", "bilinear", "area", "nearest-exact")


def snap_multiple(value: int, multiple: int) -> int:
    m = max(1, int(multiple))
    if m == 1:
        return max(1, int(value))
    return max(m, int(round(value / m) * m))


def compute_target_box(
    src_w: int,
    src_h: int,
    target_mode: str,
    width: int,
    height: int,
    edge_length: int,
    megapixels: float,
    scale_factor: float,
    divisible_by: int,
) -> tuple[int, int]:
    """Compute target (width, height) before fit/pad mode adjustments."""
    if target_mode == "width+height":
        w, h = int(width), int(height)
        if w <= 0 and h <= 0:
            w, h = src_w, src_h
        elif w <= 0:
            w = max(1, round(src_w * (h / src_h)))
        elif h <= 0:
            h = max(1, round(src_h * (w / src_w)))
    elif target_mode == "longest_edge":
        edge = int(edge_length)
        if edge <= 0:
            w, h = src_w, src_h
        elif src_w >= src_h:
            w = edge
            h = max(1, round(src_h * (edge / src_w)))
        else:
            h = edge
            w = max(1, round(src_w * (edge / src_h)))
    elif target_mode == "shortest_edge":
        edge = int(edge_length)
        if edge <= 0:
            w, h = src_w, src_h
        elif src_w <= src_h:
            w = edge
            h = max(1, round(src_h * (edge / src_w)))
        else:
            h = edge
            w = max(1, round(src_w * (edge / src_h)))
    elif target_mode == "megapixels":
        mp = float(megapixels)
        if mp <= 0.0:
            w, h = src_w, src_h
        else:
            scale = math.sqrt((mp * 1_048_576.0) / max(1, src_w * src_h))
            w = max(1, round(src_w * scale))
            h = max(1, round(src_h * scale))
    elif target_mode == "scale_factor":
        sf = float(scale_factor)
        if sf <= 0.0:
            w, h = src_w, src_h
        else:
            w = max(1, round(src_w * sf))
            h = max(1, round(src_h * sf))
    else:
        raise ValueError(f"Unknown target_mode: {target_mode}")

    return snap_multiple(w, divisible_by), snap_multiple(h, divisible_by)


def resample_bhwc(tensor, width: int, height: int, mode: str = "lanczos"):
    """Resample a BHWC tensor to (height, width) cleanly using PyTorch or Pillow lanczos."""
    import numpy as np
    import torch
    import torch.nn.functional as F
    from PIL import Image

    if tensor.shape[1] == height and tensor.shape[2] == width:
        return tensor
    if mode == "lanczos":
        frames = []
        arr = tensor.detach().float().cpu().clamp(0.0, 1.0).numpy()
        for idx in range(arr.shape[0]):
            c = arr.shape[-1]
            u8 = np.round(arr[idx] * 255.0).astype(np.uint8)
            if c == 1:
                pil = Image.fromarray(u8[..., 0], mode="L").resize((width, height), Image.Resampling.LANCZOS)
                out = np.asarray(pil, dtype=np.float32)[..., None] / 255.0
            elif c == 4:
                pil = Image.fromarray(u8, mode="RGBA").resize((width, height), Image.Resampling.LANCZOS)
                out = np.asarray(pil, dtype=np.float32) / 255.0
            else:
                pil = Image.fromarray(u8[..., :3], mode="RGB").resize((width, height), Image.Resampling.LANCZOS)
                out = np.asarray(pil, dtype=np.float32) / 255.0
            frames.append(torch.from_numpy(out))
        return torch.stack(frames).to(device=tensor.device, dtype=tensor.dtype)

    nchw = tensor.movedim(-1, 1).float()
    interp = "nearest-exact" if mode == "nearest-exact" else mode
    kwargs = {"align_corners": False} if interp in ("bilinear", "bicubic") else {}
    if interp in ("bilinear", "bicubic") and (height < nchw.shape[2] or width < nchw.shape[3]):
        kwargs["antialias"] = True
    out = F.interpolate(nchw, size=(height, width), mode=interp, **kwargs)
    return out.movedim(1, -1).to(dtype=tensor.dtype)


def apply_resize(
    image,
    mask,
    target_mode: str,
    width: int,
    height: int,
    edge_length: int,
    megapixels: float,
    scale_factor: float,
    keep_proportion: str,
    fill_color: str,
    divisible_by: int,
    interpolation: str,
):
    import torch

    if image.ndim != 4:
        raise ValueError("Image Resize expected a BHWC IMAGE batch.")
    b, src_h, src_w, c = image.shape
    box_w, box_h = compute_target_box(
        src_w, src_h, target_mode, width, height, edge_length, megapixels, scale_factor, divisible_by
    )
    in_mask = mask.unsqueeze(-1) if (mask is not None and mask.ndim == 3) else None
    if in_mask is not None and (in_mask.shape[1] != src_h or in_mask.shape[2] != src_w):
        in_mask = resample_bhwc(in_mask, src_w, src_h, "nearest-exact")

    effective = keep_proportion if target_mode == "width+height" else "stretch"

    if effective == "stretch":
        out_img = resample_bhwc(image, box_w, box_h, interpolation)
        out_mask = resample_bhwc(in_mask, box_w, box_h, "nearest-exact") if in_mask is not None else torch.zeros((b, box_h, box_w), dtype=torch.float32, device=image.device)
        if out_mask.ndim == 4:
            out_mask = out_mask[..., 0]
        return (out_img, out_mask, box_w, box_h)

    if effective == "fit":
        scale = min(box_w / src_w, box_h / src_h)
        w = snap_multiple(max(1, round(src_w * scale)), divisible_by)
        h = snap_multiple(max(1, round(src_h * scale)), divisible_by)
        out_img = resample_bhwc(image, w, h, interpolation)
        out_mask = resample_bhwc(in_mask, w, h, "nearest-exact") if in_mask is not None else torch.zeros((b, h, w), dtype=torch.float32, device=image.device)
        if out_mask.ndim == 4:
            out_mask = out_mask[..., 0]
        return (out_img, out_mask, w, h)

    if effective == "cover_crop":
        scale = max(box_w / src_w, box_h / src_h)
        rw, rh = max(box_w, round(src_w * scale)), max(box_h, round(src_h * scale))
        resized = resample_bhwc(image, rw, rh, interpolation)
        top = (rh - box_h) // 2
        left = (rw - box_w) // 2
        out_img = resized[:, top : top + box_h, left : left + box_w, :].contiguous()
        if in_mask is not None:
            rm = resample_bhwc(in_mask, rw, rh, "nearest-exact")
            out_mask = rm[:, top : top + box_h, left : left + box_w, 0].contiguous()
        else:
            out_mask = torch.zeros((b, box_h, box_w), dtype=torch.float32, device=image.device)
        return (out_img, out_mask, box_w, box_h)

    if effective == "pad":
        scale = min(box_w / src_w, box_h / src_h)
        rw, rh = max(1, min(box_w, round(src_w * scale))), max(1, min(box_h, round(src_h * scale)))
        resized = resample_bhwc(image, rw, rh, interpolation)
        rgb = parse_color_rgb(fill_color)
        fill = torch.tensor([rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0], dtype=image.dtype, device=image.device)
        out_img = fill.view(1, 1, 1, 3).expand(b, box_h, box_w, min(c, 3)).clone()
        if c == 4:
            alpha = torch.ones((b, box_h, box_w, 1), dtype=image.dtype, device=image.device)
            out_img = torch.cat([out_img, alpha], dim=-1)
        top = (box_h - rh) // 2
        left = (box_w - rw) // 2
        out_img[:, top : top + rh, left : left + rw, :] = resized
        out_mask = torch.ones((b, box_h, box_w), dtype=torch.float32, device=image.device)
        if in_mask is not None:
            rm = resample_bhwc(in_mask, rw, rh, "nearest-exact")
            out_mask[:, top : top + rh, left : left + rw] = rm[..., 0]
        else:
            out_mask[:, top : top + rh, left : left + rw] = 0.0
        return (out_img, out_mask, box_w, box_h)

    raise ValueError(f"Unknown keep_proportion mode: {keep_proportion}")
