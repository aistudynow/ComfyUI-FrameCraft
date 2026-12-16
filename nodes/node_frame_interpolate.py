"""Frame Interpolate ◈ — cut-aware FPS conversion with blend or cached local RAFT optical flow."""

from __future__ import annotations

from functools import lru_cache
import hashlib
import logging
import math
from pathlib import Path
import re
import statistics
from typing import NamedTuple
from urllib.parse import urlparse

from ._execution_helpers import comfy_torch_device, progress_bar, raise_if_interrupted

BLEND_METHOD = "blend"
FLOW_METHOD = "optical flow (requires cached RAFT weights)"
METHOD_CHOICES = (BLEND_METHOD, FLOW_METHOD)


class FrameJob(NamedTuple):
    output_index: int
    src_a: int
    src_b: int
    t: float

    @property
    def is_copy(self) -> bool:
        return self.t == 0.0 or self.src_a == self.src_b


def is_passthrough(source_fps: float, target_fps: float) -> bool:
    return abs(float(source_fps) - float(target_fps)) < 0.01


def output_frame_count(frame_count: int, source_fps: float, target_fps: float) -> int:
    duration = int(frame_count) / float(source_fps)
    return max(1, round(duration * float(target_fps)))


def plan_frame_jobs(frame_count: int, source_fps: float, target_fps: float) -> list[FrameJob]:
    count = int(frame_count)
    if count < 1:
        raise ValueError("Frame Interpolate received an empty IMAGE batch.")
    src, tgt = float(source_fps), float(target_fps)
    if src <= 0.0 or tgt <= 0.0:
        raise ValueError("Frame Interpolate requires positive FPS values.")
    step = src / tgt
    jobs: list[FrameJob] = []
    for i in range(output_frame_count(count, src, tgt)):
        pos = i * step
        first = int(math.floor(pos))
        off = pos - first
        if off < 1e-6:
            off = 0.0
        elif off > 1.0 - 1e-6:
            first += 1
            off = 0.0
        if first >= count - 1:
            jobs.append(FrameJob(i, count - 1, count - 1, 0.0))
        elif off == 0.0:
            jobs.append(FrameJob(i, first, first, 0.0))
        else:
            jobs.append(FrameJob(i, first, first + 1, off))
    return jobs


def standout_cuts(changes, ratio: float = 3.0, floor: float = 0.02, neighbours: int = 4) -> set[int]:
    vals = [float(v) for v in changes]
    if len(vals) < 2:
        return set()
    cuts: set[int] = set()
    for i, val in enumerate(vals):
        if val <= floor:
            continue
        around = [
            o for o in vals[max(0, i - neighbours) : i] + vals[i + 1 : i + 1 + neighbours]
            if o >= 0.002
        ]
        lvl = statistics.median(around) if around else 0.0
        if val >= ratio * lvl:
            cuts.add(i)
    return cuts


def detect_cuts(frames, threshold: float) -> set[int]:
    import torch
    import torch.nn.functional as F

    lvl = float(threshold)
    total = int(frames.shape[0])
    if lvl <= 0.0 or total < 2:
        return set()

    diffs: list[float] = []
    for s in range(0, total - 1, 32):
        e = min(s + 32, total - 1)
        diffs.extend((frames[s + 1 : e + 1].float() - frames[s:e].float()).abs().mean(dim=(1, 2, 3)).tolist())
    cuts = {i for i, d in enumerate(diffs) if d > lvl}

    h, w = int(frames.shape[1]), int(frames.shape[2])
    sc = min(1.0, 64.0 / max(h, w))
    th, tw = max(1, round(h * sc)), max(1, round(w * sc))
    thumbs = torch.cat([
        F.interpolate(frames[s : s + 16, ..., :3].float().permute(0, 3, 1, 2), size=(th, tw), mode="area").cpu()
        for s in range(0, total, 16)
    ])
    kern = max(1, min(4, th, tw))
    matched: list[float] = []
    for s in range(0, total - 1, 64):
        e = min(s + 64, total - 1)
        earlier = F.pad(thumbs[s:e], (3, 3, 3, 3), mode="replicate")
        later = thumbs[s + 1 : e + 1]
        best = None
        for dy in range(7):
            for dx in range(7):
                err = F.avg_pool2d((earlier[..., dy : dy + th, dx : dx + tw] - later).abs().mean(dim=1, keepdim=True), kern, ceil_mode=True)
                best = err if best is None else torch.minimum(best, err)
        matched.extend(best.mean(dim=(1, 2, 3)).tolist())
    return cuts | standout_cuts(matched)


def _backward_warp(images, flow):
    import torch
    import torch.nn.functional as F

    h, w = images.shape[-2:]
    dt, dev = images.dtype, images.device
    gy, gx = torch.meshgrid(torch.arange(h, device=dev, dtype=dt), torch.arange(w, device=dev, dtype=dt), indexing="ij")
    sx = (gx.unsqueeze(0) + flow[:, 0]) * (2.0 / max(w - 1, 1)) - 1.0
    sy = (gy.unsqueeze(0) + flow[:, 1]) * (2.0 / max(h - 1, 1)) - 1.0
    return F.grid_sample(images, torch.stack((sx, sy), dim=-1), mode="bilinear", padding_mode="border", align_corners=True)


@lru_cache(maxsize=1)
def _load_local_raft():
    import torch

    try:
        from torchvision.models.optical_flow import Raft_Small_Weights, raft_small
    except ImportError as exc:
        raise RuntimeError("Optical flow requires torchvision.") from exc

    weights = Raft_Small_Weights.DEFAULT
    fname = Path(urlparse(str(weights.url)).path).name
    ckpt = Path(torch.hub.get_dir()) / "checkpoints" / fname
    if not ckpt.is_file():
        logging.warning("[FrameCraft] RAFT weights missing at %s", ckpt)
        raise RuntimeError(
            f"Place locally downloaded {fname} in your PyTorch hub checkpoints folder (never auto-downloaded) or switch method to 'blend'."
        )
    m = re.search(r"-([0-9a-fA-F]{8,64})\.[^.]+$", ckpt.name)
    if m:
        digest = hashlib.sha256()
        with ckpt.open("rb") as fh:
            for ch in iter(lambda: fh.read(1024 * 1024), b""):
                digest.update(ch)
        if not digest.hexdigest().startswith(m.group(1).lower()):
            raise RuntimeError(f"RAFT checkpoint hash mismatch: {ckpt.name}")
    sd = torch.load(ckpt, map_location="cpu", weights_only=True)
    net = raft_small(weights=None, progress=False)
    net.load_state_dict(sd)
    net.eval()
    return net


def interpolate_frames(frames, source_fps: float, target_fps: float, method: str, scene_cut_threshold: float, batch_size: int):
    import torch
    import torch.nn.functional as F

    if getattr(frames, "ndim", 0) != 4 or frames.shape[0] < 1:
        raise ValueError("Frame Interpolate requires BHWC IMAGE batch.")
    count = int(frames.shape[0])
    if is_passthrough(source_fps, target_fps) or count < 2:
        return frames, float(target_fps)

    use_flow = str(method).strip().lower().startswith("optical flow")
    jobs = plan_frame_jobs(count, source_fps, target_fps)
    cuts = detect_cuts(frames, scene_cut_threshold)
    if cuts:
        jobs = [FrameJob(j.output_index, j.src_a, j.src_a, 0.0) if (not j.is_copy and j.src_a in cuts) else j for j in jobs]

    raft = None
    dev = comfy_torch_device() if use_flow else frames.device
    if use_flow:
        raft = _load_local_raft().to(dev)

    chunks = []
    prog = progress_bar(len(jobs))
    try:
        bs = max(1, int(batch_size))
        for start in range(0, len(jobs), bs):
            raise_if_interrupted()
            batch_jobs = jobs[start : start + bs]
            ia = torch.tensor([j.src_a for j in batch_jobs], dtype=torch.long)
            ib = torch.tensor([j.src_b for j in batch_jobs], dtype=torch.long)
            tv = torch.tensor([j.t for j in batch_jobs], dtype=torch.float32)

            fa = frames.index_select(0, ia).float()
            fb = frames.index_select(0, ib).float()
            if not use_flow:
                out = fa + (fb - fa) * tv.view(-1, 1, 1, 1)
            else:
                pa = fa[..., :3].permute(0, 3, 1, 2).to(dev)
                pb = fb[..., :3].permute(0, 3, 1, 2).to(dev)
                h, w = pa.shape[-2:]
                ph = max(h + (-h) % 8, 128) - h
                pw = max(w + (-w) % 8, 128) - w
                pa_p = F.pad(pa, (0, pw, 0, ph), mode="replicate") if (ph or pw) else pa
                pb_p = F.pad(pb, (0, pw, 0, ph), mode="replicate") if (ph or pw) else pb
                with torch.inference_mode():
                    f_ab = raft(pa_p * 2 - 1, pb_p * 2 - 1)[-1][..., :h, :w].float()
                    f_ba = raft(pb_p * 2 - 1, pa_p * 2 - 1)[-1][..., :h, :w].float()
                td = tv.to(dev).view(-1, 1, 1, 1)
                wa = _backward_warp(pa, -td * f_ba)
                wb = _backward_warp(pb, -(1.0 - td) * f_ab)
                out = (wa + (wb - wa) * td).permute(0, 2, 3, 1).cpu()
                copy_mask = (tv == 0.0).view(-1, 1, 1, 1)
                out = torch.where(copy_mask, fa[..., :3], out)
                if fa.shape[-1] > 3:
                    alpha = fa[..., 3:] + (fb[..., 3:] - fa[..., 3:]) * tv.view(-1, 1, 1, 1)
                    out = torch.cat((out, alpha), dim=-1)
            chunks.append(out.clamp(0.0, 1.0).to(dtype=frames.dtype))
            if prog is not None:
                prog.update_absolute(start + len(batch_jobs), len(jobs))
    finally:
        if raft is not None and dev.type != "cpu":
            raft.to("cpu")

    res = torch.cat(chunks, dim=0)
    eff_fps = float(res.shape[0]) * float(source_fps) / float(count)
    return res, eff_fps


class FrameCraftFrameInterpolate:
    CATEGORY = "◈ FrameCraft/Video"
    DESCRIPTION = (
        "Cut-aware FPS conversion from source_fps to target_fps via fast frame blending or locally "
        "cached RAFT optical flow (zero automatic network downloads)."
    )
    SEARCH_ALIASES = ["frame interpolate", "fps convert", "optical flow", "smooth motion", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "frames": ("IMAGE", {"tooltip": "BHWC video frame batch."}),
                "source_fps": ("FLOAT", {"default": 24.0, "min": 0.01, "max": 240.0, "step": 0.01, "tooltip": "Incoming frame rate."}),
                "target_fps": ("FLOAT", {"default": 30.0, "min": 0.01, "max": 240.0, "step": 0.01, "tooltip": "Desired output frame rate."}),
                "method": (list(METHOD_CHOICES), {"default": METHOD_CHOICES[0], "tooltip": "blend or locally cached RAFT optical flow."}),
                "scene_cut_threshold": ("FLOAT", {"default": 0.35, "min": 0.0, "max": 1.0, "step": 0.01, "tooltip": "Cut threshold holding hard scene transitions cleanly."}),
                "batch_size": ("INT", {"default": 8, "min": 1, "max": 256, "step": 1, "tooltip": "Frames per interpolation pass."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "FLOAT")
    RETURN_NAMES = ("frames", "fps")
    OUTPUT_TOOLTIPS = ("Resampled frames.", "Actual output frame rate.")
    FUNCTION = "interpolate"

    def interpolate(self, frames, source_fps: float, target_fps: float, method: str, scene_cut_threshold: float, batch_size: int):
        return interpolate_frames(frames, float(source_fps), float(target_fps), method, float(scene_cut_threshold), int(batch_size))


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_FrameInterpolate": FrameCraftFrameInterpolate}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_FrameInterpolate": "Frame Interpolate ◈"}
