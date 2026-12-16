"""Safe image encoding, token expansion, and caption sidecars."""

from __future__ import annotations

from datetime import datetime
import json
from pathlib import Path
import re
import threading

import numpy as np
from PIL import Image, PngImagePlugin

from ._media_helpers import resolve_output_root

IMAGE_FORMATS = ("png", "webp lossless", "jxl lossless")
EXISTING_POLICIES = ("overwrite", "skip", "error")
SAVE_LOCK = threading.Lock()


def fill_name_tokens(text: str, width: int, height: int) -> str:
    now = datetime.now()
    out = str(text or "image")
    out = out.replace("%width%", str(width)).replace("%height%", str(height))
    out = re.sub(
        r"%date:([^%]+)%",
        lambda m: now.strftime(
            m.group(1)
            .replace("yyyy", "%Y")
            .replace("MM", "%m")
            .replace("dd", "%d")
            .replace("HH", "%H")
            .replace("mm", "%M")
            .replace("ss", "%S")
        ),
        out,
    )
    return out


def sanitize_filename(name: str, default: str = "image") -> str:
    clean = str(name or "").strip().replace("\\", "/").strip("/")
    parts = [p for p in clean.split("/") if p not in ("", ".", "..")]
    joined = "/".join(parts)
    joined = re.sub(r'[<>:"|?*\x00-\x1f]', "_", joined)
    return joined or default


def next_available_path(folder: Path, stem: str, ext: str, counter: bool = True) -> Path:
    if not counter:
        return folder / f"{stem}{ext}"
    idx = 1
    while True:
        candidate = folder / f"{stem}_{idx:05d}{ext}"
        if not candidate.exists():
            return candidate
        idx += 1


def encode_and_save_image(
    arr_hwc: np.ndarray,
    dest: Path,
    fmt: str,
    prompt_meta=None,
    extra_pnginfo=None,
    save_metadata: bool = True,
) -> None:
    arr = np.clip(arr_hwc, 0.0, 1.0)
    u8 = np.round(arr * 255.0).astype(np.uint8)
    mode = "RGBA" if u8.shape[-1] >= 4 else "RGB"
    pil = Image.fromarray(u8[..., :4] if mode == "RGBA" else u8[..., :3], mode=mode)
    dest.parent.mkdir(parents=True, exist_ok=True)

    if fmt == "png":
        pnginfo = PngImagePlugin.PngInfo()
        if save_metadata:
            if prompt_meta is not None:
                pnginfo.add_text("prompt", json.dumps(prompt_meta))
            if isinstance(extra_pnginfo, dict):
                for k, v in extra_pnginfo.items():
                    pnginfo.add_text(str(k), json.dumps(v))
        pil.save(dest, format="PNG", pnginfo=pnginfo, compress_level=4)
    elif fmt == "webp lossless":
        kwargs: dict = {"format": "WEBP", "lossless": True, "quality": 100}
        if save_metadata and (prompt_meta is not None or extra_pnginfo is not None):
            exif = pil.getexif()
            if prompt_meta is not None:
                exif[0x010F] = f"prompt:{json.dumps(prompt_meta)}"
            if isinstance(extra_pnginfo, dict) and "workflow" in extra_pnginfo:
                exif[0x010E] = f"workflow:{json.dumps(extra_pnginfo['workflow'])}"
            kwargs["exif"] = exif.tobytes()
        pil.save(dest, **kwargs)
    elif fmt == "jxl lossless":
        try:
            import pillow_jxl  # noqa: F401
        except ImportError as exc:
            raise RuntimeError(
                "Pro Save Image: 'jxl lossless' needs pillow-jxl-plugin installed in ComfyUI's Python."
            ) from exc
        pil.save(dest, format="JXL", lossless=True)
    else:
        raise ValueError(f"Unsupported format: {fmt}")


def save_batch_to_output(
    images_bhwc,
    output_dir: str,
    prefix: str,
    fmt: str,
    save_metadata: bool,
    exact_name: str = "",
    on_existing: str = "overwrite",
    counter: bool = True,
    caption: str = "",
    prompt_meta=None,
    extra_pnginfo=None,
) -> tuple[list[str], list[dict]]:
    root = resolve_output_root(output_dir)
    ext = {"png": ".png", "webp lossless": ".webp", "jxl lossless": ".jxl"}[fmt]
    b, h, w, _ = images_bhwc.shape
    arr = images_bhwc.detach().float().cpu().numpy()

    saved_paths: list[str] = []
    ui_items: list[dict] = []

    raw_name = exact_name.strip() if exact_name.strip() else fill_name_tokens(prefix, w, h)
    clean_stem = sanitize_filename(Path(raw_name).with_suffix("").as_posix() if Path(raw_name).suffix.lower() in {".png", ".webp", ".jxl", ".jpg", ".jpeg"} else raw_name)
    use_counter = counter and not exact_name.strip()

    with SAVE_LOCK:
        for idx in range(b):
            stem = f"{clean_stem}_{idx + 1:03d}" if b > 1 and not use_counter else clean_stem
            sub_parent = (root / stem).parent
            sub_parent = resolve_output_root(sub_parent.relative_to(root).as_posix() if sub_parent != root else "", root)
            leaf_stem = Path(stem).name
            dest = next_available_path(sub_parent, leaf_stem, ext, counter=use_counter)
            if dest.exists() and not use_counter:
                if on_existing == "skip":
                    saved_paths.append(dest.relative_to(root).as_posix())
                    continue
                if on_existing == "error":
                    raise FileExistsError(f"Pro Save Image: {dest.name} already exists and on_existing is 'error'.")
            encode_and_save_image(arr[idx], dest, fmt, prompt_meta, extra_pnginfo, save_metadata)
            if caption.strip():
                dest.with_suffix(".txt").write_text(caption.strip(), encoding="utf-8")
            rel_sub = dest.parent.relative_to(root).as_posix()
            ui_items.append({
                "filename": dest.name,
                "subfolder": "" if rel_sub == "." else rel_sub,
                "type": "output",
            })
            saved_paths.append(dest.relative_to(root).as_posix())
    return saved_paths, ui_items
