"""Prompt Matrix ◈ — deterministic seeded {a|b|c} wildcard expansion."""

from __future__ import annotations

import random
import re

_INNER_CHOICE_RE = re.compile(r"( ?)\{([^{}]*\|[^{}]*)\}")


def resolve_prompt_matrix(text: str, seed: int) -> tuple[str, list[str]]:
    """Expand innermost {a|b|c} sets deterministically from ``seed``."""
    rng = random.Random(int(seed))
    picks: list[str] = []
    work = str(text or "")

    def _choose(match: re.Match) -> str:
        opts = [opt.strip() for opt in match.group(2).split("|")]
        pick = rng.choice(opts)
        picks.append(pick)
        return match.group(1) + pick if pick else ""

    while True:
        work, hits = _INNER_CHOICE_RE.subn(_choose, work)
        if not hits:
            return work, picks


class FrameCraftPromptMatrix:
    CATEGORY = "◈ FrameCraft/Prompt"
    DESCRIPTION = (
        "Expands {choice A|choice B|choice C} blocks (including nested sets) deterministically from a seed, "
        "leaving JSON braces intact."
    )
    SEARCH_ALIASES = ["prompt matrix", "prompt variations", "wildcard", "dynamic prompt", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {
                    "default": "",
                    "multiline": True,
                    "dynamicPrompts": False,
                    "tooltip": "Prompt template using {option1|option2} groups.",
                }),
                "seed": ("INT", {
                    "default": 0,
                    "min": 0,
                    "max": 0xFFFFFFFFFFFFFFFF,
                    "forceInput": True,
                    "tooltip": "Seed determining picked combinations.",
                }),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("prompt",)
    OUTPUT_TOOLTIPS = ("Expanded prompt text.",)
    FUNCTION = "pick"

    def pick(self, text: str, seed: int):
        out, _ = resolve_prompt_matrix(text, seed)
        return (out,)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PromptMatrix": FrameCraftPromptMatrix}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PromptMatrix": "Prompt Matrix ◈"}
