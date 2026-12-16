"""Prompt Mask ◈ — find objects by natural-language text via ComfyUI's SAM 3."""

from __future__ import annotations

import sys
import torch
from ._preview_helpers import preview_payload, temp_prefix
from ._route_errors import error_detail
from .node_mask_refine import _fill_interior_holes

SEVERAL_MODES = ("all", "largest")
IF_NOTHING_MODES = ("stop the run", "empty mask")


def _core_nodes() -> dict:
    mappings = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    return mappings if isinstance(mappings, dict) else {}


def _free_sam3(model, clip) -> bool:
    mm = sys.modules.get("comfy.model_management")
    unload = getattr(mm, "unload_model_and_clones", None)
    if unload is None:
        return False
    freed = False
    for patcher in (model, getattr(clip, "patcher", None)):
        if patcher is None:
            continue
        try:
            unload(patcher)
            freed = True
        except Exception:
            pass
    return freed


class FrameCraftPromptMask:
    CATEGORY = "◈ FrameCraft/Mask"
    DESCRIPTION = (
        "Type what you want to mask in plain words (e.g. 'the red jacket') using ComfyUI's "
        "built-in SAM 3 model. Outputs the mask, transparent RGBA cutout, and match count."
    )
    SEARCH_ALIASES = ["prompt mask", "mask by name", "sam3", "segment", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source image batch."}),
                "model": ("MODEL", {"tooltip": "SAM 3 MODEL from Load Checkpoint."}),
                "clip": ("CLIP", {"tooltip": "SAM 3 CLIP from Load Checkpoint."}),
                "prompt": ("STRING", {"default": "the person", "multiline": False, "tooltip": "Plain description of what to segment."}),
                "several": (list(SEVERAL_MODES), {"default": "all", "tooltip": "Keep all matches or only the largest."}),
                "if_nothing": (list(IF_NOTHING_MODES), {"default": "stop the run", "tooltip": "Stop cleanly or return an empty mask when nothing matches."}),
            },
            "optional": {
                "threshold": ("FLOAT", {"default": 0.5, "min": 0.05, "max": 0.95, "step": 0.05, "tooltip": "Detection confidence threshold."}),
                "fill_holes": ("BOOLEAN", {"default": False, "tooltip": "Fill small enclosed gaps in matches."}),
                "free_vram": ("BOOLEAN", {"default": False, "tooltip": "Unload SAM 3 immediately after running."}),
                "preview": ("BOOLEAN", {"default": True, "tooltip": "Show tinted detection preview."}),
            },
        }

    RETURN_TYPES = ("MASK", "IMAGE", "INT")
    RETURN_NAMES = ("mask", "cut_out", "found")
    OUTPUT_TOOLTIPS = ("Detected mask.", "Transparent RGBA cutout.", "Number of detected instances.")
    FUNCTION = "detect"

    def __init__(self):
        self._prefix = temp_prefix("prompt_mask")

    def detect(self, image, model, clip, prompt: str, several: str, if_nothing: str, threshold: float = 0.5, fill_holes: bool = False, free_vram: bool = False, preview: bool = True):
        text = str(prompt or "").strip()
        if not text:
            raise ValueError("Prompt Mask: type what to look for first.")
        core = _core_nodes()
        detector = core.get("SAM3_Detect")
        encoder = core.get("CLIPTextEncode")
        if detector is None or encoder is None or not hasattr(detector, "execute"):
            raise RuntimeError("Prompt Mask requires ComfyUI 0.20+ with SAM3_Detect.")

        try:
            cond = encoder().encode(clip, text)[0]
            output = detector.execute(
                model=model,
                image=image,
                conditioning=cond,
                threshold=float(threshold),
                refine_iterations=2,
                individual_masks=True,
            )
        except Exception as err:
            if type(err).__name__ == "InterruptProcessingException" or "out of memory" in str(err).lower():
                raise
            raise RuntimeError(f"Prompt Mask failed ({error_detail(err)}). Ensure SAM 3 checkpoint is connected.") from err
        finally:
            if free_vram:
                _free_sam3(model, clip)

        masks, boxes = output.result
        counts = [len(f) for f in boxes]
        found = int(counts[0]) if counts else 0
        if sum(counts) == 0 and if_nothing != "empty mask":
            raise RuntimeError(f"Prompt Mask: nothing matched '{text}'.")

        b, h, w, _ = image.shape
        if sum(counts) == 0:
            merged = torch.zeros((b, h, w), dtype=torch.float32)
        else:
            per_frame = []
            offset = 0
            for c in counts:
                if c == 0:
                    per_frame.append(torch.zeros((h, w), dtype=torch.float32))
                else:
                    chunk = masks[offset : offset + c].float()
                    if several == "largest":
                        areas = chunk.sum(dim=(1, 2))
                        per_frame.append(chunk[int(torch.argmax(areas).item())])
                    else:
                        per_frame.append(chunk.max(dim=0).values)
                    offset += c
            merged = torch.stack(per_frame).clamp(0.0, 1.0)

        if fill_holes:
            import numpy as np
            merged = torch.stack([torch.from_numpy(_fill_interior_holes(merged[i].cpu().numpy())) for i in range(merged.shape[0])])

        cut_out = torch.cat([image[..., :3].float().cpu(), merged.unsqueeze(-1)], dim=-1).clamp(0.0, 1.0)
        result = (merged, cut_out, found)
        if not preview:
            return {"ui": {"images": []}, "result": result}
        tint = torch.tensor([0.42, 0.48, 1.0]).view(1, 1, 1, 3)
        vis = image[..., :3].float().cpu() * (1.0 - merged.unsqueeze(-1) * 0.45) + tint * (merged.unsqueeze(-1) * 0.45)
        return preview_payload(vis.clamp(0.0, 1.0), self._prefix, "Prompt Mask", result)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PromptMask": FrameCraftPromptMask}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PromptMask": "Prompt Mask ◈"}
