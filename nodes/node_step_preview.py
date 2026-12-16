"""Step Preview ◈ — live sampler preview with early stop control."""

from __future__ import annotations

STEP_NODE_ID = "FRAMECRAFT_StepPreview"
UNCHOSEN = (None, "", "default")


def wants_step_preview(prompt) -> bool:
    if not isinstance(prompt, dict):
        return False
    return any(
        isinstance(entry, dict) and entry.get("class_type") == STEP_NODE_ID
        for entry in prompt.values()
    )


def inject_step_preview(json_data, server_method: str | None = None):
    if not isinstance(json_data, dict) or not wants_step_preview(json_data.get("prompt")):
        return json_data
    if server_method not in UNCHOSEN and server_method != "none":
        return json_data
    extra = json_data.setdefault("extra_data", {})
    if isinstance(extra, dict) and extra.get("preview_method") in UNCHOSEN:
        extra["preview_method"] = "auto"
    return json_data


def _register_prompt_hook() -> None:
    try:
        from server import PromptServer
        import latent_preview
    except Exception:
        return
    instance = getattr(PromptServer, "instance", None)
    if instance is None or getattr(instance, "_framecraft_step_preview", False):
        return
    if not callable(getattr(instance, "add_on_prompt_handler", None)):
        return
    instance._framecraft_step_preview = True

    def handler(json_data):
        try:
            default_m = getattr(latent_preview, "default_preview_method", None)
            method = str(getattr(default_m, "value", default_m)) if default_m is not None else None
            return inject_step_preview(json_data, method)
        except Exception:
            return json_data

    instance.add_on_prompt_handler(handler)


class FrameCraftStepPreview:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Watches active samplers step by step with one-click Stop and Stop All buttons, "
        "automatically enabling live step previews for the run without wires."
    )
    SEARCH_ALIASES = ["step preview", "live preview", "stop run", "cancel", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"

    def noop(self):
        return ()


_register_prompt_hook()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_StepPreview": FrameCraftStepPreview}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_StepPreview": "Step Preview ◈"}
