"""PyAV video range decoding and multi-codec encoding helpers."""

from __future__ import annotations

import json
from pathlib import Path
import threading
import numpy as np

from ._execution_helpers import advance_progress, progress_bar, raise_if_interrupted
from ._image_save_helpers import fill_name_tokens, next_available_path, sanitize_filename
from ._media_helpers import resolve_output_root

VIDEO_FORMATS = (
    "mp4 h264",
    "mp4 h265",
    "mp4 h264 nvenc",
    "mp4 h265 nvenc",
    "webm vp9",
    "mov prores",
    "mkv ffv1",
    "gif",
    "webp",
)
NON_BROWSER_FORMATS = frozenset({"mkv ffv1", "mov prores", "mp4 h265", "mp4 h265 nvenc"})
_ENCODE_LOCK = threading.Lock()


def _decode_video_audio(container, stream, start: float, duration: float, *, rewind=True):
    """Read available samples in [first retained frame, last frame end)."""
    import av
    import torch

    # Decode with a short preroll for codec delay and frames crossing the left boundary.
    if rewind:
        container.seek(max(0, int((start - 1.0) * av.time_base)), backward=True)
    rate = int(stream.rate or 44100)
    first = round(start * rate)
    end = first + round(duration * rate)
    chunks = []
    cursor = None
    for index, frame in enumerate(container.decode(stream)):
        if index % 8 == 0:
            raise_if_interrupted()
        # Coarse container clocks (e.g. milliseconds in Matroska) round adjacent
        # timestamps independently. Keep contiguous audio on its exact sample clock.
        stamp = round(frame.time * rate) if frame.time is not None else None
        tick = max(1, round(float(frame.time_base or 0) * rate))
        if cursor is None:
            cursor = stamp if stamp is not None else 0
        elif stamp is not None and abs(stamp - cursor) > tick:
            cursor = stamp
        if cursor >= end:
            break
        lo, hi = max(0, first - cursor), min(frame.samples, end - cursor)
        if lo < hi:
            data = frame.to_ndarray()
            if not frame.format.is_planar:
                data = data.reshape(-1, len(frame.layout.channels)).T
            chunks.append(data[:, lo:hi])
        cursor += frame.samples
        if cursor >= end:
            break
    if not chunks:
        return None
    samples = np.concatenate(chunks, axis=-1)
    dtype = samples.dtype
    samples = samples.astype(np.float32, copy=False)
    if np.issubdtype(dtype, np.integer):
        scale = 1 << (np.iinfo(dtype).bits - 1)
        if np.issubdtype(dtype, np.unsignedinteger):
            samples -= scale
        samples /= scale
    return {"waveform": torch.from_numpy(samples).unsqueeze(0), "sample_rate": rate}


def decode_video_range(
    path: Path,
    start_seconds: float = 0.0,
    end_seconds: float = 0.0,
    custom_width: int = 0,
    custom_height: int = 0,
    every_nth: int = 1,
    max_frames: int = 0,
    single_frame: bool = False,
    *, keep_count=None,
):
    import av
    import torch

    step = max(1, int(every_nth))
    cap = 1 if single_frame else max(0, int(max_frames))

    frames_np: list[np.ndarray] = []
    fps = 24.0
    width = 0
    height = 0
    audio_out = None

    with av.open(str(path)) as container:
        vstreams = container.streams.video
        if not vstreams:
            raise ValueError("Load Video: file contains no video stream.")
        vstream = vstreams[0]
        vstream.thread_type = "AUTO"
        if vstream.average_rate:
            fps = float(vstream.average_rate)
        src_w, src_h = int(vstream.codec_context.width), int(vstream.codec_context.height)

        tw, th = int(custom_width), int(custom_height)
        if tw <= 0 and th <= 0:
            width, height = src_w, src_h
        elif tw > 0 and th <= 0:
            width = tw
            height = max(2, round(src_h * (tw / src_w) / 2) * 2)
        elif th > 0 and tw <= 0:
            height = th
            width = max(2, round(src_w * (th / src_h) / 2) * 2)
        else:
            width, height = tw, th

        if start_seconds > 0.0 and vstream.time_base:
            target_pts = int(start_seconds / float(vstream.time_base))
            container.seek(target_pts, stream=vstream, any_frame=False, backward=True)

        first_time = float(start_seconds)
        kept_idx = 0
        for frame in container.decode(vstream):
            raise_if_interrupted()
            t_sec = float(frame.time) if frame.time is not None else 0.0
            if t_sec < start_seconds - 1e-3:
                continue
            if end_seconds > 0.0 and t_sec > end_seconds + 1e-3:
                break
            if kept_idx % step == 0:
                if not frames_np:
                    first_time = t_sec
                if width != frame.width or height != frame.height:
                    frame = frame.reformat(width=width, height=height, format="rgb24")
                else:
                    frame = frame.reformat(format="rgb24")
                frames_np.append(frame.to_ndarray())
                if cap > 0 and len(frames_np) >= cap:
                    break
            kept_idx += 1

        if frames_np and keep_count is not None:
            del frames_np[keep_count(len(frames_np)):]
        if frames_np and container.streams.audio:
            try:
                stream = container.streams.audio[0]
                duration = len(frames_np) * step / fps
                # Seeking to zero may skip compressed packets before the first video keyframe.
                if first_time < 1.0 and not stream.codec_context.name.startswith("pcm_"):
                    with av.open(str(path)) as sound:
                        audio_out = _decode_video_audio(
                            sound, sound.streams.audio[0], first_time, duration, rewind=False)
                else:
                    audio_out = _decode_video_audio(container, stream, first_time, duration)
            except av.error.FFmpegError:
                # A corrupt soundtrack should not hide a usable video or swallow cancellation.
                audio_out = None

    if not frames_np:
        raise ValueError("Load Video decoded 0 frames in the requested time range.")

    tensor = torch.from_numpy(np.stack(frames_np).astype(np.float32) / 255.0)
    eff_fps = fps / step
    duration = len(frames_np) / max(1e-3, eff_fps)
    if audio_out is None:
        audio_out = {"waveform": torch.zeros((1, 2, 1), dtype=torch.float32), "sample_rate": 44100}
    return (tensor, audio_out, len(frames_np), float(eff_fps), width, height, float(duration))


def pingpong_frames(frames):
    if frames.shape[0] <= 2:
        return frames
    import torch
    rev = torch.flip(frames[1:-1], dims=[0])
    return torch.cat([frames, rev], dim=0)


def _prepare_audio(audio):
    """Validate and repack ComfyUI AUDIO for PyAV encoding, or None when empty."""
    if not isinstance(audio, dict):
        return None
    waveform = audio.get("waveform")
    sample_rate = int(audio.get("sample_rate") or 0)
    if waveform is None or not hasattr(waveform, "numel") or waveform.numel() == 0 or sample_rate <= 0:
        return None
    data = waveform[0].detach().cpu().float().clamp(-1.0, 1.0).numpy()
    if data.ndim == 1:
        data = data[None, :]
    channels = min(int(data.shape[0]), 2)
    if channels < 1 or int(data.shape[1]) < 1:
        return None
    data = data[:channels]
    layout = "stereo" if channels == 2 else "mono"
    packed = np.ascontiguousarray(data.T.reshape(1, -1), dtype=np.float32)
    return packed, layout, channels, sample_rate, int(data.shape[1])


def _resample_audio(prepared, target_rate: int):
    import av
    from fractions import Fraction
    from av.audio.resampler import AudioResampler

    packed, layout, channels, sample_rate, _total = prepared
    if sample_rate == target_rate:
        return prepared
    resampler = AudioResampler(format="flt", layout=layout, rate=target_rate)
    frame = av.AudioFrame.from_ndarray(packed, format="flt", layout=layout)
    frame.sample_rate = sample_rate
    frame.pts = 0
    frame.time_base = Fraction(1, sample_rate)
    pieces = [chunk.to_ndarray() for chunk in resampler.resample(frame)]
    pieces.extend(chunk.to_ndarray() for chunk in resampler.resample(None))
    if not pieces:
        return None
    joined = np.ascontiguousarray(np.concatenate(pieces, axis=1), dtype=np.float32)
    return joined, layout, channels, target_rate, joined.shape[1] // channels


def _encode_audio(container, stream, prepared) -> None:
    import av
    from fractions import Fraction

    packed, layout, channels, sample_rate, total_samples = prepared
    frame_size = int(getattr(stream.codec_context, "frame_size", 0) or 1024)
    for offset in range(0, total_samples, frame_size):
        raise_if_interrupted()
        chunk = packed[:, offset * channels : (offset + frame_size) * channels]
        frame = av.AudioFrame.from_ndarray(chunk, format="flt", layout=layout)
        frame.sample_rate = sample_rate
        frame.pts = offset
        frame.time_base = Fraction(1, sample_rate)
        for pkt in stream.encode(frame):
            container.mux(pkt)
    for pkt in stream.encode():
        raise_if_interrupted()
        container.mux(pkt)


def _codec_options(codec: str, crf: int, extra: dict[str, str] | None = None) -> dict[str, str]:
    q = str(int(crf))
    if codec == "libx265":
        opts = {"crf": q, "x265-params": "log-level=error"}
    elif codec == "libvpx-vp9":
        opts = {"crf": q, "b": "0", "row-mt": "1"}
    elif "nvenc" in codec:
        opts = {"rc": "vbr", "cq": q, "b": "0"}
    elif codec == "prores_ks":
        opts = {"profile": "3"}
    elif codec == "ffv1":
        opts = {"level": "3", "coder": "1", "context": "1", "slices": "4", "slicecrc": "1"}
    else:
        opts = {"crf": q}
    if extra:
        opts.update(extra)
    return opts


def _write_pyav_video(
    dest: Path,
    arr: np.ndarray,
    fps: float,
    codec: str,
    audio_codec: str | None,
    pix_fmt: str,
    tag_bt709: bool,
    even_dims: bool,
    crf: int,
    prepared_audio,
    metadata_comment: str | None = None,
    codec_extra: dict[str, str] | None = None,
    show_progress: bool = True,
) -> None:
    import av
    from av.video.reformatter import ColorRange, Colorspace
    from fractions import Fraction

    b, h, w, _ = arr.shape
    ew, eh = (w - (w % 2), h - (h % 2)) if even_dims else (w, h)
    ew, eh = max(2, ew), max(2, eh)
    rate = Fraction(max(0.1, float(fps))).limit_denominator(10000)

    audio_data = prepared_audio
    if audio_data is not None and audio_codec == "libopus":
        audio_data = _resample_audio(audio_data, 48000)

    container_opts = {"movflags": "use_metadata_tags+faststart"} if dest.suffix.lower() in (".mp4", ".mov") else {}
    dest.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(dest), mode="w", options=container_opts) as container:
        if metadata_comment:
            container.metadata["comment"] = metadata_comment

        vstream = container.add_stream(codec, rate=rate)
        vstream.width = ew
        vstream.height = eh
        vstream.pix_fmt = pix_fmt
        vstream.options = _codec_options(codec, int(crf), codec_extra)
        if tag_bt709:
            vstream.color_primaries = 1
            vstream.color_trc = 1
            vstream.colorspace = 1
            vstream.color_range = 1

        astream = None
        if audio_data is not None and audio_codec:
            astream = container.add_stream(audio_codec, rate=audio_data[3])
            astream.layout = audio_data[1]

        prog = progress_bar(b) if show_progress else None
        for i in range(b):
            raise_if_interrupted()
            frame_rgb = arr[i, :eh, :ew, :]
            vf = av.VideoFrame.from_ndarray(frame_rgb, format="rgb24")
            if tag_bt709:
                vf = vf.reformat(
                    format=pix_fmt,
                    dst_colorspace=Colorspace.ITU709,
                    dst_color_range=ColorRange.MPEG,
                )
            else:
                vf = vf.reformat(format=pix_fmt)
            for pkt in vstream.encode(vf):
                container.mux(pkt)
            if prog is not None:
                advance_progress(prog, i + 1, b)
        for pkt in vstream.encode():
            container.mux(pkt)
        if astream is not None:
            _encode_audio(container, astream, audio_data)


def _build_browser_preview(arr: np.ndarray, fps: float, dest_stem: str, prepared_audio) -> dict | None:
    """Create a temporary H.264 MP4 preview copy when the saved codec cannot play in Chrome."""
    from . import _media_helpers

    fp = getattr(_media_helpers, "folder_paths", None)
    temp_fn = getattr(fp, "get_temp_directory", None)
    if not callable(temp_fn):
        return None
    try:
        temp_root = Path(temp_fn()).resolve()
        preview_dir = resolve_output_root("framecraft_preview", temp_root)
        preview_dest = next_available_path(preview_dir, dest_stem, ".mp4", counter=True)
        _write_pyav_video(
            preview_dest,
            arr,
            fps,
            codec="libx264",
            audio_codec="aac",
            pix_fmt="yuv420p",
            tag_bt709=True,
            even_dims=True,
            crf=22,
            prepared_audio=prepared_audio,
            metadata_comment=None,
            codec_extra={"preset": "ultrafast"},
            show_progress=False,
        )
    except Exception as exc:
        if type(exc).__name__ == "InterruptProcessingException":
            raise
        return None
    return {
        "filename": preview_dest.name,
        "subfolder": "framecraft_preview",
        "type": "temp",
        "format": "video/mp4",
    }


def encode_video_to_output(
    frames,
    fps: float,
    filename_prefix: str,
    fmt: str,
    crf: int,
    pingpong: bool,
    save_metadata: bool,
    audio=None,
    prompt_meta=None,
    extra_pnginfo=None,
) -> tuple[str, dict]:
    from PIL import Image

    if fmt not in VIDEO_FORMATS:
        raise ValueError(f"Save Video: unsupported format '{fmt}'.")

    if pingpong:
        frames = pingpong_frames(frames)

    b, h, w, _ = frames.shape
    if b < 1:
        raise ValueError("Save Video expected a non-empty IMAGE batch.")
    arr = np.round(np.clip(frames[..., :3].detach().float().cpu().numpy(), 0.0, 1.0) * 255.0).astype(np.uint8)
    root = resolve_output_root("")
    stem = sanitize_filename(fill_name_tokens(filename_prefix or "framecraft", w, h))

    ext_map = {
        "mp4 h264": ".mp4", "mp4 h265": ".mp4", "mp4 h264 nvenc": ".mp4", "mp4 h265 nvenc": ".mp4",
        "webm vp9": ".webm", "mov prores": ".mov", "mkv ffv1": ".mkv", "gif": ".gif", "webp": ".webp",
    }
    ext = ext_map[fmt]

    with _ENCODE_LOCK:
        sub_parent = resolve_output_root(Path(stem).parent.as_posix() if Path(stem).parent != Path(".") else "", root)
        sub_parent.mkdir(parents=True, exist_ok=True)
        dest = next_available_path(sub_parent, Path(stem).name, ext, counter=True)

        if fmt in ("gif", "webp"):
            pils = []
            for i in range(b):
                raise_if_interrupted()
                im = Image.fromarray(arr[i], mode="RGB")
                if fmt == "gif":
                    im = im.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
                pils.append(im)
            dur_ms = max(16, int(round(1000.0 / max(0.1, float(fps)))))
            save_kw = {"save_all": True, "append_images": pils[1:], "duration": dur_ms, "loop": 0}
            if fmt == "gif":
                pils[0].save(dest, format="GIF", disposal=2, optimize=False, **save_kw)
            else:
                q = max(0, min(100, int(round(100.0 - int(crf) * 100.0 / 51.0))))
                pils[0].save(dest, format="WEBP", quality=q, method=4, **save_kw)
        else:
            codec_map = {
                "mp4 h264": ("libx264", "aac", "yuv420p", True),
                "mp4 h265": ("libx265", "aac", "yuv420p", True),
                "mp4 h264 nvenc": ("h264_nvenc", "aac", "yuv420p", True),
                "mp4 h265 nvenc": ("hevc_nvenc", "aac", "yuv420p", True),
                "webm vp9": ("libvpx-vp9", "libopus", "yuv420p", True),
                "mov prores": ("prores_ks", "pcm_s16le", "yuv422p10le", True),
                "mkv ffv1": ("ffv1", "flac", "bgr0", False),
            }
            codec, audio_codec, pix_fmt, tag_bt709 = codec_map[fmt]
            prepared_audio = _prepare_audio(audio)
            metadata_comment = None
            if save_metadata and (prompt_meta is not None or extra_pnginfo is not None):
                meta = {}
                if prompt_meta is not None:
                    meta["prompt"] = prompt_meta
                if isinstance(extra_pnginfo, dict) and "workflow" in extra_pnginfo:
                    meta["workflow"] = extra_pnginfo["workflow"]
                metadata_comment = json.dumps(meta)

            _write_pyav_video(
                dest,
                arr,
                float(fps),
                codec=codec,
                audio_codec=audio_codec,
                pix_fmt=pix_fmt,
                tag_bt709=tag_bt709,
                even_dims=fmt != "mkv ffv1",
                crf=int(crf),
                prepared_audio=prepared_audio,
                metadata_comment=metadata_comment,
            )

        rel_sub = dest.parent.relative_to(root).as_posix()
        ui_entry = {
            "filename": dest.name,
            "subfolder": "" if rel_sub == "." else rel_sub,
            "type": "output",
            "format": f"video/{ext.lstrip('.')}",
        }
        if fmt in NON_BROWSER_FORMATS:
            preview = _build_browser_preview(arr, float(fps), dest.stem, prepared_audio)
            if preview is not None:
                ui_entry["preview"] = preview
    return dest.relative_to(root).as_posix(), ui_entry
