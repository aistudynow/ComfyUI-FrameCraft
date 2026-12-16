"""Realign to Source ◈ — correct diffusion zoom and pixel shift drift against source."""

from __future__ import annotations

from ._execution_helpers import advance_progress, progress_bar, raise_if_interrupted
from ._realign_helpers import (
    EMPTY_FILLS,
    FIT_MODES,
    crop_if_shift,
    describe_realign,
    frame_matrix,
    measure_drift,
    warp_to_source,
)


def _stitcher_canvas(stitcher):
    import torch

    if not isinstance(stitcher, dict) or not isinstance(stitcher.get("canvas"), torch.Tensor):
        raise ValueError("Realign to Source expected a valid stitcher dictionary with canvas.")
    bbox = stitcher.get("source_bbox")
    if bbox is None:
        raise ValueError("Stitcher is missing source_bbox metadata.")
    canvas = stitcher["canvas"]
    if canvas.ndim != 4:
        raise ValueError("Stitcher canvas must be a BHWC tensor.")
    return canvas, tuple(int(v) for v in bbox)


class FrameCraftRealignSource:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Measures unintended zoom/shift drift on an edited image compared to its source and warps "
        "(or losslessly crops) it back onto exact pixel alignment. Supports optional extend stitcher."
    )
    SEARCH_ALIASES = ["realign", "align to source", "unzoom", "drift", "qwen drift", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "edited": ("IMAGE", {"tooltip": "Edited BHWC image batch."}),
                "source": ("IMAGE", {"tooltip": "Reference source BHWC batch."}),
                "fit": (list(FIT_MODES), {"default": FIT_MODES[0], "tooltip": "zoom + shift or full affine fit."}),
                "empty_fill": (list(EMPTY_FILLS), {"default": EMPTY_FILLS[0], "tooltip": "Fill mode where shift exposes missing edges."}),
                "max_zoom": ("FLOAT", {"default": 20.0, "min": 1.0, "max": 50.0, "step": 0.5, "tooltip": "Maximum trusted zoom percent."}),
            },
            "optional": {
                "stitcher": ("FRAMECRAFT_STITCHER", {"tooltip": "Optional padded stitcher from Load & Extend Image."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "STRING")
    RETURN_NAMES = ("image", "empty_mask", "report")
    OUTPUT_TOOLTIPS = ("Realigned image.", "Mask of areas missing due to shift.", "Alignment summary report.")
    FUNCTION = "realign"

    def realign(self, edited, source, fit: str, empty_fill: str, max_zoom: float, stitcher=None):
        import torch

        if edited.ndim != 4 or source.ndim != 4:
            raise ValueError("Realign to Source requires BHWC tensors.")
        frames, sources = int(edited.shape[0]), int(source.shape[0])
        if sources not in (1, frames):
            raise ValueError(f"Expected 1 or {frames} source frames, received {sources}.")

        h, w = int(source.shape[1]), int(source.shape[2])
        canvases = bbox = frame = canvas_size = None
        if stitcher is not None:
            canvases, bbox = _stitcher_canvas(stitcher)
            canvas_size = (int(canvases.shape[2]), int(canvases.shape[1]))
            if (w, h) == canvas_size:
                w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
            frame = frame_matrix(w, h, bbox)

        eye3 = torch.eye(3, dtype=torch.float64)
        prog = progress_bar(frames) if frames > 1 else None
        imgs, msks, lines = [], [], []

        for idx in range(frames):
            raise_if_interrupted()
            src = source[min(idx, sources - 1), ..., :3].detach().float().cpu()
            edit = edited[idx, ..., :3].detach().float().cpu()
            if canvases is None:
                ref, fill_src = src, src
                res = measure_drift(ref, edit, str(fit), float(max_zoom) / 100.0)
            else:
                ref = canvases[min(idx, int(canvases.shape[0]) - 1), ..., :3].detach().float().cpu()
                if tuple(src.shape[:2]) != (h, w):
                    x0, y0, x1, y1 = bbox
                    src = src[y0:y1, x0:x1]
                fill_src = src
                res = measure_drift(ref, edit, str(fit), float(max_zoom) / 100.0, region=bbox)

            mat = res.matrix if res.reliable else eye3
            out = crop_if_shift(edit, mat, w, h, frame, canvas_size)
            cropped = out is not None
            if cropped:
                empty = torch.zeros((h, w), dtype=torch.float32)
            else:
                out, empty = warp_to_source(edit, mat, w, h, str(empty_fill), fill_src, frame, canvas_size)
            if not res.reliable:
                empty = torch.zeros_like(empty)
            imgs.append(out)
            msks.append(empty)
            lines.append(describe_realign(res, float(empty.mean()), res.reliable, cropped))
            advance_progress(prog, idx + 1, frames)

        report = lines[0] if frames == 1 else "\n".join(f"frame {i + 1}: {ln}" for i, ln in enumerate(lines))
        return (torch.stack(imgs).to(device=edited.device, dtype=edited.dtype), torch.stack(msks).to(edited.device), report)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_RealignSource": FrameCraftRealignSource}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_RealignSource": "Realign to Source ◈"}
