"""LoRA Stack ◈ — multi-LoRA stack with per-row switches, triggers, and step curves."""

from __future__ import annotations

from ._execution_helpers import ignore_extra_inputs
from ._lora_helpers import (
    MISSING_MODES,
    apply_linked_strengths,
    apply_lora_stack,
    collect_trigger_words,
    is_row_strength_input,
    missing_lora_rows,
    parse_lora_stack,
    stack_fingerprint,
)

try:
    import folder_paths
except ImportError:
    folder_paths = None


class _OptionalWithRowStrengths(dict):
    def __contains__(self, key):
        return super().__contains__(key) or is_row_strength_input(key)

    def __getitem__(self, key):
        if not super().__contains__(key) and is_row_strength_input(key):
            return ("FLOAT", {"forceInput": True, "tooltip": "Linked row strength."})
        return super().__getitem__(key)

    def get(self, key, default=None):
        return self[key] if key in self else default


def _register_lora_routes() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    instance = getattr(PromptServer, "instance", None)
    if instance is None or getattr(instance, "_framecraft_lora_routes", False):
        return
    instance._framecraft_lora_routes = True

    @instance.routes.get("/framecraft/loras/list")
    async def list_loras(_request):
        if folder_paths is None:
            return web.json_response({"loras": []})
        return web.json_response({"loras": sorted(folder_paths.get_filename_list("loras"))})


class FrameCraftLoraStack:
    CATEGORY = "◈ FrameCraft/Models"
    DESCRIPTION = (
        "Applies a full stack of LoRAs from one clean card: per-row switches, searchable picker, "
        "model/CLIP strength bars, Strength Curve ◈ support, and deduplicated trigger words output."
    )
    SEARCH_ALIASES = ["lora", "lora stack", "lora loader", "triggers", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL", {"tooltip": "Base diffusion model."}),
                "loras": ("STRING", {"default": "[]", "multiline": True, "tooltip": "Serialized LoRA stack managed by the node card."}),
            },
            "optional": _OptionalWithRowStrengths({
                "clip": ("CLIP", {"tooltip": "Optional CLIP to patch."}),
                "trigger_separator": ("STRING", {"default": ", ", "tooltip": "Separator for joined trigger words."}),
                "on_missing": (list(MISSING_MODES), {"default": "error", "tooltip": "Stop or skip if an enabled LoRA file is missing."}),
                "curve": ("FLOATS", {"tooltip": "Optional curve schedule from Strength Curve ◈."}),
            }),
        }

    RETURN_TYPES = ("MODEL", "CLIP", "STRING")
    RETURN_NAMES = ("model", "clip", "triggers")
    OUTPUT_TOOLTIPS = ("Patched model.", "Patched CLIP.", "Deduplicated trigger words from active LoRAs.")
    FUNCTION = "load_loras"

    def load_loras(self, model, loras: str, clip=None, trigger_separator=", ", on_missing="error", curve=None, **linked):
        rows = apply_linked_strengths(parse_lora_stack(loras), linked)
        missing: list[dict] = []
        out_model, out_clip = apply_lora_stack(model, clip, rows, on_missing=str(on_missing), missing_out=missing, curve=curve)
        kept = [r for r in rows if not any(r is m for m in missing)]
        return (out_model, out_clip, collect_trigger_words(kept, str(trigger_separator)))

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, loras, on_missing="error"):
        try:
            rows = parse_lora_stack(loras)
        except ValueError as exc:
            return f"LoRA Stack: {exc}"
        if on_missing != "skip":
            missing = missing_lora_rows(rows)
            if missing:
                names = ", ".join(n for n, _ in missing)
                return f"LoRA Stack: missing LoRA file(s): {names}. Fix the row or set on_missing to 'skip'."
        return True

    @classmethod
    def IS_CHANGED(cls, loras, **_values):
        try:
            return stack_fingerprint(parse_lora_stack(loras))
        except ValueError:
            return loras


_register_lora_routes()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LoraStack": FrameCraftLoraStack}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LoraStack": "LoRA Stack ◈"}
