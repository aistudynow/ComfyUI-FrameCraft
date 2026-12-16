"""Tile Split ◈ and Tile Merge ◈ — tiled upscaling with overlap blending & color stabilization."""

from __future__ import annotations

import sys
import torch
from ._resize_helpers import resample_bhwc
from ._tile_helpers import describe_plan, plan_tiles

STITCHER_KIND = "framecraft_tile_stitcher"


def _core_nodes() -> dict:
    mappings = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    return mappings if isinstance(mappings, dict) else {}


def _model_enlarge(upscale_model, image: torch.Tensor, width: int, height: int) -> torch.Tensor:
    runner = _core_nodes().get("ImageUpscaleWithModel")
    if runner is None or not hasattr(runner, "execute"):
        raise RuntimeError("Tile Split could not find ComfyUI's ImageUpscaleWithModel node.")
    for _ in range(4):
        if image.shape[2] >= width and image.shape[1] >= height:
            break
        prev = image.shape[1:3]
        image = runner.execute(upscale_model=upscale_model, image=image).result[0][..., :3]
        if image.shape[1] <= prev[0] or image.shape[2] <= prev[1]:
            break
    return image


def _ramp(length: int, rise: int, fall: int) -> torch.Tensor:
    weights = torch.ones(length, dtype=torch.float32)
    rise = max(0, min(int(rise), length))
    fall = max(0, min(int(fall), length))
    if rise:
        weights[:rise] = torch.arange(1, rise + 1, dtype=torch.float32) / (rise + 1)
    if fall:
        weights[length - fall :] *= torch.arange(fall, 0, -1, dtype=torch.float32) / (fall + 1)
    return weights


def _shared(starts: list[int], size: int, start: int) -> tuple[int, int]:
    idx = starts.index(start)
    before = starts[idx - 1] + size - start if idx > 0 else 0
    after = start + size - starts[idx + 1] if idx + 1 < len(starts) else 0
    return max(0, before), max(0, after)


def _match_tile_colors(tile: torch.Tensor, ref: torch.Tensor, strength: float) -> torch.Tensor:
    if strength <= 0.0:
        return tile
    t_mean = tile.mean(dim=(1, 2), keepdim=True)
    r_mean = ref.mean(dim=(1, 2), keepdim=True)
    t_std = tile.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
    r_std = ref.std(dim=(1, 2), keepdim=True).clamp_min(1e-4)
    gain = (r_std / t_std).clamp(0.5, 2.0)
    matched = ((tile - t_mean) * gain + r_mean).clamp(0.0, 1.0)
    return tile + (matched - tile) * strength


class FrameCraftTileSplit:
    CATEGORY = "◈ FrameCraft/Upscale"
    DESCRIPTION = (
        "Plans a high-resolution megapixel output and slices the image into overlapping tiles "
        "that pass sequentially into your sampler, then reassemble cleanly in Tile Merge ◈."
    )
    SEARCH_ALIASES = ["tile split", "tiled upscale", "split tiles", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source image to upscale and split into tiles."}),
                "megapixels": ("FLOAT", {"default": 4.0, "min": 0.0, "max": 64.0, "step": 0.5, "tooltip": "Target output size in megapixels (0 keeps source size)."}),
            },
            "optional": {
                "upscale_model": ("UPSCALE_MODEL", {"tooltip": "Optional pre-upscale model before tiling."}),
                "tile_megapixels": ("FLOAT", {"default": 2.0, "min": 0.25, "max": 16.0, "step": 0.25, "tooltip": "Max size per tile."}),
                "overlap": ("INT", {"default": 128, "min": 0, "max": 1024, "step": 8, "tooltip": "Overlap strip width between adjacent tiles."}),
                "multiple": ("INT", {"default": 32, "min": 1, "max": 256, "step": 1, "tooltip": "Tile size multiple."}),
                "max_growth": ("FLOAT", {"default": 8.0, "min": 1.0, "max": 64.0, "step": 0.5, "tooltip": "Max redraw growth factor relative to input."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "FRAMECRAFT_TILE_STITCHER", "IMAGE", "INT", "INT", "STRING")
    RETURN_NAMES = ("tiles", "stitcher", "before", "width", "height", "report")
    OUTPUT_IS_LIST = (True, False, False, False, False, False)
    OUTPUT_TOOLTIPS = ("List of overlapping tiles.", "Stitcher for Tile Merge ◈.", "Plain upscaled reference.", "Final width.", "Final height.", "Plan summary.")
    FUNCTION = "split"

    def split(self, image, megapixels, upscale_model=None, tile_megapixels=2.0, overlap=128, multiple=32, max_growth=8.0):
        src = image[..., :3].float()
        h, w = int(src.shape[1]), int(src.shape[2])
        plan = plan_tiles(w, h, float(megapixels), float(tile_megapixels), int(overlap), int(multiple), float(max_growth))
        rw, rh = plan["redraw"]
        ow, oh = plan["result"]
        enlarged = _model_enlarge(upscale_model, src, rw, rh) if (upscale_model is not None and rw * rh > w * h * 1.05) else src
        base = resample_bhwc(enlarged, rw, rh, "lanczos")
        before = resample_bhwc(src, ow, oh, "lanczos")
        tiles = [base[:, top:bot, left:right, :].contiguous() for left, top, right, bot in plan["boxes"]]
        stitcher = {"kind": STITCHER_KIND, "version": 1, "plan": plan, "tiles": [t.cpu() for t in tiles]}
        return (tiles, stitcher, before, ow, oh, describe_plan(plan))


class FrameCraftTileMerge:
    CATEGORY = "◈ FrameCraft/Upscale"
    DESCRIPTION = "Reassembles redrawn tiles from Tile Split ◈ with smooth overlap ramps and per-tile color stabilization."
    SEARCH_ALIASES = ["tile merge", "tiled upscale stitch", "merge tiles", "framecraft"]
    INPUT_IS_LIST = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "tiles": ("IMAGE", {"tooltip": "Redrawn tile list."}),
                "stitcher": ("FRAMECRAFT_TILE_STITCHER", {"tooltip": "Stitcher from Tile Split ◈."}),
            },
            "optional": {
                "keep_colors": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05, "tooltip": "Color preservation per tile against original."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_IS_LIST = (True,)
    OUTPUT_TOOLTIPS = ("Reassembled high-res image.",)
    FUNCTION = "merge"

    def merge(self, tiles, stitcher, keep_colors=None):
        stitchers = list(stitcher) if isinstance(stitcher, (list, tuple)) else [stitcher]
        if not stitchers or any(not isinstance(s, dict) or s.get("kind") != STITCHER_KIND for s in stitchers):
            raise ValueError("Tile Merge requires the stitcher from Tile Split ◈.")
        strength = keep_colors[0] if isinstance(keep_colors, (list, tuple)) and keep_colors else keep_colors
        strength = 1.0 if strength is None else max(0.0, min(1.0, float(strength)))

        redrawn = [t[..., :3].float().cpu() for t in (tiles if isinstance(tiles, (list, tuple)) else [tiles])]
        counts = [len(s["plan"]["boxes"]) for s in stitchers]
        expected = sum(counts)
        if len(redrawn) == 1 and expected > 1 and redrawn[0].shape[0] % expected == 0:
            redrawn = list(redrawn[0].split(redrawn[0].shape[0] // expected, dim=0))
        if len(redrawn) != expected:
            raise ValueError(f"Tile Merge expected {expected} tiles but got {len(redrawn)}.")

        results = []
        idx = 0
        for item, count in zip(stitchers, counts):
            plan = item["plan"]
            boxes, sources = plan["boxes"], item["tiles"]
            rw, rh = plan["redraw"]
            ow, oh = plan["result"]
            tw, th = plan["tile"]
            lefts, tops = sorted({b[0] for b in boxes}), sorted({b[1] for b in boxes})
            batch = max(t.shape[0] for t in redrawn[idx : idx + count])
            total = torch.zeros((batch, rh, rw, 3), dtype=torch.float32)
            weight = torch.zeros((rh, rw), dtype=torch.float32)
            for tile, ref, (left, top, right, bot) in zip(redrawn[idx : idx + count], sources, boxes):
                tile = resample_bhwc(tile, tw, th, "lanczos")
                tile = _match_tile_colors(tile, ref if ref.shape[0] in (1, tile.shape[0]) else ref[:1], strength)
                sl, sr = _shared(lefts, tw, left)
                st, sb = _shared(tops, th, top)
                mask = _ramp(th, st, sb)[:, None] * _ramp(tw, sl, sr)[None, :]
                total[:, top:bot, left:right, :] += tile * mask[None, :, :, None]
                weight[top:bot, left:right] += mask
            merged = (total / weight.clamp_min(1e-6)[None, :, :, None]).clamp(0.0, 1.0)
            results.append(resample_bhwc(merged, ow, oh, "lanczos"))
            idx += count
        return (results,)


NODE_CLASS_MAPPINGS = {
    "FRAMECRAFT_TileSplit": FrameCraftTileSplit,
    "FRAMECRAFT_TileMerge": FrameCraftTileMerge,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FRAMECRAFT_TileSplit": "Tile Split ◈",
    "FRAMECRAFT_TileMerge": "Tile Merge ◈",
}
