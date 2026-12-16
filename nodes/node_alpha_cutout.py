"""Alpha Cutout ◈ — clean RGBA cutout from image + mask with edge dehalo."""

from __future__ import annotations

from ._finish_helpers import apply_alpha_cutout
from ._preview_helpers import preview_payload, temp_prefix

KEEP_CHOICES = ("white", "black")


class FrameCraftAlphaCutout:
    CATEGORY = "◈ FrameCraft/Mask"
    DESCRIPTION = (
        "Combines an image and a mask into a transparent RGBA cutout with edge growth, "
        "feathering, and color dehalo cleanup for soft hair and edges."
    )
    SEARCH_ALIASES = ["alpha cutout", "cut out", "transparent png", "dehalo", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source image or video frames."}),
                "mask": ("MASK", {"tooltip": "Selection mask."}),
                "keep": (list(KEEP_CHOICES), {"default": "white", "tooltip": "Keep white or black region."}),
                "grow": ("INT", {"default": 0, "min": -64, "max": 64, "step": 1, "tooltip": "Expand or contract mask."}),
                "feather": ("INT", {"default": 2, "min": 0, "max": 64, "step": 1, "tooltip": "Soften cutout edge."}),
                "clean_edges": ("BOOLEAN", {"default": True, "tooltip": "Remove old background color bleed from soft edges."}),
            },
            "optional": {
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show cutout preview on checkerboard."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("image", "alpha")
    OUTPUT_TOOLTIPS = ("Transparent RGBA image.", "Final alpha mask.")
    FUNCTION = "cutout"

    def __init__(self):
        self._prefix = temp_prefix("alpha_cutout")

    def cutout(self, image, mask, keep: str, grow: int, feather: int, clean_edges: bool, preview: bool = True):
        out = apply_alpha_cutout(image, mask, str(keep), int(grow), int(feather), bool(clean_edges))
        if not preview:
            return {"ui": {"images": []}, "result": out}
        return preview_payload(out[0], self._prefix, "Alpha Cutout", out)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_AlphaCutout": FrameCraftAlphaCutout}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_AlphaCutout": "Alpha Cutout ◈"}
