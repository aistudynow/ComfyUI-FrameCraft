"""Edit Guard ◈ and Edit Restore ◈ — keep unedited regions pixel-accurate."""

from __future__ import annotations

import torch
from ._edit_guard_helpers import (
    LOCK_MODES,
    EditGuardState,
    describe_guard,
    remove_global_tint,
    restore_pixels,
)


class FrameCraftEditGuard:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Protects unchanged areas of your image during diffusion edits without needing a manual mask. "
        "Automatically steps aside when the prompt requests a whole-image style or lighting change."
    )
    SEARCH_ALIASES = ["edit guard", "edit lock", "preserve pixels", "no drift", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL", {"tooltip": "Diffusion model (patch after LoRAs)."}),
                "vae": ("VAE", {"tooltip": "Matching VAE used for decoding."}),
                "image": ("IMAGE", {"tooltip": "Source image at target output resolution."}),
                "lock": (list(LOCK_MODES), {"default": "auto", "tooltip": "auto steps aside on full restyles; always forces lock; off passes through."}),
                "tolerance": ("FLOAT", {"default": 1.0, "min": 0.25, "max": 4.0, "step": 0.05, "tooltip": "Sensitivity threshold for detecting edited regions."}),
            },
            "optional": {
                "mask": ("MASK", {"tooltip": "Optional explicit mask (white = editable region)."}),
            },
        }

    RETURN_TYPES = ("MODEL", "FRAMECRAFT_EDIT_GUARD")
    RETURN_NAMES = ("model", "edit_guard")
    OUTPUT_TOOLTIPS = ("Guarded model for sampler.", "Guard state for Edit Restore ◈.")
    FUNCTION = "guard"

    def guard(self, model, vae, image, lock: str, tolerance: float, mask=None):
        if image.ndim != 4:
            raise ValueError("Edit Guard expected a BHWC IMAGE batch.")
        state = EditGuardState(mode=str(lock), tolerance=float(tolerance))
        source = image[..., :3]
        state.source = source.detach().float().cpu()
        if mask is not None:
            state.user_mask = mask.detach().float().cpu()
        if state.mode == "off":
            return (model, state)
        latent = vae.encode(source[:1])
        patched = model.clone()
        state.latent = patched.model.process_latent_in(latent).detach().float().cpu()
        patched.set_model_sampler_post_cfg_function(state.step)
        return (patched, state)


class FrameCraftEditRestore:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Restores exact original pixels in untouched areas after VAE Decode and removes "
        "subtle global tint shifts introduced by edit models."
    )
    SEARCH_ALIASES = ["edit restore", "restore pixels", "remove tint", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Edited image from VAE Decode."}),
                "edit_guard": ("FRAMECRAFT_EDIT_GUARD", {"tooltip": "Guard state from Edit Guard ◈."}),
                "feather": ("INT", {"default": 16, "min": 0, "max": 256, "step": 1, "tooltip": "Blend feather around edited region."}),
            },
            "optional": {
                "remove_tint": ("BOOLEAN", {"default": True, "tooltip": "Remove global color cast drift relative to source."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "STRING")
    RETURN_NAMES = ("image", "edit_mask", "report")
    OUTPUT_TOOLTIPS = ("Restored final image.", "Detected edit mask.", "Summary report.")
    FUNCTION = "restore"

    def restore(self, image, edit_guard, feather: int, remove_tint: bool = True):
        if image.ndim != 4:
            raise ValueError("Edit Restore expected a BHWC IMAGE batch.")
        if not isinstance(edit_guard, EditGuardState):
            raise ValueError("Edit Restore requires the edit_guard output from Edit Guard ◈.")
        h, w = int(image.shape[1]), int(image.shape[2])
        report = describe_guard(edit_guard)
        mask = edit_guard.pixel_mask(h, w)
        if remove_tint and edit_guard.source is not None:
            image, shift = remove_global_tint(image, edit_guard.source, mask)
            if shift is not None:
                report += f" Removed global color drift (dR {shift[0]:+.1f}, dG {shift[1]:+.1f}, dB {shift[2]:+.1f})."
        if mask is None or edit_guard.source is None:
            return (image, torch.ones((int(image.shape[0]), h, w), device=image.device), report)
        result, edit_mask = restore_pixels(image, edit_guard.source, mask, int(feather))
        return (result, edit_mask, report)


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_EditGuard": FrameCraftEditGuard,
    "FRAMECRAFT_EditRestore": FrameCraftEditRestore,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_EditGuard": "Edit Guard ◈",
    "FRAMECRAFT_EditRestore": "Edit Restore ◈",
}
