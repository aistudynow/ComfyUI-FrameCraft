"""Load & Extend Image ◈ — prepare an outpaint canvas with smart fills and stitcher."""

from __future__ import annotations

import math
import numpy as np
from PIL import Image, ImageFilter

from ._execution_helpers import ignore_extra_inputs
from ._inpaint_helpers import build_transform_stitcher
from ._media_helpers import list_input_images, load_image_frames, parse_color_rgb, resolve_input_path, stable_file_fingerprint
from ._resize_helpers import resample_bhwc, snap_multiple

EXTEND_FILL_MODES = ("mirror", "edge stretch", "average edge", "pillarbox blur", "color")


def _pad_pil(pil: Image.Image, pl: int, pt: int, pr: int, pb: int, mode: str, fill_color: str, blur_r: float) -> Image.Image:
    rgb = pil.convert("RGB")
    w, h = rgb.size
    nw, nh = w + pl + pr, h + pt + pb
    if nw == w and nh == h:
        return rgb
    arr = np.asarray(rgb, dtype=np.uint8)
    if mode == "mirror":
        padded = np.pad(arr, ((pt, pb), (pl, pr), (0, 0)), mode="reflect")
        return Image.fromarray(padded, mode="RGB")
    if mode == "edge stretch":
        padded = np.pad(arr, ((pt, pb), (pl, pr), (0, 0)), mode="edge")
        return Image.fromarray(padded, mode="RGB")
    if mode == "average edge":
        mean = tuple(int(round(v)) for v in arr.mean(axis=(0, 1)))
        canvas = Image.new("RGB", (nw, nh), mean)
        canvas.paste(rgb, (pl, pt))
        return canvas
    if mode == "pillarbox blur":
        bg = rgb.resize((nw, nh), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(radius=max(1.0, float(blur_r))))
        bg.paste(rgb, (pl, pt))
        return bg
    canvas = Image.new("RGB", (nw, nh), parse_color_rgb(fill_color))
    canvas.paste(rgb, (pl, pt))
    return canvas


class FrameCraftLoadExtendImage:
    CATEGORY = "◈ FrameCraft/Loaders"
    DESCRIPTION = (
        "Loads an image (or uses an optional wired source_image) and extends its borders "
        "with mirror, edge stretch, pillarbox blur, average edge, or solid color fill. "
        "Outputs the padded canvas, outpaint mask, dimensions, stitcher, and unpadded reference."
    )
    SEARCH_ALIASES = ["load extend", "pad image", "outpaint", "mirror pad", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": (list_input_images(), {"image_upload": True, "tooltip": "Image from input folder (ignored when source_image is wired)."}),
                "mode": (list(EXTEND_FILL_MODES), {"default": "mirror", "tooltip": "How extended border pixels are filled."}),
                "fill_color": ("STRING", {"default": "#808080", "tooltip": "Fill color when mode is 'color'."}),
                "backdrop_blur": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0, "step": 1.0, "tooltip": "Blur radius for pillarbox blur mode."}),
                "feather": ("INT", {"default": 24, "min": 0, "max": 256, "step": 1, "tooltip": "Mask feather inside kept picture."}),
                "canvas_multiple": ("INT", {"default": 16, "min": 1, "max": 256, "step": 1, "tooltip": "Snap final canvas size to multiple."}),
                "target_megapixels": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 64.0, "step": 0.05, "tooltip": "Resize source to megapixel budget before padding (0 keeps native)."}),
                "pad_left": ("INT", {"default": 0, "min": 0, "max": 4096, "step": 8, "tooltip": "Left padding pixels."}),
                "pad_top": ("INT", {"default": 0, "min": 0, "max": 4096, "step": 8, "tooltip": "Top padding pixels."}),
                "pad_right": ("INT", {"default": 0, "min": 0, "max": 4096, "step": 8, "tooltip": "Right padding pixels."}),
                "pad_bottom": ("INT", {"default": 0, "min": 0, "max": 4096, "step": 8, "tooltip": "Bottom padding pixels."}),
            },
            "optional": {
                "source_image": ("IMAGE", {"tooltip": "Optional upstream image batch to pad instead of the file picker."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT", "INT", "FRAMECRAFT_STITCHER", "IMAGE")
    RETURN_NAMES = ("image", "mask", "width", "height", "stitcher", "reference")
    OUTPUT_TOOLTIPS = ("Padded canvas.", "Outpaint mask (white = extended area).", "Canvas width.", "Canvas height.", "Stitcher for Inpaint Stitch ◈.", "Unpadded reference image.")
    FUNCTION = "load_extend"

    def load_extend(self, image, mode, fill_color, backdrop_blur, feather, canvas_multiple, target_megapixels, pad_left, pad_top, pad_right, pad_bottom, source_image=None):
        import torch

        if source_image is not None:
            ref_t = source_image[..., :3].float()
            if float(target_megapixels) > 0.0:
                _, sh, sw, _ = ref_t.shape
                sc = math.sqrt((float(target_megapixels) * 1_048_576.0) / max(1, sw * sh))
                ref_t = resample_bhwc(ref_t, snap_multiple(max(8, round(sw * sc)), 8), snap_multiple(max(8, round(sh * sc)), 8), "lanczos")
            frames = [Image.fromarray(np.round(np.clip(ref_t[i].cpu().numpy(), 0, 1) * 255).astype(np.uint8), "RGB") for i in range(ref_t.shape[0])]
        else:
            path = resolve_input_path(image)
            frames = load_image_frames(path)
            if float(target_megapixels) > 0.0:
                sw, sh = frames[0].size
                sc = math.sqrt((float(target_megapixels) * 1_048_576.0) / max(1, sw * sh))
                nw, nh = snap_multiple(max(8, round(sw * sc)), 8), snap_multiple(max(8, round(sh * sc)), 8)
                frames = [f.resize((nw, nh), Image.Resampling.LANCZOS) for f in frames]
            ref_t = torch.stack([torch.from_numpy(np.asarray(f.convert("RGB"), dtype=np.float32) / 255.0) for f in frames])

        sw, sh = frames[0].size
        m = max(1, int(canvas_multiple))
        cw = snap_multiple(sw + int(pad_left) + int(pad_right), m)
        ch = snap_multiple(sh + int(pad_top) + int(pad_bottom), m)
        pl = int(pad_left) + max(0, cw - (sw + int(pad_left) + int(pad_right))) // 2
        pt = int(pad_top) + max(0, ch - (sh + int(pad_top) + int(pad_bottom))) // 2
        pr = max(0, cw - sw - pl)
        pb = max(0, ch - sh - pt)

        out_imgs, out_masks = [], []
        mask_pil = Image.new("L", (cw, ch), 255)
        mask_pil.paste(Image.new("L", (sw, sh), 0), (pl, pt))
        if int(feather) > 0:
            blurred = mask_pil.filter(ImageFilter.GaussianBlur(radius=float(feather) * 0.5))
            m_arr = np.maximum(np.asarray(mask_pil, dtype=np.float32) / 255.0, np.asarray(blurred, dtype=np.float32) / 255.0)
        else:
            m_arr = np.asarray(mask_pil, dtype=np.float32) / 255.0
        m_tensor = torch.from_numpy(np.clip(m_arr, 0.0, 1.0))

        for frame in frames:
            padded = _pad_pil(frame, pl, pt, pr, pb, str(mode), str(fill_color), float(backdrop_blur))
            out_imgs.append(torch.from_numpy(np.asarray(padded, dtype=np.float32) / 255.0))
            out_masks.append(m_tensor.clone())

        out_t = torch.stack(out_imgs)
        mask_t = torch.stack(out_masks)
        stitcher = build_transform_stitcher(out_t, mask_t, {"source_bbox": (pl, pt, pl + sw, pt + sh)}, stitch_blend=max(16, int(feather)), source="Load & Extend Image")
        return (out_t, mask_t, cw, ch, stitcher, ref_t)

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, image):
        # source_image may supply the frame; allow blank image list when empty.
        if not image:
            return True
        try:
            resolve_input_path(image)
        except Exception as exc:
            return f"Load & Extend Image: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, image, **values):
        try:
            path = resolve_input_path(image) if image else None
        except Exception:
            path = None
        return stable_file_fingerprint(path, {"image": image, **values})


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LoadExtendImage": FrameCraftLoadExtendImage}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LoadExtendImage": "Load & Extend Image ◈"}
