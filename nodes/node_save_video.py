"""Pro Save Video ◈ — multi-codec video export with ping-pong & workflow embedding."""

from __future__ import annotations

import asyncio
from ._video_helpers import VIDEO_FORMATS, encode_video_to_output


class FrameCraftSaveVideo:
    CATEGORY = "◈ FrameCraft/Output"
    DESCRIPTION = (
        "Saves a frame batch to MP4 (H.264/H.265 CPU or NVENC), WebM (VP9), ProRes MOV, "
        "lossless FFV1 MKV, GIF, or WebP with optional ping-pong loop and embedded workflow."
    )
    SEARCH_ALIASES = ["save video", "mp4", "h264", "h265", "webm", "gif", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "frames": ("IMAGE", {"tooltip": "BHWC frame batch to encode."}),
                "fps": ("FLOAT", {"default": 24.0, "min": 0.1, "max": 240.0, "step": 1.0, "tooltip": "Playback frame rate."}),
                "filename_prefix": ("STRING", {"default": "framecraft_video", "tooltip": "Output filename prefix."}),
                "format": (list(VIDEO_FORMATS), {"default": "mp4 h264", "tooltip": "Container and codec."}),
                "crf": ("INT", {"default": 19, "min": 0, "max": 51, "step": 1, "tooltip": "Quality factor (lower = higher quality)."}),
                "pingpong": ("BOOLEAN", {"default": False, "tooltip": "Play forward then backward smoothly."}),
                "save_metadata": ("BOOLEAN", {"default": True, "tooltip": "Embed ComfyUI workflow metadata."}),
            },
            "optional": {
                "audio": ("AUDIO", {"tooltip": "Optional audio track."}),
            },
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("file_path",)
    OUTPUT_TOOLTIPS = ("Relative path of the saved video.",)
    FUNCTION = "save"

    async def save(self, frames, fps: float, filename_prefix: str, format: str, crf: int, pingpong: bool, save_metadata: bool, audio=None, prompt=None, extra_pnginfo=None):
        rel_path, ui_item = await asyncio.to_thread(
            encode_video_to_output,
            frames,
            float(fps),
            str(filename_prefix),
            str(format),
            int(crf),
            bool(pingpong),
            bool(save_metadata),
            audio,
            prompt,
            extra_pnginfo,
        )
        return {"ui": {"fc_video": [ui_item], "animated": (True,)}, "result": (rel_path,)}


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_SaveVideo": FrameCraftSaveVideo}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_SaveVideo": "Pro Save Video ◈"}
