"""Image Folder ◈ — visual folder browser and batch/step image loader."""

from __future__ import annotations

import hashlib
from pathlib import Path

from ._execution_helpers import ignore_extra_inputs
from ._folder_helpers import (
    AFTER_RUN_MODES,
    END_MODES,
    FOLDER_EXTS,
    MAX_PICTURES,
    RUN_MODES,
    SORTS,
    SOURCES,
    choose_pictures,
    clean_folder,
    folder_fingerprint,
    inside_root,
    list_folders,
    list_pictures,
    load_folder_picture,
    looks_full_path,
    map_inside_roots,
    output_stem,
    parse_picked,
    pick_indices,
    render_thumbnail,
    shown_folder,
)
from ._route_errors import safe_route_error

try:
    import folder_paths
except ImportError:
    folder_paths = None

UI_KEY = "fc_image_folder"


def _root_dir(source: str) -> Path:
    if source not in SOURCES:
        raise ValueError(f"Image Folder source must be 'input' or 'output', got {source!r}.")
    if folder_paths is None:
        raise RuntimeError("ComfyUI folder_paths is unavailable.")
    getter = folder_paths.get_output_directory if source == "output" else folder_paths.get_input_directory
    return Path(getter()).resolve()


def _settle_source_folder(source, folder) -> tuple[str, str]:
    src, fld = str(source or "input"), str(folder or "")
    if looks_full_path(fld):
        mapped = map_inside_roots(fld, {s: _root_dir(s) for s in SOURCES})
        if mapped:
            return mapped
    return src, fld


def _selected_items(source, folder, subfolders, sort, pictures) -> list[dict]:
    src, fld = _settle_source_folder(source, folder)
    listed = list_pictures(_root_dir(src), fld, bool(subfolders), str(sort), src)
    if not listed:
        raise ValueError(f"Image Folder: no images in {shown_folder(fld, src)}.")
    return choose_pictures(listed, parse_picked(pictures))


def _version_tag(item: dict) -> str:
    token = f"{item['mtime_ns']}-{item['size']}".encode()
    return hashlib.sha1(token, usedforsecurity=False).hexdigest()[:12]


def _register_folder_routes() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    inst = getattr(PromptServer, "instance", None)
    if inst is None or getattr(inst, "_framecraft_folder_routes", False):
        return
    inst._framecraft_folder_routes = True
    routes = inst.routes

    def _q(req, key: str) -> str:
        return str(req.rel_url.query.get(key, "")).strip()

    def _err(exc: Exception):
        return web.json_response({"error": safe_route_error(exc, "Folder cannot be read.")}, status=400)

    @routes.get("/framecraft/folder/dirs")
    async def list_dirs_route(request):
        try:
            src, fld = _settle_source_folder(_q(request, "source") or "input", _q(request, "folder"))
            clean = clean_folder(fld)
            names = list_folders(_root_dir(src), clean, src)
            return web.json_response({"source": src, "folder": clean, "folders": names})
        except (ValueError, RuntimeError, OSError) as exc:
            return _err(exc)

    @routes.get("/framecraft/folder/list")
    async def list_files_route(request):
        try:
            src, fld = _settle_source_folder(_q(request, "source") or "input", _q(request, "folder"))
            clean = clean_folder(fld)
            listed = list_pictures(
                _root_dir(src),
                clean,
                _q(request, "subfolders") == "1",
                _q(request, "sort") or "name",
                src,
            )
            return web.json_response({
                "source": src,
                "folder": clean,
                "full": len(listed) >= MAX_PICTURES,
                "pictures": [{"name": item["name"], "v": _version_tag(item)} for item in listed],
            })
        except (ValueError, RuntimeError, OSError) as exc:
            return _err(exc)

    @routes.get("/framecraft/folder/thumb")
    async def thumb_route(request):
        src = _q(request, "source") or "input"
        name = _q(request, "name").replace("\\", "/")
        try:
            root = _root_dir(src)
            base = clean_folder(_q(request, "folder"))
            rel = clean_folder(f"{base}/{name}" if base else name)
            if not rel or not rel.lower().endswith(FOLDER_EXTS):
                return web.json_response({"error": "Not an image"}, status=404)
            path = inside_root(root, rel)
            if not path.is_file() or not path.name.lower().endswith(FOLDER_EXTS):
                return web.json_response({"error": "Not found"}, status=404)
            try:
                edge = int(_q(request, "size") or 160)
            except ValueError:
                edge = 160
            data = render_thumbnail(path, edge)
            return web.Response(body=data, content_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})
        except (ValueError, RuntimeError) as exc:
            return _err(exc)
        except Exception:
            return web.json_response({"error": "Thumbnail error"}, status=415)


class FrameCraftImageFolder:
    CATEGORY = "◈ FrameCraft/Loaders"
    DESCRIPTION = (
        "Visual folder gallery loader inside ComfyUI/input or output. Pick images, run all at once or "
        "step one per queued prompt, and emit image, alpha mask, stem name, index, and total count."
    )
    SEARCH_ALIASES = ["image folder", "load folder", "gallery", "batch images", "dataset", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "source": (list(SOURCES), {"default": SOURCES[0], "tooltip": "ComfyUI root directory: input or output."}),
                "folder": ("STRING", {"default": "", "multiline": False, "tooltip": "Relative subfolder path inside root."}),
                "subfolders": ("BOOLEAN", {"default": False, "tooltip": "Recurse into nested subfolders."}),
                "sort": (list(SORTS), {"default": SORTS[0], "tooltip": "Sort order for discovered files."}),
                "pictures": ("STRING", {"default": "", "multiline": False, "tooltip": "JSON array of selected relative filenames (empty = all)."}),
                "run": (list(RUN_MODES), {"default": RUN_MODES[0], "tooltip": "all in one run emits all selected items; one per run advances by position."}),
                "position": ("INT", {"default": 1, "min": 1, "max": 1000000, "step": 1, "tooltip": "1-based index used when run is one per run."}),
                "after_run": (list(AFTER_RUN_MODES), {"default": AFTER_RUN_MODES[0], "tooltip": "Cursor behavior after each queued prompt."}),
                "at_the_end": (list(END_MODES), {"default": END_MODES[0], "tooltip": "Behavior when position passes the last image."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "STRING", "INT", "INT")
    RETURN_NAMES = ("image", "mask", "filename", "index", "count")
    OUTPUT_IS_LIST = (True, True, True, True, False)
    OUTPUT_TOOLTIPS = (
        "Selected image(s).",
        "Transparency mask (or 64x64 empty mask when opaque).",
        "Output stem without extension.",
        "1-based position within selection.",
        "Total selected image count.",
    )
    FUNCTION = "load"

    @classmethod
    def IS_CHANGED(cls, source, folder, subfolders, sort, pictures, run, position, after_run, at_the_end):
        try:
            chosen = _selected_items(source, folder, subfolders, sort, pictures)
            return f"{folder_fingerprint(chosen)}|{run}|{position if run == 'one per run' else ''}|{at_the_end}"
        except Exception as exc:
            return f"err:{exc}"

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, source, folder):
        if source is None or folder is None:
            return True
        try:
            src, fld = _settle_source_folder(source, folder)
            if not list_pictures(_root_dir(src), fld, True, "name", src, limit=1):
                return f"Image Folder: no images in {shown_folder(fld, src)}."
        except (ValueError, RuntimeError) as exc:
            return str(exc)
        return True

    def load(self, source, folder, subfolders, sort, pictures, run, position, after_run, at_the_end):
        src, fld = _settle_source_folder(source, folder)
        chosen = _selected_items(src, fld, subfolders, sort, pictures)
        count = len(chosen)
        imgs, msks, names, nums = [], [], [], []
        for idx in pick_indices(count, position, str(run), str(at_the_end)):
            item = chosen[idx]
            im, mk = load_folder_picture(item["path"])
            imgs.append(im)
            msks.append(mk)
            names.append(output_stem(item["name"]))
            nums.append(idx + 1)
        note = [{
            "count": count,
            "loaded": nums,
            "names": [chosen[n - 1]["name"] for n in nums],
            "context": {"source": src, "folder": clean_folder(fld), "subfolders": bool(subfolders)},
        }]
        return {"ui": {UI_KEY: note}, "result": (imgs, msks, names, nums, count)}


_register_folder_routes()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_ImageFolder": FrameCraftImageFolder}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_ImageFolder": "Image Folder ◈"}
