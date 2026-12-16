"""Smart Load Image ◈ — load and size/crop an image in one compact node."""

from __future__ import annotations

from pathlib import Path
import numpy as np

from ._execution_helpers import ignore_extra_inputs
from ._media_helpers import list_input_images, load_image_frames, resolve_input_path, stable_file_fingerprint
from ._resize_helpers import INTERPOLATION_MODES, compute_target_box, resample_bhwc, snap_multiple

SIZE_MODES = ("off", "megapixels", "longest side", "scale", "fit inside", "crop to fill", "crop")
KEEP_ANCHORS = ("center", "top left", "top", "top right", "left", "right", "bottom left", "bottom", "bottom right")


class FrameCraftLoadImage:
    CATEGORY = "◈ FrameCraft/Loaders"
    DESCRIPTION = (
        "Loads an image from ComfyUI's input folder and optionally resizes or crops it "
        "in the same node (megapixels, longest side, scale, fit inside, or center/anchor crop), "
        "returning image, transparency mask, final & original sizes, and filename."
    )
    SEARCH_ALIASES = ["load image", "smart load", "resize on load", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": (list_input_images(), {"image_upload": True, "tooltip": "Pick or upload an image."}),
                "size": (list(SIZE_MODES), {"default": "off", "tooltip": "Optional resize or crop on load."}),
                "megapixels": ("FLOAT", {"default": 1.0, "min": 0.01, "max": 64.0, "step": 0.01, "tooltip": "Target megapixels."}),
                "longest_side": ("INT", {"default": 1024, "min": 16, "max": 16384, "step": 1, "tooltip": "Target longest edge."}),
                "scale": ("FLOAT", {"default": 1.0, "min": 0.05, "max": 8.0, "step": 0.01, "tooltip": "Scale multiplier."}),
                "width": ("INT", {"default": 1024, "min": 16, "max": 16384, "step": 1, "tooltip": "Box width."}),
                "height": ("INT", {"default": 1024, "min": 16, "max": 16384, "step": 1, "tooltip": "Box height."}),
                "multiple": ("INT", {"default": 8, "min": 1, "max": 512, "step": 1, "tooltip": "Round output size to multiple."}),
            },
            "optional": {
                "keep": (list(KEEP_ANCHORS), {"default": "center", "tooltip": "Which area to keep when cropping."}),
                "method": (list(INTERPOLATION_MODES), {"default": "lanczos", "tooltip": "Resize filter."}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT", "INT", "STRING", "INT", "INT")
    RETURN_NAMES = ("image", "mask", "width", "height", "filename", "original_width", "original_height")
    OUTPUT_TOOLTIPS = ("Loaded image.", "Transparency mask (white = transparent).", "Final width.", "Final height.", "File basename without extension.", "Source width.", "Source height.")
    FUNCTION = "load"

    def load(self, image: str, size="off", megapixels=1.0, longest_side=1024, scale=1.0, width=1024, height=1024, multiple=8, keep="center", method="lanczos"):
        import torch

        path = resolve_input_path(image)
        frames = load_image_frames(path)
        orig_w, orig_h = frames[0].size
        rgb_list, mask_list = [], []
        for frame in frames:
            rgba = frame.convert("RGBA")
            arr = np.asarray(rgba, dtype=np.float32) / 255.0
            rgb_list.append(torch.from_numpy(arr[..., :3]))
            mask_list.append(torch.from_numpy(1.0 - arr[..., 3]))
        img_t = torch.stack(rgb_list)
        msk_t = torch.stack(mask_list)

        mode = str(size)
        if mode == "megapixels":
            tw, th = compute_target_box(orig_w, orig_h, "megapixels", 0, 0, 0, float(megapixels), 1.0, int(multiple))
            img_t = resample_bhwc(img_t, tw, th, str(method))
            msk_t = resample_bhwc(msk_t.unsqueeze(-1), tw, th, "bilinear")[..., 0]
        elif mode == "longest side":
            tw, th = compute_target_box(orig_w, orig_h, "longest_edge", 0, 0, int(longest_side), 0.0, 1.0, int(multiple))
            img_t = resample_bhwc(img_t, tw, th, str(method))
            msk_t = resample_bhwc(msk_t.unsqueeze(-1), tw, th, "bilinear")[..., 0]
        elif mode == "scale":
            tw, th = compute_target_box(orig_w, orig_h, "scale_factor", 0, 0, 0, 0.0, float(scale), int(multiple))
            img_t = resample_bhwc(img_t, tw, th, str(method))
            msk_t = resample_bhwc(msk_t.unsqueeze(-1), tw, th, "bilinear")[..., 0]
        elif mode == "fit inside":
            s = min(int(width) / orig_w, int(height) / orig_h)
            tw, th = snap_multiple(max(1, round(orig_w * s)), int(multiple)), snap_multiple(max(1, round(orig_h * s)), int(multiple))
            img_t = resample_bhwc(img_t, tw, th, str(method))
            msk_t = resample_bhwc(msk_t.unsqueeze(-1), tw, th, "bilinear")[..., 0]
        elif mode in ("crop to fill", "crop"):
            if mode == "crop to fill":
                s = max(int(width) / orig_w, int(height) / orig_h)
                rw, rh = max(int(width), round(orig_w * s)), max(int(height), round(orig_h * s))
                img_t = resample_bhwc(img_t, rw, rh, str(method))
                msk_t = resample_bhwc(msk_t.unsqueeze(-1), rw, rh, "bilinear")[..., 0]
            cw = min(img_t.shape[2], snap_multiple(int(width), int(multiple)))
            ch = min(img_t.shape[1], snap_multiple(int(height), int(multiple)))
            ox = 0 if "left" in keep else (img_t.shape[2] - cw if "right" in keep else (img_t.shape[2] - cw) // 2)
            oy = 0 if "top" in keep else (img_t.shape[1] - ch if "bottom" in keep else (img_t.shape[1] - ch) // 2)
            img_t = img_t[:, oy : oy + ch, ox : ox + cw, :].contiguous()
            msk_t = msk_t[:, oy : oy + ch, ox : ox + cw].contiguous()

        out_h, out_w = int(img_t.shape[1]), int(img_t.shape[2])
        return (img_t, msk_t, out_w, out_h, Path(path).stem, orig_w, orig_h)

    @classmethod
    @ignore_extra_inputs
    def VALIDATE_INPUTS(cls, image):
        try:
            resolve_input_path(image)
        except Exception as exc:
            return f"Smart Load Image: {exc}"
        return True

    @classmethod
    def IS_CHANGED(cls, image, **values):
        try:
            path = resolve_input_path(image)
        except Exception:
            path = None
        return stable_file_fingerprint(path, {"image": image, **values})


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_LoadImage": FrameCraftLoadImage}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_LoadImage": "Smart Load Image ◈"}
