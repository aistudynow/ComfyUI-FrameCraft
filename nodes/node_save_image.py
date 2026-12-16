"""Pro Save Image ◈ — PNG, lossless WebP/JXL, workflow metadata control, and caption sidecars."""

from __future__ import annotations

from pathlib import Path
from ._image_save_helpers import (
    EXISTING_POLICIES,
    IMAGE_FORMATS,
    save_batch_to_output,
)
from ._media_helpers import resolve_output_root
from ._preview_helpers import save_temp_preview, temp_prefix

try:
    import folder_paths
except ImportError:
    folder_paths = None


def _register_routes() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    instance = getattr(PromptServer, "instance", None)
    if instance is None or getattr(instance, "_framecraft_save_image_routes", False):
        return
    instance._framecraft_save_image_routes = True

    @instance.routes.get("/framecraft/save_image/folders")
    async def list_folders(request):
        if folder_paths is None:
            return web.json_response({"error": "ComfyUI folders unavailable"}, status=500)
        root = Path(folder_paths.get_output_directory()).resolve()
        rel = str(request.rel_url.query.get("path", "")).strip()
        try:
            target = resolve_output_root(rel, root)
        except Exception:
            return web.json_response({"error": "Invalid folder path"}, status=400)
        if not target.is_dir():
            return web.json_response({"error": "Folder not found"}, status=404)
        folders = sorted(e.name for e in target.iterdir() if not e.name.startswith(".") and not e.is_symlink() and e.is_dir())
        shown = "" if target == root else target.relative_to(root).as_posix()
        return web.json_response({"path": shown, "folders": folders})


class FrameCraftSaveImage:
    CATEGORY = "◈ FrameCraft/Output"
    DESCRIPTION = (
        "Saves PNG, lossless WebP, or lossless JPEG XL strictly inside ComfyUI's output folder, "
        "with optional workflow metadata embedding, exact filename override, and .txt caption sidecars."
    )
    SEARCH_ALIASES = ["save image", "png", "webp", "jxl", "caption", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "BHWC image batch to save."}),
                "filename_prefix": ("STRING", {"default": "framecraft", "tooltip": "Filename prefix (supports %date:yyyy-MM-dd%, %width%, %height%)."}),
                "format": (list(IMAGE_FORMATS), {"default": "png", "tooltip": "Output format (jxl requires pillow-jxl-plugin)."}),
                "save_metadata": ("BOOLEAN", {"default": True, "tooltip": "Embed prompt & workflow metadata."}),
            },
            "optional": {
                "output_dir": ("STRING", {"default": "", "tooltip": "Subfolder inside ComfyUI's output directory."}),
                "exact_name": ("STRING", {"default": "", "tooltip": "Save with an exact filename (no counter)."}),
                "on_existing": (list(EXISTING_POLICIES), {"default": "overwrite", "tooltip": "Behavior when exact filename already exists."}),
                "counter": ("BOOLEAN", {"default": True, "tooltip": "Append collision-safe counter."}),
                "caption": ("STRING", {"default": "", "multiline": True, "tooltip": "Optional .txt caption sidecar."}),
                "filename": ("STRING", {"forceInput": True, "tooltip": "Upstream exact filename override."}),
                "caption_text": ("STRING", {"forceInput": True, "tooltip": "Upstream caption text override."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show saved image preview on node."}),
            },
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ("STRING", "IMAGE")
    RETURN_NAMES = ("file_path", "images")
    OUTPUT_TOOLTIPS = ("Relative path of the last saved image.", "Pass-through image batch.")
    FUNCTION = "save"

    def __init__(self):
        self._prefix = temp_prefix("save_image")

    def save(
        self,
        images,
        filename_prefix: str,
        format: str,
        save_metadata: bool,
        output_dir: str = "",
        exact_name: str = "",
        on_existing: str = "overwrite",
        counter: bool = True,
        caption: str = "",
        filename: str | None = None,
        caption_text: str | None = None,
        preview: bool = True,
        prompt=None,
        extra_pnginfo=None,
    ):
        chosen_name = filename.strip() if isinstance(filename, str) and filename.strip() else str(exact_name or "")
        chosen_cap = caption_text if isinstance(caption_text, str) and caption_text.strip() else str(caption or "")
        saved_paths, ui_items = save_batch_to_output(
            images,
            output_dir=str(output_dir or ""),
            prefix=str(filename_prefix or "framecraft"),
            fmt=str(format),
            save_metadata=bool(save_metadata),
            exact_name=chosen_name,
            on_existing=str(on_existing),
            counter=bool(counter),
            caption=chosen_cap,
            prompt_meta=prompt,
            extra_pnginfo=extra_pnginfo,
        )
        ui_out = ui_items if ui_items else (save_temp_preview(images, self._prefix, "Pro Save Image") if preview else [])
        last_path = saved_paths[-1] if saved_paths else ""
        return {"ui": {"images": ui_out if preview else []}, "result": (last_path, images)}


_register_routes()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_SaveImage": FrameCraftSaveImage}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_SaveImage": "Pro Save Image ◈"}
