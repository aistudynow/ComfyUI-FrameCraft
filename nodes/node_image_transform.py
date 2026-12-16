"""Image Stage Transform ◈ — interactive rotate, crop, pad, and stitcher output."""

from __future__ import annotations

from ._execution_helpers import ignore_extra_inputs
from ._inpaint_helpers import build_transform_stitcher
from ._media_helpers import list_input_images, load_image_frames, resolve_input_path, stable_file_fingerprint
from ._resize_helpers import INTERPOLATION_MODES
from ._transform_engine import TransformSpec, original_image_batch, resize_transform_output, transform_pil_frames


class FrameCraftImageTransform:
    CATEGORY = "◈ FrameCraft/Transform"
    DESCRIPTION = (
        "Interactive visual stage: rotate, crop, and pad an image by dragging handles "
        "on the node or in the full-screen editor. Emits the canvas image, paint mask, "
        "stitcher for Inpaint Stitch ◈, original image, dimensions, and prompt_image."
    )
    SEARCH_ALIASES = ["image transform", "crop rotate pad", "outpaint canvas", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": (list_input_images(), {"image_upload": True, "tooltip": "Image to transform."}),
                "rotation_degrees": ("FLOAT", {"default": 0.0, "min": -180.0, "max": 180.0, "step": 0.1, "tooltip": "Rotation angle in degrees."}),
                "crop_x": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop left offset."}),
                "crop_y": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop top offset."}),
                "crop_width": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop width (0 = full width)."}),
                "crop_height": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop height (0 = full height)."}),
                "pad_left": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Left padding pixels."}),
                "pad_top": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Top padding pixels."}),
                "pad_right": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Right padding pixels."}),
                "pad_bottom": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Bottom padding pixels."}),
                "feather": ("INT", {"default": 0, "min": 0, "max": 256, "step": 1, "tooltip": "Mask feather inside kept picture."}),
                "canvas_multiple": ("INT", {"default": 8, "min": 1, "max": 256, "step": 1, "tooltip": "Snap canvas dimensions to multiple."}),
                "fill_color": ("STRING", {"default": "#000000", "tooltip": "Fill color for padding and rotation corners."}),
            },
            "optional": {
                "resize_to_megapixels": ("BOOLEAN", {"default": False, "tooltip": "Resize final canvas to megapixel budget."}),
                "megapixels": ("FLOAT", {"default": 1.0, "min": 0.1, "max": 16.0, "step": 0.05, "tooltip": "Target megapixel budget."}),
                "resize_method": (list(INTERPOLATION_MODES), {"default": "lanczos", "tooltip": "Resize filter."}),
                "resolution_steps": ("INT", {"default": 8, "min": 1, "max": 128, "step": 1, "tooltip": "Output size multiple."}),
                "stitch_blend": ("INT", {"default": 32, "min": 0, "max": 512, "step": 1, "tooltip": "Stitcher blend width."}),
                "stitch_grow": ("INT", {"default": 0, "min": -256, "max": 256, "step": 1, "tooltip": "Stitcher boundary grow."}),
                "keep_see_through": ("BOOLEAN", {"default": False, "tooltip": "Keep pixels under alpha instead of filling."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "FRAMECRAFT_STITCHER", "IMAGE", "INT", "INT", "IMAGE")
    RETURN_NAMES = ("image", "mask", "stitcher", "original", "width", "height", "prompt_image")
    OUTPUT_TOOLTIPS = ("Transformed image.", "Outpaint/transparency mask.", "Stitcher for Inpaint Stitch ◈.", "Untouched original.", "Output width.", "Output height.", "Prompt-friendly view with white backdrop.")
    FUNCTION = "transform"

    def transform(
        self,
        image: str,
        rotation_degrees: float,
        crop_x: int,
        crop_y: int,
        crop_width: int,
        crop_height: int,
        pad_left: int,
        pad_top: int,
        pad_right: int,
        pad_bottom: int,
        feather: int,
        canvas_multiple: int,
        fill_color: str,
        resize_to_megapixels: bool = False,
        megapixels: float = 1.0,
        resize_method: str = "lanczos",
        resolution_steps: int = 8,
        stitch_blend: int = 32,
        stitch_grow: int = 0,
        keep_see_through: bool = False,
    ):
        path = resolve_input_path(image)
        frames = load_image_frames(path)
        spec = TransformSpec(
            rotation_degrees=rotation_degrees,
            crop_x=crop_x,
            crop_y=crop_y,
            crop_width=crop_width,
            crop_height=crop_height,
            pad_left=pad_left,
            pad_top=pad_top,
            pad_right=pad_right,
            pad_bottom=pad_bottom,
            feather=feather,
            canvas_multiple=canvas_multiple,
            fill_color=fill_color,
        )
        out, mask, geometry, prompt_img = transform_pil_frames(frames, spec, keep_see_through=bool(keep_see_through))
        if resize_to_megapixels:
            out, mask, prompt_img = resize_transform_output(out, mask, prompt_img, float(megapixels), str(resize_method), int(resolution_steps))
        stitcher = build_transform_stitcher(out, mask, geometry, int(stitch_blend), int(stitch_grow), source="Image Stage Transform")
        orig = original_image_batch(frames)
        return (out, mask, stitcher, orig, int(out.shape[2]), int(out.shape[1]), prompt_img)

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, image):
        try:
            resolve_input_path(image)
        except Exception as exc:
            return f"Image Stage Transform: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, image, **values):
        try:
            path = resolve_input_path(image)
        except Exception:
            path = None
        return stable_file_fingerprint(path, {"image": image, **values})


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ImageTransform": FrameCraftImageTransform}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ImageTransform": "Image Stage Transform ◈"}
