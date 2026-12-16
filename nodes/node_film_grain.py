"""Film Grain ◈ — organic midtone-weighted grain for photos and video."""

from __future__ import annotations

from ._finish_helpers import apply_film_grain
from ._preview_helpers import preview_payload, temp_prefix


class FrameCraftFilmGrain:
    CATEGORY = "◈ FrameCraft/Finish"
    DESCRIPTION = (
        "Adds organic midtone-weighted film grain to images or video clips, with real-time "
        "WebGL2 shader preview right on the node before queuing."
    )
    SEARCH_ALIASES = ["film grain", "noise", "texture", "cinema grain", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Image or video frames."}),
                "amount": ("FLOAT", {"default": 0.25, "min": 0.0, "max": 2.0, "step": 0.01, "tooltip": "Grain intensity."}),
                "size": ("FLOAT", {"default": 1.5, "min": 0.5, "max": 16.0, "step": 0.1, "tooltip": "Grain particle size in pixels."}),
                "roughness": ("FLOAT", {"default": 0.35, "min": 0.0, "max": 1.0, "step": 0.05, "tooltip": "Fine vs coarse texture mix."}),
                "color": ("FLOAT", {"default": 0.2, "min": 0.0, "max": 1.0, "step": 0.05, "tooltip": "0 = monochrome grain, 1 = color film grain."}),
                "moving": ("BOOLEAN", {"default": True, "tooltip": "Animate grain across video frames."}),
                "seed": ("INT", {"default": 1, "min": 0, "max": 2147483647, "step": 1, "tooltip": "Deterministic grain seed."}),
            },
            "optional": {
                "mask": ("MASK", {"tooltip": "Optional mask limiting where grain appears."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show result preview on the node."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_TOOLTIPS = ("Image with film grain applied.",)
    FUNCTION = "grain"

    def __init__(self):
        self._prefix = temp_prefix("film_grain")

    def grain(self, image, amount: float, size: float, roughness: float, color: float, moving: bool, seed: int, mask=None, preview: bool = True):
        out = apply_film_grain(image, float(amount), float(size), float(roughness), float(color), bool(moving), int(seed), mask)
        if not preview:
            return {"ui": {"images": []}, "result": out}
        return preview_payload(out[0], self._prefix, "Film Grain", out)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_FilmGrain": FrameCraftFilmGrain}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_FilmGrain": "Film Grain ◈"}
