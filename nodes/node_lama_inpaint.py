"""LaMa Clean & Inpaint ◈ — fast TorchScript watermark/object cleanup."""

from __future__ import annotations

from ._execution_helpers import ignore_extra_inputs
from ._lama_helpers import DEFAULT_MODEL_NAME, list_lama_models, resolve_lama_model, run_lama_inpaint
from ._preview_helpers import preview_payload, temp_prefix


class FrameCraftLaMaInpaint:
    CATEGORY = "◈ FrameCraft/Inpaint"
    DESCRIPTION = (
        "Removes masked watermarks or objects across images and video frames using a verified local "
        "TorchScript LaMa checkpoint from ComfyUI/models/lama."
    )
    SEARCH_ALIASES = ["lama inpaint", "watermark remover", "object removal", "clean mask", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        models = list_lama_models()
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "BHWC images or video frames."}),
                "mask": ("MASK", {"tooltip": "White mask regions to clean/inpaint."}),
                "model": (models, {
                    "default": DEFAULT_MODEL_NAME if DEFAULT_MODEL_NAME in models else models[0],
                    "tooltip": "Verified big-lama.pt file under ComfyUI/models/lama.",
                }),
            },
            "optional": {
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Render node output preview."}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    OUTPUT_TOOLTIPS = ("Cleaned/inpainted image batch.",)
    FUNCTION = "inpaint"

    def __init__(self):
        self._prefix = temp_prefix("lama")

    def inpaint(self, image, mask, model: str, preview: bool = True):
        out = run_lama_inpaint(image, mask, model)
        if not preview:
            return (out,)
        return preview_payload(out, self._prefix, "LaMa Clean", (out,))

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, model):
        try:
            resolve_lama_model(model)
        except Exception as exc:
            return f"LaMa Clean & Inpaint: {exc}"
        return True


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LaMaInpaint": FrameCraftLaMaInpaint}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LaMaInpaint": "LaMa Clean & Inpaint ◈"}
