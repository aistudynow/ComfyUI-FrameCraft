"""Sub-pixel edge-correlation registration to undo diffusion zoom/shift drift."""

from __future__ import annotations

from dataclasses import dataclass
import math

FIT_MODES = ("zoom + shift", "affine")
EMPTY_FILLS = ("edge", "source", "gray")

COARSE_LONG = 256
COARSE_BLOCK = 64
FINE_LONG = 768
FINE_BLOCK = 96
COARSE_ZOOMS = (1.0, 1.07, 1.14, 1.21, 1.28, 0.93, 0.86)
COARSE_SETTLED = 0.5
MIN_INLIERS = 10
COARSE_MIN_INLIERS = 6
MIN_INLIER_FRACTION = 0.25
MIN_SIDE = 64
CANVAS_HINT_RATIO = 0.03
CROP_TOLERANCE = 0.5
MARGIN_HEADROOM = 16


@dataclass
class Measurement:
    matrix: object
    width: int
    height: int
    blocks: int
    inliers: int
    fit_error: float
    reliable: bool
    reason: str = ""
    region: tuple[int, int, int, int] | None = None

    def displacement(self, x: float, y: float) -> tuple[float, float]:
        import torch

        q = self.matrix @ torch.tensor([x, y, 1.0], dtype=self.matrix.dtype)
        return float(q[0] - x), float(q[1] - y)

    def _corners(self) -> tuple[float, float, float, float]:
        if self.region is None:
            return 0.0, 0.0, self.width - 1.0, self.height - 1.0
        x0, y0, x1, y1 = self.region
        return float(x0), float(y0), x1 - 1.0, y1 - 1.0

    @property
    def zoom_x(self) -> float:
        return float(self.matrix[0, 0]) - 1.0

    @property
    def zoom_y(self) -> float:
        return float(self.matrix[1, 1]) - 1.0

    @property
    def centre_shift(self) -> tuple[float, float]:
        l, t, r, b = self._corners()
        return self.displacement((l + r) / 2.0, (t + b) / 2.0)

    @property
    def worst_corner(self) -> float:
        l, t, r, b = self._corners()
        return max(math.hypot(*self.displacement(x, y)) for x, y in ((l, t), (r, t), (l, b), (r, b)))


def to_gray(image):
    img = image.float()
    if img.shape[-1] >= 3:
        return 0.299 * img[..., 0] + 0.587 * img[..., 1] + 0.114 * img[..., 2]
    return img[..., 0]


def resize_gray(gray, height: int, width: int):
    import torch.nn.functional as F

    if gray.shape == (height, width):
        return gray
    shrinking = height < gray.shape[0] or width < gray.shape[1]
    return F.interpolate(
        gray[None, None], size=(height, width), mode="bilinear", align_corners=False, antialias=shrinking
    )[0, 0]


def _blur(gray, sigma: float):
    import torch
    import torch.nn.functional as F

    rad = max(1, int(math.ceil(sigma * 3)))
    x = torch.arange(-rad, rad + 1, dtype=torch.float32)
    k = torch.exp(-(x * x) / (2 * sigma * sigma))
    k = k / k.sum()
    t = F.pad(gray[None, None], (rad, rad, 0, 0), mode="replicate")
    t = F.conv2d(t, k.view(1, 1, 1, -1))
    t = F.pad(t, (0, 0, rad, rad), mode="replicate")
    return F.conv2d(t, k.view(1, 1, -1, 1))[0, 0]


def edge_map(gray, sigma: float = 1.0):
    import torch
    import torch.nn.functional as F

    sm = _blur(gray, sigma)
    x = F.pad(sm[None, None], (1, 1, 1, 1), mode="replicate")
    sobel = torch.tensor([[1.0, 0.0, -1.0], [2.0, 0.0, -2.0], [1.0, 0.0, -1.0]]) / 8.0
    gx = F.conv2d(x, sobel.view(1, 1, 3, 3))
    gy = F.conv2d(x, sobel.t().contiguous().view(1, 1, 3, 3))
    mag = torch.sqrt(gx * gx + gy * gy + 1e-12)[0, 0]
    loc = _blur(mag, 6.0)
    return mag / (loc + 0.5 * mag.mean() + 1e-6)


def _noise_floor(size: int, sigma_f: float = 0.15) -> float:
    import torch

    freqs = torch.fft.fftshift(torch.fft.fftfreq(size))
    full = torch.exp(-(freqs[:, None] ** 2 + freqs[None, :] ** 2) / (2.0 * sigma_f * sigma_f))
    sd = float(torch.sqrt((full * full).sum()) / full.sum())
    return 1.3 * sd * math.sqrt(2.0 * math.log(size * size))


def _subpixel_step(centre, minus, plus):
    import torch

    pos = (centre > 1e-9) & (minus > 1e-9) & (plus > 1e-9)
    lc, lm, lp = torch.log(centre.clamp(min=1e-9)), torch.log(minus.clamp(min=1e-9)), torch.log(plus.clamp(min=1e-9))
    g_den = lm - 2.0 * lc + lp
    p_den = minus - 2.0 * centre + plus
    g_ok = pos & (g_den.abs() > 1e-9)
    p_ok = p_den.abs() > 1e-9
    gs = 0.5 * (lm - lp) / torch.where(g_ok, g_den, torch.ones_like(g_den))
    ps = 0.5 * (minus - plus) / torch.where(p_ok, p_den, torch.ones_like(p_den))
    return torch.where(g_ok, gs, torch.where(p_ok, ps, torch.zeros_like(ps))).clamp(-0.5, 0.5)


def phase_correlate(a, b, sigma_f: float = 0.15):
    import torch

    n, size, _ = a.shape
    w1d = torch.hann_window(size, periodic=False)
    win = w1d[:, None] * w1d[None, :]
    a = (a - a.mean(dim=(-2, -1), keepdim=True)) * win
    b = (b - b.mean(dim=(-2, -1), keepdim=True)) * win
    spec = torch.fft.rfft2(b) * torch.conj(torch.fft.rfft2(a))
    fy, fx = torch.fft.fftfreq(size)[:, None], torch.fft.rfftfreq(size)[None, :]
    weights = torch.exp(-(fx * fx + fy * fy) / (2.0 * sigma_f * sigma_f))
    spec = spec / (spec.abs() + 1e-9) * weights
    surf = torch.fft.irfft2(spec, s=(size, size)) / torch.fft.irfft2(weights.to(spec.dtype), s=(size, size))[0, 0]
    peak, idx = surf.reshape(n, -1).max(dim=1)
    py, px = torch.div(idx, size, rounding_mode="floor"), idx % size
    rows = torch.arange(n)
    ctr = surf[rows, py, px]
    dy = py.float() + _subpixel_step(ctr, surf[rows, (py - 1) % size, px], surf[rows, (py + 1) % size, px])
    dx = px.float() + _subpixel_step(ctr, surf[rows, py, (px - 1) % size], surf[rows, py, (px + 1) % size])
    dy = torch.where(dy > size / 2, dy - size, dy)
    dx = torch.where(dx > size / 2, dx - size, dx)
    return torch.stack([dx, dy], dim=1), peak


def _block_centres(h: int, w: int, block: int):
    import torch

    half = block // 2
    stride = max(8, block // 2)

    def _axis(length):
        if length < block:
            return [length / 2.0]
        cnt = max(1, int(round((length - block) / stride)) + 1)
        return torch.linspace(half, length - half, cnt).tolist()

    return torch.tensor([[x, y] for y in _axis(h) for x in _axis(w)], dtype=torch.float32)


def _crop_patches(img, centres, size: int):
    import torch
    import torch.nn.functional as F

    pad = size
    padded = F.pad(img[None, None], (pad, pad, pad, pad))[0, 0]
    top = (torch.round(centres[:, 1]).long() - size // 2 + pad).clamp(0, padded.shape[0] - size)
    left = (torch.round(centres[:, 0]).long() - size // 2 + pad).clamp(0, padded.shape[1] - size)
    off = torch.arange(size)
    return padded[(top[:, None] + off[None, :])[:, :, None], (left[:, None] + off[None, :])[:, None, :]]


def match_blocks(source, edit, block: int, max_residual: float | None = None, region=None):
    import torch

    h, w = source.shape
    if region is None:
        centres = torch.round(_block_centres(h, w, block))
    else:
        x0, y0, x1, y1 = region
        grid = _block_centres(max(1, int(round(y1 - y0))), max(1, int(round(x1 - x0))), block)
        centres = torch.round(grid + torch.tensor([x0, y0], dtype=torch.float32))
        half = block / 2.0
        inside = (
            (centres[:, 0] - half >= x0 - 0.5) & (centres[:, 0] + half <= x1 + 0.5)
            & (centres[:, 1] - half >= y0 - 0.5) & (centres[:, 1] + half <= y1 + 0.5)
        )
        centres = centres[inside] if int(inside.sum()) >= 4 else centres[
            (centres[:, 0] >= x0) & (centres[:, 0] < x1) & (centres[:, 1] >= y0) & (centres[:, 1] < y1)
        ]

    src_p = _crop_patches(source, centres, block)
    energy = src_p.mean(dim=(-2, -1))
    keep = energy > 0.35 * energy.median()
    centres, src_p = centres[keep], src_p[keep]
    shift, peak = phase_correlate(src_p, _crop_patches(edit, centres, block))
    weight = torch.where(peak > _noise_floor(block), peak, torch.zeros_like(peak))
    if max_residual is not None:
        weight = torch.where(torch.linalg.norm(shift, dim=1) <= max_residual, weight, torch.zeros_like(weight))
    pts = centres - block // 2 + (block - 1) / 2.0
    return pts, shift, weight


def _warp_gray(gray, mat):
    import torch
    import torch.nn.functional as F

    h, w = gray.shape
    ys, xs = torch.meshgrid(torch.arange(h, dtype=torch.float64), torch.arange(w, dtype=torch.float64), indexing="ij")
    q = torch.stack([xs, ys, torch.ones_like(xs)], dim=-1) @ mat.double().t()
    grid = torch.stack([2.0 * (q[..., 0] + 0.5) / w - 1.0, 2.0 * (q[..., 1] + 0.5) / h - 1.0], dim=-1).float()[None]
    return F.grid_sample(gray[None, None].float(), grid, mode="bilinear", padding_mode="border", align_corners=False)[0, 0]


def _level_to_src(w: int, h: int, lw: int, lh: int):
    import torch

    sx, sy = w / lw, h / lh
    return torch.tensor([[sx, 0.0, 0.5 * sx - 0.5], [0.0, sy, 0.5 * sy - 0.5], [0.0, 0.0, 1.0]], dtype=torch.float64)


def fit_model(points, disps, weights, mode: str, scale: float, width: int, height: int):
    import torch

    p, d, base = points.double(), disps.double(), weights.double()
    cx, cy, half = (width - 1) / 2.0, (height - 1) / 2.0, max(width, height) / 2.0
    x, y = (p[:, 0] - cx) / half, (p[:, 1] - cy) / half
    ones = torch.ones_like(x)
    dx_mat = dy_mat = torch.stack([x, y, ones], dim=1) if mode == "affine" else None
    if dx_mat is None:
        dx_mat, dy_mat = torch.stack([x, ones], dim=1), torch.stack([y, ones], dim=1)

    w = base.clone()
    floor = 0.75 * scale
    cx_sol = cy_sol = None
    for _ in range(10):
        if float(w.sum()) <= 0:
            break
        sw = torch.sqrt(w)[:, None]
        cx_sol = torch.linalg.lstsq(dx_mat * sw, d[:, :1] * sw).solution[:, 0]
        cy_sol = torch.linalg.lstsq(dy_mat * sw, d[:, 1:] * sw).solution[:, 0]
        pred = torch.stack([dx_mat @ cx_sol, dy_mat @ cy_sol], dim=1)
        resid = torch.linalg.norm(d - pred, dim=1)
        act = w > 0
        spread = 1.4826 * float(resid[act].median()) if bool(act.any()) else 1.0
        cutoff = min(max(4.685 * spread, 3.0 * floor), max(8.0 * scale, 3.0 * floor))
        w = base * torch.clamp(1.0 - (resid / cutoff) ** 2, min=0.0) ** 2

    if cx_sol is None:
        return torch.eye(3, dtype=torch.float64), torch.zeros(len(p), dtype=torch.bool), float("inf")
    pred = torch.stack([dx_mat @ cx_sol, dy_mat @ cy_sol], dim=1)
    resid = torch.linalg.norm(d - pred, dim=1)
    inliers = w > 0
    rms = float(torch.sqrt((resid[inliers] ** 2).mean())) / scale if bool(inliers.any()) else float("inf")
    if mode == "affine":
        ax, bx, tx = cx_sol.tolist()
        ay, by, ty = cy_sol.tolist()
    else:
        ax, tx = cx_sol.tolist()
        by, ty = cy_sol.tolist()
        bx = ay = 0.0
    a = torch.tensor([[ax, bx], [ay, by]], dtype=torch.float64) / half
    t = torch.tensor([tx, ty], dtype=torch.float64) - a @ torch.tensor([cx, cy], dtype=torch.float64)
    mat = torch.eye(3, dtype=torch.float64)
    mat[:2, :2] += a
    mat[:2, 2] = t
    return mat, inliers, rms


def measure_drift(source, edit, mode: str = "zoom + shift", max_zoom: float = 0.2, region=None) -> Measurement:
    import torch

    if mode not in FIT_MODES:
        raise ValueError(f"Realign to Source unknown fit mode: {mode!r}.")
    h, w = int(source.shape[0]), int(source.shape[1])
    eye3 = torch.eye(3, dtype=torch.float64)
    if region is not None:
        x0, y0, x1, y1 = (int(v) for v in region)
        if not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
            raise ValueError(f"Region {region} lies outside {w}x{h}.")
        region = None if (x0, y0, x1, y1) == (0, 0, w, h) else (x0, y0, x1, y1)
    aw, ah = (w, h) if region is None else (region[2] - region[0], region[3] - region[1])
    if min(aw, ah) < MIN_SIDE or min(int(edit.shape[0]), int(edit.shape[1])) < MIN_SIDE:
        return Measurement(eye3, w, h, 0, 0, float("inf"), False, "image too small to measure", region)

    src_gray, edit_gray = to_gray(source), to_gray(edit)
    pred_src = None
    blocks = inliers_cnt = 0
    fit_err = float("inf")
    passes = ((COARSE_LONG, COARSE_BLOCK, 1.0), (FINE_LONG, FINE_BLOCK, 1.5), (FINE_LONG, FINE_BLOCK, 1.5))

    for long_side, block, sigma in passes:
        s = min(1.0, long_side / max(w, h))
        lw, lh = max(16, int(round(w * s))), max(16, int(round(h * s)))
        block = min(block, max(16, (min(lw, lh) // 2) // 8 * 8))
        to_src = _level_to_src(w, h, lw, lh)
        from_src = torch.linalg.inv(to_src)
        src_e = edge_map(resize_gray(src_gray, lh, lw), sigma)
        edit_lvl = resize_gray(edit_gray, lh, lw)
        cur = None if pred_src is None else from_src @ pred_src @ to_src
        lvl_reg = (region[0] * lw / w, region[1] * lh / h, region[2] * lw / w, region[3] * lh / h) if region else None
        scale = lw / w

        if cur is None:
            cx, cy = ((lw - 1) / 2.0, (lh - 1) / 2.0) if not lvl_reg else ((lvl_reg[0] + lvl_reg[2]) / 2.0 - 0.5, (lvl_reg[1] + lvl_reg[3]) / 2.0 - 0.5)
            best = None
            for z in COARSE_ZOOMS:
                guess = None if z == 1.0 else torch.tensor([[z, 0.0, cx * (1.0 - z)], [0.0, z, cy * (1.0 - z)], [0.0, 0.0, 1.0]], dtype=torch.float64)
                tried = edit_lvl if guess is None else _warp_gray(edit_lvl, guess)
                found = match_blocks(src_e, edge_map(tried, sigma), block, None, lvl_reg)
                if len(found[0]) < 4:
                    return Measurement(eye3, w, h, len(found[0]), 0, float("inf"), False, "too little edge structure", region)
                f_mat, f_in, f_err = fit_model(*found, mode, scale, lw, lh)
                cnt_try = int(f_in.sum())
                if best is None or cnt_try > best[0]:
                    best = (cnt_try, f_mat if guess is None else guess @ f_mat, found[0], f_err)
                if guess is None and cnt_try >= COARSE_SETTLED * len(found[0]):
                    break
            cnt, mat, pts, err = best
            agreed = cnt >= COARSE_MIN_INLIERS and cnt >= MIN_INLIER_FRACTION * len(pts)
        else:
            edit_e = edge_map(_warp_gray(edit_lvl, cur), sigma)
            pts, disps, wts = match_blocks(src_e, edit_e, block, max(3.0, 0.2 * block), lvl_reg)
            if len(pts) < 4:
                return Measurement(eye3, w, h, len(pts), 0, float("inf"), False, "too little edge structure", region)
            mat, inl, err = fit_model(pts, disps, wts, mode, scale, lw, lh)
            cnt = int(inl.sum())
            agreed = cnt >= MIN_INLIERS and cnt >= MIN_INLIER_FRACTION * len(pts)
            if not agreed:
                break

        combined = mat if cur is None else cur @ mat
        pred_src = to_src @ combined @ from_src
        blocks, inliers_cnt, fit_err = len(pts), cnt, err
        if not agreed:
            break

    res = Measurement(pred_src, w, h, blocks, inliers_cnt, fit_err, True, "", region)
    if inliers_cnt < MIN_INLIERS or inliers_cnt < MIN_INLIER_FRACTION * blocks:
        res.reliable = False
        res.reason = f"only {inliers_cnt}/{blocks} blocks agreed"
    elif (
        res.zoom_x > max_zoom + w / aw - 1.0 or res.zoom_x < -max_zoom
        or res.zoom_y > max_zoom + h / ah - 1.0 or res.zoom_y < -max_zoom
    ):
        res.reliable = False
        res.reason = f"zoom ({res.zoom_x:+.1%} x, {res.zoom_y:+.1%} y) exceeds {max_zoom:.0%} limit"
    return res


def frame_matrix(out_w: int, out_h: int, box: tuple[int, int, int, int]):
    import torch

    x0, y0, x1, y1 = (float(v) for v in box)
    sx, sy = (x1 - x0) / out_w, (y1 - y0) / out_h
    return torch.tensor([[sx, 0.0, x0 + 0.5 * sx - 0.5], [0.0, sy, y0 + 0.5 * sy - 0.5], [0.0, 0.0, 1.0]], dtype=torch.float64)


def crop_if_shift(edit, mat, width: int, height: int, frame=None, canvas=None, tol: float = CROP_TOLERANCE):
    import torch

    cw, ch = canvas if canvas is not None else (width, height)
    if (int(edit.shape[1]), int(edit.shape[0])) != (cw, ch):
        return None
    if frame is not None:
        f = frame.double()
        if abs(float(f[0, 0]) - 1.0) > 1e-9 or abs(float(f[1, 1]) - 1.0) > 1e-9:
            return None
    tot = mat.double() if frame is None else mat.double() @ frame.double()
    corners = torch.tensor([[0.0, 0.0, 1.0], [width - 1.0, 0.0, 1.0], [0.0, height - 1.0, 1.0], [width - 1.0, height - 1.0, 1.0]], dtype=torch.float64)
    moved = (corners @ tot.t())[:, :2] - corners[:, :2]
    ctr = tot @ torch.tensor([(width - 1) / 2.0, (height - 1) / 2.0, 1.0], dtype=torch.float64)
    tx, ty = int(round(float(ctr[0]) - (width - 1) / 2.0)), int(round(float(ctr[1]) - (height - 1) / 2.0))
    if float((moved - torch.tensor([tx, ty], dtype=torch.float64)).abs().max()) > tol:
        return None
    if tx < 0 or ty < 0 or tx + width > cw or ty + height > ch:
        return None
    return edit[ty : ty + height, tx : tx + width].float().clone()


def warp_to_source(edit, mat, width: int, height: int, fill: str = "edge", source=None, frame=None, canvas=None):
    import torch
    import torch.nn.functional as F

    if fill not in EMPTY_FILLS:
        raise ValueError(f"Unknown fill mode: {fill!r}.")
    if fill == "source" and source is None:
        raise ValueError("Source fill requires source image.")
    cw, ch = canvas if canvas is not None else (width, height)
    tot = mat.double() if frame is None else mat.double() @ frame.double()
    ys, xs = torch.meshgrid(torch.arange(height, dtype=torch.float64), torch.arange(width, dtype=torch.float64), indexing="ij")
    q = torch.stack([xs, ys, torch.ones_like(xs)], dim=-1) @ tot.t()
    gx, gy = 2.0 * (q[..., 0] + 0.5) / cw - 1.0, 2.0 * (q[..., 1] + 0.5) / ch - 1.0
    empty = ((gx < -1.0) | (gx > 1.0) | (gy < -1.0) | (gy > 1.0)).float()
    grid = torch.stack([gx, gy], dim=-1).float()[None]
    out = F.grid_sample(edit.float().permute(2, 0, 1)[None], grid, mode="bicubic", padding_mode="border", align_corners=False)
    out = out[0].permute(1, 2, 0).clamp(0.0, 1.0)
    if fill == "gray":
        out = torch.where(empty[..., None] > 0, torch.full_like(out, 0.5), out)
    elif fill == "source":
        out = torch.where(empty[..., None] > 0, source.float()[..., : out.shape[-1]], out)
    return out, empty


def describe_realign(res: Measurement, empty_frac: float, applied: bool, cropped: bool = False) -> str:
    if not res.reliable:
        return f"left unchanged: {res.reason}"
    sx, sy = res.centre_shift
    nums = f"zoom x {res.zoom_x:+.2%}, y {res.zoom_y:+.2%}; shift x {sx:+.1f}, y {sy:+.1f} px; max corner {res.worst_corner:.1f} px"
    how = "integer crop (lossless)" if cropped else "bicubic warp"
    return f"realigned ({res.inliers}/{res.blocks} blocks, err {res.fit_error:.1f} px): {nums}; {how}; empty {empty_frac:.1%}"
