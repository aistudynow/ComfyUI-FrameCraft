"""Show Text ◈ & Free Memory ◈."""

from __future__ import annotations


class _AnyType(str):
    def __ne__(self, _other):
        return False


WILDCARD = _AnyType("*")


class FrameCraftShowText:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Displays any incoming text or number right on the node face and passes the text downstream."
    SEARCH_ALIASES = ["show text", "display text", "debug text", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": (WILDCARD, {"forceInput": True, "tooltip": "Text, number, or object to display."}),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    OUTPUT_TOOLTIPS = ("String representation of input.",)
    FUNCTION = "show"

    def show(self, value):
        text = value if isinstance(value, str) else str(value)
        return {"ui": {"fc_text": [text]}, "result": (text,)}


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ShowText": FrameCraftShowText}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ShowText": "Show Text ◈"}
