"""Close Tabs ◈ — force-close open ComfyUI workflow tabs from a button or on execution."""

from __future__ import annotations

from .node_show_text import WILDCARD

CLOSE_SCOPES = ("all_tabs", "keep_active")
CLOSE_TRIGGERS = ("button_only", "button_and_execute")


def normalize_close_args(
    scope: str = "all_tabs",
    trigger: str = "button_only",
    force_discard: bool = True,
) -> tuple[str, str, bool]:
    """Validate and normalize Close Tabs arguments."""
    clean_scope = scope if scope in CLOSE_SCOPES else "all_tabs"
    clean_trigger = trigger if trigger in CLOSE_TRIGGERS else "button_only"
    return clean_scope, clean_trigger, bool(force_discard)


def build_close_tabs_payload(
    scope: str = "all_tabs",
    trigger: str = "button_only",
    force_discard: bool = True,
) -> dict[str, object]:
    """Build the frontend UI action payload emitted after node execution."""
    clean_scope, clean_trigger, clean_force = normalize_close_args(scope, trigger, force_discard)
    return {
        "scope": clean_scope,
        "trigger": clean_trigger,
        "force_discard": clean_force,
        "execute": clean_trigger == "button_and_execute",
    }


class FrameCraftCloseTabs:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Force-closes open ComfyUI workflow tabs (all tabs or all except the active tab), "
        "bypassing unsaved prompts — triggered from the node button or when the workflow executes."
    )
    SEARCH_ALIASES = ["close tab", "close tabs", "close all tabs", "force close", "clear tabs", "tab closer", "workflow tabs", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "scope": (list(CLOSE_SCOPES), {
                    "default": "all_tabs",
                    "tooltip": "all_tabs closes every workflow tab (opening a clean blank canvas); keep_active closes every other tab and keeps the current workflow.",
                }),
                "trigger": (list(CLOSE_TRIGGERS), {
                    "default": "button_only",
                    "tooltip": "button_only triggers only when clicking Force Close on the node; button_and_execute also force-closes tabs after this node runs.",
                }),
                "force_discard": ("BOOLEAN", {
                    "default": True,
                    "tooltip": "Bypass unsaved-change confirmation dialogs and discard unsaved drafts immediately.",
                }),
            },
            "optional": {
                "passthrough": (WILDCARD, {
                    "tooltip": "Optional wire so Close Tabs can run at the end of a workflow chain.",
                }),
            },
        }

    RETURN_TYPES = (WILDCARD,)
    RETURN_NAMES = ("passthrough",)
    OUTPUT_TOOLTIPS = ("Unchanged passthrough input value (or None if unconnected).",)
    FUNCTION = "run"

    @classmethod
    def IS_CHANGED(cls, scope="all_tabs", trigger="button_only", force_discard=True, **_kwargs):
        if trigger == "button_and_execute":
            return float("nan")
        return f"{scope}:{trigger}:{bool(force_discard)}"

    def run(
        self,
        scope: str = "all_tabs",
        trigger: str = "button_only",
        force_discard: bool = True,
        passthrough=None,
    ):
        payload = build_close_tabs_payload(scope, trigger, force_discard)
        return {"ui": {"fc_close_tabs": [payload]}, "result": (passthrough,)}


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_CloseTabs": FrameCraftCloseTabs}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_CloseTabs": "Close Tabs ◈"}
