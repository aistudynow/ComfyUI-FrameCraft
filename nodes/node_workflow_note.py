"""Workflow Note ◈ & Callout ◈ — readable setup guides and canvas callouts."""

from __future__ import annotations


class FrameCraftWorkflowNote:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Interactive workflow setup card supporting Markdown steps, model checklists, and resource links."
    SEARCH_ALIASES = ["workflow note", "readme", "setup card", "documentation", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "note": ("STRING", {"default": "", "multiline": True, "tooltip": "Serialized note payload."}),
            },
        }

    RETURN_TYPES = ()
    FUNCTION = "noop"

    def noop(self, note: str = ""):
        return ()


class FrameCraftCallout:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = "Large, zoom-readable canvas annotation card with highlights and clickable node pointers."
    SEARCH_ALIASES = ["callout", "sticky note", "label", "arrow", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"default": "", "multiline": True, "tooltip": "Callout text."}),
            },
        }

    RETURN_TYPES = ()
    FUNCTION = "noop"

    def noop(self, text: str = ""):
        return ()


class FrameCraftNoteTile(FrameCraftWorkflowNote):
    DESCRIPTION = "Compact Indigo info pill tile that opens a full workflow note drawer."
    SEARCH_ALIASES = ["note tile", "workflow note tile", "help tile", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        inputs = super().INPUT_TYPES()
        inputs["required"]["note"][1]["default"] = '{"title":"Workflow Guide","layout":"tile"}'
        return inputs


class FrameCraftLinkTile(FrameCraftCallout):
    DESCRIPTION = "Compact colored title badge or clickable link tile for organizing large workflows."
    SEARCH_ALIASES = ["link tile", "callout tile", "badge", "header tile", "framecraft"]


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_WorkflowNote": FrameCraftWorkflowNote,
    "FRAMECRAFT_Callout": FrameCraftCallout,
    "FRAMECRAFT_NoteTile": FrameCraftNoteTile,
    "FRAMECRAFT_LinkTile": FrameCraftLinkTile,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_WorkflowNote": "Workflow Note ◈",
    "FRAMECRAFT_Callout": "Callout ◈",
    "FRAMECRAFT_NoteTile": "Note Tile ◈",
    "FRAMECRAFT_LinkTile": "Link Tile ◈",
}
