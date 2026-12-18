"""Visual Rotate -> Crop -> Pad -> Resize geometry and execution engine."""

from __future__ import annotations

from dataclasses import dataclass
import math
import numpy as np
from PIL import Image, ImageFilter

from ._execution_helpers import raise_if_interrupted, warn_once
from ._media_helpers import parse_color_rgb
from ._resize_helpers import INTERPOLATION_MODES, resample_bhwc, snap_multiple


_canvas_warnings: set[str] = set()


def outer_axis(size: int, before: int, after: int, grid: int) -> tuple[int, int]:
    """Fit the entire requested region. Leave an odd extra pixel on the far edge."""
    grid = max(1, int(grid))
    before, after = max(0, int(before)), max(0, int(after))
    required = size + before + after
    outer = ((required + grid - 1) // grid) * grid
    if snap_multiple(required, grid) < required:
        warn_once("Canvas rounded up to keep all pixels. Check output size for older workflows.",
                  _canvas_warnings)
    return outer, before + (outer - required) // 2


@dataclass(frozen=True)
class TransformSpec:
    rotation_degrees: float = 0.0
    crop_x: int = 0
    crop_y: int = 0
    crop_width: int = 0
    crop_height: int = 0
    pad_left: int = 0
    pad_top: int = 0
    pad_right: int = 0
    pad_bottom: int = 0
    feather: int = 0
    canvas_multiple: int = 8
    fill_color: str = "#000000"

    def normalized(self) -> "TransformSpec":
        rot = ((float(self.rotation_degrees) + 180.0) % 360.0) - 180.0
        return TransformSpec(
            rotation_degrees=rot,
            crop_x=max(0, int(self.crop_x)),
            crop_y=max(0, int(self.crop_y)),
            crop_width=max(0, int(self.crop_width)),
            crop_height=max(0, int(self.crop_height)),
            pad_left=max(0, int(self.pad_left)),
            pad_top=max(0, int(self.pad_top)),
            pad_right=max(0, int(self.pad_right)),
            pad_bottom=max(0, int(self.pad_bottom)),
            feather=max(0, int(self.feather)),
            canvas_multiple=max(1, int(self.canvas_multiple)),
            fill_color=str(self.fill_color or "#000000"),
        )


def _feather_mask(keep_mask: Image.Image, feather: int) -> Image.Image:
    """Feather mask inward into kept pixels while keeping padded area at 255."""
    if feather <= 0:
        return keep_mask
    arr = np.asarray(keep_mask, dtype=np.float32) / 255.0
    # Erode inward via BoxBlur + threshold/clamp so paint mask fades gently over kept edge.
    blurred = keep_mask.filter(ImageFilter.GaussianBlur(radius=float(feather) * 0.5))
    b_arr = np.asarray(blurred, dtype=np.float32) / 255.0
    merged = np.where(arr > 0.5, 1.0, b_arr)
    return Image.fromarray(np.round(np.clip(merged, 0.0, 1.0) * 255.0).astype(np.uint8), mode="L")


def transform_pil_frames(
    frames: list[Image.Image],
    spec: TransformSpec,
    keep_see_through: bool = False,
):
    """Apply rotate -> crop -> pad to PIL frames; returns (image_tensor, mask_tensor, geometry, prompt_tensor)."""
    import torch

    s = spec.normalized()
    fill_rgb = parse_color_rgb(s.fill_color)
    out_images = []
    out_masks = []
    prompt_images = []
    geometry: dict = {}

    for idx, frame in enumerate(frames):
        raise_if_interrupted()
        rgba = frame.convert("RGBA")
        alpha = rgba.split()[3]
        if abs(s.rotation_degrees) > 1e-4:
            # Rotate with expanded bounds; empty corners have alpha=0.
            rgba = rgba.rotate(-s.rotation_degrees, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(0, 0, 0, 0))
            alpha = rgba.split()[3]

        rw, rh = rgba.size
        cx = min(s.crop_x, max(0, rw - 1))
        cy = min(s.crop_y, max(0, rh - 1))
        cw = rw - cx if s.crop_width <= 0 else min(s.crop_width, rw - cx)
        ch = rh - cy if s.crop_height <= 0 else min(s.crop_height, rh - cy)
        cw, ch = max(1, cw), max(1, ch)
        cropped = rgba.crop((cx, cy, cx + cw, cy + ch))
        cropped_alpha = alpha.crop((cx, cy, cx + cw, cy + ch))

        canvas_w, pad_l = outer_axis(cw, s.pad_left, s.pad_right, s.canvas_multiple)
        canvas_h, pad_t = outer_axis(ch, s.pad_top, s.pad_bottom, s.canvas_multiple)

        canvas = Image.new("RGB", (canvas_w, canvas_h), fill_rgb)
        prompt_canvas = Image.new("RGB", (canvas_w, canvas_h), (255, 255, 255))
        kept_rgb = cropped.convert("RGB")
        if keep_see_through:
            canvas.paste(kept_rgb, (pad_l, pad_t))
            prompt_canvas.paste(kept_rgb, (pad_l, pad_t))
        else:
            canvas.paste(kept_rgb, (pad_l, pad_t), cropped_alpha)
            prompt_canvas.paste(kept_rgb, (pad_l, pad_t), cropped_alpha)

        # Build outpaint mask: 255 where padded or transparent (< 230 alpha), 0 where opaque kept image.
        paint_alpha = cropped_alpha.point(lambda a: 0 if a >= 230 else 255)
        paint_mask = Image.new("L", (canvas_w, canvas_h), 255)
        paint_mask.paste(paint_alpha, (pad_l, pad_t))
        paint_mask = _feather_mask(paint_mask, s.feather)

        out_images.append(torch.from_numpy(np.asarray(canvas, dtype=np.float32) / 255.0))
        prompt_images.append(torch.from_numpy(np.asarray(prompt_canvas, dtype=np.float32) / 255.0))
        out_masks.append(torch.from_numpy(np.asarray(paint_mask, dtype=np.float32) / 255.0))

        if idx == 0:
            geometry = {
                "canvas_w": canvas_w,
                "canvas_h": canvas_h,
                "source_bbox": (pad_l, pad_t, pad_l + cw, pad_t + ch),
                "cropped_w": cw,
                "cropped_h": ch,
                "rotation_degrees": s.rotation_degrees,
            }

    return (
        torch.stack(out_images),
        torch.stack(out_masks),
        geometry,
        torch.stack(prompt_images),
    )


def resize_transform_output(output, mask, prompt_image, megapixels: float, method: str, multiple: int):
    b, h, w, _ = output.shape
    if megapixels <= 0.0:
        return output, mask, prompt_image
    scale = math.sqrt((float(megapixels) * 1_048_576.0) / max(1, w * h))
    nw = snap_multiple(max(8, round(w * scale)), multiple)
    nh = snap_multiple(max(8, round(h * scale)), multiple)
    out_r = resample_bhwc(output, nw, nh, method)
    mask_r = resample_bhwc(mask.unsqueeze(-1), nw, nh, "bilinear")[..., 0]
    prompt_r = resample_bhwc(prompt_image, nw, nh, method) if prompt_image is not None else None
    return out_r, mask_r, prompt_r


def original_image_batch(frames: list[Image.Image]):
    import torch

    tensors = []
    for frame in frames:
        rgba = frame.convert("RGBA")
        white = Image.new("RGB", rgba.size, (255, 255, 255))
        white.paste(rgba.convert("RGB"), mask=rgba.split()[3])
        tensors.append(torch.from_numpy(np.asarray(white, dtype=np.float32) / 255.0))
    return torch.stack(tensors)
