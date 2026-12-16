"""Krea 2 Encode ◈ & Krea 2 Outpaint Patch ◈."""

from __future__ import annotations

from ._krea2_helpers import (
    REFERENCE_MAX_EDGE,
    build_reference_hooks,
    build_reference_image,
    extract_bbox_norm,
    fill_reference_holes,
    patch_krea2_outpaint_model,
)

try:
    import node_helpers
except ImportError:
    node_helpers = None

try:
    from comfy.text_encoders.krea2 import KREA2_TEMPLATE
except ImportError:
    KREA2_TEMPLATE = None


class FrameCraftKrea2Encode:
    CATEGORY = "◈ FrameCraft/Models"
    DESCRIPTION = (
        "Encodes Krea 2 positive and negative prompts while encoding optional VAE reference latents "
        "(with automatic mask median hole-filling for AnyPaint outpaints) and optional strength curve hooks."
    )
    SEARCH_ALIASES = ["krea2 encode", "krea 2", "reference encode", "outpaint encode", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP", {"tooltip": "Krea 2 text encoder."}),
                "prompt": ("STRING", {"multiline": True, "dynamicPrompts": True, "default": "", "tooltip": "Full finished scene description."}),
            },
            "optional": {
                "negative_prompt": ("STRING", {"multiline": True, "dynamicPrompts": True, "default": "", "tooltip": "Negative conditioning (leave empty for CFG 1.0 turbo)."}),
                "vae": ("VAE", {"tooltip": "VAE used to encode reference images."}),
                "reference": ("IMAGE", {"tooltip": "Primary reference image."}),
                "extra_image": ("IMAGE", {"tooltip": "Optional secondary reference plate."}),
                "vlm_reference": ("BOOLEAN", {"default": False, "tooltip": "Pass reference images to the text encoder vision tower."}),
                "mask": ("MASK", {"tooltip": "Outpaint mask used to fill reference holes with median color."}),
                "reference_curve": ("FLOATS", {"tooltip": "Step schedule from Strength Curve ◈."}),
            },
        }

    RETURN_TYPES = ("CONDITIONING", "CONDITIONING")
    RETURN_NAMES = ("positive", "negative")
    OUTPUT_TOOLTIPS = ("Positive conditioning with reference latents.", "Negative conditioning.")
    FUNCTION = "encode"

    def encode(self, clip, prompt, negative_prompt="", vae=None, reference=None, extra_image=None, vlm_reference=False, mask=None, reference_curve=None):
        if reference is not None and mask is not None:
            reference = fill_reference_holes(reference, mask)
        refs = [im for im in (reference, extra_image) if im is not None]
        vl_imgs, prefix = [], ""
        if vlm_reference and refs:
            for idx, im in enumerate(refs, start=1):
                vl_imgs.append(im)
                prefix += f"Picture {idx}: <|vision_start|><|image_pad|><|vision_end|>"
        if vl_imgs:
            tokens = clip.tokenize(prefix + prompt, images=vl_imgs, **({"llama_template": KREA2_TEMPLATE} if KREA2_TEMPLATE else {}))
        else:
            tokens = clip.tokenize(prompt)
        positive = clip.encode_from_tokens_scheduled(tokens)

        if vae is not None and refs and node_helpers is not None:
            lats = [vae.encode(build_reference_image(im, REFERENCE_MAX_EDGE)[:, :, :, :3]) for im in refs]
            positive = node_helpers.conditioning_set_values(positive, {"reference_latents": lats}, append=True)
            if isinstance(reference_curve, (list, tuple)) and len(reference_curve) >= 2:
                import comfy.hooks

                positive = comfy.hooks.set_hooks_for_conditioning(
                    positive, build_reference_hooks([float(v) for v in reference_curve]), append_hooks=True
                )
        negative = clip.encode_from_tokens_scheduled(clip.tokenize(negative_prompt or ""))
        return (positive, negative)


class FrameCraftKrea2OutpaintPatch:
    CATEGORY = "◈ FrameCraft/Models"
    DESCRIPTION = (
        "Registers Krea 2 reference latents into the canvas RoPE grid using coordinates from a FrameCraft "
        "stitcher, caching reference keys/values once per sampling run."
    )
    SEARCH_ALIASES = ["krea2 outpaint", "krea2 patch", "registered outpaint", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL", {"tooltip": "Krea 2 model (apply after LoRAs)."}),
                "stitcher": ("FRAMECRAFT_STITCHER", {"tooltip": "Stitcher from Extend/Transform supplying canvas placement."}),
                "kv_cache": ("BOOLEAN", {"default": True, "tooltip": "Cache reference K/V projections across steps."}),
            },
            "optional": {
                "placement": (["source rectangle", "whole canvas"], {"default": "source rectangle", "tooltip": "source rectangle for Registered Outpaint; whole canvas for AnyPaint."}),
            },
        }

    RETURN_TYPES = ("MODEL",)
    RETURN_NAMES = ("model",)
    OUTPUT_TOOLTIPS = ("Patched Krea 2 model.",)
    FUNCTION = "patch"

    def patch(self, model, stitcher, kv_cache: bool = True, placement: str = "source rectangle"):
        bbox = [0.0, 0.0, 1.0, 1.0] if placement == "whole canvas" else extract_bbox_norm(stitcher)
        return (patch_krea2_outpaint_model(model, bbox, bool(kv_cache)),)


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_Krea2Encode": FrameCraftKrea2Encode,
    "FRAMECRAFT_Krea2OutpaintPatch": FrameCraftKrea2OutpaintPatch,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_Krea2Encode": "Krea 2 Encode ◈",
    "FRAMECRAFT_Krea2OutpaintPatch": "Krea 2 Outpaint Patch ◈",
}
