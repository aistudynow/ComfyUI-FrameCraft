"""ComfyUI-FrameCraft entry point.

Loads each module under nodes/ fail-soft, ensures only one copy activates
if installed twice, registers cache-guard middleware, and prints an ASCII banner.
"""

import importlib
import os
import traceback

NODE_MODULES = [
    "node_align_image",
    "node_alpha_cutout",
    "node_batch_ops",
    "node_canvas_size",
    "node_close_tabs",
    "node_color_transfer",
    "node_compare_studio",
    "node_constants",
    "node_detail_restore",
    "node_director_prompt",
    "node_edit_guard",
    "node_film_grain",
    "node_flashvsr_upscale",
    "node_frame_interpolate",
    "node_free_memory",
    "node_image_folder",
    "node_image_resize",
    "node_image_size",
    "node_image_toolbox",
    "node_image_transform",
    "node_inpaint_crop_stitch",
    "node_krea2",
    "node_lama_inpaint",
    "node_layout_canvas",
    "node_load_audio",
    "node_load_extend_image",
    "node_load_image",
    "node_load_video",
    "node_lora_stack",
    "node_mask_refine",
    "node_math_expression",
    "node_pause_shot",
    "node_photo_camera",
    "node_pick_frame",
    "node_prompt_lines",
    "node_prompt_mask",
    "node_prompt_matrix",
    "node_realign_source",
    "node_run_timer",
    "node_save_image",
    "node_save_video",
    "node_seed",
    "node_show_text",
    "node_step_preview",
    "node_strength_curve",
    "node_switchboard",
    "node_tile_upscale",
    "node_touch_mask",
    "node_video_frames",
    "node_video_transform",
    "node_workflow_note",
]

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
_failed_modules = []

_other_copy = None
try:
    from .nodes._single_copy import other_copy_that_loads

    _other_copy = other_copy_that_loads(os.path.dirname(__file__))
except Exception:
    traceback.print_exc()

for _module_name in NODE_MODULES:
    if _other_copy:
        break
    try:
        _module = importlib.import_module(f".nodes.{_module_name}", __name__)
        NODE_CLASS_MAPPINGS.update(getattr(_module, "NODE_CLASS_MAPPINGS", {}))
        NODE_DISPLAY_NAME_MAPPINGS.update(getattr(_module, "NODE_DISPLAY_NAME_MAPPINGS", {}))
    except Exception:
        _failed_modules.append(_module_name)
        traceback.print_exc()

WEB_DIRECTORY = "./web_second_copy" if _other_copy else "./js"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]


def _read_version() -> str:
    try:
        from .nodes._pyproject import read_project

        version = read_project(os.path.join(os.path.dirname(__file__), "pyproject.toml")).get("version")
        return version if isinstance(version, str) and version.strip() else "unknown"
    except Exception:
        return "unknown"


def _print_banner() -> None:
    # Strictly ASCII at import time for Windows cp1252 console safety.
    indigo = "\033[38;2;108;123;255m"
    grey = "\033[0;37m"
    red = "\033[0;31m"
    reset = "\033[0m"
    bar = f"{indigo}{'-' * 68}{reset}"
    print(bar)
    print(f"  {indigo}FrameCraft{reset} v{_read_version()}  |  {len(NODE_CLASS_MAPPINGS)} nodes loaded")
    if _failed_modules:
        print(f"  {red}Failed modules: {', '.join(_failed_modules)}{reset}")
    print(f"  {grey}Pro framing, masking, finishing & workflow studio{reset}")
    print(bar)


def _print_second_copy() -> None:
    red = "\033[0;31m"
    reset = "\033[0m"
    own = os.path.basename(os.path.dirname(os.path.realpath(__file__)))
    other = os.path.basename(_other_copy["folder"])
    print(f"{red}FrameCraft: duplicate install detected.{reset}")
    print(f"  Using:    custom_nodes/{other} (v{_other_copy['version']})")
    print(f"  Skipping: custom_nodes/{own} (v{_read_version()})")


if _other_copy:
    _print_second_copy()
    try:
        from .nodes._single_copy import register_second_copy_notice, second_copy_notice

        register_second_copy_notice(second_copy_notice(os.path.dirname(__file__), _read_version(), _other_copy))
    except Exception:
        traceback.print_exc()
else:
    try:
        from .nodes._frontend_cache import register_frontend_cache_guard

        register_frontend_cache_guard()
    except Exception:
        traceback.print_exc()

    _print_banner()
