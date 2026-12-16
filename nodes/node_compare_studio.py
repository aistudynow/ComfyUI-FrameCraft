"""Compare Studio ◈ — interactive A/B wipe, side-by-side, and difference comparison."""

from __future__ import annotations

import torch
from ._preview_helpers import save_temp_preview, temp_prefix
from ._resize_helpers import resample_bhwc


class FrameCraftCompareStudio:
    CATEGORY = "◈ FrameCraft/Preview"
    DESCRIPTION = (
        "Compares two images (A and B) right on the canvas with an interactive wipe slider, "
        "side-by-side view, or difference heatmap, passing both images through unchanged."
    )
    SEARCH_ALIASES = ["compare", "ab", "before after", "diff", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image_a": ("IMAGE", {"tooltip": "Before / A image."}),
                "image_b": ("IMAGE", {"tooltip": "After / B image."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "IMAGE", "IMAGE")
    RETURN_NAMES = ("image_a", "image_b", "diff_map")
    OUTPUT_TOOLTIPS = ("Unchanged image A.", "Unchanged image B.", "Amplified absolute difference heatmap.")
    FUNCTION = "compare"

    def __init__(self):
        self._prefix_a = temp_prefix("compare_a")
        self._prefix_b = temp_prefix("compare_b")

    def compare(self, image_a, image_b):
        a = image_a[..., :3].float()
        b = image_b[..., :3].float()
        if b.shape[1] != a.shape[1] or b.shape[2] != a.shape[2]:
            b_cmp = resample_bhwc(b.to(a.device), int(a.shape[2]), int(a.shape[1]), "bilinear")
        else:
            b_cmp = b.to(a.device)
        diff = ((a - b_cmp).abs() * 4.0).clamp(0.0, 1.0)
        ui_a = save_temp_preview(a[:1], self._prefix_a, "Compare A")
        ui_b = save_temp_preview(b_cmp[:1], self._prefix_b, "Compare B")
        return {
            "ui": {"fc_compare_a": ui_a, "fc_compare_b": ui_b},
            "result": (image_a, image_b, diff),
        }


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_CompareStudio": FrameCraftCompareStudio}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_CompareStudio": "Compare Studio ◈"}
