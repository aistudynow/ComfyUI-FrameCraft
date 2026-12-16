"""Free Memory ◈ — release cached ComfyUI models and GPU memory between stages."""

from __future__ import annotations

import gc
from .node_show_text import WILDCARD


def free_gpu_memory() -> list[str]:
    actions: list[str] = []
    try:
        import comfy.model_management as mm
        if hasattr(mm, "unload_all_models"):
            mm.unload_all_models()
            actions.append("unloaded models")
        if hasattr(mm, "soft_empty_cache"):
            mm.soft_empty_cache()
            actions.append("cleared Comfy cache")
    except Exception:
        pass
    gc.collect()
    actions.append("gc")
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            actions.append("emptied CUDA cache")
    except Exception:
        pass
    return actions


class FrameCraftFreeMemory:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Passes any wire through unchanged while unloading cached models and clearing GPU memory "
        "between heavy workflow stages."
    )
    SEARCH_ALIASES = ["free memory", "free vram", "unload models", "purge vram", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"value": (WILDCARD, {"tooltip": "Any wire to pass through."})}}

    RETURN_TYPES = (WILDCARD,)
    RETURN_NAMES = ("value",)
    OUTPUT_TOOLTIPS = ("Unchanged input value.",)
    FUNCTION = "purge"

    def purge(self, value):
        info = free_gpu_memory()
        print(f"[FrameCraft] Free Memory: {', '.join(info)}.")
        return (value,)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_FreeMemory": FrameCraftFreeMemory}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_FreeMemory": "Free Memory ◈"}
