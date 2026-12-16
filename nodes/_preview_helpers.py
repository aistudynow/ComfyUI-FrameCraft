"""Temp-folder preview image writer for FrameCraft nodes."""

from __future__ import annotations

import itertools
from pathlib import Path

import numpy as np
from PIL import Image

try:
    import folder_paths
except ImportError:
    folder_paths = None

_COUNTER = itertools.count(1)


def temp_prefix(tag: str) -> str:
    return f"framecraft_{tag}_{next(_COUNTER)}"


def first_frame_to_pil(image, who: str = "Node") -> Image.Image:
    """Convert frame 0 of a BHWC tensor/array [0..1] to an RGB or RGBA PIL Image."""
    if hasattr(image, "detach"):
        arr = image[0].detach().float().cpu().numpy()
    else:
        arr = np.asarray(image[0], dtype=np.float32)
    arr = np.clip(arr, 0.0, 1.0)
    if arr.ndim != 3:
        raise ValueError(f"{who}: expected BHWC image tensor.")
    channels = arr.shape[-1]
    u8 = np.round(arr * 255.0).astype(np.uint8)
    if channels == 1:
        u8 = np.repeat(u8, 3, axis=-1)
        return Image.fromarray(u8, mode="RGB")
    if channels >= 4:
        return Image.fromarray(u8[..., :4], mode="RGBA")
    return Image.fromarray(u8[..., :3], mode="RGB")


def save_temp_preview(image, prefix: str, who: str = "Node") -> list[dict]:
    """Save batch frames to ComfyUI temp directory and return ComfyUI UI preview entries."""
    if folder_paths is None:
        return []
    temp_dir = Path(folder_paths.get_temp_directory())
    temp_dir.mkdir(parents=True, exist_ok=True)
    batch = int(image.shape[0]) if hasattr(image, "shape") else len(image)
    out: list[dict] = []
    for idx in range(min(batch, 24)):
        pil = first_frame_to_pil(image[idx : idx + 1], who)
        filename = f"{prefix}_{idx:03d}.png"
        pil.save(temp_dir / filename, compress_level=1)
        out.append({"filename": filename, "subfolder": "", "type": "temp"})
    return out


def preview_payload(image, prefix: str, who: str, result: tuple) -> dict:
    return {"ui": {"images": save_temp_preview(image, prefix, who)}, "result": result}
