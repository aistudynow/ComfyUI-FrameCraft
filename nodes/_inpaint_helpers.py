"""Inpaint Crop & Stitch geometry, soft blend masks, and seam color matching."""

from __future__ import annotations

import math
import numpy as np
from PIL import Image, ImageFilter

from ._resize_helpers import resample_bhwc, snap_multiple

SEAM_MODES = ("classic", "blend_in")
RESCALE_ALGORITHMS = ("bilinear", "bicubic", "lanczos", "area", "nearest-exact")


def _dilate_erode_mask(mask_np: np.ndarray, pixels: int) -> np.ndarray:
    if pixels == 0:
        return mask_np
    pil = Image.fromarray(np.round(np.clip(mask_np, 0.0, 1.0) * 255.0).astype(np.uint8), mode="L")
    k = max(3, abs(int(pixels)) * 2 + 1)
    if k % 2 == 0:
        k += 1
    filt = ImageFilter.MaxFilter(k) if pixels > 0 else ImageFilter.MinFilter(k)
    return np.asarray(pil.filter(filt), dtype=np.float32) / 255.0


def _blur_mask(mask_np: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0.0:
        return mask_np
    pil = Image.fromarray(np.round(np.clip(mask_np, 0.0, 1.0) * 255.0).astype(np.uint8), mode="L")
    return np.asarray(pil.filter(ImageFilter.GaussianBlur(radius=float(sigma))), dtype=np.float32) / 255.0


def build_transform_stitcher(canvas, mask, geometry: dict, stitch_blend: int = 32, stitch_grow: int = 0, source: str = "Transform"):
    """Build a FrameCraft stitcher payload from a transform or extend-pad node."""
    b, h, w, _ = canvas.shape
    blend = max(0, int(stitch_blend))
    grow = int(stitch_grow)
    import torch
    from ._execution_helpers import raise_if_interrupted

    masks = torch.as_tensor(mask).detach().float().cpu()
    if masks.ndim != 3 or masks.shape[0] not in (1, b) or masks.shape[1:] != (h, w):
        raise ValueError("Expected one matching mask or one mask per frame.")
    if not grow and not blend:
        blend_tensor = masks.expand(b, h, w).clamp(0, 1)
    else:
        blend_tensor = torch.empty((b, h, w), dtype=torch.float32)
        previous = None
        for i, frame in enumerate(masks):
            raise_if_interrupted()
            if previous is not None and torch.equal(previous, frame):
                blend_tensor[i].copy_(blend_tensor[i - 1])
                continue
            grown = _dilate_erode_mask(frame.numpy(), grow)
            blend_tensor[i].copy_(torch.from_numpy(np.clip(_blur_mask(grown, blend * 0.4), 0, 1)))
            previous = frame
        if len(masks) == 1 and b > 1:
            blend_tensor[1:].copy_(blend_tensor[0])

    # The stage describes pre-resize coordinates. Downstream consumers use the final canvas.
    gw, gh = geometry.get("canvas_w", w), geometry.get("canvas_h", h)
    x0, y0, x1, y1 = geometry.get("source_bbox", (0, 0, gw, gh))
    left = min(w - 1, max(0, round(x0 * w / gw)))
    top = min(h - 1, max(0, round(y0 * h / gh)))
    right = min(w, max(left + 1, round(x1 * w / gw)))
    bottom = min(h, max(top + 1, round(y1 * h / gh)))
    return {
        "kind": "framecraft_stitcher",
        "version": 1,
        "source": source,
        "canvas": canvas.detach().cpu().clone(),
        "crop_rect": (0, 0, w, h),
        "source_bbox": (left, top, right, bottom),
        "blend_mask": blend_tensor,
        "full_size": (w, h),
    }


def build_inpaint_crop(
    image,
    mask,
    context_factor: float,
    blend_pixels: int,
    output_multiple: int,
    target_width: int = 0,
    target_height: int = 0,
    mask_grow: int = 0,
    mask_blur: float = 0.0,
    invert_mask: bool = False,
    context_pixels: int = 0,
    target_megapixels: float = 0.0,
    rescale_algorithm: str = "bilinear",
    keep_inside: bool = True,
):
    import torch

    if image.ndim != 4:
        raise ValueError("Inpaint Crop expected a BHWC IMAGE batch.")
    b, img_h, img_w, _ = image.shape
    if mask is None:
        m = torch.ones((b, img_h, img_w), dtype=torch.float32, device=image.device)
    else:
        m = mask.float()
        if m.ndim == 2:
            m = m.unsqueeze(0)
        if m.shape[1] != img_h or m.shape[2] != img_w:
            m = resample_bhwc(m.unsqueeze(-1), img_w, img_h, "nearest-exact")[..., 0]
        if m.shape[0] == 1 and b > 1:
            m = m.expand(b, img_h, img_w)

    if invert_mask:
        m = 1.0 - m

    # Compute sampling mask (grow + blur) and separate paste blend mask.
    samp_frames = []
    blend_frames = []
    for i in range(b):
        arr = np.clip(m[i].detach().cpu().numpy(), 0.0, 1.0)
        s_arr = _blur_mask(_dilate_erode_mask(arr, mask_grow), mask_blur)
        b_arr = _blur_mask(_dilate_erode_mask(arr, max(0, blend_pixels // 2)), max(0.0, blend_pixels * 0.4))
        samp_frames.append(s_arr)
        blend_frames.append(b_arr)

    sampling_mask = torch.from_numpy(np.stack(samp_frames)).to(image.device)
    blend_mask = torch.from_numpy(np.stack(blend_frames)).to(image.device)

    union = (sampling_mask > 0.05).any(dim=0)
    ys, xs = torch.where(union)
    if ys.numel() == 0:
        x0, y0, x1, y1 = 0, 0, img_w, img_h
    else:
        bx0, bx1 = int(xs.min().item()), int(xs.max().item()) + 1
        by0, by1 = int(ys.min().item()), int(ys.max().item()) + 1
        bw, bh = bx1 - bx0, by1 - by0
        pad_x = int(round((bw * (max(1.0, context_factor) - 1.0)) * 0.5)) + int(context_pixels)
        pad_y = int(round((bh * (max(1.0, context_factor) - 1.0)) * 0.5)) + int(context_pixels)
        x0, y0, x1, y1 = bx0 - pad_x, by0 - pad_y, bx1 + pad_x, by1 + pad_y

    if keep_inside:
        x0 = max(0, x0)
        y0 = max(0, y0)
        x1 = min(img_w, x1)
        y1 = min(img_h, y1)

    crop_w = max(8, snap_multiple(max(1, x1 - x0), output_multiple))
    crop_h = max(8, snap_multiple(max(1, y1 - y0), output_multiple))
    if keep_inside:
        x0 = max(0, min(img_w - min(crop_w, img_w), x0))
        y0 = max(0, min(img_h - min(crop_h, img_h), y0))
        x1 = min(img_w, x0 + crop_w)
        y1 = min(img_h, y0 + crop_h)
        crop_w = x1 - x0
        crop_h = y1 - y0
    else:
        x1 = x0 + crop_w
        y1 = y0 + crop_h

    # Extract crop (clamped edge replicate if extended outside image).
    if x0 >= 0 and y0 >= 0 and x1 <= img_w and y1 <= img_h:
        cropped_img = image[:, y0:y1, x0:x1, :].contiguous()
        cropped_mask = sampling_mask[:, y0:y1, x0:x1].contiguous()
    else:
        pad_l = max(0, -x0)
        pad_t = max(0, -y0)
        pad_r = max(0, x1 - img_w)
        pad_b = max(0, y1 - img_h)
        import torch.nn.functional as F
        padded_img = F.pad(image.movedim(-1, 1), (pad_l, pad_r, pad_t, pad_b), mode="replicate").movedim(1, -1)
        padded_m = F.pad(sampling_mask.unsqueeze(1), (pad_l, pad_r, pad_t, pad_b), mode="constant", value=1.0)[:, 0]
        sx, sy = x0 + pad_l, y0 + pad_t
        cropped_img = padded_img[:, sy : sy + crop_h, sx : sx + crop_w, :].contiguous()
        cropped_mask = padded_m[:, sy : sy + crop_h, sx : sx + crop_w].contiguous()

    out_w, out_h = crop_w, crop_h
    if target_width > 0 or target_height > 0:
        if target_width > 0 and target_height > 0:
            out_w, out_h = int(target_width), int(target_height)
        elif target_width > 0:
            out_w = int(target_width)
            out_h = snap_multiple(max(8, round(crop_h * (out_w / crop_w))), output_multiple)
        else:
            out_h = int(target_height)
            out_w = snap_multiple(max(8, round(crop_w * (out_h / crop_h))), output_multiple)
    elif target_megapixels > 0.0:
        scale = math.sqrt((float(target_megapixels) * 1_048_576.0) / max(1, crop_w * crop_h))
        out_w = snap_multiple(max(8, round(crop_w * scale)), output_multiple)
        out_h = snap_multiple(max(8, round(crop_h * scale)), output_multiple)

    if out_w != crop_w or out_h != crop_h:
        cropped_img = resample_bhwc(cropped_img, out_w, out_h, rescale_algorithm)
        cropped_mask = resample_bhwc(cropped_mask.unsqueeze(-1), out_w, out_h, "bilinear")[..., 0]

    stitcher = {
        "kind": "framecraft_stitcher",
        "version": 1,
        "source": "Inpaint Crop",
        "canvas": image.detach().cpu().clone(),
        "crop_rect": (x0, y0, x1, y1),
        "blend_mask": blend_mask.detach().cpu().clone(),
        "full_size": (img_w, img_h),
        "rescale_algorithm": rescale_algorithm,
    }
    return (cropped_img, cropped_mask.clamp(0.0, 1.0), stitcher)


def apply_inpaint_stitch(generated, stitcher: dict, color_match: bool = True, seam: str = "classic"):
    import torch

    if not isinstance(stitcher, dict) or stitcher.get("kind") != "framecraft_stitcher":
        raise ValueError("Inpaint Stitch requires a stitcher from Inpaint Crop, Stage Transform, or Load & Extend Image.")

    canvas = stitcher["canvas"].to(device=generated.device, dtype=generated.dtype).clone()
    blend = stitcher["blend_mask"].to(device=generated.device, dtype=torch.float32)
    x0, y0, x1, y1 = stitcher["crop_rect"]
    algo = stitcher.get("rescale_algorithm", "bilinear")

    b_gen = int(generated.shape[0])
    b_can = int(canvas.shape[0])
    if b_can == 1 and b_gen > 1:
        canvas = canvas.expand(b_gen, -1, -1, -1).clone()
        blend = blend.expand(b_gen, -1, -1)
    elif b_gen == 1 and b_can > 1:
        generated = generated.expand(b_can, -1, -1, -1)

    target_w, target_h = max(1, x1 - x0), max(1, y1 - y0)
    patch = resample_bhwc(generated[..., :3], target_w, target_h, algo)

    # Clip rect to canvas coordinates cleanly.
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(canvas.shape[2], x1), min(canvas.shape[1], y1)
    px0, py0 = cx0 - x0, cy0 - y0
    px1, py1 = px0 + (cx1 - cx0), py0 + (cy1 - cy0)

    sub_patch = patch[:, py0:py1, px0:px1, :]
    sub_orig = canvas[:, cy0:cy1, cx0:cx1, :3]
    sub_blend = blend[:, cy0:cy1, cx0:cx1].unsqueeze(-1)

    if color_match and seam != "blend_in":
        ring = ((sub_blend > 0.05) & (sub_blend < 0.7)).float()
        weight_sum = ring.sum(dim=(1, 2), keepdim=True)
        has_ring = (weight_sum > 16.0).squeeze(-1).squeeze(-1).squeeze(-1)
        if has_ring.any():
            orig_mean = (sub_orig * ring).sum(dim=(1, 2), keepdim=True) / weight_sum.clamp_min(1.0)
            patch_mean = (sub_patch * ring).sum(dim=(1, 2), keepdim=True) / weight_sum.clamp_min(1.0)
            delta = (orig_mean - patch_mean).clamp(-0.25, 0.25)
            sub_patch = torch.where(has_ring.view(-1, 1, 1, 1), (sub_patch + delta).clamp(0.0, 1.0), sub_patch)

    blended = sub_orig * (1.0 - sub_blend) + sub_patch * sub_blend
    canvas[:, cy0:cy1, cx0:cx1, :3] = blended.clamp(0.0, 1.0)
    return (canvas, blend.clamp(0.0, 1.0))
