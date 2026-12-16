"""Layout Canvas ◈ — visual multi-box & rotated text layout editor."""

from __future__ import annotations

from pathlib import Path

from ._layout_helpers import (
    DEFAULT_SIZE,
    DIM_MAX,
    DIM_MIN,
    DIM_STEP,
    EMPTY_LAYOUT,
    bounding_boxes,
    boxes_from_input,
    canvas_boxes,
    h3_layout_prompt,
    input_fingerprint,
    mask_rects,
    parse_layout,
    placement_prompt,
    prompt_elements,
    regions_from_pixel_boxes,
    render_layout_preview,
    turned_mask_rows,
)
from ._preview_helpers import first_frame_to_pil, temp_prefix

try:
    import folder_paths
except ImportError:
    folder_paths = None

UI_KEY = "fc_layout_canvas"


def _save_bg(picture, prefix: str) -> dict | None:
    if folder_paths is None or picture is None:
        return None
    try:
        rgb = picture.convert("RGB")
        scale = min(1.0, 1536 / max(rgb.width, rgb.height, 1))
        if scale < 1.0:
            rgb = rgb.resize((max(1, round(rgb.width * scale)), max(1, round(rgb.height * scale))))
        fld, fn, cnt, sub, _ = folder_paths.get_save_image_path(prefix, folder_paths.get_temp_directory(), rgb.width, rgb.height)
        name = f"{fn}_{cnt:05}_.jpg"
        rgb.save(Path(fld) / name, quality=90)
        return {"filename": name, "subfolder": sub, "type": "temp"}
    except Exception:
        return None


class FrameCraftLayoutCanvas:
    CATEGORY = "◈ FrameCraft/Prompt"
    DESCRIPTION = (
        "Interactive visual layout editor for regional/typography prompting: draw, resize, color, "
        "and rotate labeled boxes directly over an optional canvas image, emitting preview, "
        "BOUNDING_BOX, elements ARRAY, rotated MASK, and structured placement prompts."
    )
    SEARCH_ALIASES = ["layout canvas", "layout boxes", "bounding boxes", "regional prompt", "bbox", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {},
            "optional": {
                "background": ("IMAGE", {"tooltip": "Optional background image shown under boxes."}),
                "bboxes": ("BOUNDING_BOX,ARRAY,STRING", {"tooltip": "Incoming bounding boxes or element array."}),
                "width": ("INT", {"default": DEFAULT_SIZE, "min": DIM_MIN, "max": DIM_MAX, "step": DIM_STEP, "tooltip": "Canvas width."}),
                "height": ("INT", {"default": DEFAULT_SIZE, "min": DIM_MIN, "max": DIM_MAX, "step": DIM_STEP, "tooltip": "Canvas height."}),
                "layout": ("STRING", {"default": EMPTY_LAYOUT, "multiline": False, "tooltip": "Serialized box layout payload."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "BOUNDING_BOX", "ARRAY", "MASK", "STRING", "STRING")
    RETURN_NAMES = ("preview", "bboxes", "elements", "mask", "h3_prompt", "placement")
    OUTPUT_TOOLTIPS = ("Layout preview image.", "Pixel bounding boxes.", "Element dicts on 0..1000 grid.", "Combined box & rotated box mask.", "Structured H3-compatible placement prompt.", "Natural-language placement prompt.")
    FUNCTION = "draw"

    def draw(self, background=None, bboxes=None, width=DEFAULT_SIZE, height=DEFAULT_SIZE, layout=EMPTY_LAYOUT):
        import numpy as np
        import torch

        w, h = int(width), int(height)
        incoming = boxes_from_input(bboxes, w, h)
        drawn, applied = parse_layout(layout, w, h)
        fp = input_fingerprint(bboxes) if incoming else ""
        from_wire = regions_from_pixel_boxes(incoming, w, h) if incoming else []
        regions = from_wire if incoming and fp != applied else drawn

        pic = None
        if background is not None:
            try:
                pic = first_frame_to_pil(background, "Layout Canvas")
            except ValueError:
                pic = None
        shape = (pic.width, pic.height) if pic is not None else (w, h)
        mw, mh = shape
        mask = torch.zeros((1, mh, mw), dtype=torch.float32)
        for l, t, r, b in mask_rects(regions, mw, mh):
            mask[0, t:b, l:r] = 1.0
        for row, f, e in turned_mask_rows(regions, mw, mh):
            mask[0, row, f:e] = 1.0

        note: dict = {"size": [w, h], "count": len(regions)}
        if incoming:
            note["incoming"] = {"fingerprint": fp, "boxes": canvas_boxes(from_wire)}
        if pic is not None:
            note["picture"] = [pic.width, pic.height]
            saved = _save_bg(pic, temp_prefix("layout_canvas"))
            if saved:
                note["background"] = saved

        pil_prev = render_layout_preview(regions, w, h, pic, shape)
        prev = torch.from_numpy(np.asarray(pil_prev, dtype=np.float32) / 255.0).unsqueeze(0)
        return {
            "ui": {UI_KEY: [note]},
            "result": (
                prev,
                bounding_boxes(regions, w, h, shape),
                prompt_elements(regions, shape),
                mask,
                h3_layout_prompt(regions, shape, scene=pic is not None),
                placement_prompt(regions, shape),
            ),
        }


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LayoutCanvas": FrameCraftLayoutCanvas}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LayoutCanvas": "Layout Canvas ◈"}
