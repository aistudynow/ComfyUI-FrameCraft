"""Pick Frame ◈ — extract one frame from a batch by 1-based or negative index."""

from __future__ import annotations

from ._batch_helpers import select_one_based_frame
from ._preview_helpers import preview_payload, temp_prefix


class FrameCraftPickFrame:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Picks one frame from an IMAGE batch using 1-based indexing (1 = first, -1 = last, 0 invalid), "
        "with optional preview output."
    )
    SEARCH_ALIASES = ["pick frame", "select frame", "last frame", "extract frame", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "frames": ("IMAGE", {"tooltip": "BHWC frame batch."}),
                "frame_number": ("INT", {
                    "default": 1,
                    "min": -2_147_483_647,
                    "max": 2_147_483_647,
                    "step": 1,
                    "tooltip": "1 = first frame, -1 = last frame (0 is invalid).",
                }),
            },
            "optional": {
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show selected frame on the node face."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_TOOLTIPS = ("Selected single-frame BHWC image batch.",)
    FUNCTION = "pick_frame"

    def __init__(self):
        self._prefix = temp_prefix("pick_frame")

    def pick_frame(self, frames, frame_number: int, preview: bool = True):
        picked = select_one_based_frame(frames, frame_number)
        if not preview:
            return (picked,)
        return preview_payload(picked, self._prefix, "Pick Frame", (picked,))


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PickFrame": FrameCraftPickFrame}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PickFrame": "Pick Frame ◈"}
