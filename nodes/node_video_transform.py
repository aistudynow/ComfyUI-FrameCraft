"""Video Frame Transform ◈ & Video Clip Transform ◈ — interactive video crop/rotate/pad."""

from __future__ import annotations

import asyncio
from io import BytesIO
from pathlib import Path

from ._execution_helpers import ignore_extra_inputs
from ._inpaint_helpers import build_transform_stitcher
from ._media_helpers import (
    list_input_videos,
    resolve_input_path,
    stable_file_fingerprint,
)
from ._resize_helpers import INTERPOLATION_MODES
from ._route_errors import safe_route_error
from ._transform_engine import TransformSpec, original_image_batch, resize_transform_output, transform_pil_frames
from ._video_helpers import decode_video_range

FRAME_SNAP_RULES = ("free", "8n+1", "4n+1")


def snap_frame_count(count: int, rule: str) -> int:
    """Snap kept frame count down to video-model step rules such as 8n+1 or 4n+1."""
    n = max(0, int(count))
    txt = str(rule or "free").strip().lower()
    if not txt.endswith("n+1"):
        return n
    try:
        step = int(txt[:-3])
    except ValueError:
        return n
    if step <= 0 or n <= 1:
        return n
    return ((n - 1) // step) * step + 1


def _resolve_video_source(source_mode: str, video: str, local_path: str) -> Path:
    target = local_path if source_mode == "local path" and str(local_path or "").strip() else video
    return resolve_input_path(target)


def _decode_single_frame_pil(path: Path, seek_mode: str, frame_index: int, frame_time: float):
    import av

    with av.open(str(path)) as container:
        vs = container.streams.video[0]
        fps = float(vs.average_rate or 24.0)
        start = float(frame_index) / max(1e-3, fps) if seek_mode == "frame index" else max(0.0, float(frame_time))
        if start > 0 and vs.time_base:
            container.seek(int(start / float(vs.time_base)), stream=vs, backward=True)
        chosen = None
        for fr in container.decode(vs):
            chosen = fr.to_image()
            t = float(fr.time or 0.0)
            if t >= start - (0.5 / max(1e-3, fps)):
                break
        if chosen is None:
            raise ValueError("Video Frame Transform could not decode a frame from the file.")
        return chosen


def _register_video_stage_route() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    inst = getattr(PromptServer, "instance", None)
    if inst is None or getattr(inst, "_framecraft_video_stage_routes", False):
        return
    inst._framecraft_video_stage_routes = True

    @inst.routes.get("/framecraft/video/frame")
    async def video_frame_preview(request):
        q = request.rel_url.query
        try:
            path = _resolve_video_source(
                str(q.get("source_mode", "input folder")),
                str(q.get("video", "")),
                str(q.get("local_path", "")),
            )
            seek = str(q.get("seek_mode", "frame index"))
            fidx = int(float(q.get("frame_index", "0") or 0))
            ftime = float(q.get("frame_time", "0") or 0.0)
            pil = await asyncio.to_thread(_decode_single_frame_pil, path, seek, fidx, ftime)
            width, height = pil.size
            pil.thumbnail((1280, 1280))
            buf = BytesIO()
            pil.convert("RGB").save(buf, format="JPEG", quality=86)
            return web.Response(body=buf.getvalue(), content_type="image/jpeg",
                                headers={"X-Frame-Width": str(width), "X-Frame-Height": str(height)})
        except Exception as exc:
            return web.json_response({"error": safe_route_error(exc, "Cannot read video frame.")}, status=400)


def _shared_transform_inputs(default_fill: str = "#000000", default_feather: int = 0) -> dict:
    return {
        "rotation_degrees": ("FLOAT", {"default": 0.0, "min": -180.0, "max": 180.0, "step": 0.1, "tooltip": "Rotation angle."}),
        "crop_x": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop left offset."}),
        "crop_y": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop top offset."}),
        "crop_width": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop width (0 = full)."}),
        "crop_height": ("INT", {"default": 0, "min": 0, "max": 16384, "step": 1, "tooltip": "Crop height (0 = full)."}),
        "pad_left": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Left padding."}),
        "pad_top": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Top padding."}),
        "pad_right": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Right padding."}),
        "pad_bottom": ("INT", {"default": 0, "min": 0, "max": 8192, "step": 1, "tooltip": "Bottom padding."}),
        "feather": ("INT", {"default": default_feather, "min": 0, "max": 256, "step": 1, "tooltip": "Mask edge feather."}),
        "canvas_multiple": ("INT", {"default": 8, "min": 1, "max": 256, "step": 1, "tooltip": "Canvas dimension multiple."}),
        "fill_color": ("STRING", {"default": default_fill, "tooltip": "Padding fill color."}),
    }


def _shared_resize_inputs() -> dict:
    return {
        "resize_to_megapixels": ("BOOLEAN", {"default": False, "tooltip": "Resize final canvas to megapixel budget."}),
        "megapixels": ("FLOAT", {"default": 1.0, "min": 0.1, "max": 16.0, "step": 0.05, "tooltip": "Target megapixels."}),
        "resize_method": (list(INTERPOLATION_MODES), {"default": "lanczos", "tooltip": "Resize kernel."}),
        "resolution_steps": ("INT", {"default": 8, "min": 1, "max": 128, "step": 1, "tooltip": "Snap dimensions after resize."}),
    }


class FrameCraftVideoTransformFrame:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Extracts a single frame from a video by index or timestamp and applies FrameCraft's interactive "
        "rotate, crop, pad, resize, and stitcher outputs."
    )
    SEARCH_ALIASES = ["video frame transform", "video crop rotate pad", "extract frame", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        req = {
            "video": (list_input_videos(), {"video_upload": True, "tooltip": "Video in ComfyUI/input."}),
            "source_mode": (["input folder", "local path"], {"default": "input folder", "tooltip": "Read from input or local_path token [output]/[temp]."}),
            "local_path": ("STRING", {"default": "", "tooltip": "Relative ComfyUI output/temp token like clip.mp4 [output]."}),
            "seek_mode": (["frame index", "time seconds"], {"default": "frame index", "tooltip": "Select target by index or seconds."}),
            "frame_index": ("INT", {"default": 0, "min": 0, "max": 100_000_000, "step": 1, "tooltip": "Zero-based frame index."}),
            "frame_time": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.001, "tooltip": "Seek timestamp in seconds."}),
        }
        req.update(_shared_transform_inputs())
        return {"required": req, "optional": _shared_resize_inputs()}

    RETURN_TYPES = ("IMAGE", "MASK", "FRAMECRAFT_STITCHER", "IMAGE", "INT", "INT")
    RETURN_NAMES = ("image", "mask", "stitcher", "original", "width", "height")
    OUTPUT_TOOLTIPS = ("Transformed frame.", "Outpaint mask.", "Full-canvas stitcher.", "Untouched original frame.", "Width.", "Height.")
    FUNCTION = "load_transform"

    def load_transform(self, video, source_mode, local_path, seek_mode, frame_index, frame_time, resize_to_megapixels=False, megapixels=1.0, resize_method="lanczos", resolution_steps=8, **vals):
        path = _resolve_video_source(source_mode, video, local_path)
        pil = _decode_single_frame_pil(path, seek_mode, int(frame_index), float(frame_time))
        spec = TransformSpec(**{k: vals[k] for k in TransformSpec.__dataclass_fields__ if k in vals})
        out, msk, geom, prompt_img = transform_pil_frames([pil], spec)
        if resize_to_megapixels:
            out, msk, _ = resize_transform_output(out, msk, prompt_img, float(megapixels), str(resize_method), int(resolution_steps))
        stitcher = build_transform_stitcher(out, msk, geom, 32, 0, source="Video Frame Transform")
        return (out, msk, stitcher, original_image_batch([pil]), int(out.shape[2]), int(out.shape[1]))

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, video, source_mode, local_path):
        try:
            _resolve_video_source(source_mode, video, local_path)
        except Exception as exc:
            return f"Video Frame Transform: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, video, source_mode, local_path, **vals):
        try:
            p = _resolve_video_source(source_mode, video, local_path)
        except Exception:
            p = None
        return stable_file_fingerprint(p, {"video": video, "source_mode": source_mode, "local_path": local_path, **vals})


class FrameCraftVideoTransformClip:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Loads and trims a video clip window (with audio and optional 8n+1 / 4n+1 frame snapping) and applies "
        "rotate, crop, pad, resize, and stitcher output consistently across every frame."
    )
    SEARCH_ALIASES = ["video clip transform", "video outpaint", "crop video", "pad video", "trim video", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        req = {
            "video": (list_input_videos(), {"video_upload": True, "tooltip": "Video in ComfyUI/input."}),
            "source_mode": (["input folder", "local path"], {"default": "input folder", "tooltip": "Input folder or [output]/[temp] path."}),
            "local_path": ("STRING", {"default": "", "tooltip": "ComfyUI relative [output]/[temp] filename."}),
            "start_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01, "tooltip": "Clip start seconds."}),
            "end_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.01, "tooltip": "Clip end seconds (0 = end)."}),
        }
        req.update(_shared_transform_inputs(default_fill="#000000", default_feather=0))
        req.update(_shared_resize_inputs())
        opt = {
            "every_nth": ("INT", {"default": 1, "min": 1, "max": 512, "step": 1, "tooltip": "Keep 1 of every N frames."}),
            "max_frames": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1, "tooltip": "Cap kept frame count (0 = unlimited)."}),
            "frame_snap": (list(FRAME_SNAP_RULES), {"default": "free", "tooltip": "Snap trailing frame count to 8n+1 or 4n+1."}),
            "stitch_blend": ("INT", {"default": 32, "min": 0, "max": 512, "step": 1, "tooltip": "Stitch blend pixels."}),
            "stitch_grow": ("INT", {"default": 0, "min": -256, "max": 256, "step": 1, "tooltip": "Stitch boundary adjustment."}),
        }
        return {"required": req, "optional": opt}

    RETURN_TYPES = ("IMAGE", "MASK", "AUDIO", "INT", "FLOAT", "INT", "INT", "FLOAT", "FRAMECRAFT_STITCHER", "IMAGE")
    RETURN_NAMES = ("frames", "mask", "audio", "frame_count", "fps", "width", "height", "duration", "stitcher", "original")
    OUTPUT_TOOLTIPS = ("Transformed frames.", "Per-frame outpaint mask.", "Synchronized audio.", "Frame count.", "Output FPS.", "Width.", "Height.", "Duration seconds.", "Full-canvas stitcher.", "Untrimmed original frames.")
    FUNCTION = "load_transform"

    async def load_transform(
        self,
        video,
        source_mode,
        local_path,
        start_seconds,
        end_seconds,
        resize_to_megapixels=False,
        megapixels=1.0,
        resize_method="lanczos",
        resolution_steps=8,
        every_nth=1,
        max_frames=0,
        frame_snap="free",
        stitch_blend=32,
        stitch_grow=0,
        **vals,
    ):
        from PIL import Image
        import numpy as np

        path = _resolve_video_source(source_mode, video, local_path)
        frames_t, audio, _, fps, _, _, _ = await asyncio.to_thread(
            decode_video_range, path, float(start_seconds), float(end_seconds), 0, 0,
            int(every_nth), int(max_frames), False,
            keep_count=lambda n: snap_frame_count(n, str(frame_snap)),
        )

        arr = np.round(np.clip(frames_t[..., :3].numpy(), 0.0, 1.0) * 255.0).astype(np.uint8)
        pils = [Image.fromarray(arr[i], mode="RGB") for i in range(arr.shape[0])]
        spec = TransformSpec(**{k: vals[k] for k in TransformSpec.__dataclass_fields__ if k in vals})
        out, msk, geom, prompt_img = transform_pil_frames(pils, spec)
        if resize_to_megapixels:
            out, msk, _ = resize_transform_output(out, msk, prompt_img, float(megapixels), str(resize_method), int(resolution_steps))
        stitcher = build_transform_stitcher(out, msk, geom, int(stitch_blend), int(stitch_grow), source="Video Clip Transform")
        duration = float(out.shape[0]) / max(1e-3, float(fps))
        return (out, msk, audio, int(out.shape[0]), float(fps), int(out.shape[2]), int(out.shape[1]), duration, stitcher, frames_t)

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, video, source_mode, local_path):
        try:
            _resolve_video_source(source_mode, video, local_path)
        except Exception as exc:
            return f"Video Clip Transform: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, video, source_mode, local_path, **vals):
        try:
            p = _resolve_video_source(source_mode, video, local_path)
        except Exception:
            p = None
        return stable_file_fingerprint(p, {"video": video, "source_mode": source_mode, "local_path": local_path, **vals})


_register_video_stage_route()

NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_VideoTransformFrame": FrameCraftVideoTransformFrame,
    "FRAMECRAFT_VideoTransformClip": FrameCraftVideoTransformClip,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_VideoTransformFrame": "Video Frame Transform ◈",
    "FRAMECRAFT_VideoTransformClip": "Video Clip Transform ◈",
}
