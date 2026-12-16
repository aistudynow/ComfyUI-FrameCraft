"""Touch & Brush Mask ◈ — interactive click, magic-wand, brush, and SAM3 mask composer."""

from __future__ import annotations

from collections import deque
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from ._preview_helpers import preview_payload, temp_prefix

IF_NOTHING_MODES = ("empty mask", "stop the run")


def parse_touch_items(touches_json: str) -> dict:
    raw = str(touches_json or "").strip()
    if not raw:
        return {"items": []}
    try:
        data = json.loads(raw)
    except ValueError:
        return {"items": []}
    if isinstance(data, list):
        return {"items": [x for x in data if isinstance(x, dict)]}
    if isinstance(data, dict):
        items = data.get("items") or data.get("touches") or []
        return {"key": data.get("key"), "items": [x for x in items if isinstance(x, dict)]}
    return {"items": []}


def _wand_flood(rgb_np: np.ndarray, x: int, y: int, tolerance: float) -> np.ndarray:
    """Fast BFS perceptual-color region select seeded at (x, y)."""
    h, w, _ = rgb_np.shape
    x = max(0, min(w - 1, int(x)))
    y = max(0, min(h - 1, int(y)))
    seed = rgb_np[y, x]
    tol_sq = (max(0.01, float(tolerance)) * 1.732) ** 2
    out = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque([(y, x)])
    out[y, x] = True
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not out[ny, nx]:
                diff = rgb_np[ny, nx] - seed
                if float(diff[0] * diff[0] + diff[1] * diff[1] + diff[2] * diff[2]) <= tol_sq:
                    out[ny, nx] = True
                    q.append((ny, nx))
    return out


def _paint_stroke_layer(width: int, height: int, points: list, radius: float) -> np.ndarray:
    img = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(img)
    r = max(1.0, float(radius))
    pts = [(float(p[0]) * width, float(p[1]) * height) for p in points if isinstance(p, (list, tuple)) and len(p) >= 2]
    if len(pts) == 1:
        x, y = pts[0]
        draw.ellipse((x - r, y - r, x + r, y + r), fill=255)
    elif len(pts) >= 2:
        draw.line(pts, fill=255, width=max(1, int(round(r * 2))))
        for x, y in pts:
            draw.ellipse((x - r, y - r, x + r, y + r), fill=255)
    return np.asarray(img, dtype=np.float32) / 255.0


def _try_sam3_detect(frame, model, clip, word: str | None = None, point: tuple[float, float] | None = None):
    nodes_map = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    if not isinstance(nodes_map, dict) or model is None:
        return None
    det = nodes_map.get("SAM3Detect")
    if det is None or not hasattr(det, "execute"):
        return None
    try:
        if word and clip is not None:
            enc = nodes_map.get("CLIPTextEncode")
            cond = enc().encode(clip, str(word))[0] if enc else None
            if cond is not None:
                res = det.execute(model=model, image=frame, text_cond=cond, threshold=0.5)
                return res.result[0][0].detach().cpu().numpy() > 0.5
        if point is not None:
            px, py = point
            res = det.execute(model=model, image=frame, positive_points=json.dumps([{"x": px, "y": py}]), threshold=0.5)
            return res.result[0][0].detach().cpu().numpy() > 0.5
    except Exception:
        return None
    return None


def _morph_refine(mask_np: np.ndarray, grow: int, soften: float, smooth: int, fill_holes: bool) -> np.ndarray:
    m = np.clip(mask_np, 0.0, 1.0)
    pil = Image.fromarray(np.round(m * 255.0).astype(np.uint8), mode="L")
    if smooth > 0:
        k = max(3, int(smooth) * 2 + 1)
        if k % 2 == 0:
            k += 1
        pil = pil.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))
    if fill_holes:
        arr = np.asarray(pil, dtype=np.uint8) > 127
        h, w = arr.shape
        bg = np.zeros_like(arr)
        q: deque[tuple[int, int]] = deque()
        for y in range(h):
            for x in (0, w - 1):
                if not arr[y, x] and not bg[y, x]:
                    bg[y, x] = True
                    q.append((y, x))
        for x in range(w):
            for y in (0, h - 1):
                if not arr[y, x] and not bg[y, x]:
                    bg[y, x] = True
                    q.append((y, x))
        while q:
            cy, cx = q.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not arr[ny, nx] and not bg[ny, nx]:
                    bg[ny, nx] = True
                    q.append((ny, nx))
        pil = Image.fromarray((~bg).astype(np.uint8) * 255, mode="L")
    if grow != 0:
        k = max(3, abs(int(grow)) * 2 + 1)
        if k % 2 == 0:
            k += 1
        pil = pil.filter(ImageFilter.MaxFilter(k) if grow > 0 else ImageFilter.MinFilter(k))
    if soften > 0.0:
        pil = pil.filter(ImageFilter.GaussianBlur(radius=float(soften)))
    return np.asarray(pil, dtype=np.float32) / 255.0


class FrameCraftTouchMask:
    CATEGORY = "◈ FrameCraft/Mask"
    DESCRIPTION = (
        "Interactive point-click, magic-wand, brush, and optional SAM3 prompt mask builder right on the node face. "
        "Works standalone for brush strokes and color-wand picks, or leverages wired SAM3 MODEL/CLIP for smart object segmentation."
    )
    SEARCH_ALIASES = ["touch mask", "mask by touch", "brush mask", "magic wand", "sam3", "point mask", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source BHWC image."}),
                "touches": ("STRING", {"default": "", "multiline": False, "tooltip": "Serialized interactive clicks, strokes, and words."}),
                "grow": ("INT", {"default": 0, "min": -128, "max": 256, "step": 1, "tooltip": "Grow or shrink selection."}),
                "soften": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 100.0, "step": 0.5, "tooltip": "Edge feather blur radius."}),
                "smooth": ("INT", {"default": 0, "min": 0, "max": 64, "step": 1, "tooltip": "Morphological edge smoothing."}),
                "fill_holes": ("BOOLEAN", {"default": False, "tooltip": "Fill enclosed holes inside selection."}),
                "if_nothing": (list(IF_NOTHING_MODES), {"default": IF_NOTHING_MODES[0], "tooltip": "Behavior when no picks exist."}),
            },
            "optional": {
                "model": ("MODEL", {"tooltip": "Optional SAM 3 MODEL for point/word segmentation."}),
                "clip": ("CLIP", {"tooltip": "Optional SAM 3 CLIP for word queries."}),
                "wand_tolerance": ("FLOAT", {"default": 0.14, "min": 0.02, "max": 0.6, "step": 0.01, "tooltip": "Color tolerance when clicking without SAM 3."}),
                "invert": ("BOOLEAN", {"default": False, "tooltip": "Invert output mask."}),
            },
        }

    RETURN_TYPES = ("MASK", "IMAGE", "STRING")
    RETURN_NAMES = ("mask", "cut_out", "names")
    OUTPUT_TOOLTIPS = ("Final BHW float mask.", "RGBA cutout over transparency.", "Picked word labels.")
    FUNCTION = "pick"

    def __init__(self):
        self._prefix = temp_prefix("touch_mask")

    def pick(
        self,
        image,
        touches: str = "",
        grow: int = 0,
        soften: float = 0.0,
        smooth: int = 0,
        fill_holes: bool = False,
        if_nothing: str = "empty mask",
        model=None,
        clip=None,
        wand_tolerance: float = 0.14,
        invert: bool = False,
    ):
        import torch

        if getattr(image, "ndim", 0) != 4 or image.shape[0] < 1:
            raise ValueError("Touch Mask expected a non-empty BHWC IMAGE tensor.")
        b, h, w, _ = image.shape
        parsed = parse_touch_items(touches)
        items = parsed.get("items", [])

        if not items and if_nothing == "stop the run":
            raise ValueError("Touch Mask has no clicks, brush strokes, or tags yet.")

        masks_out = []
        names: list[str] = []
        for item in items:
            if item.get("kind") == "word" and item.get("word") and item.get("add", True):
                wd = str(item["word"]).strip()
                if wd and wd not in names:
                    names.append(wd)

        for idx in range(b):
            frame_t = image[idx : idx + 1]
            rgb = frame_t[0, ..., :3].detach().float().cpu().numpy()
            accum = np.zeros((h, w), dtype=np.float32)

            for item in items:
                kind = item.get("kind", "paint")
                add = item.get("add", True) is not False
                layer = None
                if kind == "paint":
                    pts = item.get("points") or []
                    rad = float(item.get("radius", max(4.0, min(w, h) * 0.03)))
                    if rad <= 1.0:
                        rad = max(2.0, rad * max(w, h))
                    layer = _paint_stroke_layer(w, h, pts, rad)
                elif kind == "point":
                    px = float(item.get("x", 0.5)) * w
                    py = float(item.get("y", 0.5)) * h
                    sam = _try_sam3_detect(frame_t, model, clip, point=(px, py))
                    if sam is not None:
                        layer = sam.astype(np.float32)
                    else:
                        layer = _wand_flood(rgb, round(px), round(py), wand_tolerance).astype(np.float32)
                elif kind == "word" and item.get("word"):
                    sam = _try_sam3_detect(frame_t, model, clip, word=str(item["word"]))
                    if sam is not None:
                        layer = sam.astype(np.float32)

                if layer is not None:
                    accum = np.maximum(accum, layer) if add else np.clip(accum - layer, 0.0, 1.0)

            if float(accum.max()) > 0.0:
                accum = _morph_refine(accum, int(grow), float(soften), int(smooth), bool(fill_holes))
            if invert:
                accum = 1.0 - accum
            masks_out.append(torch.from_numpy(np.clip(accum, 0.0, 1.0)))

        mask_tensor = torch.stack(masks_out, dim=0).to(device=image.device, dtype=torch.float32)
        rgba = torch.cat((image[..., :3].float().clamp(0.0, 1.0), mask_tensor.unsqueeze(-1)), dim=-1)
        payload = preview_payload(image[0:1], self._prefix, "Touch Mask", (mask_tensor, rgba, ", ".join(names)))
        payload["ui"]["fc_touch_meta"] = [{"w": int(w), "h": int(h), "names": names}]
        return payload


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_TouchMask": FrameCraftTouchMask}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_TouchMask": "Touch & Brush Mask ◈"}
