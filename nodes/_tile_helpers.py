"""Tile planning, overlap feathering, and LAB regression color consistency."""

from __future__ import annotations

import math
from ._resize_helpers import snap_multiple


def plan_tiles(
    width: int,
    height: int,
    megapixels: float,
    tile_megapixels: float,
    overlap: int,
    multiple: int,
    max_growth: float,
) -> dict:
    """Compute final output dimensions, redraw dimensions, and overlapping tile boxes."""
    src_mp = (width * height) / 1_048_576.0
    target_mp = src_mp if megapixels <= 0.0 else float(megapixels)
    scale_out = math.sqrt(target_mp / max(1e-6, src_mp))
    res_w = snap_multiple(max(16, round(width * scale_out)), multiple)
    res_h = snap_multiple(max(16, round(height * scale_out)), multiple)

    capped_mp = min(target_mp, src_mp * max(1.0, float(max_growth)))
    scale_red = math.sqrt(capped_mp / max(1e-6, src_mp))
    red_w = snap_multiple(max(16, round(width * scale_red)), multiple)
    red_h = snap_multiple(max(16, round(height * scale_red)), multiple)

    tile_area = max(0.25, float(tile_megapixels)) * 1_048_576.0
    if red_w * red_h <= tile_area * 1.1:
        boxes = [(0, 0, red_w, red_h)]
        return {
            "result": (res_w, res_h),
            "redraw": (red_w, red_h),
            "tile": (red_w, red_h),
            "boxes": boxes,
        }

    aspect = red_w / max(1, red_h)
    tile_w = snap_multiple(max(64, round(math.sqrt(tile_area * aspect))), multiple)
    tile_h = snap_multiple(max(64, round(tile_area / max(1, tile_w))), multiple)
    tile_w = min(tile_w, red_w)
    tile_h = min(tile_h, red_h)
    ov = max(0, min(int(overlap), min(tile_w, tile_h) // 2))

    def _starts(total: int, span: int) -> list[int]:
        if total <= span:
            return [0]
        stride = max(multiple, span - ov)
        positions = list(range(0, total - span + 1, stride))
        if positions[-1] + span < total:
            positions.append(total - span)
        return positions

    xs = _starts(red_w, tile_w)
    ys = _starts(red_h, tile_h)
    boxes = [(x, y, x + tile_w, y + tile_h) for y in ys for x in xs]
    return {
        "result": (res_w, res_h),
        "redraw": (red_w, red_h),
        "tile": (tile_w, tile_h),
        "boxes": boxes,
    }


def describe_plan(plan: dict) -> str:
    rw, rh = plan["redraw"]
    ow, oh = plan["result"]
    n = len(plan["boxes"])
    tw, th = plan["tile"]
    if n == 1:
        return f"Single tile ({rw}x{rh}) -> output {ow}x{oh}."
    return f"{n} overlapping tiles ({tw}x{th} each) across {rw}x{rh} -> output {ow}x{oh}."
