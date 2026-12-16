"""Safe media discovery, path containment, color parsing, and image loading."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import threading
import time

from PIL import Image, ImageColor, ImageOps, ImageSequence

try:
    import folder_paths
except ImportError:
    folder_paths = None

INPUT_FILE_RULE = (
    "Pick a file from the node's list or upload one into ComfyUI's input folder. "
    "Full disk paths outside ComfyUI's input, output, and temp folders are not read."
)

_SERVER_FOLDERS = {
    "input": "get_input_directory",
    "output": "get_output_directory",
    "temp": "get_temp_directory",
}

IMAGE_EXTENSIONS = {".avif", ".bmp", ".gif", ".jpeg", ".jpg", ".png", ".tif", ".tiff", ".webp"}
VIDEO_EXTENSIONS = {".avi", ".m2ts", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".mts", ".webm"}
AUDIO_EXTENSIONS = {".aac", ".flac", ".m4a", ".mp3", ".ogg", ".opus", ".wav", ".webm"}

_INPUT_LOCK = threading.Lock()
_INPUT_CACHE: tuple[str, int, float, list[str]] | None = None
_INPUT_TTL = 5.0


def clear_input_cache() -> None:
    global _INPUT_CACHE
    with _INPUT_LOCK:
        _INPUT_CACHE = None


def _scan_files(root: str) -> list[str]:
    files: list[str] = []
    resolved_root = None
    stack: list[tuple[str, str]] = [(root, "")]
    while stack:
        folder, prefix = stack.pop()
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    name = entry.name
                    if name.startswith("."):
                        continue
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            stack.append((entry.path, f"{prefix}{name}/"))
                        elif entry.is_file(follow_symlinks=False):
                            files.append(f"{prefix}{name}")
                        elif entry.is_symlink():
                            if resolved_root is None:
                                resolved_root = Path(root).resolve()
                            target = Path(entry.path).resolve(strict=True)
                            if target.is_relative_to(resolved_root) and target.is_file():
                                files.append(f"{prefix}{name}")
                    except (OSError, RuntimeError):
                        continue
        except OSError:
            continue
    files.sort(key=str.casefold)
    return files


def list_input_files(paths=None) -> list[str]:
    global _INPUT_CACHE
    if paths is None:
        if folder_paths is None:
            return []
        input_dir = folder_paths.get_input_directory()
    else:
        input_dir = paths.get_input_directory()
    root = os.path.normpath(str(input_dir))
    try:
        root_mtime = os.stat(root).st_mtime_ns
    except OSError:
        return []
    now = time.monotonic()
    with _INPUT_LOCK:
        cached = _INPUT_CACHE
        if cached is not None and cached[0] == root and cached[1] == root_mtime and (now - cached[2]) < _INPUT_TTL:
            return list(cached[3])
    files = _scan_files(root)
    with _INPUT_LOCK:
        _INPUT_CACHE = (root, root_mtime, time.monotonic(), files)
    return list(files)


def _filter_by_ext(extensions: set[str]) -> list[str]:
    if folder_paths is None:
        return [""]
    files = [name for name in list_input_files() if Path(name).suffix.lower() in extensions]
    return files or [""]


def list_input_images() -> list[str]:
    if folder_paths is None:
        return [""]
    files = list_input_files()
    try:
        results = list(folder_paths.filter_files_content_types(files, ["image"]))
    except Exception:
        results = [name for name in files if Path(name).suffix.lower() in IMAGE_EXTENSIONS]
    return results or [""]


def list_input_videos() -> list[str]:
    return _filter_by_ext(VIDEO_EXTENSIONS)


def list_input_audio() -> list[str]:
    return _filter_by_ext(AUDIO_EXTENSIONS)


def _server_folders() -> dict[str, Path]:
    if folder_paths is None:
        return {}
    roots: dict[str, Path] = {}
    for name, getter in _SERVER_FOLDERS.items():
        try:
            roots[name] = Path(getattr(folder_paths, getter)()).resolve()
        except Exception:
            continue
    return roots


def _validate_relative_parts(text: str, rule: str) -> list[str]:
    parts = text.split("/")
    if (
        not text
        or parts[0] == "~"
        or any(part in ("", ".", "..") for part in parts)
        or any(re.match(r"[A-Za-z]:", part) for part in parts)
        or (os.name == "nt" and ":" in text)
        or re.search(r"[\x00-\x1f\x7f]", text)
    ):
        raise ValueError(rule)
    return parts


def _locate_comfy_file(text: str, rule: str) -> tuple[str, str, Path]:
    folder, inside = "input", text
    for tag in _SERVER_FOLDERS:
        tail = f" [{tag}]"
        if text.endswith(tail):
            folder, inside = tag, text[: -len(tail)].rstrip()
            break
    _validate_relative_parts(inside, rule)
    root = _server_folders().get(folder)
    if root is None:
        raise ValueError(rule)
    candidate = (root / inside).resolve()
    if candidate != root and root not in candidate.parents:
        raise ValueError(rule)
    return folder, inside, candidate


def resolve_input_path(selection: str) -> Path:
    if not selection:
        raise ValueError("Choose or upload a file first.")
    norm = str(selection).replace("\\", "/")
    if norm.startswith("//"):
        raise ValueError("Network paths are not allowed.")
    if folder_paths is None:
        raise ValueError(INPUT_FILE_RULE)
    folder, inside, path = _locate_comfy_file(norm, INPUT_FILE_RULE)
    if not path.is_file():
        raise ValueError(
            f"The file '{inside}' was not found in ComfyUI's {folder} folder. "
            "Pick it again or upload a fresh copy."
        )
    return path


def resolve_output_root(relative: str, output_root: Path | None = None) -> Path:
    """Resolve an output subfolder strictly within ComfyUI's output directory."""
    if output_root is None:
        if folder_paths is None:
            raise ValueError("ComfyUI output directory is unavailable.")
        root = Path(folder_paths.get_output_directory()).resolve()
    else:
        root = Path(output_root).resolve()
    clean = str(relative or "").strip().replace("\\", "/").strip("/")
    if not clean:
        return root
    _validate_relative_parts(clean, "Output folder path must stay inside ComfyUI's output folder.")
    target = (root / clean).resolve()
    if target != root and root not in target.parents:
        raise ValueError("Output folder path must stay inside ComfyUI's output folder.")
    return target


def load_image_frames(path: Path) -> list[Image.Image]:
    """Load an image file (single or animated) with EXIF orientation applied."""
    frames: list[Image.Image] = []
    with Image.open(path) as img:
        has_duration = "duration" in getattr(img, "info", {})
        is_animated = getattr(img, "is_animated", False) or getattr(img, "n_frames", 1) > 1 or has_duration
        if is_animated:
            for frame in ImageSequence.Iterator(img):
                transposed = ImageOps.exif_transpose(frame.copy())
                frames.append(transposed.convert("RGBA"))
        else:
            transposed = ImageOps.exif_transpose(img)
            mode = "RGBA" if ("A" in transposed.getbands() or "transparency" in transposed.info) else "RGB"
            frames.append(transposed.convert(mode))
    return frames


def stable_file_fingerprint(path: Path | None, values: dict) -> str:
    """Hash file metadata (never full bytes on huge files) plus widget parameters."""
    digest = hashlib.sha256()
    if path is not None and path.is_file():
        try:
            stat = path.stat()
            digest.update(f"{path.name}:{stat.st_mtime_ns}:{stat.st_size}".encode("utf-8"))
        except OSError:
            digest.update(str(path).encode("utf-8"))
    payload = json.dumps(values, sort_keys=True, default=str, ensure_ascii=True)
    digest.update(payload.encode("utf-8"))
    return digest.hexdigest()


def parse_color_rgb(value: str, fallback: tuple[int, int, int] = (0, 0, 0)) -> tuple[int, int, int]:
    """Parse hex, RGB tuple strings, 0..1 floats, grayscale, or CSS color names into 0..255 RGB."""
    text = str(value or "").strip()
    if not text:
        return fallback
    if "," in text:
        parts = [p.strip() for p in text.split(",") if p.strip()]
        if len(parts) in (3, 4):
            try:
                nums = [float(p) for p in parts[:3]]
                if all(0.0 <= n <= 1.0 for n in nums) and any("." in p for p in parts[:3]):
                    nums = [n * 255.0 for n in nums]
                return tuple(max(0, min(255, int(round(n)))) for n in nums)  # type: ignore[return-value]
            except ValueError:
                pass
    try:
        num = float(text)
        val = int(round(num * 255.0)) if (0.0 <= num <= 1.0 and "." in text) else int(round(num))
        val = max(0, min(255, val))
        return (val, val, val)
    except ValueError:
        pass
    try:
        rgb = ImageColor.getrgb(text)
        return (int(rgb[0]), int(rgb[1]), int(rgb[2]))
    except ValueError:
        return fallback
