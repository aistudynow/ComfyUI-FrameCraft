"""Load Audio ◈ — waveform trim deck with optional voice studio cleanup."""

from __future__ import annotations

import asyncio

from ._audio_helpers import (
    clean_voice_audio,
    decode_audio_window,
    extract_audio_peaks,
    list_input_audio_media,
)
from ._execution_helpers import ignore_extra_inputs
from ._media_helpers import resolve_input_path
from ._route_errors import safe_route_error


def _register_audio_routes() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    inst = getattr(PromptServer, "instance", None)
    if inst is None or getattr(inst, "_framecraft_audio_routes", False):
        return
    inst._framecraft_audio_routes = True

    @inst.routes.get("/framecraft/audio/peaks")
    async def audio_peaks(request):
        file_arg = str(request.rel_url.query.get("audio", "")).strip()
        try:
            bins = int(request.rel_url.query.get("bins", "160"))
        except ValueError:
            bins = 160
        try:
            path = resolve_input_path(file_arg)
            data = await asyncio.to_thread(extract_audio_peaks, path, bins)
            return web.json_response(data)
        except Exception as exc:
            return web.json_response({"error": safe_route_error(exc, "Cannot read audio peaks.")}, status=400)


class FrameCraftLoadAudio:
    CATEGORY = "◈ FrameCraft/Audio"
    DESCRIPTION = (
        "Loads and trims audio files or video soundtracks with an interactive waveform trim deck "
        "and optional voice cleanup (80 Hz rumble cut, hiss gate, end trim, and -18 LUFS loudness)."
    )
    SEARCH_ALIASES = ["load audio", "audio loader", "trim audio", "waveform", "clean voice", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "audio": (list_input_audio_media(), {
                    "audio_upload": True,
                    "tooltip": "Audio or video file from ComfyUI/input.",
                }),
                "start_seconds": ("FLOAT", {
                    "default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01,
                    "tooltip": "Trim window start in seconds.",
                }),
                "end_seconds": ("FLOAT", {
                    "default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01,
                    "tooltip": "Trim window end in seconds (0 = end of file).",
                }),
            },
            "optional": {
                "max_seconds": ("FLOAT", {
                    "default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.1,
                    "tooltip": "Maximum duration cap in seconds (0 = unlimited).",
                }),
                "clean_up": ("BOOLEAN", {
                    "default": False,
                    "tooltip": "Apply mono speech cleanup, rumble removal, hiss reduction, and LUFS leveling.",
                }),
            },
        }

    RETURN_TYPES = ("AUDIO", "FLOAT")
    RETURN_NAMES = ("audio", "seconds")
    OUTPUT_TOOLTIPS = ("Trimmed AUDIO payload.", "Output duration in seconds.")
    FUNCTION = "load_audio"

    async def load_audio(self, audio: str, start_seconds: float, end_seconds: float, max_seconds: float = 0.0, clean_up: bool = False):
        path = resolve_input_path(audio)
        sound = await asyncio.to_thread(decode_audio_window, path, start_seconds, end_seconds, max_seconds)
        if clean_up is True:
            sound = await asyncio.to_thread(clean_voice_audio, sound)
        seconds = float(sound["waveform"].shape[-1]) / float(sound["sample_rate"])
        return (sound, seconds)

    @classmethod
    def IS_CHANGED(cls, audio, **_kwargs):
        try:
            st = resolve_input_path(audio).stat()
            return f"{audio}:{st.st_mtime_ns}:{st.st_size}"
        except Exception:
            return float("nan")

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, audio):
        try:
            resolve_input_path(audio)
        except Exception as exc:
            return f"Load Audio: {exc}"
        return True


_register_audio_routes()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LoadAudio": FrameCraftLoadAudio}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LoadAudio": "Load Audio ◈"}
