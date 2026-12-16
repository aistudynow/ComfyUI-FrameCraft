"""Text, Int, and Float constants ◈ — clean reusable value sources on canvas."""

from __future__ import annotations

INT_JS_SAFE_MAX = 9_007_199_254_740_991


class FrameCraftTextConstant:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Multiline text constant card with live character/line counters and quick copy."
    SEARCH_ALIASES = ["text constant", "text box", "string", "prompt box", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {
                    "default": "",
                    "multiline": True,
                    "tooltip": "Text emitted unchanged.",
                }),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)
    OUTPUT_TOOLTIPS = ("Unchanged text string.",)
    FUNCTION = "emit"

    def emit(self, text: str):
        return (str(text),)


class FrameCraftIntConstant:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Integer constant with scrub input and quick dimension preset chips."
    SEARCH_ALIASES = ["int constant", "integer", "number", "value", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": ("INT", {
                    "default": 512,
                    "min": -INT_JS_SAFE_MAX,
                    "max": INT_JS_SAFE_MAX,
                    "step": 1,
                    "tooltip": "Integer value emitted unchanged.",
                }),
            },
        }

    RETURN_TYPES = ("INT",)
    RETURN_NAMES = ("int",)
    OUTPUT_TOOLTIPS = ("Unchanged integer.",)
    FUNCTION = "emit"

    def emit(self, value: int):
        return (int(value),)


class FrameCraftFloatConstant:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Float constant with scrub input and quick multiplier preset chips."
    SEARCH_ALIASES = ["float constant", "decimal", "number", "cfg", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": ("FLOAT", {
                    "default": 1.0,
                    "min": -1.0e15,
                    "max": 1.0e15,
                    "step": 0.01,
                    "tooltip": "Float value emitted unchanged.",
                }),
            },
        }

    RETURN_TYPES = ("FLOAT",)
    RETURN_NAMES = ("float",)
    OUTPUT_TOOLTIPS = ("Unchanged float value.",)
    FUNCTION = "emit"

    def emit(self, value: float):
        return (float(value),)


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_TextConstant": FrameCraftTextConstant,
    "FRAMECRAFT_IntConstant": FrameCraftIntConstant,
    "FRAMECRAFT_FloatConstant": FrameCraftFloatConstant,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_TextConstant": "Text Constant ◈",
    "FRAMECRAFT_IntConstant": "Int Constant ◈",
    "FRAMECRAFT_FloatConstant": "Float Constant ◈",
}
