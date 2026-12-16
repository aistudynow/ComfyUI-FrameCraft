"""Seed ◈ — shared seed controller with random, fixed, and step modes."""

from __future__ import annotations

SEED_MODES = ("random", "fixed", "increment", "decrement")


class FrameCraftSeed:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Shared seed controller for samplers with random, fixed, increment, and decrement modes plus seed history."
    SEARCH_ALIASES = ["seed", "random seed", "shared seed", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF, "step": 1, "tooltip": "Current seed value."}),
                "mode": (list(SEED_MODES), {"default": "random", "tooltip": "How the frontend updates seed after each queue."}),
            },
        }

    RETURN_TYPES = ("INT",)
    RETURN_NAMES = ("seed",)
    OUTPUT_TOOLTIPS = ("Seed integer.",)
    FUNCTION = "get_seed"

    def get_seed(self, seed: int, mode: str = "random"):
        val = int(seed)
        return {"ui": {"seed": [val]}, "result": (val,)}


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_Seed": FrameCraftSeed}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_Seed": "Seed ◈"}
