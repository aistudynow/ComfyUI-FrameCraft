"""Strength Curve ◈ — schedule LoRA or conditioning strength over sampling steps."""

from __future__ import annotations

import json

DEFAULT_POINTS = [[0.0, 1.0], [1.0, 1.0]]
CURVE_SAMPLES = 32


def parse_points(raw: str) -> list[tuple[float, float]]:
    try:
        data = json.loads(raw or "[]")
    except Exception:
        return [(0.0, 1.0), (1.0, 1.0)]
    if not isinstance(data, list) or len(data) < 2:
        return [(0.0, 1.0), (1.0, 1.0)]
    pts: list[tuple[float, float]] = []
    for item in data:
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            x = max(0.0, min(1.0, float(item[0])))
            y = max(0.0, min(1.0, float(item[1])))
            pts.append((x, y))
    if len(pts) < 2:
        return [(0.0, 1.0), (1.0, 1.0)]
    pts.sort(key=lambda p: p[0])
    return pts


def evaluate_curve(points: list[tuple[float, float]], low: float, high: float, samples: int = CURVE_SAMPLES) -> list[float]:
    n = max(2, int(samples))
    out: list[float] = []
    for i in range(n):
        t = i / (n - 1)
        if t <= points[0][0]:
            y = points[0][1]
        elif t >= points[-1][0]:
            y = points[-1][1]
        else:
            y = points[-1][1]
            for idx in range(len(points) - 1):
                x0, y0 = points[idx]
                x1, y1 = points[idx + 1]
                if x0 <= t <= x1:
                    span = x1 - x0
                    alpha = 0.0 if span <= 1e-6 else (t - x0) / span
                    # Smoothstep ease between control points for pleasant step transitions.
                    alpha_smooth = alpha * alpha * (3.0 - 2.0 * alpha)
                    y = y0 + (y1 - y0) * alpha_smooth
                    break
        out.append(round(low + (high - low) * y, 5))
    return out


class FrameCraftStrengthCurve:
    CATEGORY = "◈ FrameCraft/Models"
    DESCRIPTION = (
        "Draws a smooth strength curve across sampling steps (e.g. fade a style LoRA out near "
        "the end so fine details finish cleanly). Outputs a FLOATS schedule for LoRA Stack ◈."
    )
    SEARCH_ALIASES = ["strength curve", "lora schedule", "step curve", "floats", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "high": ("FLOAT", {"default": 1.0, "min": -4.0, "max": 4.0, "step": 0.05, "tooltip": "Strength at top of curve box."}),
                "low": ("FLOAT", {"default": 0.0, "min": -4.0, "max": 4.0, "step": 0.05, "tooltip": "Strength at bottom of curve box."}),
                "points": ("STRING", {"default": json.dumps(DEFAULT_POINTS), "multiline": False, "tooltip": "Serialized curve control points."}),
            },
        }

    RETURN_TYPES = ("FLOATS",)
    RETURN_NAMES = ("curve",)
    OUTPUT_TOOLTIPS = ("List of sampled curve weights across steps.",)
    FUNCTION = "build_curve"

    def build_curve(self, high: float, low: float, points: str):
        pts = parse_points(points)
        return (evaluate_curve(pts, float(low), float(high)),)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_StrengthCurve": FrameCraftStrengthCurve}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_StrengthCurve": "Strength Curve ◈"}
