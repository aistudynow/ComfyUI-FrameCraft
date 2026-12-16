"""3D Pause Shot ◈ — interactive pause/resume camera & 360 backdrop gate."""

from __future__ import annotations

import copy
import json
import math
import os
import random
import threading

import numpy as np

EVENT_WAIT = "framecraft-pause-shot"
EVENT_DONE = "framecraft-pause-shot-done"
MAX_SIDE = 4096
MAX_VIEW = 20000
DEG = math.pi / 180.0

_WAITING: dict[str, dict] = {}
_LOCK = threading.Lock()
_VIEWER_RESULTS: dict[str, dict] = {}
MODEL_EXTS = (".glb", ".gltf", ".obj", ".fbx", ".stl", ".usdz", ".ply", ".spz", ".splat", ".ksplat")


def _num(val, default: float) -> float:
    return float(val) if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val) else default


def _quat_matrix(q) -> np.ndarray:
    x, y, z, w = (float(v) for v in q)
    n = math.sqrt(x * x + y * y + z * z + w * w) or 1.0
    x, y, z, w = x / n, y / n, z / n, w / n
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def _euler_zxy(x: float, y: float, z: float) -> np.ndarray:
    a, b, c, d, e, f = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    return np.array([
        [c * e - d * f * b, -a * f, d * e + c * f * b],
        [c * f + d * e * b, a * e, d * f - c * e * b],
        [-a * d, b, a * c],
    ])


def render_360_backdrop(panorama: np.ndarray, camera: dict, sky: dict, width: int, height: int) -> np.ndarray:
    sky = sky if isinstance(sky, dict) else {}
    camera = camera if isinstance(camera, dict) else {}
    q = camera.get("quaternion") or {}
    turn = [q.get(k, 0.0 if k != "w" else 1.0) for k in ("x", "y", "z", "w")]
    if sky.get("orbit") == "fixed" and isinstance(sky.get("view"), list) and len(sky["view"]) == 4:
        turn = sky["view"]
    fov = min(170.0, max(1.0, _num(sky.get("fov"), _num(camera.get("fov"), 35.0))))
    half = math.tan(fov * DEG / 2.0)
    aspect = width / max(1, height)
    xs = ((np.arange(width) + 0.5) / width * 2 - 1) * half * aspect
    ys = (1 - (np.arange(height) + 0.5) / height * 2) * half
    gx, gy = np.meshgrid(xs, ys)
    dirs = np.stack([gx, gy, -np.ones_like(gx)], -1)
    dirs /= np.linalg.norm(dirs, axis=-1, keepdims=True)
    rot = _euler_zxy(_num(sky.get("tilt"), 0) * DEG, _num(sky.get("turn"), 0) * DEG, _num(sky.get("roll"), 0) * DEG).T
    world = dirs @ (rot @ _quat_matrix(turn)).T
    ph, pw = panorama.shape[:2]
    u = np.arctan2(world[..., 2], world[..., 0]) / (2 * math.pi) + 0.5
    v = np.arcsin(np.clip(world[..., 1], -1, 1)) / math.pi + 0.5
    px, py = u * pw - 0.5, (1 - v) * ph - 0.5
    x0, y0 = np.floor(px).astype(np.int64), np.clip(np.floor(py).astype(np.int64), 0, ph - 1)
    y1, x1 = np.clip(y0 + 1, 0, ph - 1), (x0 + 1) % pw
    x0 %= pw
    fx, fy = (px - x0)[..., None], np.clip(py - y0, 0, 1)[..., None]
    pic = (panorama[y0, x0] * (1 - fx) + panorama[y0, x1] * fx) * (1 - fy) + (panorama[y1, x0] * (1 - fx) + panorama[y1, x1] * fx) * fy
    return np.clip(pic * (_num(sky.get("bright"), 100) / 100.0), 0, 1)


def _clean_ground(g) -> dict | None:
    if not isinstance(g, dict):
        return None
    vals = {k: _num(g.get(k), math.nan) for k in ("y", "cx", "cz", "rx", "rz")}
    if not all(math.isfinite(v) for v in vals.values()) or vals["rx"] <= 0 or vals["rz"] <= 0:
        return None
    return vals


def _shadow_mask(camera: dict, ground, strength: float, width: int, height: int) -> np.ndarray:
    alpha = np.zeros((height, width), dtype=np.float64)
    g = _clean_ground(ground)
    strength = min(1.0, max(0.0, float(strength)))
    if g is None or strength <= 0 or not isinstance(camera, dict):
        return alpha
    vec = lambda d, fb: np.array([_num(d.get(k), dv) for k, dv in zip("xyz", fb)]) if isinstance(d, dict) else np.array(fb)
    eye = vec(camera.get("position"), (0.0, 0.0, 5.0))
    if eye[1] <= g["y"]:
        return alpha
    fwd = vec(camera.get("target"), (0.0, 0.0, 0.0)) - eye
    if np.linalg.norm(fwd) < 1e-9:
        return alpha
    fwd /= np.linalg.norm(fwd)
    up = np.array([0.0, 1.0, 0.0]) if abs(fwd[1]) < 0.99 else np.array([0.0, 0.0, 1.0])
    right = np.cross(fwd, up)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    tn = math.tan(min(170.0, max(1.0, _num(camera.get("fov"), 40.0))) * DEG / 2.0) / max(1e-3, _num(camera.get("zoom"), 1.0))
    gx, gy = np.meshgrid((np.arange(width) + 0.5) / width * 2 - 1, 1 - (np.arange(height) + 0.5) / height * 2)
    rays = right * (gx * tn * (width / max(1, height)))[..., None] + up * (gy * tn)[..., None] + fwd
    with np.errstate(divide="ignore", invalid="ignore"):
        t = (g["y"] - eye[1]) / rays[..., 1]
    hit = np.isfinite(t) & (t > 0)
    t = np.where(hit, t, 0.0)
    dist = np.sqrt(((eye[0] + rays[..., 0] * t - g["cx"]) / g["rx"]) ** 2 + ((eye[2] + rays[..., 2] * t - g["cz"]) / g["rz"]) ** 2)
    fall = np.clip(1.0 - dist * dist, 0.0, 1.0) ** 2
    return np.where(hit, fall * strength, 0.0)


def _clean_cut(val) -> dict | None:
    if not isinstance(val, dict):
        return None
    front = min(99.0, max(0.0, _num(val.get("front"), 0.0)))
    back = min(99.0 - front, max(0.0, _num(val.get("back"), 0.0)))
    return {"front": front, "back": back} if (front > 0 or back > 0) else None


def slice_mesh_by_depth(mesh, model_info, camera_info, cut):
    cut = _clean_cut(cut)
    if mesh is None or cut is None or not isinstance(camera_info, dict) or not isinstance(camera_info.get("position"), dict):
        return mesh
    eye = np.array([_num(camera_info["position"].get(k), 0.0) for k in "xyz"], dtype=np.float64)
    if isinstance(camera_info.get("target"), dict):
        fwd = np.array([_num(camera_info["target"].get(k), 0.0) for k in "xyz"], dtype=np.float64) - eye
    else:
        return mesh
    norm = float(np.linalg.norm(fwd))
    if norm < 1e-9:
        return mesh
    fwd /= norm
    verts = getattr(mesh, "vertices", None)
    faces = getattr(mesh, "faces", None)
    if verts is None or faces is None:
        return mesh
    pts = np.asarray(verts, dtype=np.float64)
    f_arr = np.asarray(faces, dtype=np.int64)
    if pts.ndim != 2 or f_arr.ndim != 2 or len(pts) == 0:
        return mesh
    tr = model_info[0] if isinstance(model_info, list) and model_info else model_info
    if isinstance(tr, dict) and isinstance(tr.get("quaternion"), dict):
        q = tr["quaternion"]
        rot = _quat_matrix([_num(q.get(k), 0.0) for k in "xyzw"])
        sc = np.array([_num((tr.get("scale") or {}).get(k), 1.0) for k in "xyz"])
        pos = np.array([_num((tr.get("position") or {}).get(k), 0.0) for k in "xyz"])
        pts = (pts * sc) @ rot.T + pos
    depth = (pts - eye) @ fwd
    lo, hi = float(depth.min()), float(depth.max())
    near, far = lo + (hi - lo) * cut["front"] / 100.0, hi - (hi - lo) * cut["back"] / 100.0
    keep = (depth[f_arr].mean(1) >= near) & (depth[f_arr].mean(1) <= far)
    out = copy.copy(mesh)
    out.faces = f_arr[keep]
    return out


def clean_payload_value(val, depth: int = 0):
    if depth > 4:
        return None
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val if math.isfinite(val) else None
    if isinstance(val, str):
        return val if len(val) <= 40 else None
    if isinstance(val, list):
        return [x for x in (clean_payload_value(v, depth + 1) for v in val[:16]) if x is not None]
    if isinstance(val, dict):
        return {k: x for k, v in list(val.items())[:32] if isinstance(k, str) and len(k) <= 40 and (x := clean_payload_value(v, depth + 1)) is not None}
    return None


def answer_pause_gate(body) -> tuple[int, dict]:
    if not isinstance(body, dict):
        return 400, {"error": "Invalid pause answer payload."}
    node_id, action = body.get("node"), body.get("action")
    if not isinstance(node_id, str) or action not in ("continue", "stop"):
        return 400, {"error": "Answer requires node and continue/stop."}
    shot = clean_payload_value(body.get("shot")) or {}
    with _LOCK:
        slot = _WAITING.get(node_id)
        if slot is None:
            return 409, {"error": "Node is no longer waiting."}
        slot["answer"] = {"action": action, "shot": shot if isinstance(shot, dict) else {}}
        slot["event"].set()
    return 200, {"ok": True}


def _register_pause_routes() -> None:
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    srv = getattr(PromptServer, "instance", None)
    if srv is None or getattr(srv, "_framecraft_pause_routes", False):
        return
    srv._framecraft_pause_routes = True

    @srv.routes.post("/framecraft/pause_shot/answer")
    async def pause_answer(request):
        try:
            body = await request.json()
        except Exception:
            body = None
        status, data = answer_pause_gate(body)
        return web.json_response(data, status=status)

    @srv.routes.get("/framecraft/pause_shot/waiting")
    async def pause_waiting(_request):
        with _LOCK:
            waiting = [dict(slot["payload"]) for slot in _WAITING.values()]
        return web.json_response({"waiting": waiting})


class FrameCraftPauseShot:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Pauses after a 3D viewer while you adjust framing/camera, then resumes cleanly with the live "
        "camera without re-running upstream model generation. Renders matching 360 equirectangular backdrop and mesh cuts."
    )
    SEARCH_ALIASES = ["pause shot", "pause 3d", "camera gate", "3d backdrop", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model_3d_info": ("LOAD3D_MODEL_INFO", {"tooltip": "Model transform from 3D viewer."}),
                "camera_info": ("LOAD3D_CAMERA", {"tooltip": "Camera from 3D viewer."}),
                "width": ("INT", {"forceInput": True, "tooltip": "Shot width."}),
                "height": ("INT", {"forceInput": True, "tooltip": "Shot height."}),
                "pause": ("BOOLEAN", {"default": True, "tooltip": "Pause workflow execution until Resume Shot is pressed."}),
            },
            "optional": {
                "panorama": ("IMAGE", {"tooltip": "Optional 360 panorama image for matching backdrop."}),
                "mesh": ("MESH", {"tooltip": "Optional mesh to slice along camera front/back cut planes."}),
                "view": ("STRING", {"default": "", "multiline": False, "tooltip": "Serialized viewer sky/cut payload."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("LOAD3D_MODEL_INFO", "LOAD3D_CAMERA", "INT", "INT", "IMAGE", "MESH")
    RETURN_NAMES = ("model_3d_info", "camera_info", "width", "height", "backdrop", "mesh")
    OUTPUT_TOOLTIPS = ("Resumed model placement.", "Resumed camera.", "Shot width.", "Shot height.", "Camera-matched 360 backdrop.", "Cut-sliced mesh.")
    FUNCTION = "wait"

    @classmethod
    def IS_CHANGED(cls, pause=True, **_kwargs):
        return float("nan") if pause else 0

    def wait(self, model_3d_info, camera_info, width: int, height: int, pause: bool, panorama=None, mesh=None, view: str = "", unique_id=None):
        shot: dict = {}
        if pause and unique_id is not None:
            import comfy.model_management as mm
            from server import PromptServer

            srv = getattr(PromptServer, "instance", None)
            nid = str(unique_id)
            slot = {"event": threading.Event(), "answer": None, "payload": {"node": nid}}
            with _LOCK:
                _WAITING[nid] = slot
            try:
                if srv is not None:
                    srv.send_sync(EVENT_WAIT, slot["payload"], None)
                while not slot["event"].wait(0.25):
                    mm.throw_exception_if_processing_interrupted()
            finally:
                with _LOCK:
                    if _WAITING.get(nid) is slot:
                        del _WAITING[nid]
                if srv is not None:
                    srv.send_sync(EVENT_DONE, {"node": nid}, None)
            ans = slot["answer"] or {}
            if ans.get("action") == "stop":
                mm.interrupt_current_processing()
                raise mm.InterruptProcessingException()
            shot = ans.get("shot") or {}

        model_3d_info = shot.get("model_3d_info", model_3d_info)
        camera_info = shot.get("camera_info", camera_info)
        width = int(shot.get("width", width))
        height = int(shot.get("height", height))
        sky, cut = shot.get("sky"), shot.get("cut")
        if sky is None and isinstance(view, str) and view.strip() and len(view) <= MAX_VIEW:
            try:
                parsed = json.loads(view)
                if isinstance(parsed, dict):
                    sky, cut = parsed.get("sky"), parsed.get("cut")
            except ValueError:
                pass

        import torch

        w, h = max(1, int(width)), max(1, int(height))
        if panorama is None or shot.get("panorama") is False:
            pic = np.full((h, w, 3), 0.5, dtype=np.float32)
        else:
            pic = render_360_backdrop(panorama[0, :, :, :3].float().cpu().numpy(), camera_info, sky, w, h)
        shadow = (sky or {}).get("shadow") if isinstance(sky, dict) else 0
        if shot.get("ground") and isinstance(shadow, (int, float)) and shadow > 0:
            pic = pic * (1.0 - _shadow_mask(camera_info, shot["ground"], float(shadow) / 100.0, w, h))[..., None]
        backdrop = torch.from_numpy(pic.astype(np.float32)).unsqueeze(0)
        mesh_out = slice_mesh_by_depth(mesh, model_3d_info, camera_info, cut)
        return (model_3d_info, camera_info, w, h, backdrop, mesh_out)


_register_pause_routes()

NODE_CLASS_MAPPINGS = {"FRAMECRAFT_PauseShot": FrameCraftPauseShot}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_PauseShot": "3D Pause Shot ◈"}
