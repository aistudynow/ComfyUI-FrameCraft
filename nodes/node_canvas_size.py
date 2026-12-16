"""Canvas Size ◈ — pick an aspect ratio and megapixel budget for an empty latent."""

from __future__ import annotations

import json

try:
    import torch
    import comfy.model_management as model_management
except ImportError:
    torch = None
    model_management = None

DIM_MIN = 64
DIM_MAX = 8192

LATENT_FAMILIES = {
    "16ch": (16, 8),
    "4ch": (4, 8),
    "128ch": (128, 16),
}
DEFAULT_FAMILY = "16ch"


def clamp_dimension(value, fallback: int = 1024) -> int:
    try:
        n = int(round(float(value)))
    except (TypeError, ValueError, OverflowError):
        return fallback
    return max(DIM_MIN, min(DIM_MAX, n))


def latent_shape(width: int, height: int, family: str, batch_size: int) -> tuple[int, int, int, int]:
    channels, down = LATENT_FAMILIES.get(family, LATENT_FAMILIES[DEFAULT_FAMILY])
    batch = max(1, min(64, int(batch_size) if str(batch_size).lstrip("-").isdigit() else 1))
    return (batch, channels, max(1, height // down), max(1, width // down))


def empty_latent(width: int, height: int, family: str, batch_size: int) -> dict:
    if torch is None:
        raise RuntimeError("Canvas Size requires PyTorch and ComfyUI.")
    shape = latent_shape(width, height, family, batch_size)
    down = LATENT_FAMILIES.get(family, LATENT_FAMILIES[DEFAULT_FAMILY])[1]
    kwargs = {}
    if model_management is not None:
        kwargs["device"] = model_management.intermediate_device()
        dtype_fn = getattr(model_management, "intermediate_dtype", None)
        if callable(dtype_fn):
            kwargs["dtype"] = dtype_fn()
    return {"samples": torch.zeros(list(shape), **kwargs), "downscale_ratio_spacial": down}


class FrameCraftCanvasSize:
    CATEGORY = "◈ FrameCraft/Canvas"
    DESCRIPTION = (
        "Visual canvas size and empty latent picker. Choose portrait or landscape, "
        "tap a ratio chip, set a megapixel budget or drag handles, and wire width, "
        "height, and an empty LATENT straight into your sampler."
    )
    SEARCH_ALIASES = ["canvas size", "resolution", "empty latent", "aspect ratio", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "width": ("INT", {"default": 1024, "min": DIM_MIN, "max": DIM_MAX, "step": 8, "tooltip": "Canvas width in pixels."}),
                "height": ("INT", {"default": 1024, "min": DIM_MIN, "max": DIM_MAX, "step": 8, "tooltip": "Canvas height in pixels."}),
            },
            "optional": {
                "latent_family": (list(LATENT_FAMILIES.keys()), {"default": DEFAULT_FAMILY, "tooltip": "16ch for Flux/SD3/Qwen, 4ch for SD1.5/SDXL, 128ch for Flux 2 Klein."}),
                "batch_size": ("INT", {"default": 1, "min": 1, "max": 64, "step": 1, "tooltip": "Number of empty latents in the batch."}),
                "snap_step": ("INT", {"default": 32, "min": 8, "max": 128, "step": 8, "tooltip": "Grid step for snapping sizes."}),
            },
        }

    RETURN_TYPES = ("INT", "INT", "LATENT")
    RETURN_NAMES = ("width", "height", "latent")
    OUTPUT_TOOLTIPS = ("Canvas width in pixels.", "Canvas height in pixels.", "Empty LATENT sized to width x height.")
    FUNCTION = "make_canvas"

    def make_canvas(self, width: int, height: int, latent_family: str = DEFAULT_FAMILY, batch_size: int = 1, snap_step: int = 32):
        w = clamp_dimension(width)
        h = clamp_dimension(height)
        return (w, h, empty_latent(w, h, str(latent_family), int(batch_size)))


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_CanvasSize": FrameCraftCanvasSize}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_CanvasSize": "Canvas Size ◈"}
