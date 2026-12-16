"""Prompt Lines ◈ — iterate downstream once per line or blank-line block."""

from __future__ import annotations

import re

SPLIT_EACH_LINE = "each line"
SPLIT_BLANK_LINE = "blank line"
SPLIT_MODES = (SPLIT_EACH_LINE, SPLIT_BLANK_LINE)
MAX_ITEMS = 1000

_MARKER_RE = re.compile(
    r"""^\s*(?:
        [\[【(]\s*(?:(?:prompt|shot|scene|line|step|item)[\s_#-]*)?\d+\s*[\]】)]\s*[:.\-–—]?
      | (?:prompt|shot|scene|line|step|item)[\s_#-]*\d+\s*[:.)\-–—]
      | \#?\d+\s*[.):](?!\d)
      | [-*•·–—](?=\s|$)
    )\s*""",
    re.IGNORECASE | re.VERBOSE,
)
_BLANK_SPLIT_RE = re.compile(r"\n[ \t]*(?:\n[ \t]*)+")


def strip_list_marker(item: str) -> str:
    """Remove leading numbering or list bullet prefix while preserving ratios/times."""
    return _MARKER_RE.sub("", item, count=1).strip()


def split_prompt_lines(
    text: str,
    split: str = SPLIT_EACH_LINE,
    remove_numbering: bool = True,
    limit: int = 0,
) -> list[str]:
    """Split text into non-empty prompt items."""
    norm = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    parts = _BLANK_SPLIT_RE.split(norm) if split == SPLIT_BLANK_LINE else norm.split("\n")
    items: list[str] = []
    for part in parts:
        clean = part.strip()
        if remove_numbering:
            clean = strip_list_marker(clean)
        if clean:
            items.append(clean)
    cap = int(limit or 0)
    return items[:cap] if cap > 0 else items


class FrameCraftPromptLines:
    CATEGORY = "◈ FrameCraft/Prompt"
    DESCRIPTION = (
        "Splits multi-line or paragraph prompts into a list so downstream nodes run once per entry, "
        "optionally stripping list numbers/bullets and capping the run count."
    )
    SEARCH_ALIASES = ["prompt lines", "text lines", "prompt list", "batch prompts", "each line", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {
                    "default": "",
                    "multiline": True,
                    "tooltip": "Lines or blank-line-separated prompt blocks.",
                }),
                "split": (list(SPLIT_MODES), {
                    "default": SPLIT_EACH_LINE,
                    "tooltip": "each line splits every line; blank line keeps multi-line blocks grouped.",
                }),
                "remove_numbering": ("BOOLEAN", {
                    "default": True,
                    "tooltip": "Strip prefixes like '1.', '-', or 'Shot 2:'.",
                }),
                "limit": ("INT", {
                    "default": 0,
                    "min": 0,
                    "max": MAX_ITEMS,
                    "step": 1,
                    "tooltip": "Maximum items to emit (0 emits all).",
                }),
            },
        }

    RETURN_TYPES = ("STRING", "INT", "INT")
    RETURN_NAMES = ("line", "number", "count")
    OUTPUT_IS_LIST = (True, True, False)
    OUTPUT_TOOLTIPS = (
        "Prompt line/block list item.",
        "1-based item index.",
        "Total emitted item count.",
    )
    FUNCTION = "split"

    def split(self, text: str, split: str = SPLIT_EACH_LINE, remove_numbering: bool = True, limit: int = 0):
        items = split_prompt_lines(text, split, remove_numbering, limit)
        if not items:
            raise ValueError("Prompt Lines has no non-empty lines to output.")
        return (items, list(range(1, len(items) + 1)), len(items))


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PromptLines": FrameCraftPromptLines}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PromptLines": "Prompt Lines ◈"}
