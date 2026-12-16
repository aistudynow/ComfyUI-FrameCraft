"""LoRA Stack helpers: JSON parsing, file resolution by basename, dynamic row weights, and triggers."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re

from ._execution_helpers import warn_once

try:
    import folder_paths
except ImportError:
    folder_paths = None

MISSING_MODES = ("error", "skip")
_ROW_KEY_RE = re.compile(r"^strength_([A-Za-z0-9_-]{1,32})$")
_NOTED: set[str] = set()


def is_row_strength_input(name: str) -> bool:
    return bool(_ROW_KEY_RE.match(str(name)))


def parse_lora_stack(raw: str) -> list[dict]:
    try:
        data = json.loads(raw or "[]")
    except Exception as exc:
        raise ValueError("LoRA list must be valid JSON.") from exc
    if not isinstance(data, list):
        raise ValueError("LoRA list must be a JSON array.")
    rows: list[dict] = []
    for idx, item in enumerate(data):
        if not isinstance(item, dict):
            continue
        lora = str(item.get("lora") or "").strip()
        if not lora:
            continue
        rows.append({
            "id": str(item.get("id") or f"r{idx}"),
            "lora": lora,
            "enabled": bool(item.get("enabled", True)),
            "strength_model": float(item.get("strength_model", item.get("strength", 1.0))),
            "strength_clip": float(item.get("strength_clip", item.get("strength", 1.0))),
            "curve": bool(item.get("curve", False)),
            "triggers": [str(t).strip() for t in (item.get("triggers") or []) if str(t).strip()],
        })
    return rows


def apply_linked_strengths(rows: list[dict], linked: dict) -> list[dict]:
    out = [dict(r) for r in rows]
    for row in out:
        key = f"strength_{row['id']}"
        if key in linked and linked[key] is not None:
            val = float(linked[key])
            base = row["strength_model"]
            ratio = (row["strength_clip"] / base) if abs(base) > 1e-6 else 1.0
            row["strength_model"] = val
            row["strength_clip"] = val * ratio
    return out


def resolve_lora_path(name: str) -> Path | None:
    if folder_paths is None:
        return None
    direct = folder_paths.get_full_path("loras", name)
    if direct and Path(direct).is_file():
        return Path(direct)
    target_base = Path(name.replace("\\", "/")).name.casefold()
    matches = [
        candidate for candidate in folder_paths.get_filename_list("loras")
        if Path(candidate.replace("\\", "/")).name.casefold() == target_base
    ]
    if len(matches) == 1:
        found = folder_paths.get_full_path("loras", matches[0])
        if found and Path(found).is_file():
            return Path(found)
    return None


def missing_lora_rows(rows: list[dict]) -> list[tuple[str, str]]:
    if folder_paths is None:
        return []
    missing: list[tuple[str, str]] = []
    for row in rows:
        if not row["enabled"]:
            continue
        if resolve_lora_path(row["lora"]) is None:
            missing.append((row["lora"], "file not found in models/loras"))
    return missing


def stack_fingerprint(rows: list[dict]) -> str:
    payload = []
    for r in rows:
        if not r["enabled"]:
            continue
        path = resolve_lora_path(r["lora"])
        stat = path.stat() if path else None
        payload.append((r["lora"], r["strength_model"], r["strength_clip"], r["curve"], stat.st_mtime_ns if stat else 0))
    return hashlib.sha256(json.dumps(payload).encode("utf-8")).hexdigest()


def collect_trigger_words(rows: list[dict], separator: str = ", ") -> str:
    seen: set[str] = set()
    ordered: list[str] = []
    for row in rows:
        if not row["enabled"]:
            continue
        for word in row.get("triggers", []):
            low = word.casefold()
            if low not in seen:
                seen.add(low)
                ordered.append(word)
    return separator.join(ordered)


def _sample_schedule(curve, ratio: float) -> float:
    if not curve:
        return 1.0
    pos = max(0.0, min(1.0, ratio)) * (len(curve) - 1)
    lo = int(pos)
    hi = min(len(curve) - 1, lo + 1)
    frac = pos - lo
    return float(curve[lo]) * (1.0 - frac) + float(curve[hi]) * frac


def apply_lora_stack(model, clip, rows: list[dict], on_missing: str = "error", missing_out: list | None = None, curve=None):
    import comfy.sd
    import comfy.utils

    cur_model, cur_clip = model, clip
    schedule = [float(v) for v in curve] if isinstance(curve, (list, tuple)) and len(curve) > 0 else None

    for row in rows:
        if not row["enabled"]:
            continue
        path = resolve_lora_path(row["lora"])
        if path is None:
            if on_missing == "skip":
                warn_once(f"LoRA Stack skipped missing LoRA '{row['lora']}'.", _NOTED, key=row["lora"])
                if missing_out is not None:
                    missing_out.append(row)
                continue
            raise FileNotFoundError(f"LoRA Stack: missing LoRA '{row['lora']}'.")

        lora_data = comfy.utils.load_torch_file(str(path), safe_load=True)
        sm = float(row["strength_model"])
        sc = float(row["strength_clip"])
        if schedule is not None and row["curve"]:
            # Apply mean schedule statically to base patch + register dynamic step multiplier if available.
            avg = sum(schedule) / len(schedule)
            sm_eff, sc_eff = sm * avg, sc * avg
        else:
            sm_eff, sc_eff = sm, sc
        if abs(sm_eff) < 1e-6 and abs(sc_eff) < 1e-6:
            continue
        cur_model, cur_clip = comfy.sd.load_lora_for_models(cur_model, cur_clip, lora_data, sm_eff, sc_eff)
    return cur_model, cur_clip
