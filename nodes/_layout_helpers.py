"""Layout Canvas geometry, prompt elements, rotated mask scanlines, and Indigo preview."""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any

DIM_MIN = 64
DIM_MAX = 16384
DIM_STEP = 16
DEFAULT_SIZE = 1024
MAX_COLORS = 5
ANGLE_LIMIT = 90.0
TILT_FROM = 2.0
EMPTY_LAYOUT = '{"v": 1, "boxes": []}'
PREVIEW_LONG_EDGE = 1024
PREVIEW_DIM = 0.45
PLAIN_BOX = (108, 123, 255)  # FrameCraft Indigo (#6c7bff)
EMPTY_CANVAS = (21, 24, 34)  # FrameCraft Indigo-slate card (#151822)


def _num(val: Any) -> float | None:
    if isinstance(val, bool):
        return None
    try:
        n = float(val)
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) else None


def read_angle(val: Any) -> float:
    n = _num(val)
    if n is None:
        return 0.0
    if abs(n) > ANGLE_LIMIT:
        n = (n + 180.0) % 360.0 - 180.0
        if n > ANGLE_LIMIT:
            n -= 180.0
        elif n < -ANGLE_LIMIT:
            n += 180.0
    return n + 0.0


def _region(x: float, y: float, w: float, h: float, kind: Any, text: Any, desc: Any, palette: Any) -> dict:
    cols = list(palette.values()) if isinstance(palette, dict) else (palette if isinstance(palette, (list, tuple)) else [])
    return {
        "x": x, "y": y, "w": w, "h": h,
        "type": "text" if kind == "text" else "obj",
        "text": "" if text is None else str(text),
        "desc": "" if desc is None else str(desc),
        "palette": [c for c in cols if isinstance(c, str) and c],
    }


def parse_layout(value: Any, width: int = DEFAULT_SIZE, height: int = DEFAULT_SIZE) -> tuple[list[dict], str]:
    if value is None:
        return [], ""
    data = value
    if isinstance(value, str):
        txt = value.strip()
        if not txt:
            return [], ""
        try:
            data = json.loads(txt)
        except ValueError as exc:
            raise ValueError("Layout Canvas: invalid JSON layout string.") from exc
    if isinstance(data, list):
        return regions_from_pixel_boxes(data, width, height), ""
    if not isinstance(data, dict):
        raise ValueError("Layout Canvas: layout must be a JSON object.")
    regions = []
    for item in data.get("boxes") if isinstance(data.get("boxes"), list) else []:
        if not isinstance(item, dict):
            continue
        nums = [_num(item.get(k)) for k in ("x", "y", "w", "h")]
        if any(n is None for n in nums):
            continue
        reg = _region(*nums, item.get("type"), item.get("text", ""), item.get("desc", ""), item.get("palette", []))
        ang = read_angle(item.get("angle"))
        if ang:
            reg["angle"] = ang
        regions.append(reg)
    applied = data.get("from_input")
    return regions, applied if isinstance(applied, str) else ""


def regions_from_pixel_boxes(boxes: Any, width: int, height: int) -> list[dict]:
    if not isinstance(boxes, list):
        return []
    aw, ah = width or 1, height or 1
    out = []
    for box in boxes:
        if not isinstance(box, dict):
            continue
        nums = [_num(box.get(k, 0)) for k in ("x", "y", "width", "height")]
        if any(n is None for n in nums):
            continue
        x, y, w, h = nums
        meta = box.get("metadata") if isinstance(box.get("metadata"), dict) else {}
        out.append(_region(x / aw, y / ah, w / aw, h / ah, meta.get("type", "obj"), meta.get("text", ""), meta.get("desc", ""), meta.get("palette", [])))
    return out


def boxes_from_input(data: Any, width: int, height: int) -> list[dict]:
    if data is None or (isinstance(data, str) and not data.strip()):
        return []
    if isinstance(data, str):
        data = json.loads(data)
    items = [data] if isinstance(data, dict) else (data[0] if isinstance(data, list) and data and isinstance(data[0], list) else (data if isinstance(data, list) else []))
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        if isinstance(item.get("bbox"), (list, tuple)) and len(item["bbox"]) == 4:
            top, left, bottom, right = (float(v) / 1000.0 for v in item["bbox"])
            kind = "text" if item.get("type") == "text" else "obj"
            out.append({
                "x": round(min(left, right) * width), "y": round(min(top, bottom) * height),
                "width": round(abs(right - left) * width), "height": round(abs(bottom - top) * height),
                "metadata": {"type": kind, "text": item.get("text", "") if kind == "text" else "", "desc": item.get("desc", ""), "palette": item.get("color_palette", []) or []},
            })
        elif all(k in item for k in ("x", "y", "width", "height")):
            box = {"x": item["x"], "y": item["y"], "width": item["width"], "height": item["height"]}
            if isinstance(item.get("metadata"), dict):
                box["metadata"] = item["metadata"]
            out.append(box)
    return out


def input_fingerprint(data: Any) -> str:
    txt = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True, default=str)
    return hashlib.sha256(txt.encode("utf-8")).hexdigest()[:16]


def angle_of(region: Any) -> float:
    return read_angle(region.get("angle")) if isinstance(region, dict) else 0.0


def box_corners(region: dict, width: float, height: float) -> list[tuple[float, float]]:
    x, y, w, h = region.get("x", 0.0), region.get("y", 0.0), region.get("w", 0.0), region.get("h", 0.0)
    if w < 0:
        x, w = x + w, -w
    if h < 0:
        y, h = y + h, -h
    cx, cy = (x + w / 2) * width, (y + h / 2) * height
    hw, hh = w * width / 2, h * height / 2
    ang = angle_of(region)
    cos, sin = (0.0, math.copysign(1.0, ang)) if abs(ang) == ANGLE_LIMIT else (math.cos(math.radians(ang)), math.sin(math.radians(ang)))
    return [(cx + u * hw * cos - v * hh * sin, cy + u * hw * sin + v * hh * cos) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def _turned_extent(region: dict, shape: tuple[float, float]) -> tuple[float, float, float, float]:
    aw, ah = (max(1.0, float(s)) for s in shape)
    pts = box_corners(region, aw, ah)
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs) / aw, min(ys) / ah, max(xs) / aw, max(ys) / ah


def bounding_boxes(regions: list[dict], width: int, height: int, shape: tuple[float, float] | None = None) -> list:
    shape = shape or (width, height)
    frame = []
    for r in regions:
        if angle_of(r):
            l, t, ri, b = (min(1.0, max(0.0, v)) for v in _turned_extent(r, shape))
            x0, y0 = round(l * width), round(t * height)
            frame.append({"x": x0, "y": y0, "width": round(ri * width) - x0, "height": round(b * height) - y0})
        else:
            x, y, w, h = r["x"], r["y"], r["w"], r["h"]
            if w < 0:
                x, w = x + w, -w
            if h < 0:
                y, h = y + h, -h
            frame.append({"x": round(x * width), "y": round(y * height), "width": round(w * width), "height": round(h * height)})
    return [frame] if frame else []


def _on_grid(val: float) -> int:
    return max(0, min(1000, round(val * 1000)))


def prompt_elements(regions: list[dict], shape: tuple[float, float] | None = None) -> list[dict]:
    shape = shape or (1.0, 1.0)
    out = []
    for r in regions:
        kind = "text" if r.get("type") == "text" else "obj"
        if angle_of(r):
            l, t, ri, b = _turned_extent(r, shape)
            bbox = [_on_grid(t), _on_grid(l), _on_grid(b), _on_grid(ri)]
        else:
            t, l, b, ri = _on_grid(r["y"]), _on_grid(r["x"]), _on_grid(r["y"] + r["h"]), _on_grid(r["x"] + r["w"])
            bbox = [min(t, b), min(l, ri), max(t, b), max(l, ri)]
        desc = r.get("desc", "")
        ang = read_angle(r.get("angle")) if kind == "text" else 0.0
        if abs(ang) >= TILT_FROM:
            way = "downhill" if ang > 0 else "uphill"
            tilt = f"tilted about {math.floor(abs(ang) + 0.5)} degrees, running {way} to the right"
            if tilt not in desc.lower():
                desc = f"{desc.rstrip(',;:. ')} , {tilt}".replace(" ,", ",") if desc.strip() else tilt
        el: dict[str, Any] = {"type": kind, "bbox": bbox}
        if kind == "text":
            el["text"] = r.get("text", "")
        el["desc"] = desc
        cols = [c.upper() for c in r.get("palette", []) if isinstance(c, str) and c][:MAX_COLORS]
        if cols:
            el["color_palette"] = cols
        out.append(el)
    return out


def placement_prompt(regions: list[dict], shape: tuple[float, float] | None = None) -> str:
    shape = shape or (1.0, 1.0)
    lines = []
    for r in regions:
        l, t, ri, b = _turned_extent(r, shape) if angle_of(r) else (*sorted((r["x"], r["x"] + r["w"]))[0:1], *sorted((r["y"], r["y"] + r["h"]))[0:1], *sorted((r["x"], r["x"] + r["w"]))[1:2], *sorted((r["y"], r["y"] + r["h"]))[1:2])
        pl, pt, pr, pb = (round(min(1.0, max(0.0, v)) * 100) for v in (l, t, ri, b))
        v = "top" if pb < 40 else ("bottom" if pt > 60 else "middle")
        h = "left" if pr < 55 else ("right" if pl > 45 else "center")
        pos = "center" if (v, h) == ("middle", "center") else f"{v} {h}"
        where = f"{pos}, from {pl}% to {pr}% across and {pt}% to {pb}% down"
        desc = str(r.get("desc") or "").strip().rstrip(".,;:")
        txt = str(r.get("text") or "").strip() if r.get("type") == "text" else ""
        if txt:
            s = f'The words "{txt}" in {desc}, placed {where}.' if desc else f'The words "{txt}", placed {where}.'
        elif desc:
            s = f"{desc[:1].upper()}{desc[1:]}, placed {where}."
        else:
            continue
        lines.append(s)
    return " ".join(lines)


def h3_layout_prompt(regions: list[dict], shape: tuple[float, float] | None = None, scene: bool = False) -> str:
    shape = shape or (1.0, 1.0)
    parts = ["In <Picture 1>,"] if scene else []
    for idx, r in enumerate(regions, start=1):
        desc = str(r.get("desc") or "").strip().rstrip(".,;:")
        txt = str(r.get("text") or "").strip() if r.get("type") == "text" else ""
        label = f'text "{txt}"' if txt else (desc or f"region {idx}")
        l, t, ri, b = _turned_extent(r, shape) if angle_of(r) else (r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"])
        cx, cy = round(((l + ri) / 2) * 100), round(((t + b) / 2) * 100)
        parts.append(f"{label} centered around {cx}% across and {cy}% down.")
    return " ".join(parts).strip()


def canvas_boxes(regions: list[dict]) -> list[dict]:
    keys = ("x", "y", "w", "h", "type", "text", "desc", "palette")
    return [{k: r[k] for k in keys} | ({"angle": r["angle"]} if r.get("angle") else {}) for r in regions]


def mask_rects(regions: list[dict], width: int, height: int) -> list[tuple[int, int, int, int]]:
    out = []
    for r in regions:
        if angle_of(r):
            continue
        x0, x1 = sorted((r["x"], r["x"] + r["w"]))
        y0, y1 = sorted((r["y"], r["y"] + r["h"]))
        l, t = max(0, min(width, round(x0 * width))), max(0, min(height, round(y0 * height)))
        ri, b = max(l, min(width, round(x1 * width))), max(t, min(height, round(y1 * height)))
        if ri > l and b > t:
            out.append((l, t, ri, b))
    return out


def turned_mask_rows(regions: list[dict], width: int, height: int) -> list[tuple[int, int, int]]:
    rows = []
    for r in regions:
        if not angle_of(r):
            continue
        pts = box_corners(r, width, height)
        ys = [p[1] for p in pts]
        top, bot = max(0, int(math.floor(min(ys)))), min(height - 1, int(math.ceil(max(ys))))
        edges = list(zip(pts, pts[1:] + pts[:1]))
        for row in range(top, bot + 1):
            cy = row + 0.5
            xs = [
                ax + (cy - ay) * (bx - ax) / (by - ay)
                for (ax, ay), (bx, by) in edges
                if min(ay, by) <= cy < max(ay, by) and abs(by - ay) > 1e-9
            ]
            if len(xs) >= 2:
                f, e = max(0, math.ceil(min(xs) - 0.5)), min(width, math.ceil(max(xs) - 0.5))
                if e > f:
                    rows.append((row, f, e))
    return rows


def render_layout_preview(regions: list[dict], width: int, height: int, background=None, shape=None):
    from PIL import Image, ImageDraw, ImageEnhance, ImageFont

    s = min(1.0, PREVIEW_LONG_EDGE / max(int(width), int(height), 1))
    sz = (max(1, round(width * s)), max(1, round(height * s)))
    base = ImageEnhance.Brightness(background.convert("RGB").resize(sz, Image.Resampling.LANCZOS)).enhance(PREVIEW_DIM) if background is not None else Image.new("RGB", sz, EMPTY_CANVAS)
    pic = base.convert("RGBA")
    draw = ImageDraw.Draw(pic)
    try:
        font = ImageFont.load_default(max(11, round(sz[1] / 48)))
    except TypeError:
        font = ImageFont.load_default()
    for idx, r in enumerate(regions, 1):
        col = PLAIN_BOX
        for c in r.get("palette") or []:
            h = c.strip().lstrip("#") if isinstance(c, str) else ""
            if len(h) == 6:
                try:
                    col = tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))
                    break
                except ValueError:
                    pass
        pts = box_corners(r, sz[0], sz[1])
        draw.polygon(pts, fill=col + (48,), outline=col + (255,), width=max(2, round(min(sz) / 320)))
        draw.text((max(4, pts[0][0] + 4), max(4, pts[0][1] + 4)), f"{idx}", font=font, fill=(245, 247, 252, 255))
    return pic.convert("RGB")
