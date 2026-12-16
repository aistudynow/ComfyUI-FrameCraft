"""Model Frames ◈ — duration slider with built-in frame-count formulas for MiniMax H3, Wan, LTX, Hunyuan & custom models."""

from __future__ import annotations

import math
from typing import NamedTuple


class VideoModelSpec(NamedTuple):
    fps: float
    step: int
    offset: int
    min_frames: int
    max_seconds: float
    formula_label: str


VIDEO_MODEL_SPECS: dict[str, VideoModelSpec] = {
    "MiniMax H3 / Hailuo (24 fps · 17n+5)": VideoModelSpec(24.0, 17, 5, 5, 15.0, "17n + 5"),
    "MiniMax Hailuo 02 (25 fps)": VideoModelSpec(25.0, 1, 0, 25, 10.0, "exact 25 fps"),
    "Wan 2.1 / 2.2 (16 fps · 4n+1)": VideoModelSpec(16.0, 4, 1, 5, 15.0, "4n + 1"),
    "LTX-Video / LTX-2 (24 fps · 8n+1)": VideoModelSpec(24.0, 8, 1, 9, 15.0, "8n + 1"),
    "HunyuanVideo (24 fps · 4n+1)": VideoModelSpec(24.0, 4, 1, 5, 15.0, "4n + 1"),
    "CogVideoX (8 fps · 4n+1)": VideoModelSpec(8.0, 4, 1, 9, 15.0, "4n + 1"),
    "Custom Formula": VideoModelSpec(24.0, 1, 0, 1, 30.0, "step*n + offset"),
}

VIDEO_MODEL_NAMES = tuple(VIDEO_MODEL_SPECS.keys())
SNAP_MODES = ("nearest", "ceil", "floor")


def compute_model_frames(
    model: str,
    seconds: float,
    snap_mode: str = "nearest",
    custom_fps: float = 24.0,
    custom_step: int = 1,
    custom_offset: int = 0,
    custom_max_seconds: float = 30.0,
) -> tuple[int, float, float, float, int]:
    """Compute (frames, seconds, actual_seconds, fps, fps_int) from a model's frame formula."""
    spec = VIDEO_MODEL_SPECS.get(model)
    if spec is None or model == "Custom Formula":
        fps = max(1.0, float(custom_fps))
        step = max(1, int(custom_step))
        offset = int(custom_offset)
        max_sec = max(0.5, float(custom_max_seconds))
        min_frames = max(1, offset if offset > 0 else 1)
    else:
        fps = spec.fps
        step = spec.step
        offset = spec.offset
        max_sec = spec.max_seconds
        min_frames = spec.min_frames

    req_sec = max(0.1, min(max_sec, float(seconds)))
    raw = req_sec * fps
    k_raw = (raw - offset) / step
    mode = snap_mode if snap_mode in SNAP_MODES else "nearest"
    if mode == "ceil":
        k = int(math.ceil(k_raw - 1e-9))
    elif mode == "floor":
        k = int(math.floor(k_raw + 1e-9))
    else:
        k = int(math.floor(k_raw + 0.5))

    frames = max(min_frames, k * step + offset)
    actual_seconds = round(frames / fps, 4)
    fps_int = max(1, int(round(fps)))
    return (int(frames), round(req_sec, 4), float(actual_seconds), float(fps), int(fps_int))


class FrameCraftVideoFrames:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Interactive duration slider that automatically calculates model-valid frame counts and FPS "
        "for MiniMax H3 (24 fps, 17n+5 up to 15s = 124/243/362 frames), Hailuo 02, Wan 2.1/2.2 (4n+1), "
        "LTX-Video (8n+1), HunyuanVideo, CogVideoX, or a custom step*n+offset formula."
    )
    SEARCH_ALIASES = [
        "model frames",
        "video duration",
        "seconds slider",
        "minimax h3",
        "hailuo",
        "frame formula",
        "wan frames",
        "ltx frames",
        "framecraft",
    ]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": (list(VIDEO_MODEL_NAMES), {
                    "default": VIDEO_MODEL_NAMES[0],
                    "tooltip": "Target video model formula and native frame rate.",
                }),
                "seconds": ("FLOAT", {
                    "default": 5.0,
                    "min": 0.5,
                    "max": 60.0,
                    "step": 0.1,
                    "tooltip": "Desired clip duration in seconds (automatically capped to model max, e.g. 15s for MiniMax H3).",
                }),
                "snap_mode": (list(SNAP_MODES), {
                    "default": "nearest",
                    "tooltip": "How seconds snap onto the model's valid frame grid.",
                }),
            },
            "optional": {
                "custom_fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 240.0, "step": 1.0, "tooltip": "Custom FPS when Custom Formula is active."}),
                "custom_step": ("INT", {"default": 17, "min": 1, "max": 120, "step": 1, "tooltip": "Grid step in step*n + offset."}),
                "custom_offset": ("INT", {"default": 5, "min": 0, "max": 120, "step": 1, "tooltip": "Grid offset in step*n + offset."}),
                "custom_max_seconds": ("FLOAT", {"default": 15.0, "min": 0.5, "max": 60.0, "step": 0.5, "tooltip": "Maximum duration slider limit for Custom Formula."}),
            },
        }

    RETURN_TYPES = ("INT", "FLOAT", "FLOAT", "FLOAT", "INT")
    RETURN_NAMES = ("frames", "seconds", "actual_seconds", "fps", "fps_int")
    OUTPUT_TOOLTIPS = (
        "Model-valid frame count.",
        "Requested slider duration in seconds.",
        "Exact duration of the snapped frame count (frames / fps).",
        "Model playback frame rate as FLOAT.",
        "Model playback frame rate as INT.",
    )
    FUNCTION = "calculate"

    def calculate(
        self,
        model: str = VIDEO_MODEL_NAMES[0],
        seconds: float = 5.0,
        snap_mode: str = "nearest",
        custom_fps: float = 24.0,
        custom_step: int = 17,
        custom_offset: int = 5,
        custom_max_seconds: float = 15.0,
    ):
        return compute_model_frames(
            model=model,
            seconds=seconds,
            snap_mode=snap_mode,
            custom_fps=custom_fps,
            custom_step=custom_step,
            custom_offset=custom_offset,
            custom_max_seconds=custom_max_seconds,
        )


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_VideoFrames": FrameCraftVideoFrames}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_VideoFrames": "Model Frames \u25C8"}
