"""Photo Camera ◈ — derive perspective camera and 360 strip placement from subject mask."""

from __future__ import annotations

import math

BACKDROP_TURN = 90.0


def subject_crop_box(mask, pad_factor: float = 1.1, max_side: int = 1024):
    """Square crop box around foreground subject mask at scaled inspection size."""
    import numpy as np

    m = np.asarray(mask, dtype=np.float64)
    h, w = m.shape
    border = np.concatenate([m[0, :], m[-1, :], m[:, 0], m[:, -1]])
    center = m[h // 4 : h - h // 4, w // 4 : w - w // 4]
    if border.mean() > 0.5 and center.mean() < 0.5:
        m = 1.0 - m
    scale = min(1.0, max_side / max(h, w)) if max(h, w) > max_side else 1.0
    tw, th = (int(w * scale), int(h * scale)) if scale != 1.0 else (w, h)
    ys, xs = np.nonzero(m > 0.8)
    if xs.size == 0:
        return (0.0, 0.0, float(tw), float(th)), (tw, th)
    x0, x1 = xs.min() * scale, (xs.max() + 1) * scale - 1
    y0, y1 = ys.min() * scale, (ys.max() + 1) * scale - 1
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    side = int(max(x1 - x0 + 1, y1 - y0 + 1) * pad_factor)
    half = math.ceil(side / 2)
    left, top = int(cx - half), int(cy - half)
    return (float(left), float(top), float(left + 2 * half), float(top + 2 * half)), (tw, th)


def look_quaternion(eye, target) -> dict[str, float]:
    """Build Y-up, roll-free three.js quaternion looking from ``eye`` toward ``target``."""
    dx, dy, dz = (e - t for e, t in zip(eye, target))
    yaw = math.atan2(dx, dz)
    pitch = -math.atan2(dy, math.hypot(dx, dz))
    cy, sy, cp, sp = math.cos(yaw / 2), math.sin(yaw / 2), math.cos(pitch / 2), math.sin(pitch / 2)
    return {"x": cy * sp, "y": sy * cp, "z": -sy * sp, "w": cy * cp}


def solve_photo_camera(box, size, fov: float, canvas_width: int = 2048) -> dict:
    """Compute crop FoV, Load3D camera info, and 360 backdrop placement coordinates."""
    x1, y1, x2, y2 = (float(v) for v in box)
    w, h = int(size[0]), int(size[1])
    fov = min(170.0, max(1.0, float(fov)))
    focal = (w / 2.0) / math.tan(math.radians(fov) / 2.0)
    side = max(1.0, x2 - x1)
    crop_fov = math.degrees(2.0 * math.atan((side / 2.0) / focal))
    dist = 0.5 / math.tan(math.radians(crop_fov) / 2.0)

    cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
    dx = (w / 2.0 - cx) / focal
    dy = (cy - h / 2.0) / focal
    norm = math.sqrt(dx * dx + dy * dy + 1.0)
    eye = (0.0, 0.0, dist)
    target = (dx / norm * dist, dy / norm * dist, dist - dist / norm)
    vfov = math.degrees(2.0 * math.atan((h / 2.0) / focal))
    xyz = lambda v: {"x": float(v[0]), "y": float(v[1]), "z": float(v[2])}
    camera = {
        "position": xyz(eye),
        "target": xyz(target),
        "quaternion": look_quaternion(eye, target),
        "fov": vfov,
        "aspect": w / max(1, h),
        "zoom": 1,
        "cameraType": "perspective",
        "near": 0.01,
        "far": 10000,
        "frustum": {"left": -5, "right": 5, "top": 5, "bottom": -5},
    }

    cw = max(8, int(canvas_width))
    ch = cw // 2
    yaw = math.atan2(dx, 1.0)
    pitch = math.atan2(dy, math.hypot(dx, 1.0))
    strip_w = max(1, round(cw * fov / 360.0))
    strip_h = max(1, round(strip_w * h / max(1, w)))
    ctr_x = (0.5 + yaw / (2 * math.pi)) * cw
    ctr_y = (0.5 - pitch / math.pi) * ch
    return {
        "crop_fov": crop_fov,
        "camera_info": camera,
        "strip_width": int(strip_w),
        "strip_x": int(round(ctr_x - strip_w / 2.0)),
        "strip_y": int(round(ctr_y - strip_h / 2.0)),
        "distance": dist,
    }


def _crop_box(image, mask, pad_factor: float, max_side: int):
    try:
        from comfy_extras.nodes_images import _crop_image_with_mask

        _, box, size = _crop_image_with_mask(
            image[0, :, :, :3], mask[0], max_image_size=max_side, pad_factor=pad_factor, aspect_ratio=1.0
        )
        return tuple(float(v) for v in box), (int(size[0]), int(size[1]))
    except Exception:
        return subject_crop_box(mask[0].float().cpu().numpy(), pad_factor, max_side)


class FrameCraftPhotoCamera:
    CATEGORY = "◈ FrameCraft/Image"
    DESCRIPTION = (
        "Computes perspective 3D camera parameters, subject crop FoV, and equirectangular 360 placement "
        "from a photo, subject mask, and horizontal field of view."
    )
    SEARCH_ALIASES = ["photo camera", "camera info", "fov", "pixal3d", "360 camera", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Source photo."}),
                "mask": ("MASK", {"tooltip": "Subject foreground mask."}),
                "fov": ("FLOAT", {"default": 55.0, "min": 1.0, "max": 170.0, "step": 0.1, "tooltip": "Horizontal camera field of view in degrees."}),
                "pad_factor": ("FLOAT", {"default": 1.1, "min": 1.0, "max": 2.0, "step": 0.01, "tooltip": "Square crop pad factor around subject."}),
                "canvas_width": ("INT", {"default": 2048, "min": 8, "max": 16384, "step": 8, "tooltip": "360 panorama canvas width."}),
            },
        }

    RETURN_TYPES = ("FLOAT", "LOAD3D_CAMERA", "INT", "INT", "INT")
    RETURN_NAMES = ("crop_fov", "camera_info", "strip_width", "strip_x", "strip_y")
    OUTPUT_TOOLTIPS = ("Subject crop FoV.", "Camera dict for 3D viewer.", "Projected width on 360 canvas.", "Left offset on 360 canvas.", "Top offset on 360 canvas.")
    FUNCTION = "solve"

    def solve(self, image, mask, fov: float, pad_factor: float, canvas_width: int):
        if mask.ndim == 2:
            mask = mask.unsqueeze(0)
        if tuple(mask.shape[-2:]) != tuple(image.shape[1:3]):
            from ._resize_helpers import resample_bhwc
            mask = resample_bhwc(mask.unsqueeze(-1).float(), int(image.shape[2]), int(image.shape[1]), "bilinear")[..., 0]
        box, size = _crop_box(image, mask, float(pad_factor), 1024)
        out = solve_photo_camera(box, size, float(fov), int(canvas_width))
        ui = [round(float(fov), 1), round(out["crop_fov"], 1), out["strip_width"], out["strip_x"], out["strip_y"]]
        return {
            "ui": {"fc_photo_camera": ui},
            "result": (out["crop_fov"], out["camera_info"], out["strip_width"], out["strip_x"], out["strip_y"]),
        }


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PhotoCamera": FrameCraftPhotoCamera}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PhotoCamera": "Photo Camera ◈"}
