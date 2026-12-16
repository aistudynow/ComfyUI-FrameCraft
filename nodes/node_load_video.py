"""Load Video ◈ — range-trimmed video decoder with frame skipping & audio output."""

from __future__ import annotations

import asyncio
from ._execution_helpers import ignore_extra_inputs
from ._media_helpers import list_input_videos, resolve_input_path, stable_file_fingerprint
from ._video_helpers import decode_video_range


class FrameCraftLoadVideo:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Loads a video trimmed between start and end times directly during decode "
        "(avoiding full-file memory spikes), with frame stepping (every_nth), max frame cap, "
        "optional resize, and synchronized audio output."
    )
    SEARCH_ALIASES = ["load video", "trim video", "video frames", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "video": (list_input_videos(), {"video_upload": True, "tooltip": "Pick or upload a video in ComfyUI's input folder."}),
                "start_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01, "tooltip": "Start time in seconds."}),
                "end_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01, "tooltip": "End time in seconds (0 plays to end)."}),
                "custom_width": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 2, "tooltip": "Target width (0 keeps source)."}),
                "custom_height": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 2, "tooltip": "Target height (0 keeps source)."}),
            },
            "optional": {
                "every_nth": ("INT", {"default": 1, "min": 1, "max": 512, "step": 1, "tooltip": "Keep 1 in every N frames (fps adjusts automatically)."}),
                "max_frames": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1, "tooltip": "Stop after N frames (0 = unlimited)."}),
                "single_frame": ("BOOLEAN", {"default": False, "tooltip": "Decode only the single frame at start_seconds."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "AUDIO", "INT", "FLOAT", "INT", "INT", "FLOAT")
    RETURN_NAMES = ("frames", "audio", "frame_count", "fps", "width", "height", "duration")
    OUTPUT_TOOLTIPS = ("Decoded BHWC frames.", "Trimmed audio track.", "Kept frame count.", "Effective output fps.", "Width in pixels.", "Height in pixels.", "Output duration in seconds.")
    FUNCTION = "load"

    async def load(self, video: str, start_seconds=0.0, end_seconds=0.0, custom_width=0, custom_height=0, every_nth=1, max_frames=0, single_frame=False):
        path = resolve_input_path(video)
        return await asyncio.to_thread(
            decode_video_range,
            path,
            float(start_seconds),
            float(end_seconds),
            int(custom_width),
            int(custom_height),
            int(every_nth),
            int(max_frames),
            bool(single_frame),
        )

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, video):
        try:
            resolve_input_path(video)
        except Exception as exc:
            return f"Load Video: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, video, **values):
        try:
            path = resolve_input_path(video)
        except Exception:
            path = None
        return stable_file_fingerprint(path, {"video": video, **values})


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LoadVideo": FrameCraftLoadVideo}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LoadVideo": "Load Video ◈"}
