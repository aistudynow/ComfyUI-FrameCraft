"""Execution hooks and device helpers shared by FrameCraft nodes."""

from __future__ import annotations

import functools
import inspect


def raise_if_interrupted() -> None:
    """Abort promptly when ComfyUI cancels the active prompt."""
    try:
        from comfy.model_management import throw_exception_if_processing_interrupted
    except ImportError:
        return
    throw_exception_if_processing_interrupted()


def progress_bar(total: int):
    """Create a ComfyUI ProgressBar for ``total`` steps, or None outside ComfyUI."""
    if int(total) <= 0:
        return None
    try:
        from comfy.utils import ProgressBar
        return ProgressBar(int(total))
    except Exception:
        return None


def advance_progress(progress, value: int, total: int) -> None:
    """Advance progress bar safely without masking interrupts."""
    if progress is None:
        return
    try:
        progress.update_absolute(int(value), int(total))
    except Exception:
        pass


def warn_once(message: str, seen: set[str], *, key: str | None = None, limit: int | None = 256) -> None:
    """Print an ASCII console warning once per unique key."""
    marker = message if key is None else key
    if marker in seen:
        return
    if limit is not None and len(seen) >= limit:
        seen.clear()
    seen.add(marker)
    print(f"[FrameCraft] {message}")


def comfy_torch_device():
    """Return ComfyUI's active compute device, falling back to CUDA or CPU."""
    import torch
    try:
        from comfy.model_management import get_torch_device
        return torch.device(get_torch_device())
    except ImportError:
        return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def ignore_extra_inputs(validate):
    """Wrap VALIDATE_INPUTS so extra kwargs from wrapper extensions are ignored."""
    signature = inspect.signature(validate)
    names = set(signature.parameters)

    @functools.wraps(validate)
    def wrapper(*args, **kwargs):
        return validate(*args, **{k: v for k, v in kwargs.items() if k in names})

    wrapper.__signature__ = signature
    return wrapper
