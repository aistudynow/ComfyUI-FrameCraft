"""Inpaint Crop ◈ and Inpaint Stitch ◈ — crop masked regions and restore seamlessly."""

from __future__ import annotations

from ._inpaint_helpers import (
    RESCALE_ALGORITHMS,
    SEAM_MODES,
    apply_inpaint_stitch,
    build_inpaint_crop,
)


class FrameCraftInpaintCrop:
    CATEGORY = "◈ FrameCraft/Inpaint"
    DESCRIPTION = (
        "Crops the masked area plus surrounding context for native-resolution inpainting, "
        "and outputs a stitcher for Inpaint Stitch ◈. Keeps sampling mask feathering and "
        "paste-back blending cleanly separated."
    )
    SEARCH_ALIASES = ["inpaint crop", "crop stitch", "context crop", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source image or video batch."}),
                "mask": ("MASK", {"tooltip": "Mask marking region to inpaint."}),
                "context_factor": ("FLOAT", {"default": 1.25, "min": 1.0, "max": 10.0, "step": 0.05, "tooltip": "Context expansion around mask bounds."}),
                "blend_pixels": ("INT", {"default": 16, "min": 0, "max": 256, "step": 1, "tooltip": "Paste-back seam feather in pixels."}),
                "output_multiple": ("INT", {"default": 32, "min": 1, "max": 128, "step": 1, "tooltip": "Round crop dimensions to multiple."}),
            },
            "optional": {
                "keep_inside": ("BOOLEAN", {"default": True, "tooltip": "Clamp context window inside original image bounds."}),
                "mask_grow": ("INT", {"default": 0, "min": -256, "max": 256, "step": 1, "tooltip": "Grow or shrink the sampling mask."}),
                "mask_blur": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 64.0, "step": 0.5, "tooltip": "Soften sampling mask edges."}),
                "invert_mask": ("BOOLEAN", {"default": False, "tooltip": "Inpaint outside the mask instead."}),
                "context_pixels": ("INT", {"default": 0, "min": 0, "max": 4096, "step": 8, "tooltip": "Flat pixel padding around mask."}),
                "target_width": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 8, "tooltip": "Optional resize width (0 keeps native)."}),
                "target_height": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 8, "tooltip": "Optional resize height (0 keeps native)."}),
                "target_megapixels": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 64.0, "step": 0.05, "tooltip": "Optional target megapixel budget."}),
                "rescale_algorithm": (list(RESCALE_ALGORITHMS), {"default": "bilinear", "tooltip": "Rescaling filter."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "FRAMECRAFT_STITCHER")
    RETURN_NAMES = ("image", "mask", "stitcher")
    OUTPUT_TOOLTIPS = ("Cropped image.", "Cropped sampling mask.", "Stitcher for Inpaint Stitch ◈.")
    FUNCTION = "crop"

    def crop(
        self,
        image,
        mask,
        context_factor: float,
        blend_pixels: int,
        output_multiple: int,
        keep_inside: bool = True,
        mask_grow: int = 0,
        mask_blur: float = 0.0,
        invert_mask: bool = False,
        context_pixels: int = 0,
        target_width: int = 0,
        target_height: int = 0,
        target_megapixels: float = 0.0,
        rescale_algorithm: str = "bilinear",
    ):
        return build_inpaint_crop(
            image,
            mask,
            float(context_factor),
            int(blend_pixels),
            int(output_multiple),
            int(target_width),
            int(target_height),
            int(mask_grow),
            float(mask_blur),
            bool(invert_mask),
            int(context_pixels),
            float(target_megapixels),
            str(rescale_algorithm),
            bool(keep_inside),
        )


class FrameCraftInpaintStitch:
    CATEGORY = "◈ FrameCraft/Inpaint"
    DESCRIPTION = (
        "Stitches an inpainted crop or outpainted canvas back into the original image "
        "using the stitcher from Inpaint Crop ◈, Stage Transform ◈, or Load & Extend ◈, "
        "preserving original pixels outside the blend seam."
    )
    SEARCH_ALIASES = ["inpaint stitch", "paste back", "seam blend", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Generated crop or outpaint image."}),
                "stitcher": ("FRAMECRAFT_STITCHER", {"tooltip": "Stitcher from crop or pad node."}),
            },
            "optional": {
                "color_match": ("BOOLEAN", {"default": True, "tooltip": "Match generated edge tones to original seam."}),
                "seam": (list(SEAM_MODES), {"default": "classic", "tooltip": "classic matches seam color; blend_in fades without color shift."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("image", "blend_mask")
    OUTPUT_TOOLTIPS = ("Stitched image at original resolution.", "Blend mask applied during stitching.")
    FUNCTION = "stitch"

    def stitch(self, image, stitcher, color_match: bool = True, seam: str = "classic"):
        return apply_inpaint_stitch(image, stitcher, bool(color_match), str(seam))


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_InpaintCrop": FrameCraftInpaintCrop,
    "FRAMECRAFT_InpaintStitch": FrameCraftInpaintStitch,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_InpaintCrop": "Inpaint Crop ◈",
    "FRAMECRAFT_InpaintStitch": "Inpaint Stitch ◈",
}
