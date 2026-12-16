"""Contained TorchScript LaMa loading and batch inpainting helpers."""

from __future__ import annotations

from functools import lru_cache
import hashlib
import logging
from pathlib import Path

from ._execution_helpers import comfy_torch_device, progress_bar, raise_if_interrupted

try:
    import folder_paths
except ImportError:
    folder_paths = None

MODEL_FOLDER = "lama"
MODEL_EXTENSIONS = {".pt", ".pth"}
DEFAULT_MODEL_NAME = "big-lama.pt"
# TorchScript executes pickled code on load; only known big-lama.pt builds are loaded.
KNOWN_MODEL_SHA256 = {
    "344c77bbcb158f17dd143070d1e789f38a66c04202311ae3a258ef66667a9ea9",
    "7ba7aa7ac37a4d41fdbbeba3a2af7ead18058552997e3a3cd1a3b2210c9e6b4c",
}
PREVIEW_MAX_SIZE = 512


def register_lama_folder() -> None:
    if folder_paths is None:
        return
    model_dir = str(Path(folder_paths.models_dir, MODEL_FOLDER))
    existing = folder_paths.folder_names_and_paths.get(MODEL_FOLDER)
    if existing is None:
        folder_paths.folder_names_and_paths[MODEL_FOLDER] = ([model_dir], set(MODEL_EXTENSIONS))
        return
    paths, exts = existing
    if model_dir not in paths:
        paths.append(model_dir)
    exts.update(MODEL_EXTENSIONS)


def list_lama_models() -> list[str]:
    register_lama_folder()
    if folder_paths is None:
        return [DEFAULT_MODEL_NAME]
    return folder_paths.get_filename_list(MODEL_FOLDER) or [DEFAULT_MODEL_NAME]


def resolve_lama_model(model_name: str) -> Path:
    register_lama_folder()
    if folder_paths is not None:
        resolved = folder_paths.get_full_path(MODEL_FOLDER, model_name)
        if resolved:
            return Path(resolved).resolve()
    raise FileNotFoundError(
        f"LaMa checkpoint {model_name!r} not found under ComfyUI/models/lama/{DEFAULT_MODEL_NAME}."
    )


def _verify_known_sha256(path: Path) -> None:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    if h.hexdigest() not in KNOWN_MODEL_SHA256:
        logging.warning("[FrameCraft] LaMa Inpaint refused unknown model hash %s (%s)", h.hexdigest(), path.name)
        raise ValueError(
            f"LaMa Inpaint refused '{path.name}' because its SHA-256 does not match a known verified {DEFAULT_MODEL_NAME}."
        )


@lru_cache(maxsize=2)
def load_lama_model(model_path: str):
    import torch

    _verify_known_sha256(Path(model_path))
    model = torch.jit.load(model_path, map_location="cpu")
    model.eval()
    return model


def _extract_tensor(out):
    import torch

    if isinstance(out, torch.Tensor):
        return out
    if isinstance(out, (tuple, list)) and out:
        return _extract_tensor(out[0])
    if isinstance(out, dict):
        for k in ("inpainted", "image", "output"):
            if k in out:
                return _extract_tensor(out[k])
    raise RuntimeError("LaMa model returned an unsupported output type.")


def run_lama_inpaint(images, masks, model_name: str):
    import torch
    import torch.nn.functional as F

    if getattr(images, "ndim", 0) != 4 or images.shape[0] < 1 or images.shape[-1] < 3:
        raise ValueError("LaMa Inpaint expected BHWC RGB image batch.")
    if masks.ndim == 2:
        masks = masks.unsqueeze(0)
    if masks.ndim != 3 or masks.shape[0] not in (1, images.shape[0]):
        raise ValueError("LaMa Inpaint expected 1 mask or 1 mask per frame.")

    b, h, w, _ = images.shape
    m = masks.float().clamp(0.0, 1.0)
    if tuple(m.shape[-2:]) != (h, w):
        if m.shape[-2:] == (64, 64) and not bool((m > 0.01).any()):
            raise ValueError("Mask is empty (unpainted 64x64 placeholder).")
        m = F.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False).squeeze(1)
    if m.shape[0] == 1 and b > 1:
        m = m.expand(b, h, w)

    path = resolve_lama_model(model_name)
    device = comfy_torch_device()
    model = load_lama_model(str(path))
    model.to(device)
    outputs = []
    prog = progress_bar(b)
    try:
        for i in range(b):
            raise_if_interrupted()
            src = images[i].float().clamp(0.0, 1.0)
            rgb = src[..., :3].permute(2, 0, 1).unsqueeze(0).to(device)
            soft = m[i].unsqueeze(0).unsqueeze(0).to(device)
            bin_m = (soft > 0.0).to(dtype=rgb.dtype)
            ph, pw = (-h) % 8, (-w) % 8
            if ph or pw:
                rgb = F.pad(rgb, (0, pw, 0, ph), mode="replicate")
                bin_m = F.pad(bin_m, (0, pw, 0, ph))
            with torch.inference_mode():
                gen = torch.nan_to_num(_extract_tensor(model(rgb, bin_m)).float()[:, :3, :h, :w], nan=0.0, posinf=1.0, neginf=0.0)
            blended = gen * soft[:, :, :h, :w] + rgb[:, :3, :h, :w] * (1.0 - soft[:, :, :h, :w])
            out_rgb = blended.squeeze(0).permute(1, 2, 0).to(src.device)
            if src.shape[-1] > 3:
                out_rgb = torch.cat((out_rgb, src[..., 3:]), dim=-1)
            outputs.append(out_rgb.to(dtype=images.dtype).clamp(0.0, 1.0))
            if prog is not None:
                prog.update_absolute(i + 1, b)
        return torch.stack(outputs, dim=0)
    finally:
        if device.type != "cpu":
            model.to(torch.device("cpu"))


register_lama_folder()
