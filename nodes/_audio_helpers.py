"""Audio windowing, PyAV decoding, waveform peak sampling, and voice cleanup."""

from __future__ import annotations

import math
from pathlib import Path

from ._execution_helpers import raise_if_interrupted
from ._media_helpers import AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, list_input_files

try:
    import folder_paths
except ImportError:
    folder_paths = None

FALLBACK_SAMPLE_RATE = 44100
MIN_WINDOW_SECONDS = 0.1
HIGH_PASS_HZ = 80.0
HISS_REDUCTION_DB = 12.0
GATE_MARGIN_DB = 6.0
TARGET_LUFS = -18.0
PEAK_CEILING_DB = -1.0
MAX_BOOST_DB = 30.0
LEAD_PAD_SECONDS = 0.1
TAIL_PAD_SECONDS = 0.2
SILENCE_DB = -60.0
_EPS = 1e-10


def _finite_number(value, default: float = 0.0) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    return num if math.isfinite(num) else default


def list_input_audio_media() -> list[str]:
    """List audio files and video containers holding sound inside ComfyUI/input."""
    if folder_paths is None:
        return [""]
    allowed = AUDIO_EXTENSIONS | VIDEO_EXTENSIONS | {".aif", ".aiff", ".oga", ".wma"}
    items = [name for name in list_input_files(folder_paths) if Path(name).suffix.lower() in allowed]
    return items or [""]


def compute_audio_window(start_seconds, end_seconds, max_seconds=0.0, duration=None) -> dict:
    """Compute bounded start/end trim window in seconds."""
    start = max(0.0, _finite_number(start_seconds))
    picked_end = _finite_number(end_seconds)
    end = picked_end if picked_end > 0 else None
    if duration is not None:
        length = max(0.0, _finite_number(duration))
        start = min(start, length)
        end = length if end is None else min(end, length)
    if end is not None:
        end = max(start, end)
    picked = end
    limit = max(0.0, _finite_number(max_seconds))
    if limit > 0 and (end is None or end - start > limit):
        end = start + limit
        if duration is not None:
            end = min(end, max(0.0, _finite_number(duration)))
    cut = max(0.0, picked - end) if (picked is not None and end is not None) else 0.0
    return {"start": start, "end": end, "picked_end": picked, "cut": cut}


def decode_audio_window(path: Path, start_seconds, end_seconds, max_seconds=0.0) -> dict:
    """Decode trimmed ComfyUI AUDIO tensor dict using PyAV."""
    import av
    import numpy as np
    import torch

    window = compute_audio_window(start_seconds, end_seconds, max_seconds)
    start = window["start"]
    with av.open(str(path)) as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError(f"{path.name} contains no audio stream.")
        rate = int(stream.rate or FALLBACK_SAMPLE_RATE)
        first = round(start * rate)
        last = None if window["end"] is None else round(window["end"] * rate)
        resampler = av.AudioResampler(format="fltp", layout=stream.layout, rate=rate)
        chunks: list[np.ndarray] = []
        position = 0

        def _take(frame) -> None:
            nonlocal position
            for resampled in resampler.resample(frame):
                data = resampled.to_ndarray()
                begin = position
                position += data.shape[1]
                if position <= first:
                    continue
                low = max(0, first - begin)
                high = data.shape[1] if last is None else min(data.shape[1], last - begin)
                if high > low:
                    chunks.append(data[:, low:high])

        for frame in container.decode(stream):
            raise_if_interrupted()
            _take(frame)
            if last is not None and position >= last:
                break
        else:
            _take(None)

    if not chunks:
        if position == 0:
            raise ValueError(f"{path.name} contains no audio samples.")
        raise ValueError(
            f"Start ({start:.2f}s) is past end of {path.name} ({position / rate:.2f}s)."
        )
    data = np.concatenate(chunks, axis=1).astype(np.float32, copy=False)
    return {
        "waveform": torch.from_numpy(np.ascontiguousarray(data)).unsqueeze(0),
        "sample_rate": rate,
    }


def extract_audio_peaks(path: Path, bins: int = 160) -> dict:
    """Compute lightweight duration + normalized waveform peak envelope for UI preview."""
    import av
    import numpy as np

    bins = max(32, min(512, int(bins)))
    with av.open(str(path)) as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError(f"{path.name} contains no audio stream.")
        rate = int(stream.rate or FALLBACK_SAMPLE_RATE)
        duration = float(stream.duration * stream.time_base) if (stream.duration and stream.time_base) else 0.0
        resampler = av.AudioResampler(format="flt", layout="mono", rate=min(rate, 16000))
        parts: list[np.ndarray] = []
        total_samples = 0
        for frame in container.decode(stream):
            for rs in resampler.resample(frame):
                arr = np.abs(rs.to_ndarray().reshape(-1))
                total_samples += arr.shape[0]
                parts.append(arr)
        for rs in resampler.resample(None):
            arr = np.abs(rs.to_ndarray().reshape(-1))
            total_samples += arr.shape[0]
            parts.append(arr)

    mono_abs = np.concatenate(parts) if parts else np.zeros(bins, dtype=np.float32)
    if duration <= 0.0:
        duration = float(mono_abs.shape[0]) / float(min(rate, 16000))
    usable = (mono_abs.shape[0] // bins) * bins
    if usable >= bins:
        peaks = mono_abs[:usable].reshape(bins, usable // bins).max(axis=1)
    else:
        peaks = np.interp(np.linspace(0, max(1, mono_abs.shape[0] - 1), bins), np.arange(mono_abs.shape[0]), mono_abs)
    top = float(peaks.max()) if peaks.size else 1.0
    if top > 1e-6:
        peaks = peaks / top
    return {
        "duration": round(max(0.0, duration), 3),
        "sample_rate": rate,
        "peaks": [round(float(v), 3) for v in peaks],
    }


def _db(value):
    import torch
    return 20.0 * torch.log10(value.clamp_min(_EPS))


def _shape_spectrum(signal, rate: int, gain_fn):
    import torch
    import torch.nn.functional as F

    length = signal.shape[-1]
    pad = int(rate * 0.1)
    padded = F.pad(signal, (pad, pad))
    spec = torch.fft.rfft(padded.double())
    hz = torch.fft.rfftfreq(padded.shape[-1], d=1.0 / rate, dtype=torch.float64)
    shaped = torch.fft.irfft(spec * gain_fn(hz), n=padded.shape[-1])
    return shaped[..., pad : pad + length].to(signal.dtype)


def _high_pass_gain(hz):
    import torch
    ratio = (HIGH_PASS_HZ / hz.clamp_min(1e-6)) ** 8
    return torch.where(hz > 0, 1.0 / torch.sqrt(1.0 + ratio), torch.zeros_like(hz))


def _k_weighting_gain(rate: int):
    import torch

    def _biquad(b, a, hz):
        z = torch.exp(-1j * 2.0 * math.pi * hz / rate)
        return ((b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)).abs()

    f0, gain_db, q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    k = math.tan(math.pi * f0 / rate)
    vh = 10.0 ** (gain_db / 20.0)
    vb = vh ** 0.4996667741545416
    a0 = 1.0 + k / q + k * k
    sb = ((vh + vb * k / q + k * k) / a0, 2.0 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0)
    sa = (1.0, 2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0)

    f1, q1 = 38.13547087602444, 0.5003270373238773
    k1 = math.tan(math.pi * f1 / rate)
    a01 = 1.0 + k1 / q1 + k1 * k1
    pb = (1.0, -2.0, 1.0)
    pa = (1.0, 2.0 * (k1 * k1 - 1.0) / a01, (1.0 - k1 / q1 + k1 * k1) / a01)
    return lambda hz: _biquad(sb, sa, hz) * _biquad(pb, pa, hz)


def integrated_loudness(mono, rate: int) -> float:
    import torch

    weighted = _shape_spectrum(mono, rate, _k_weighting_gain(rate)).double()
    block = int(round(0.4 * rate))
    hop = int(round(0.1 * rate))
    blocks = (
        weighted.square().mean().reshape(1)
        if weighted.shape[-1] < block
        else weighted.unfold(-1, block, hop).square().mean(dim=-1)
    )
    lufs = lambda p: -0.691 + 10.0 * torch.log10(p.clamp_min(1e-20))
    kept = blocks[lufs(blocks) > -70.0]
    if kept.numel() == 0:
        return float("-inf")
    rel = lufs(kept.mean()) - 10.0
    kept = kept[lufs(kept) > rel]
    return float(lufs(kept.mean()))


def _reduce_hiss(mono, rate: int):
    import torch
    import torch.nn.functional as F

    n_fft = max(256, 1 << int(round(math.log2(rate * 0.04))))
    hop = n_fft // 4
    if mono.shape[-1] < n_fft * 4:
        return mono
    win = torch.hann_window(n_fft, dtype=mono.dtype)
    spec = torch.stft(mono, n_fft, hop, window=win, center=True, return_complex=True)
    level = _db(spec.abs())
    energy = spec.abs().square().sum(dim=0)
    count = max(4, energy.shape[0] // 10)
    quiet = torch.topk(energy, count, largest=False).indices
    noise = level[:, quiet]
    thresh = noise.mean(dim=1, keepdim=True) + noise.std(dim=1, keepdim=True) + GATE_MARGIN_DB
    keep = torch.sigmoid((level - thresh) / 1.5)
    kern = torch.outer(torch.hann_window(7, periodic=False), torch.hann_window(5, periodic=False))
    kern = (kern / kern.sum()).to(keep.dtype)[None, None]
    keep = F.conv2d(keep[None, None], kern, padding=(3, 2))[0, 0]
    floor = 10.0 ** (-HISS_REDUCTION_DB / 20.0)
    gain = floor + (1.0 - floor) * keep
    return torch.istft(spec * gain, n_fft, hop, window=win, center=True, length=mono.shape[-1])


def _sound_span(mono, rate: int) -> tuple[int, int]:
    import torch

    frame = max(1, int(rate * 0.02))
    usable = (mono.shape[-1] // frame) * frame
    if usable == 0:
        return 0, mono.shape[-1]
    levels = _db(mono[:usable].reshape(-1, frame).square().mean(dim=1).sqrt())
    loudest = float(levels.max())
    if loudest < SILENCE_DB:
        return 0, mono.shape[-1]
    floor = float(torch.quantile(levels, 0.1))
    thresh = max(loudest - 50.0, min(floor + 10.0, (floor + loudest) / 2.0))
    loud = torch.nonzero(levels > thresh).flatten()
    return (
        max(0, int(loud[0]) * frame - int(rate * LEAD_PAD_SECONDS)),
        min(mono.shape[-1], (int(loud[-1]) + 1) * frame + int(rate * TAIL_PAD_SECONDS)),
    )


def _peak_limit(mono, rate: int, ceiling: float):
    import torch.nn.functional as F

    needed = (ceiling / mono.abs().clamp_min(_EPS)).clamp(max=1.0)
    if float(needed.min()) >= 1.0:
        return mono
    reach = max(1, int(rate * 0.005))
    width = 2 * reach + 1
    lowest = -F.max_pool1d(-needed[None, None], width, stride=1, padding=reach)
    smooth = F.avg_pool1d(lowest, width, stride=1, padding=reach, count_include_pad=False)[0, 0]
    return (mono * smooth).clamp(-ceiling, ceiling)


def clean_voice_audio(sound: dict) -> dict:
    """Clean a voice recording: mono, 80 Hz HPF, spectral de-hiss, trim, -18 LUFS normalize."""
    mono = sound["waveform"][0].float().mean(dim=0)
    rate = int(sound["sample_rate"])
    if mono.numel() == 0:
        return {"waveform": mono.reshape(1, 1, 0), "sample_rate": rate}
    raise_if_interrupted()
    mono = _shape_spectrum(mono, rate, _high_pass_gain)
    raise_if_interrupted()
    mono = _reduce_hiss(mono, rate)
    raise_if_interrupted()
    first, last = _sound_span(mono, rate)
    mono = mono[first:last]
    lufs = integrated_loudness(mono, rate)
    if math.isfinite(lufs):
        gain_db = min(TARGET_LUFS - lufs, MAX_BOOST_DB)
        mono = mono * (10.0 ** (gain_db / 20.0))
        mono = _peak_limit(mono, rate, 10.0 ** (PEAK_CEILING_DB / 20.0))
    return {"waveform": mono.contiguous().reshape(1, 1, -1), "sample_rate": rate}
