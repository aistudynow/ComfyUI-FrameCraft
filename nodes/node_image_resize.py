"""Image Resize ◈ — resize images and optional masks cleanly."""

from __future__ import annotations

from ._resize_helpers import INTERPOLATION_MODES, PROPORTION_MODES, TARGET_MODES, apply_resize


class FrameCraftImageResize:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Resizes an image (and optional mask identically) by megapixel budget, "
        "width x height, longest edge, shortest edge, or scale factor, with optional "
        "fit, stretch, cover-crop, or padded letterbox modes and multiple snapping."
    )
    SEARCH_ALIASES = ["image resize", "scale", "megapixels", "letterbox", "pad", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "BHWC image batch to resize."}),
                "target_mode": (list(TARGET_MODES), {"default": "megapixels", "tooltip": "How output size is determined."}),
                "width": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Target width (0 keeps source or aspect)."}),
                "height": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Target height (0 keeps source or aspect)."}),
                "edge_length": ("INT", {"default": 1024, "min": 0, "max": 16384, "step": 1, "tooltip": "Target length for longest/shortest edge mode."}),
                "megapixels": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 64.0, "step": 0.01, "tooltip": "Pixel budget in megapixels (0 keeps source size)."}),
                "scale_factor": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 16.0, "step": 0.01, "tooltip": "Scale multiplier."}),
                "keep_proportion": (list(PROPORTION_MODES), {"default": "fit", "tooltip": "Aspect behavior in width+height mode."}),
                "fill_color": ("STRING", {"default": "#000000", "tooltip": "Padding color in pad mode."}),
                "divisible_by": ("INT", {"default": 8, "min": 1, "max": 1024, "step": 1, "tooltip": "Snap output dimensions to a clean multiple."}),
                "interpolation": (list(INTERPOLATION_MODES), {"default": "lanczos", "tooltip": "Resampling filter."}),
            },
            "optional": {
                "mask": ("MASK", {"tooltip": "Optional mask transformed identically."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT", "INT")
    RETURN_NAMES = ("image", "mask", "width", "height")
    OUTPUT_TOOLTIPS = ("Resized image.", "Resized mask (new padding bars are white).", "Output width.", "Output height.")
    FUNCTION = "resize"

    def resize(self, image, target_mode, width, height, edge_length, megapixels, scale_factor, keep_proportion, fill_color, divisible_by, interpolation, mask=None):
        return apply_resize(image, mask, str(target_mode), int(width), int(height), int(edge_length), float(megapixels), float(scale_factor), str(keep_proportion), fill_color, int(divisible_by), str(interpolation))


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ImageResize": FrameCraftImageResize}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ImageResize": "Image Resize ◈"}
