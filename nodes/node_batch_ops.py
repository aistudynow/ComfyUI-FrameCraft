"""Every Nth Frame ◈, Split Batch ◈, and Merge Batches ◈."""

from __future__ import annotations

from ._batch_helpers import (
    MERGE_MISMATCH_MODES,
    merge_batches,
    select_every_nth,
    split_batch,
)


class FrameCraftEveryNthFrame:
    CATEGORY = "◈ FrameCraft/Batch"
    DESCRIPTION = (
        "Keeps every nth frame from an IMAGE batch starting after offset skipped frames, "
        "and divides optional wired fps by nth to preserve clip duration."
    )
    SEARCH_ALIASES = ["every nth", "select every nth", "thin batch", "skip frames", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "BHWC image batch."}),
                "nth": ("INT", {"default": 2, "min": 1, "max": 4096, "step": 1, "tooltip": "Keep 1 of every nth frame."}),
                "offset": ("INT", {"default": 0, "min": 0, "max": 2_147_483_647, "step": 1, "tooltip": "Leading frames to skip."}),
            },
            "optional": {
                "fps": ("FLOAT", {"forceInput": True, "tooltip": "Optional input frame rate divided by nth."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "FLOAT")
    RETURN_NAMES = ("images", "fps")
    OUTPUT_TOOLTIPS = ("Kept frames in order.", "Input fps / nth (or 0.0 when disconnected).")
    FUNCTION = "select"

    def select(self, images, nth: int, offset: int, fps=None):
        kept = select_every_nth(images, nth, offset)
        rate = float(fps) / int(nth) if fps else 0.0
        return (kept, rate)


class FrameCraftSplitBatch:
    CATEGORY = "◈ FrameCraft/Batch"
    DESCRIPTION = "Splits an IMAGE batch after 1-based index into two non-empty batches (a and b)."
    SEARCH_ALIASES = ["split batch", "cut batch", "divide frames", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "BHWC batch with at least 2 frames."}),
                "index": ("INT", {"default": 1, "min": 1, "max": 2_147_483_647, "step": 1, "tooltip": "1-based split point."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "IMAGE")
    RETURN_NAMES = ("a", "b")
    OUTPUT_TOOLTIPS = ("Frames 1 through index.", "Remaining frames.")
    FUNCTION = "split"

    def split(self, images, index: int):
        return split_batch(images, index)


class FrameCraftMergeBatches:
    CATEGORY = "◈ FrameCraft/Batch"
    DESCRIPTION = "Concatenates two IMAGE batches, optionally resizing mismatched frames."
    SEARCH_ALIASES = ["merge batches", "join batches", "concat images", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "a": ("IMAGE", {"tooltip": "First batch."}),
                "b": ("IMAGE", {"tooltip": "Second batch appended after a."}),
                "on_mismatch": (list(MERGE_MISMATCH_MODES), {"default": "resize to a", "tooltip": "Size mismatch policy."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("images",)
    OUTPUT_TOOLTIPS = ("Merged batch.",)
    FUNCTION = "merge"

    def merge(self, a, b, on_mismatch: str = "resize to a"):
        return (merge_batches(a, b, on_mismatch),)


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_EveryNthFrame": FrameCraftEveryNthFrame,
    "FRAMECRAFT_SplitBatch": FrameCraftSplitBatch,
    "FRAMECRAFT_MergeBatches": FrameCraftMergeBatches,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_EveryNthFrame": "Every Nth Frame ◈",
    "FRAMECRAFT_SplitBatch": "Split Batch ◈",
    "FRAMECRAFT_MergeBatches": "Merge Batches ◈",
}
