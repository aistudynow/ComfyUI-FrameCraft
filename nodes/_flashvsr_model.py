"""FlashVSR (Wan 2.1 1.3B) streaming architecture & tiled video super-resolution."""

from __future__ import annotations

import math
import os
import torch
import torch.nn as nn
import torch.nn.functional as F

PIXEL_STEP = 128
BLOCK_TOKENS = 128
KEPT_GROUPS = 3
LOCAL_REACH = 11
SPARSE_RATIO = 2.0
SPARSE_REFERENCE_AREA = 768 * 1280
FIRST_PASS_LATENTS = 6
PASS_LATENTS = 2
MIN_GROUPS = 3
TIMESTEP = 1000.0
DEFAULT_SLOT_BUDGET = 12000
TILE_OVERLAP = 128

MODEL_FOLDER = "diffusion_models"
EXPECTED_MODEL_NAME = "flashvsr_v1.1_fp16.safetensors"
_LOADED: dict = {}


def _cast(param: torch.Tensor, like: torch.Tensor) -> torch.Tensor:
    return param.to(device=like.device, dtype=like.dtype)


def plan_sizes(height: int, width: int, scale: float) -> tuple[int, int, int, int]:
    even = lambda v: max(2, int(round(v / 2.0)) * 2)
    oh, ow = even(height * scale), even(width * scale)
    return oh, ow, math.ceil(oh / PIXEL_STEP) * PIXEL_STEP, math.ceil(ow / PIXEL_STEP) * PIXEL_STEP


def plan_groups(frame_count: int) -> int:
    return max(MIN_GROUPS, math.ceil((int(frame_count) + 3) / 8))


def _axis_angles(dim: int, pos: torch.Tensor) -> torch.Tensor:
    steps = torch.arange(0, dim, 2, dtype=torch.float64)[: dim // 2] / dim
    return torch.outer(pos.double(), 1.0 / (10000.0**steps))


def rope_table(head_dim: int, first_frame: int, frames: int, rows: int, cols: int, device):
    side = head_dim // 3
    t = _axis_angles(head_dim - 2 * side, torch.arange(first_frame, first_frame + frames))
    r = _axis_angles(side, torch.arange(rows))
    c = _axis_angles(side, torch.arange(cols))
    ang = torch.cat([
        t[:, None, None, :].expand(frames, rows, cols, -1),
        r[None, :, None, :].expand(frames, rows, cols, -1),
        c[None, None, :, :].expand(frames, rows, cols, -1),
    ], dim=-1).reshape(frames * rows * cols, 1, head_dim // 2)
    return ang.cos().float().to(device), ang.sin().float().to(device)


def apply_rope(x: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor, heads: int) -> torch.Tensor:
    tokens, dim = x.shape
    a, b = x.float().view(tokens, heads, dim // heads // 2, 2).unbind(-1)
    return torch.stack((a * cos - b * sin, a * sin + b * cos), dim=-1).view(tokens, dim).to(x.dtype)


def to_blocks(x: torch.Tensor, frames: int, rows: int, cols: int) -> torch.Tensor:
    dim = x.shape[-1]
    return x.view(frames // 2, 2, rows // 8, 8, cols // 8, 8, dim).permute(0, 2, 4, 1, 3, 5, 6).reshape(-1, BLOCK_TOKENS, dim)


def from_blocks(blocks: torch.Tensor, frames: int, rows: int, cols: int) -> torch.Tensor:
    dim = blocks.shape[-1]
    return blocks.view(frames // 2, rows // 8, cols // 8, 2, 8, 8, dim).permute(0, 3, 1, 4, 2, 5, 6).reshape(frames * rows * cols, dim)


def local_block_mask(br: int, bc: int, reach: int, device) -> torch.Tensor:
    r = torch.arange(br, device=device).repeat_interleave(bc)
    c = torch.arange(bc, device=device).repeat(br)
    dr, dc = r[None, :] - r[:, None], c[None, :] - c[:, None]
    lo, hi = -(reach // 2), reach - 1 - reach // 2
    return (dr >= lo) & (dr <= hi) & (dc >= lo) & (dc <= hi)


def choose_key_blocks(q_blocks, k_blocks, heads: int, local, q_groups: int, keep: int):
    nq, _, dim = q_blocks.shape
    nk = k_blocks.shape[0]
    hd = dim // heads
    qm = q_blocks.float().mean(1).view(nq, heads, hd).transpose(0, 1)
    km = k_blocks.float().mean(1).view(nk, heads, hd).transpose(0, 1)
    scores = qm @ km.transpose(1, 2) / math.sqrt(hd)
    pg = local.shape[0]
    shares = scores.masked_fill(~local.repeat(nq // pg, nk // pg), float("-inf")).softmax(dim=-1)
    flat = shares.view(heads, q_groups, pg * nk)
    keep = min(flat.shape[-1] - 1, int(keep))
    thresh = flat.topk(keep + 1, dim=-1).values[..., -1:]
    return (flat > thresh).view(heads, nq, nk), shares


def sparse_block_attention(q, k, v, chosen, shares=None, slot_budget: int = DEFAULT_SLOT_BUDGET):
    heads, nq, tokens, hd = q.shape
    nk = k.shape[1]
    rows = chosen.reshape(heads * nq, nk)
    counts = rows.sum(dim=1)
    flat_s = shares.reshape(heads * nq, nk).float()
    rank, usable = rows.float() * 2 + flat_s, (flat_s > 0).sum(dim=1)
    order = torch.argsort(counts)
    picks = torch.argsort(rank, dim=1, descending=True, stable=True) + (torch.arange(heads, device=q.device).repeat_interleave(nq) * nk)[:, None]
    qr, kr, vr = q.reshape(heads * nq, tokens, hd), k.reshape(heads * nk, tokens, hd), v.reshape(heads * nk, tokens, hd)
    out = torch.zeros_like(qr)
    sc = counts[order].tolist()
    s, total = 0, len(sc)
    while s < total and sc[s] == 0:
        s += 1
    while s < total:
        e = s + 1
        while e < total and (e - s + 1) * sc[e] <= slot_budget:
            e += 1
        rh = order[s:e]
        widest = sc[e - 1]
        idx = picks[rh, :widest]
        keys, vals = kr[idx].view(e - s, widest * tokens, hd), vr[idx].view(e - s, widest * tokens, hd)
        real = torch.arange(widest, device=q.device)[None, :] < usable[rh][:, None]
        mask = None if bool(real.all()) else real.repeat_interleave(tokens, dim=1)[:, None, :]
        out[rh] = F.scaled_dot_product_attention(qr[rh], keys, vals, attn_mask=mask)
        s = e
    return out.view(heads, nq, tokens, hd)


class _RMSNorm(nn.Module):
    def __init__(self, dim: int, eps: float, device=None, dtype=None):
        super().__init__()
        self.eps = eps
        self.weight = nn.Parameter(torch.ones(dim, device=device, dtype=dtype))

    def forward(self, x):
        y = x.float()
        return (y * torch.rsqrt(y.pow(2).mean(dim=-1, keepdim=True) + self.eps)).to(x.dtype) * _cast(self.weight, x)


class _SelfAttention(nn.Module):
    def __init__(self, dim, heads, eps, operations, device=None, dtype=None):
        super().__init__()
        self.heads = heads
        kw = {"device": device, "dtype": dtype}
        self.q = operations.Linear(dim, dim, **kw)
        self.k = operations.Linear(dim, dim, **kw)
        self.v = operations.Linear(dim, dim, **kw)
        self.o = operations.Linear(dim, dim, **kw)
        self.norm_q = _RMSNorm(dim, eps, **kw)
        self.norm_k = _RMSNorm(dim, eps, **kw)

    def forward(self, x, rope, grid, memory: dict, plan):
        frames, rows, cols = grid
        cos, sin = rope
        q = to_blocks(apply_rope(self.norm_q(self.q(x))[0], cos, sin, self.heads), *grid)
        k = to_blocks(apply_rope(self.norm_k(self.k(x))[0], cos, sin, self.heads), *grid)
        v = to_blocks(self.v(x)[0], *grid)
        if memory.get("k") is not None:
            k, v = torch.cat([memory["k"], k], dim=0), torch.cat([memory["v"], v], dim=0)
        chosen, shares = choose_key_blocks(q, k, self.heads, plan["local"], frames // 2, plan["keep"])
        hf = lambda b: b.view(b.shape[0], b.shape[1], self.heads, b.shape[2] // self.heads).permute(2, 0, 1, 3).contiguous()
        out = sparse_block_attention(hf(q), hf(k), hf(v), chosen, shares, plan["budget"])
        pg = plan["pg"]
        if k.shape[0] // pg > KEPT_GROUPS:
            k, v = k[pg:], v[pg:]
        memory["k"], memory["v"] = k, v
        out = out.permute(1, 2, 0, 3).reshape(-1, BLOCK_TOKENS, x.shape[-1])
        return self.o(from_blocks(out, *grid)[None])


class _CrossAttention(nn.Module):
    def __init__(self, dim, heads, eps, operations, device=None, dtype=None):
        super().__init__()
        self.heads = heads
        kw = {"device": device, "dtype": dtype}
        self.q = operations.Linear(dim, dim, **kw)
        self.k = operations.Linear(dim, dim, **kw)
        self.v = operations.Linear(dim, dim, **kw)
        self.o = operations.Linear(dim, dim, **kw)
        self.norm_q = _RMSNorm(dim, eps, **kw)
        self.norm_k = _RMSNorm(dim, eps, **kw)

    def forward(self, x, context, memory: dict):
        split = lambda t: t.view(t.shape[0], t.shape[1], self.heads, t.shape[2] // self.heads).transpose(1, 2)
        if memory.get("k") is None:
            memory["k"], memory["v"] = split(self.norm_k(self.k(context))), split(self.v(context))
        out = F.scaled_dot_product_attention(split(self.norm_q(self.q(x))), memory["k"], memory["v"])
        return self.o(out.transpose(1, 2).reshape(x.shape))


class _Block(nn.Module):
    def __init__(self, dim, heads, ffn_dim, eps, operations, device=None, dtype=None):
        super().__init__()
        self.dim, self.eps = dim, eps
        kw = {"device": device, "dtype": dtype}
        self.self_attn = _SelfAttention(dim, heads, eps, operations, **kw)
        self.cross_attn = _CrossAttention(dim, heads, eps, operations, **kw)
        self.norm3 = operations.LayerNorm(dim, eps=eps, elementwise_affine=True, **kw)
        self.ffn = nn.Sequential(operations.Linear(dim, ffn_dim, **kw), nn.GELU(approximate="tanh"), operations.Linear(ffn_dim, dim, **kw))
        self.modulation = nn.Parameter(torch.zeros(1, 6, dim, **kw))

    def forward(self, x, context, time_mod, rope, grid, memory: dict, plan):
        sa, sca, ga, sm, scm, gm = (_cast(self.modulation, x) + time_mod).chunk(6, dim=1)
        x = x + ga * self.self_attn(F.layer_norm(x, (self.dim,), eps=self.eps) * (1 + sca) + sa, rope, grid, memory["self"], plan)
        x = x + self.cross_attn(self.norm3(x), context, memory["cross"])
        return x + gm * self.ffn(F.layer_norm(x, (self.dim,), eps=self.eps) * (1 + scm) + sm)


class _Head(nn.Module):
    def __init__(self, dim, out_dim, eps, operations, device=None, dtype=None):
        super().__init__()
        self.dim, self.eps = dim, eps
        self.head = operations.Linear(dim, out_dim * 4, device=device, dtype=dtype)
        self.modulation = nn.Parameter(torch.zeros(1, 2, dim, device=device, dtype=dtype))

    def forward(self, x, te):
        sh, sc = (_cast(self.modulation, x) + te).chunk(2, dim=1)
        return self.head(F.layer_norm(x, (self.dim,), eps=self.eps) * (1 + sc) + sh)


class _ChannelNorm(nn.Module):
    def __init__(self, dim: int, device=None, dtype=None):
        super().__init__()
        self.scale = dim**0.5
        self.gamma = nn.Parameter(torch.ones(dim, 1, 1, 1, device=device, dtype=dtype))

    def forward(self, x):
        return F.normalize(x.float(), dim=1).to(x.dtype) * self.scale * _cast(self.gamma, x)


class LowQualityProjector(nn.Module):
    def __init__(self, out_dim=1536, hidden=(2048, 3072), patch=16, operations=nn, device=None, dtype=None):
        super().__init__()
        self.patch = patch
        kw = {"device": device, "dtype": dtype}
        self.conv1 = operations.Conv3d(3 * patch * patch, hidden[0], (4, 3, 3), stride=(2, 1, 1), **kw)
        self.norm1 = _ChannelNorm(hidden[0], **kw)
        self.conv2 = operations.Conv3d(hidden[0], hidden[1], (4, 3, 3), stride=(2, 1, 1), **kw)
        self.norm2 = _ChannelNorm(hidden[1], **kw)
        self.linear_layers = nn.ModuleList([operations.Linear(hidden[1], out_dim, **kw)])

    def push(self, memory: dict, clip: torch.Tensor):
        first = not memory
        if first:
            clip = torch.cat([clip[:, :, :1].repeat(1, 1, 3, 1, 1), clip], dim=2)
        b, c, f, h, w = clip.shape
        p = self.patch
        x = clip.view(b, c, f, h // p, p, w // p, p).permute(0, 1, 4, 6, 2, 3, 5).reshape(b, c * p * p, f, h // p, w // p)
        causal = lambda conv, t, prev: conv(F.pad(t if prev is None else torch.cat([prev, t], dim=2), (1, 1, 1, 1, 2 if prev is None else 2 - prev.shape[2], 0), mode="replicate"))
        tail = x[:, :, -2:].clone()
        x = F.silu(self.norm1(causal(self.conv1, x, memory.get("conv1"))))
        memory["conv1"] = tail
        tail = x[:, :, -2:].clone()
        if first:
            memory["conv2"] = tail
            return None
        x = F.silu(self.norm2(causal(self.conv2, x, memory["conv2"])))
        memory["conv2"] = tail
        return self.linear_layers[0](x.flatten(2).transpose(1, 2))


class _SoftClamp(nn.Module):
    def forward(self, x):
        return torch.tanh(x / 3) * 3


class _MemoryBlock(nn.Module):
    def __init__(self, width: int, operations, device=None, dtype=None):
        super().__init__()
        kw = {"device": device, "dtype": dtype}
        self.conv = nn.Sequential(operations.Conv2d(width * 2, width, 3, padding=1, **kw), nn.ReLU(), operations.Conv2d(width, width, 3, padding=1, **kw), nn.ReLU(), operations.Conv2d(width, width, 3, padding=1, **kw))

    def forward(self, x, past):
        return F.relu(self.conv(torch.cat([x, past], dim=1)) + x)


class _TimeGrow(nn.Module):
    def __init__(self, width: int, stride: int, operations, device=None, dtype=None):
        super().__init__()
        self.conv = operations.Conv2d(width, width * stride, 1, bias=False, device=device, dtype=dtype)

    def forward(self, x):
        _, c, h, w = x.shape
        return self.conv(x).reshape(-1, c, h, w)


class _Upsample(nn.Module):
    def forward(self, x):
        return F.interpolate(x, scale_factor=2, mode="nearest")


class ConditionedDecoder(nn.Module):
    def __init__(self, latent_channels=16, widths=(512, 256, 128, 128), operations=nn, device=None, dtype=None):
        super().__init__()
        kw = {"device": device, "dtype": dtype}
        a, b, c, d = widths
        conv = lambda ni, no, bias=True: operations.Conv2d(ni, no, 3, padding=1, bias=bias, **kw)
        mem = lambda w: [_MemoryBlock(w, operations, **kw) for _ in range(3)]
        self.latent_channels = latent_channels
        self.decoder = nn.Sequential(
            _SoftClamp(), conv(latent_channels + 768, a), nn.ReLU(), conv(a, a, False), nn.ReLU(),
            *mem(a), _Upsample(), _TimeGrow(a, 1, operations, **kw), conv(a, b, False),
            *mem(b), _Upsample(), _TimeGrow(b, 2, operations, **kw), conv(b, c, False),
            *mem(c), _Upsample(), _TimeGrow(c, 2, operations, **kw), conv(c, d, False), nn.ReLU(), conv(d, d, False), nn.ReLU(), conv(d, 3),
        )

    @staticmethod
    def fold_frames(clip: torch.Tensor) -> torch.Tensor:
        c, f, h, w = clip.shape
        return clip.view(c, f, h // 8, 8, w // 8, 8).permute(0, 1, 3, 5, 2, 4).reshape(c * f * 64, h // 8, w // 8)

    def decode(self, memory: dict, x: torch.Tensor) -> torch.Tensor:
        first = not memory
        memory["started"] = True
        for i, layer in enumerate(self.decoder):
            if isinstance(layer, _MemoryBlock):
                before = memory.get(i, torch.zeros_like(x[:1]))
                memory[i] = x[-1:].clone()
                x = layer(x, torch.cat([before, x[:-1]], dim=0))
            else:
                x = layer(x)
        return x[3:] if first else x


class FlashVSRModel(nn.Module):
    def __init__(self, dim=1536, heads=12, ffn_dim=8960, layers=30, latent_channels=16, text_dim=4096, text_len=512, freq_dim=256, eps=1e-6, operations=nn, device=None, dtype=None):
        super().__init__()
        self.dim, self.heads, self.freq_dim, self.latent_channels = dim, heads, freq_dim, latent_channels
        kw = {"device": device, "dtype": dtype}
        self.patch_embedding = operations.Conv3d(latent_channels, dim, (1, 2, 2), stride=(1, 2, 2), **kw)
        self.text_embedding = nn.Sequential(operations.Linear(text_dim, dim, **kw), nn.GELU(approximate="tanh"), operations.Linear(dim, dim, **kw))
        self.time_embedding = nn.Sequential(operations.Linear(freq_dim, dim, **kw), nn.SiLU(), operations.Linear(dim, dim, **kw))
        self.time_projection = nn.Sequential(nn.SiLU(), operations.Linear(dim, dim * 6, **kw))
        self.blocks = nn.ModuleList([_Block(dim, heads, ffn_dim, eps, operations, **kw) for _ in range(layers)])
        self.head = _Head(dim, latent_channels, eps, operations, **kw)
        self.lq_proj_in = LowQualityProjector(dim, (2048, 3072), operations=operations, **kw)
        self.tc_decoder = ConditionedDecoder(latent_channels, (512, 256, 128, 128), operations=operations, **kw)
        self.register_buffer("positive_conditioning", torch.zeros(text_len, text_dim, **kw))

    def start(self, like):
        half = self.freq_dim // 2
        steps = torch.pow(10000.0, -torch.arange(half, dtype=torch.float64) / half) * TIMESTEP
        wave = torch.cat([torch.cos(steps), torch.sin(steps)])[None].to(device=like.device, dtype=like.dtype)
        te = self.time_embedding(wave)
        return {
            "time_embed": te[:, None], "time_mod": self.time_projection(te).unflatten(1, (6, self.dim)),
            "context": self.text_embedding(_cast(self.positive_conditioning, like)[None]),
            "layers": [{"self": {}, "cross": {}} for _ in self.blocks], "projector": {}, "decoder": {},
        }

    def denoise(self, state, noise, lq_tokens, first_frame: int, plan):
        x = self.patch_embedding(noise)
        frames, rows, cols = x.shape[2:]
        grid = (frames, rows, cols)
        x = x.flatten(2).transpose(1, 2) + lq_tokens
        rope = rope_table(self.dim // self.heads, first_frame, frames, rows, cols, x.device)
        for blk, mem in zip(self.blocks, state["layers"]):
            x = blk(x, state["context"], state["time_mod"], rope, grid, mem, plan)
        x = self.head(x, state["time_embed"]).view(1, frames, rows, cols, 2, 2, self.latent_channels).permute(0, 6, 1, 2, 4, 3, 5)
        return noise - x.reshape(1, self.latent_channels, frames, rows * 2, cols * 2)


def _plan_tiles(wh: int, ww: int, max_px: int | None):
    if not max_px or wh * ww <= max_px:
        return [(0, 0, wh, ww)]
    side = lambda tot, p: tot if p == 1 else min(tot, math.ceil((tot + (p - 1) * TILE_OVERLAP) / p / PIXEL_STEP) * PIXEL_STEP)
    best = None
    for r in range(1, wh // PIXEL_STEP + 1):
        for c in range(1, ww // PIXEL_STEP + 1):
            th, tw = side(wh, r), side(ww, c)
            if th * tw <= max_px and (best is None or r * c < best[0] * best[1]):
                best = (r, c, th, tw)
    rows, cols, th, tw = best or (wh // PIXEL_STEP, ww // PIXEL_STEP, PIXEL_STEP, PIXEL_STEP)
    starts = lambda tot, t, p: [0] if p == 1 else [round(i * (tot - t) / (p - 1) / 16) * 16 for i in range(p)]
    return [(t, l, th, tw) for t in starts(wh, th, rows) for l in starts(ww, tw, cols)]


def _tile_weight(box, wh: int, ww: int):
    t, l, h, w = box

    def _ramp(length: int, fs: bool, fe: bool):
        vec = torch.ones(length)
        fade = (torch.arange(TILE_OVERLAP) + 0.5) / TILE_OVERLAP
        if fs:
            vec[:TILE_OVERLAP] = fade
        if fe:
            vec[-TILE_OVERLAP:] = torch.minimum(vec[-TILE_OVERLAP:], fade.flip(0))
        return vec

    return _ramp(h, t > 0, t + h < wh)[:, None] * _ramp(w, l > 0, l + w < ww)[None, :]


def _match_colors(frames, src):
    f, s = frames.float(), src.float()
    fm, sm = f.mean(dim=(2, 3), keepdim=True), s.mean(dim=(2, 3), keepdim=True)
    fs, ss = f.std(dim=(2, 3), keepdim=True) + 1e-5, s.std(dim=(2, 3), keepdim=True) + 1e-5
    return (f - fm) / fs * ss + sm


def list_flashvsr_models() -> list[str]:
    try:
        import folder_paths
    except ImportError:
        return [EXPECTED_MODEL_NAME]
    names = list(folder_paths.get_filename_list(MODEL_FOLDER))
    hits = [n for n in names if "flashvsr" in n.lower().replace("_", "").replace("-", "")]
    return hits or names or [EXPECTED_MODEL_NAME]


def resolve_flashvsr_model(name: str) -> str:
    import folder_paths

    path = folder_paths.get_full_path(MODEL_FOLDER, name)
    if not path:
        raise FileNotFoundError(f"FlashVSR weights {name!r} not found under ComfyUI/models/diffusion_models.")
    return path


@torch.no_grad()
def run_flashvsr(path: str, frames: torch.Tensor, scale: float, color_match: bool = True, vae=None, seed: int = 0):
    import comfy.latent_formats
    import comfy.model_management as mm
    import comfy.model_patcher
    import comfy.ops
    import comfy.utils
    from ._execution_helpers import progress_bar, raise_if_interrupted

    device, offload = mm.get_torch_device(), mm.unet_offload_device()
    dtype = torch.float16 if mm.should_use_fp16(device) else (torch.bfloat16 if mm.should_use_bf16(device) else torch.float32)
    stamp = (path, os.path.getmtime(path), dtype)
    if _LOADED.get("stamp") != stamp:
        _LOADED.clear()
        wdict = comfy.utils.load_torch_file(path, safe_load=True)
        for req in ("blocks.0.self_attn.q.weight", "lq_proj_in.conv1.weight", "tc_decoder.decoder.1.weight"):
            if req not in wdict:
                raise ValueError(f"FlashVSR file missing expected tensor {req}.")
        net = FlashVSRModel(operations=comfy.ops.manual_cast, device=offload, dtype=dtype).eval()
        wrap = getattr(comfy.model_patcher, "CoreModelPatcher", comfy.model_patcher.ModelPatcher)
        patcher = wrap(net, load_device=device, offload_device=offload)
        net.load_state_dict(wdict, strict=True, assign=bool(getattr(patcher, "is_dynamic", lambda: False)()))
        net.requires_grad_(False)
        _LOADED.update(stamp=stamp, patcher=patcher, dtype=dtype)
    patcher, dtype = _LOADED["patcher"], _LOADED["dtype"]

    count, h, w, _ = frames.shape
    oh, ow, wh, ww = plan_sizes(h, w, scale)
    groups = plan_groups(count)
    layout = [(0, FIRST_PASS_LATENTS)] + [(4 + 2 * i, PASS_LATENTS) for i in range(1, groups - 2)]
    mm.load_models_gpu([patcher], memory_required=min(int(wh * ww * 12000 * dtype.itemsize / 2), 16 * 1024**3))
    free = mm.get_free_memory(device) - max(0, int(patcher.model_size()) - int(patcher.loaded_size()))
    max_px = max(PIXEL_STEP * PIXEL_STEP, int((free - 1024**3) / (12_000_000 * dtype.itemsize / 2) * 1_000_000)) if device.type != "cpu" else None

    use_vae = vae is not None

    while True:
        tiles = _plan_tiles(wh, ww, max_px)
        prog = progress_bar(len(layout) * len(tiles))
        try:
            noise = torch.randn((1, patcher.model.latent_channels, 2 * groups, wh // 8, ww // 8), generator=torch.Generator().manual_seed(seed))
            res = torch.zeros((count, oh, ow, 3), dtype=torch.float32)
            tw_sum = torch.zeros((wh, ww), dtype=torch.float32)
            like = torch.zeros(1, device=device, dtype=dtype)
            done = 0

            def _enlarged(a: int, b: int):
                idx = torch.arange(a, b).clamp(max=count - 1)
                x = frames[idx][..., :3].to(device).movedim(-1, 1).float()
                if (h, w) != (oh, ow):
                    x = F.interpolate(x, size=(oh, ow), mode="bicubic", align_corners=False).clamp(0, 1)
                return F.pad(x, (0, ww - ow, 0, wh - oh), mode="replicate")

            for box in tiles:
                top, left, th, tw = box
                wt = _tile_weight(box, wh, ww)
                tw_sum[top : top + th, left : left + tw] += wt
                wt_d = wt.to(device)
                crop = lambda a, b: _enlarged(a, b)[..., top : top + th, left : left + tw]
                sclip = lambda a, b: (crop(a, b) * 2 - 1).movedim(0, 1)[None].to(dtype)

                def _store(dec, wr: int) -> int:
                    dec = dec[: count - wr].float()
                    if dec.shape[0] == 0:
                        return wr
                    stop = wr + dec.shape[0]
                    if color_match:
                        dec = _match_colors(dec, crop(wr, stop))
                    bm, rm = min(top + th, oh), min(left + tw, ow)
                    if bm > top and rm > left:
                        res[wr:stop, top:bm, left:rm] += (dec.clamp(0, 1) * wt_d)[..., : bm - top, : rm - left].movedim(1, -1).cpu()
                    return stop

                st = patcher.model.start(like)
                r16, c16 = th // 16, tw // 16
                pg = (r16 // 8) * (c16 // 8)
                plan = {"pg": pg, "local": local_block_mask(r16 // 8, c16 // 8, LOCAL_REACH, device), "keep": int(pg * pg * SPARSE_RATIO * SPARSE_REFERENCE_AREA / (th * tw)) - 1, "budget": DEFAULT_SLOT_BUDGET}
                tnoise = noise[..., top // 8 : (top + th) // 8, left // 8 : (left + tw) // 8]
                kept_lat, wr = [], 0
                patcher.model.lq_proj_in.push(st["projector"], sclip(0, 1))
                for first, lc in layout:
                    raise_if_interrupted()
                    toks = torch.cat([patcher.model.lq_proj_in.push(st["projector"], sclip(4 * i + 1, 4 * i + 5)) for i in range(first, first + lc)], dim=1)
                    lat = patcher.model.denoise(st, tnoise[:, :, first : first + lc].to(device=device, dtype=dtype), toks, first, plan)
                    if use_vae:
                        kept_lat.append(lat.float().cpu())
                    else:
                        for i in range(first, first + lc):
                            if wr >= count:
                                break
                            src = sclip(0, 1)[0].repeat(1, 4, 1, 1) if i == 0 else sclip(4 * i - 3, 4 * i + 1)[0]
                            both = torch.cat([ConditionedDecoder.fold_frames(src), lat[0, :, i - first]], dim=0)
                            wr = _store(patcher.model.tc_decoder.decode(st["decoder"], both[None]), wr)
                    done += 1
                    if prog is not None:
                        prog.update_absolute(done, len(layout) * len(tiles))
                st.clear()
                if decode_fn is not None:
                    dec = vae.decode(comfy.latent_formats.Wan21().process_out(torch.cat(kept_lat, dim=2)))
                    dec = dec.reshape(-1, *dec.shape[-3:]).movedim(-1, 1)
                    for s0 in range(0, min(count, dec.shape[0]), 8):
                        wr = _store(dec[s0 : s0 + 8].to(device), wr)
            return (res / tw_sum[:oh, :ow, None]) if len(tiles) > 1 else res
        except torch.cuda.OutOfMemoryError:
            tried = max_px or (wh * ww)
            if tried <= PIXEL_STEP * PIXEL_STEP:
                raise
            max_px = max(PIXEL_STEP * PIXEL_STEP, min(tried, wh * ww) // 2)
            mm.soft_empty_cache()
