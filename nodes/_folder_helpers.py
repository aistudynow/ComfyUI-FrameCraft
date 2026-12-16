"""Contained folder image discovery, selection, and LRU thumbnail cache."""

from __future__ import annotations

from collections import OrderedDict
import hashlib
import heapq
from io import BytesIO
import json
import os
from pathlib import Path
import re
import threading

from PIL import Image, ImageOps

SOURCES = ("input", "output")
SORTS = ("name", "newest first", "oldest first")
RUN_MODES = ("all in one run", "one per run")
END_MODES = ("stop the run", "start over")
AFTER_RUN_MODES = ("next", "stay", "random")
FOLDER_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff")
MAX_PICTURES = 5000
NO_MASK_SIZE = (64, 64)
THUMB_BACK = (27, 31, 44)  # FrameCraft slate-indigo dark tile background

OUTSIDE_MSG = (
    "Image Folder reads only folders inside ComfyUI's input or output directories."
)
_DRIVE_RE = re.compile(r"^[A-Za-z]:")
_CTL_RE = re.compile(r"[\x00-\x1f\x7f]")

_THUMBS: "OrderedDict[tuple, bytes]" = OrderedDict()
_THUMBS_LOCK = threading.Lock()
_THUMBS_MAX_BYTES = 24 * 1024 * 1024
_thumbs_bytes = 0


def shown_folder(folder: str, source: str = "input") -> str:
    clean = clean_folder(folder)
    return clean or f"the {source} folder"


def clean_folder(folder) -> str:
    text = str(folder or "").strip().replace("\\", "/")
    if text.startswith("/") or text.startswith("~") or _DRIVE_RE.match(text):
        raise ValueError(OUTSIDE_MSG)
    parts = [p for p in text.split("/") if p not in ("", ".")]
    if any(p == ".." or _DRIVE_RE.match(p) for p in parts) or _CTL_RE.search(text):
        raise ValueError(OUTSIDE_MSG)
    return "/".join(parts)


def looks_full_path(folder) -> bool:
    text = str(folder or "").strip().strip('"').replace("\\", "/")
    return text.startswith("/") or text.startswith("~") or bool(_DRIVE_RE.match(text))


def map_inside_roots(folder, roots: dict[str, Path]) -> tuple[str, str] | None:
    text = str(folder or "").strip().strip('"').replace("\\", "/")
    if not looks_full_path(text) or text.startswith("//") or text.startswith("~"):
        return None
    full = os.path.normpath(text)
    for src, root in roots.items():
        for base in {os.path.normpath(str(root)), os.path.realpath(str(root))}:
            if full == base:
                return src, ""
            prefix = base.rstrip(os.sep) + os.sep
            if full.startswith(prefix):
                return src, full[len(prefix):].strip(os.sep).replace(os.sep, "/")
    return None


def inside_root(top: Path, relative: str) -> Path:
    if not relative:
        return top
    lexical = top.joinpath(*relative.split("/"))
    if top not in lexical.parents:
        raise ValueError(OUTSIDE_MSG)
    target = lexical.resolve()
    if target != top and top not in target.parents:
        raise ValueError(OUTSIDE_MSG)
    return target


def safe_folder(root, folder, source: str = "input") -> Path:
    rel = clean_folder(folder)
    top = Path(root).resolve()
    target = inside_root(top, rel)
    if not target.is_dir():
        raise ValueError(f'Image Folder: no folder "{rel}" inside ComfyUI/{source}.')
    return target


def natural_key(name: str):
    return [int(p) if p.isdigit() else p.casefold() for p in re.split(r"(\d+)", str(name))]


def list_folders(root, folder, source: str = "input") -> list[str]:
    base = safe_folder(root, folder, source)
    out = [
        entry.name
        for entry in base.iterdir()
        if not entry.name.startswith(".") and not entry.is_symlink() and entry.is_dir()
    ]
    return sorted(out, key=natural_key)


def list_pictures(
    root,
    folder,
    subfolders: bool = False,
    sort: str = "name",
    source: str = "input",
    limit: int = MAX_PICTURES,
) -> list[dict]:
    base = safe_folder(root, folder, source)
    top = Path(root).resolve()
    walker = os.walk(base, followlinks=False) if subfolders else [(str(base), [], sorted(os.listdir(base)))]

    def _iter():
        for directory, dirs, files in walker:
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for fname in files:
                if fname.startswith(".") or not fname.lower().endswith(FOLDER_EXTS):
                    continue
                p = Path(directory) / fname
                try:
                    real = p.resolve()
                    if top not in real.parents or not real.is_file():
                        continue
                    st = real.stat()
                except (OSError, RuntimeError):
                    continue
                yield {
                    "name": p.relative_to(base).as_posix(),
                    "path": real,
                    "mtime": float(st.st_mtime),
                    "mtime_ns": int(st.st_mtime_ns),
                    "size": int(st.st_size),
                }

    if sort == "newest first":
        key_fn = lambda item: (-item["mtime_ns"], natural_key(item["name"]))
    elif sort == "oldest first":
        key_fn = lambda item: (item["mtime_ns"], natural_key(item["name"]))
    else:
        key_fn = lambda item: natural_key(item["name"])
    return heapq.nsmallest(limit, _iter(), key=key_fn)


def parse_picked(text) -> list[str] | None:
    raw = str(text or "").strip()
    if not raw:
        return None
    try:
        val = json.loads(raw)
    except ValueError as exc:
        raise ValueError("Image Folder: picked image list is invalid JSON.") from exc
    if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
        raise ValueError("Image Folder: picked image list must be strings.")
    return list(dict.fromkeys(x.replace("\\", "/") for x in val))


def choose_pictures(pictures: list[dict], picked: list[str] | None) -> list[dict]:
    if picked is None:
        return list(pictures)
    if not picked:
        raise ValueError("Image Folder: no images selected.")
    wanted = set(picked)
    chosen = [item for item in pictures if item["name"] in wanted]
    if not chosen:
        raise ValueError("Image Folder: none of the selected images exist in the folder.")
    return chosen


def pick_indices(count: int, position: int, run: str, at_the_end: str) -> list[int]:
    if run != "one per run":
        return list(range(count))
    pos = max(1, int(position))
    if pos > count:
        if at_the_end == "start over":
            return [(pos - 1) % count]
        raise RuntimeError(f"Image Folder reached the end ({count} of {count}). Reset position to 1 to loop.")
    return [pos - 1]


def output_stem(name: str) -> str:
    stem = name.rsplit(".", 1)[0] if "." in name.rsplit("/", 1)[-1] else name
    return stem.replace("/", "_")


def load_folder_picture(path):
    import numpy as np
    import torch

    with Image.open(path) as src:
        frame = ImageOps.exif_transpose(src)
        if frame.mode == "I":
            frame = frame.point(lambda v: v * (1 / 255))
        has_alpha = frame.mode in ("RGBA", "LA", "PA") or "transparency" in frame.info
        rgba = np.asarray(frame.convert("RGBA"), dtype=np.float32) / 255.0
    image = torch.from_numpy(rgba[..., :3].copy()).unsqueeze(0)
    mask = (1.0 - torch.from_numpy(rgba[..., 3].copy())).unsqueeze(0) if has_alpha else torch.zeros((1, *NO_MASK_SIZE), dtype=torch.float32)
    return image, mask


def folder_fingerprint(pictures: list[dict]) -> str:
    h = hashlib.sha1()
    for item in pictures:
        h.update(f"{item['name']}|{item['mtime']}|{item['size']}\n".encode("utf-8"))
    return h.hexdigest()


def render_thumbnail(path, edge: int = 160) -> bytes:
    global _thumbs_bytes
    edge = max(48, min(512, int(edge)))
    real = Path(path)
    st = real.stat()
    key = (str(real), int(st.st_mtime_ns), int(st.st_size), edge)
    with _THUMBS_LOCK:
        hit = _THUMBS.get(key)
        if hit is not None:
            _THUMBS.move_to_end(key)
            return hit
    with Image.open(real) as src:
        src.draft("RGB", (edge * 2, edge * 2))
        frame = ImageOps.exif_transpose(src)
        if frame.mode == "I":
            frame = frame.point(lambda v: v * (1 / 255))
        has_alpha = frame.mode in ("RGBA", "LA", "PA") or "transparency" in frame.info
        if has_alpha:
            rgba = frame.convert("RGBA")
            rgba.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            small = Image.new("RGB", rgba.size, THUMB_BACK)
            small.paste(rgba, (0, 0), rgba)
        else:
            small = frame.convert("RGB")
            small.thumbnail((edge, edge), Image.Resampling.LANCZOS)
    buf = BytesIO()
    small.save(buf, format="JPEG", quality=82)
    data = buf.getvalue()
    with _THUMBS_LOCK:
        if key not in _THUMBS:
            _THUMBS[key] = data
            _thumbs_bytes += len(data)
            while _thumbs_bytes > _THUMBS_MAX_BYTES and len(_THUMBS) > 1:
                _, evicted = _THUMBS.popitem(last=False)
                _thumbs_bytes -= len(evicted)
    return data
