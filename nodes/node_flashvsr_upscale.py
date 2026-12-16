"""FlashVSR Video Upscale ◈ — streaming super-resolution with Wan 2.1 1.3B weights."""

from __future__ import annotations

from ._flashvsr_model import (
    EXPECTED_MODEL_NAME,
    list_flashvsr_models,
    resolve_flashvsr_model,
    run_flashvsr,
)


class FrameCraftFlashVSR:
    CATEGORY = "◈ FrameCraft/Upscale"
    DESCRIPTION = (
        "Upscales and sharpens a video batch chunk-by-chunk with local FlashVSR weights "
        "under ComfyUI/models/diffusion_models, optionally decoding through a wired Wan 2.1 VAE."
    )
    SEARCH_ALIASES = ["flashvsr", "video upscale", "super resolution", "upscale video", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        models = list_flashvsr_models()
        return {
            "required": {
                "frames": ("IMAGE", {"tooltip": "BHWC video frame batch."}),
                "model": (models, {
                    "default": EXPECTED_MODEL_NAME if EXPECTED_MODEL_NAME in models else models[0],
                    "tooltip": "FlashVSR weights under ComfyUI/models/diffusion_models.",
                }),
                "scale": ("FLOAT", {"default": 2.0, "min": 1.0, "max": 4.0, "step": 0.25, "tooltip": "Spatial scale multiplier."}),
                "color_match": ("BOOLEAN", {"default": True, "tooltip": "Preserve input frame color statistics."}),
            },
            "optional": {
                "vae": ("VAE", {"tooltip": "Optional Wan 2.1 VAE for higher-detail decoding."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("frames",)
    OUTPUT_TOOLTIPS = ("Upscaled video frames.",)
    FUNCTION = "upscale"

    def upscale(self, frames, model: str, scale: float, color_match: bool, vae=None):
        return (run_flashvsr(resolve_flashvsr_model(model), frames, float(scale), bool(color_match), vae),)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_FlashVSR": FrameCraftFlashVSR}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_FlashVSR": "FlashVSR Video Upscale ◈"}
