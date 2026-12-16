"""Align Image ◈ — snap image dimensions to a clean multiple via resize, crop, or pad."""

from __future__ import annotations

from ._media_helpers import parse_color_rgb
from ._resize_helpers import resample_bhwc, snap_multiple

ALIGN_MODES = ("resize", "crop", "pad")
ANCHORS = ("center", "top left", "top", "top right", "left", "right", "bottom left", "bottom", "bottom right")
PAD_FILLS = ("edge", "color")


def _anchor_offset(excess: int, anchor: str, horizontal: bool) -> int:
    if excess <= 0:
        return 0
    if horizontal:
        if "left" in anchor:
            return 0
        if "right" in anchor:
            return excess
        return excess // 2
    if "top" in anchor:
        return 0
    if "bottom" in anchor:
        return excess
    return excess // 2


class FrameCraftAlignImage:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = "Snaps an image's width and height to a multiple (8, 16, 32, 64) by resizing, cropping, or padding."
    SEARCH_ALIASES = ["align image", "multiple", "divisible by", "snap size", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Image batch to align."}),
                "mode": (list(ALIGN_MODES), {"default": "resize", "tooltip": "How to reach the multiple."}),
                "multiple": ("INT", {"default": 16, "min": 1, "max": 512, "step": 1, "tooltip": "Target divisor."}),
            },
            "optional": {
                "anchor": (list(ANCHORS), {"default": "center", "tooltip": "Anchor for crop or pad alignment."}),
                "pad_fill": (list(PAD_FILLS), {"default": "edge", "tooltip": "Repeat edge pixels or solid color when padding."}),
                "pad_color": ("STRING", {"default": "#000000", "tooltip": "Solid pad color."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "INT", "INT")
    RETURN_NAMES = ("image", "width", "height")
    OUTPUT_TOOLTIPS = ("Aligned image.", "Aligned width.", "Aligned height.")
    FUNCTION = "align"

    def align(self, image, mode: str, multiple: int, anchor: str = "center", pad_fill: str = "edge", pad_color: str = "#000000"):
        import torch
        import torch.nn.functional as F

        if image.ndim != 4:
            raise ValueError("Align Image expected a BHWC IMAGE batch.")
        b, h, w, c = image.shape
        m = max(1, int(multiple))
        if mode == "resize":
            nw, nh = snap_multiple(w, m), snap_multiple(h, m)
            out = resample_bhwc(image, nw, nh, "lanczos")
            return (out, nw, nh)
        if mode == "crop":
            nw = max(m, (w // m) * m) if w >= m else w
            nh = max(m, (h // m) * m) if h >= m else h
            ox = _anchor_offset(w - nw, anchor, True)
            oy = _anchor_offset(h - nh, anchor, False)
            out = image[:, oy : oy + nh, ox : ox + nw, :].contiguous()
            return (out, nw, nh)
        if mode == "pad":
            nw = ((w + m - 1) // m) * m
            nh = ((h + m - 1) // m) * m
            ox = _anchor_offset(nw - w, anchor, True)
            oy = _anchor_offset(nh - h, anchor, False)
            pad_l, pad_r = ox, nw - w - ox
            pad_t, pad_b = oy, nh - h - oy
            if pad_fill == "edge":
                out = F.pad(image.movedim(-1, 1), (pad_l, pad_r, pad_t, pad_b), mode="replicate").movedim(1, -1)
            else:
                rgb = parse_color_rgb(pad_color)
                fill = torch.tensor([rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0], dtype=image.dtype, device=image.device)
                out = fill.view(1, 1, 1, 3).expand(b, nh, nw, min(c, 3)).clone()
                if c == 4:
                    out = torch.cat([out, torch.ones((b, nh, nw, 1), dtype=image.dtype, device=image.device)], dim=-1)
                out[:, pad_t : pad_t + h, pad_l : pad_l + w, :] = image
            return (out, nw, nh)
        raise ValueError(f"Unknown mode: {mode}")


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_AlignImage": FrameCraftAlignImage}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_AlignImage": "Align Image ◈"}
