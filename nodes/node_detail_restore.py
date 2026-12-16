"""Detail Restore ◈ — transfer crisp micro-detail from original back onto smoothed edits."""

from __future__ import annotations

from ._finish_helpers import apply_detail_restore
from ._preview_helpers import preview_payload, temp_prefix


class FrameCraftDetailRestore:
    CATEGORY = "◈ FrameCraft/Finish"
    DESCRIPTION = (
        "Transfers fine high-frequency detail (skin pores, fabric weave, grain) from the "
        "original image onto an overly smoothed edit while keeping the edit's lighting and colors."
    )
    SEARCH_ALIASES = ["detail restore", "keep detail", "high pass", "texture", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "edited": ("IMAGE", {"tooltip": "Edited image."}),
                "original": ("IMAGE", {"tooltip": "Aligned original source image."}),
                "detail_size": ("INT", {"default": 4, "min": 1, "max": 64, "step": 1, "tooltip": "Frequency radius in pixels."}),
                "strength": ("FLOAT", {"default": 0.75, "min": 0.0, "max": 2.0, "step": 0.05, "tooltip": "Detail transfer strength."}),
                "color_detail": ("BOOLEAN", {"default": False, "tooltip": "Include color variation in transferred detail."}),
            },
            "optional": {
                "mask": ("MASK", {"tooltip": "Optional mask limiting where detail is restored."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show result preview on the node."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_TOOLTIPS = ("Edit with restored fine detail.",)
    FUNCTION = "restore"

    def __init__(self):
        self._prefix = temp_prefix("detail_restore")

    def restore(self, edited, original, detail_size: int, strength: float, color_detail: bool, mask=None, preview: bool = True):
        out = apply_detail_restore(edited, original, int(detail_size), float(strength), bool(color_detail), mask)
        if not preview:
            return {"ui": {"images": []}, "result": out}
        return preview_payload(out[0], self._prefix, "Detail Restore", out)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_DetailRestore": FrameCraftDetailRestore}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_DetailRestore": "Detail Restore ◈"}
