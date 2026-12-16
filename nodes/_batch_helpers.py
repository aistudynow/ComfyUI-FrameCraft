"""Shared IMAGE batch manipulation helpers for FrameCraft."""

from __future__ import annotations

from ._resize_helpers import resample_bhwc

MERGE_MISMATCH_MODES = ("resize to a", "resize to b", "error")


def require_image_batch(frames, source: str) -> int:
    """Validate non-empty BHWC IMAGE tensor and return batch length."""
    if getattr(frames, "ndim", 0) != 4:
        raise ValueError(f"{source} expected a BHWC IMAGE batch.")
    count = int(frames.shape[0])
    if count < 1:
        raise ValueError(f"{source} received an empty IMAGE batch.")
    return count


def select_one_based_frame(frames, frame_number: int):
    """Select one BHWC frame by 1-based index (or negative from end; 0 is invalid)."""
    count = require_image_batch(frames, "Pick Frame")
    num = int(frame_number)
    if num == 0 or num > count or num < -count:
        raise ValueError(
            f"Pick Frame requested frame {num}, valid range is 1..{count} or -1..-{count}."
        )
    idx = num - 1 if num > 0 else count + num
    return frames[idx : idx + 1]


def select_every_nth(frames, nth: int, offset: int = 0):
    """Return every ``nth`` frame starting after ``offset`` leading frames."""
    count = require_image_batch(frames, "Every Nth Frame")
    step, skip = int(nth), int(offset)
    if step < 1:
        raise ValueError("Every Nth Frame requires nth >= 1.")
    if skip < 0:
        raise ValueError("Every Nth Frame requires offset >= 0.")
    if skip >= count:
        raise ValueError(f"Offset {skip} exceeds batch frame count ({count}).")
    return frames[skip::step]


def split_batch(frames, index: int):
    """Split a BHWC batch after 1-based ``index`` with both halves non-empty."""
    count = require_image_batch(frames, "Split Batch")
    idx = int(index)
    if count < 2:
        raise ValueError(f"Split Batch requires at least 2 frames (received {count}).")
    if idx < 1 or idx >= count:
        raise ValueError(f"Split index {idx} must be between 1 and {count - 1}.")
    return frames[:idx], frames[idx:]


def merge_batches(batch_a, batch_b, on_mismatch: str = "resize to a"):
    """Concatenate two BHWC batches, resizing when shapes differ per policy."""
    import torch

    require_image_batch(batch_a, "Merge Batches")
    require_image_batch(batch_b, "Merge Batches")
    if on_mismatch not in MERGE_MISMATCH_MODES:
        raise ValueError(f"Merge Batches unknown policy: {on_mismatch!r}.")

    ca, cb = int(batch_a.shape[3]), int(batch_b.shape[3])
    if ca != cb:
        raise ValueError(f"Merge Batches channel mismatch: {ca} vs {cb}.")

    ha, wa = int(batch_a.shape[1]), int(batch_a.shape[2])
    hb, wb = int(batch_b.shape[1]), int(batch_b.shape[2])
    if (ha, wa) != (hb, wb):
        if on_mismatch == "error":
            raise ValueError(f"Merge Batches size mismatch: {wa}x{ha} vs {wb}x{hb}.")
        if on_mismatch == "resize to a":
            batch_b = resample_bhwc(batch_b, wa, ha, "bilinear")
        else:
            batch_a = resample_bhwc(batch_a, wb, hb, "bilinear")

    if batch_b.device != batch_a.device or batch_b.dtype != batch_a.dtype:
        batch_b = batch_b.to(device=batch_a.device, dtype=batch_a.dtype)
    return torch.cat((batch_a, batch_b), dim=0)
