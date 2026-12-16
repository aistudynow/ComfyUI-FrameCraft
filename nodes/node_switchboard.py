"""Flow Switchboard ◈ — bypass, mute, or switch workflow sections from one card."""

from __future__ import annotations


class FrameCraftSwitchboard:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Control switches for nodes and groups in your workflow from one clean card. "
        "Supports bypass, mute, exclusive choice pills, and group toggles."
    )
    SEARCH_ALIASES = ["switchboard", "workflow switches", "bypass", "mute", "toggle group", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"

    def noop(self):
        return ()


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_Switchboard": FrameCraftSwitchboard}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_Switchboard": "Flow Switchboard ◈"}
