"""Mask Refine ◈ — clean, expand, smooth, level, and preview masks."""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

from ._preview_helpers import preview_payload, temp_prefix

EDGE_MODES = ("off", "guided filter", "matting")


def _fill_interior_holes(binary: np.ndarray, max_hole_pct: float = 0.0) -> np.ndarray:
    """Pure NumPy flood-fill from image border to fill enclosed holes."""
    h, w = binary.shape
    solid = binary > 0.5
    visited = np.zeros_like(solid, dtype=bool)
    stack: list[tuple[int, int]] = []
    for x in range(w):
        if not solid[0, x]:
            visited[0, x] = True
            stack.append((0, x))
        if not solid[h - 1, x]:
            visited[h - 1, x] = True
            stack.append((h - 1, x))
    for y in range(1, h - 1):
        if not solid[y, 0]:
            visited[y, 0] = True
            stack.append((y, 0))
        if not solid[y, w - 1]:
            visited[y, w - 1] = True
            stack.append((y, w - 1))
    while stack:
        cy, cx = stack.pop()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and not solid[ny, nx]:
                visited[ny, nx] = True
                stack.append((ny, nx))
    holes = ~visited & ~solid
    if max_hole_pct > 0.0:
        hole_pct = (holes.sum() / max(1, h * w)) * 100.0
        if hole_pct > max_hole_pct:
            return binary
    return np.where(solid | holes, 1.0, binary).astype(np.float32)


class FrameCraftMaskRefine:
    CATEGORY = "◈ FrameCraft/Mask"
    DESCRIPTION = (
        "Grows/shrinks, blurs, fills enclosed holes, smooths jagged edges, and adjusts "
        "black/white contrast points on any mask. Optional guided-filter or matting edge "
        "modes snap edges to a guide image."
    )
    SEARCH_ALIASES = ["mask refine", "grow mask", "blur mask", "fill holes", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "mask": ("MASK", {"tooltip": "BHW mask to refine."}),
                "expand": ("INT", {"default": 0, "min": -256, "max": 256, "step": 1, "tooltip": "Pixels to grow (positive) or shrink (negative)."}),
                "blur": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 100.0, "step": 0.5, "tooltip": "Gaussian blur radius."}),
            },
            "optional": {
                "guide_image": ("IMAGE", {"tooltip": "Optional guide image for guided/matting edge snapping."}),
                "fill_holes": ("BOOLEAN", {"default": False, "tooltip": "Fill enclosed black holes inside white mask."}),
                "max_hole_size": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 100.0, "step": 0.5, "tooltip": "Max hole area % to fill (0 = any size)."}),
                "smooth": ("INT", {"default": 0, "min": 0, "max": 64, "step": 1, "tooltip": "Median/round edge smoothing radius."}),
                "black_point": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 0.99, "step": 0.01, "tooltip": "Clamp values below this to 0."}),
                "white_point": ("FLOAT", {"default": 1.0, "min": 0.01, "max": 1.0, "step": 0.01, "tooltip": "Clamp values above this to 1."}),
                "edge_refine": (list(EDGE_MODES), {"default": "off", "tooltip": "Optional edge refinement using guide_image."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show mask preview on the node."}),
            },
        }

    RETURN_TYPES = ("MASK", "MASK")
    RETURN_NAMES = ("mask", "mask_inverted")
    OUTPUT_TOOLTIPS = ("Refined mask.", "Inverted refined mask.")
    FUNCTION = "refine"

    def __init__(self):
        self._prefix = temp_prefix("mask_refine")

    def refine(
        self,
        mask,
        expand: int,
        blur: float,
        guide_image=None,
        fill_holes: bool = False,
        max_hole_size: float = 0.0,
        smooth: int = 0,
        black_point: float = 0.0,
        white_point: float = 1.0,
        edge_refine: str = "off",
        preview: bool = True,
    ):
        import torch

        m = mask.float()
        if m.ndim == 2:
            m = m.unsqueeze(0)
        b, h, w = m.shape
        out_frames = []

        for i in range(b):
            arr = np.clip(m[i].detach().cpu().numpy(), 0.0, 1.0)
            if fill_holes:
                arr = _fill_interior_holes(arr, float(max_hole_size))
            pil = Image.fromarray(np.round(arr * 255.0).astype(np.uint8), mode="L")
            if smooth > 0:
                k = max(3, int(smooth) * 2 + 1)
                if k % 2 == 0:
                    k += 1
                pil = pil.filter(ImageFilter.MedianFilter(size=min(k, 15)))
            if expand != 0:
                k = max(3, abs(int(expand)) * 2 + 1)
                if k % 2 == 0:
                    k += 1
                pil = pil.filter(ImageFilter.MaxFilter(k) if expand > 0 else ImageFilter.MinFilter(k))
            if blur > 0.0:
                pil = pil.filter(ImageFilter.GaussianBlur(radius=float(blur)))
            arr = np.asarray(pil, dtype=np.float32) / 255.0

            if edge_refine == "guided filter" and guide_image is not None:
                try:
                    import cv2  # noqa: F401
                except ImportError as exc:
                    raise RuntimeError("Mask Refine: 'guided filter' requires opencv-contrib-python.") from exc
                g = np.round(np.clip(guide_image[min(i, guide_image.shape[0] - 1), ..., :3].detach().cpu().numpy(), 0, 1) * 255).astype(np.uint8)
                arr = np.clip(cv2.ximgproc.guidedFilter(g, arr, radius=12, eps=1e-3), 0.0, 1.0)
            elif edge_refine == "matting" and guide_image is not None:
                try:
                    import pymatting  # noqa: F401
                except ImportError as exc:
                    raise RuntimeError("Mask Refine: 'matting' requires pymatting>=1.1.") from exc
                g = np.clip(guide_image[min(i, guide_image.shape[0] - 1), ..., :3].detach().float().cpu().numpy(), 0.0, 1.0).astype(np.float64)
                trimap = np.full(arr.shape, 0.5, dtype=np.float64)
                trimap[arr >= 0.92] = 1.0
                trimap[arr <= 0.08] = 0.0
                arr = np.clip(pymatting.estimate_alpha_cf(g, trimap), 0.0, 1.0).astype(np.float32)

            bp = min(float(black_point), float(white_point) - 1e-4)
            wp = max(float(white_point), bp + 1e-4)
            arr = np.clip((arr - bp) / (wp - bp), 0.0, 1.0)
            out_frames.append(torch.from_numpy(arr))

        out_mask = torch.stack(out_frames).to(mask.device)
        inv_mask = (1.0 - out_mask).clamp(0.0, 1.0)
        result = (out_mask, inv_mask)
        if not preview:
            return {"ui": {"images": []}, "result": result}
        return preview_payload(out_mask.unsqueeze(-1).expand(-1, -1, -1, 3), self._prefix, "Mask Refine", result)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_MaskRefine": FrameCraftMaskRefine}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_MaskRefine": "Mask Refine ◈"}
