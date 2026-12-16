"""Color Transfer ◈ — match colors across images or stabilize video frames."""

from __future__ import annotations

from ._finish_helpers import COLOR_METHODS, REFERENCE_MODES, apply_color_transfer
from ._preview_helpers import preview_payload, temp_prefix


class FrameCraftColorTransfer:
    CATEGORY = "◈ FrameCraft/Finish"
    DESCRIPTION = (
        "Transfers color statistics from a reference image (or stabilizes a video batch to its "
        "first frame) using LAB, RGB, MKL covariance, Histogram, or Kept-Region drift removal."
    )
    SEARCH_ALIASES = ["color transfer", "color match", "mkl", "lab", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Target image or video frames."}),
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05, "tooltip": "Color transfer blend strength."}),
                "method": (list(COLOR_METHODS), {"default": "lab", "tooltip": "Color matching algorithm."}),
                "reference_mode": (list(REFERENCE_MODES), {"default": "reference", "tooltip": "Use reference input or batch first_frame."}),
                "invert_mask": ("BOOLEAN", {"default": False, "tooltip": "Invert optional mask."}),
            },
            "optional": {
                "reference": ("IMAGE", {"tooltip": "Reference image to match."}),
                "mask": ("MASK", {"tooltip": "Optional region mask."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show result preview on the node."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_TOOLTIPS = ("Color-matched image batch.",)
    FUNCTION = "transfer"

    def __init__(self):
        self._prefix = temp_prefix("color_transfer")

    def transfer(self, image, strength: float, method: str, reference_mode: str, invert_mask: bool, reference=None, mask=None, preview: bool = True):
        out = apply_color_transfer(image, reference, str(method), float(strength), str(reference_mode), mask, bool(invert_mask))
        if not preview:
            return {"ui": {"images": []}, "result": out}
        return preview_payload(out[0], self._prefix, "Color Transfer", out)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ColorTransfer": FrameCraftColorTransfer}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ColorTransfer": "Color Transfer ◈"}
