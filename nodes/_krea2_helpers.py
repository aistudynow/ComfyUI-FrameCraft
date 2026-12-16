"""Krea 2 reference latents, mask hole fill, curve strength, and DiT RoPE helpers."""

from __future__ import annotations

import hashlib
import math

REFERENCE_MAX_EDGE = 384
REFERENCE_STRENGTH_KEY = "framecraft_reference_strength"


def snap16(value: int) -> int:
    return max(16, int(round(value / 16.0)) * 16)


def build_reference_image(image, max_edge: int = REFERENCE_MAX_EDGE):
    import torch.nn.functional as F

    if image.ndim != 4:
        raise ValueError("Krea 2 expected BHWC reference image.")
    h, w = int(image.shape[1]), int(image.shape[2])
    if max_edge > 0 and max(h, w) > max_edge:
        sc = float(max_edge) / float(max(h, w))
        tw, th = snap16(round(w * sc)), snap16(round(h * sc))
    else:
        tw, th = snap16(w), snap16(h)
    if (th, tw) == (h, w):
        return image.clone()
    return F.interpolate(image.movedim(-1, 1).contiguous(), size=(th, tw), mode="bilinear", align_corners=False, antialias=tw < w or th < h).movedim(1, -1).contiguous()


def fill_reference_holes(image, mask):
    import torch
    import torch.nn.functional as F

    if image.ndim != 4:
        raise ValueError("Krea 2 expected BHWC reference image.")
    b, h, w, _ = image.shape
    m = mask.detach().to(device=image.device, dtype=torch.float32)
    if m.ndim == 2:
        m = m.unsqueeze(0)
    elif m.ndim == 4 and m.shape[1] == 1:
        m = m[:, 0]
    if tuple(m.shape[1:]) != (h, w):
        m = F.interpolate(m.unsqueeze(1), size=(h, w), mode="bilinear", align_corners=False).squeeze(1)
    out = image.clone()
    for i in range(b):
        hole = m[i % m.shape[0]] > 0.5
        if not bool(hole.any()):
            continue
        known = out[i][~hole]
        col = torch.full((out.shape[3],), 0.5, dtype=out.dtype, device=out.device) if known.shape[0] == 0 else known.float().median(dim=0).values.to(out.dtype)
        out[i][hole] = col
    return out


def extract_bbox_norm(stitcher: dict | None) -> list[float]:
    if not isinstance(stitcher, dict):
        return [0.0, 0.0, 1.0, 1.0]
    canvas = stitcher.get("canvas")
    if canvas is None or getattr(canvas, "ndim", 0) != 4:
        return [0.0, 0.0, 1.0, 1.0]
    h, w = float(canvas.shape[1]), float(canvas.shape[2])
    px = stitcher.get("source_bbox")
    if px is not None:
        x0, y0, x1, y1 = (float(v) for v in px)
        return [x0 / w, y0 / h, x1 / w, y1 / h]
    return [0.0, 0.0, 1.0, 1.0]


def reference_key_bias(key_count: int, ref_count: int, strength: float, dtype, device):
    import torch

    s = max(0.0, float(strength))
    if ref_count <= 0 or abs(s - 1.0) < 1e-6:
        return None
    rc = min(int(ref_count), int(key_count))
    bias = torch.zeros(1, 1, 1, int(key_count), dtype=dtype, device=device)
    bias[..., key_count - rc :] = math.log(s) if s > 0 else torch.finfo(dtype).min
    return bias


def combine_attention_mask(mask, bias):
    import torch

    if bias is None:
        return mask
    if mask is None:
        return bias
    if mask.dtype == torch.bool:
        mask = torch.zeros(mask.shape, dtype=bias.dtype, device=mask.device).masked_fill(~mask, torch.finfo(bias.dtype).min)
    return mask.to(bias.dtype) + bias


class _RefStrengthPatch:
    def __init__(self, keyframes):
        self.keyframes = keyframes

    @property
    def strength(self) -> float:
        return max(0.0, float(self.keyframes.strength))

    def __call__(self, q, k, v, pe=None, attn_mask=None, extra_options=None):
        counts = (extra_options or {}).get("reference_image_num_tokens")
        if not counts:
            return {}
        bias = reference_key_bias(k.shape[-2], sum(int(n) for n in counts), self.strength, q.dtype, q.device)
        return {"attn_mask": combine_attention_mask(attn_mask, bias)} if bias is not None else {}


def build_reference_hooks(schedule: list[float]):
    import comfy.hooks

    kfg = comfy.hooks.HookKeyframeGroup()
    n = len(schedule)
    for i, val in enumerate(schedule):
        kfg.add(comfy.hooks.HookKeyframe(strength=float(val), start_percent=i / max(1, n - 1)))
    patch = _RefStrengthPatch(kfg)
    hook = comfy.hooks.TransformerOptionsHook(
        transformers_dict={"patches": {"attn1_patch": [patch]}, REFERENCE_STRENGTH_KEY: patch},
        hook_scope=comfy.hooks.EnumHookScope.HookedOnly,
    )
    hook.hook_keyframe = kfg
    grp = comfy.hooks.HookGroup()
    grp.add(hook)
    return grp


def patch_krea2_outpaint_model(model, bbox_norm: list[float], kv_cache: bool = True):
    import torch
    import torch.nn.functional as F
    from einops import rearrange
    import comfy.conds
    import comfy.ldm.common_dit
    import comfy.utils
    from comfy.ldm.flux.layers import timestep_embedding
    from comfy.ldm.flux.math import apply_rope
    from comfy.ldm.modules.attention import optimized_attention_masked
    from comfy.patcher_extension import CallbacksMP

    patched = model.clone()
    base = patched.model
    dit = patched.get_model_object("diffusion_model")
    orig_ec, orig_ecs, orig_fwd = base.extra_conds, base.extra_conds_shapes, dit.forward

    def extra_conds(**kw):
        out = orig_ec(**kw)
        refs = kw.get("reference_latents")
        if refs is not None:
            out["ref_latents"] = comfy.conds.CONDList([base.process_latent_in(lat) for lat in refs])
        return out

    def extra_conds_shapes(**kw):
        out = orig_ecs(**kw)
        refs = kw.get("reference_latents")
        if refs is not None:
            out["ref_latents"] = [1, 16, sum(math.prod(a.size()) for a in refs) // 16]
        return out

    state = {"last_sigma": None, "caches": {}}
    clear = lambda *_: (state["caches"].clear(), state.__setitem__("last_sigma", None))
    patched.add_callback(CallbacksMP.ON_PRE_RUN, clear)
    patched.add_callback(CallbacksMP.ON_CLEANUP, clear)

    def _attn_kv(attn, x, freqs, kv_cap=None, kv_cached=None, topts={}):
        q, k, v, gate = attn.wq(x), attn.wk(x), attn.wv(x), attn.gate(x)
        q = rearrange(q, "B L (H D) -> B H L D", H=attn.heads)
        k = rearrange(k, "B L (H D) -> B H L D", H=attn.kvheads)
        v = rearrange(v, "B L (H D) -> B H L D", H=attn.kvheads)
        q, k = attn.qknorm(q, k)
        mask = None
        patches = topts.get("patches", {})
        if "block_index" in topts:
            for cb in patches.get("attn1_patch", ()):
                chg = cb(q, k, v, pe=freqs, attn_mask=mask, extra_options=topts.copy())
                q, k, v = chg.get("q", q), chg.get("k", k), chg.get("v", v)
                freqs, mask = chg.get("pe", freqs), chg.get("attn_mask", mask)
        if freqs is not None:
            q, k = apply_rope(q, k, freqs)
        if kv_cap is not None:
            kv_cap.append((k, v))
        if kv_cached is not None:
            k, v = torch.cat((k, kv_cached[0].to(k.dtype)), dim=2), torch.cat((v, kv_cached[1].to(v.dtype)), dim=2)
            st_obj = topts.get(REFERENCE_STRENGTH_KEY)
            if st_obj is not None:
                mask = combine_attention_mask(mask, reference_key_bias(k.shape[2], kv_cached[0].shape[2], st_obj.strength, q.dtype, q.device))
        if attn.kvheads != attn.heads:
            rep = attn.heads // attn.kvheads
            k, v = k.repeat_interleave(rep, dim=1), v.repeat_interleave(rep, dim=1)
        out = optimized_attention_masked(q, k, v, attn.heads, mask=mask, skip_reshape=True, transformer_options=topts)
        if "block_index" in topts:
            for cb in patches.get("attn1_output_patch", ()):
                out = cb(out, topts.copy())
        return attn.wo(out * F.sigmoid(gate))

    def _blk_fwd(blk, x, vec, freqs, kv_cap=None, kv_cached=None, topts={}):
        ps, psh, pg, ms, msh, mg = blk.mod(vec)
        x = x + pg * _attn_kv(blk.attn, (1 + ps) * blk.prenorm(x) + psh, freqs, kv_cap, kv_cached, topts)
        return x + mg * blk.mlp((1 + ms) * blk.postnorm(x) + msh)

    def forward(x, timesteps, context, attention_mask=None, transformer_options={}, ref_latents=None, **kw):
        if ref_latents is None or len(ref_latents) == 0:
            return orig_fwd(x, timesteps, context, attention_mask=attention_mask, transformer_options=transformer_options, **kw)
        sigma = float(timesteps.max())
        ss = transformer_options.get("sample_sigmas")
        if state["last_sigma"] is None or sigma > state["last_sigma"] or (ss is not None and sigma == float(ss[0]) and sigma != state["last_sigma"]):
            state["caches"].clear()
        state["last_sigma"] = sigma

        bs = x.shape[0] * (x.shape[2] if x.ndim == 5 else 1)
        p = dit.patch
        th, tw = ((x.shape[-2] + p - 1) // p), ((x.shape[-1] + p - 1) // p)
        key = (tuple(x.shape), x.dtype, x.device, bs, tuple(bbox_norm), tuple((id(r), r.shape) for r in ref_latents)) if kv_cache else None
        cached = state["caches"].get(key) if key else None
        ref_kv = cached[1] if cached is not None else None
        if ref_kv is None:
            toks, pos = [], []
            x0, y0, x1, y1 = bbox_norm
            for i, ref in enumerate(ref_latents):
                r = ref.reshape(ref.shape[0] * ref.shape[2], ref.shape[1], ref.shape[3], ref.shape[4]) if ref.ndim == 5 else ref
                r = comfy.utils.repeat_to_batch_size(comfy.ldm.common_dit.pad_to_patch_size(r.to(x.device, x.dtype), (p, p)), bs)
                rh, rw = r.shape[-2] // p, r.shape[-1] // p
                toks.append(rearrange(r, "b c (h ph) (w pw) -> b (h w) (c ph pw)", ph=p, pw=p))
                rid = torch.zeros(rh, rw, 3, device=x.device, dtype=torch.float32)
                rid[..., 0] = i + 1.0
                rid[..., 1] = (y0 * th + (torch.arange(rh, device=x.device) + 0.5) * ((y1 - y0) * th / rh) - 0.5)[:, None]
                rid[..., 2] = (x0 * tw + (torch.arange(rw, device=x.device) + 0.5) * ((x1 - x0) * tw / rw) - 0.5)[None, :]
                pos.append(rid.reshape(1, rh * rw, 3).repeat(bs, 1, 1))
            h = dit.first(torch.cat(toks, dim=1))
            tv0 = dit.tproj(dit.tmlp(timestep_embedding(torch.zeros_like(timesteps), dit.tdim).unsqueeze(1).to(h.dtype)))
            frq = dit.pe_embedder(torch.cat(pos, dim=1))
            ref_kv = []
            to = {**transformer_options, "total_blocks": len(dit.blocks), "block_type": "single", "img_slice": [0, h.shape[1]]}
            for idx, blk in enumerate(dit.blocks):
                to["block_index"] = idx
                cap = []
                h = _blk_fwd(blk, h, tv0, frq, kv_cap=cap, topts=to)
                ref_kv.append(cap[0])
            if key:
                state["caches"][key] = (tuple(ref_latents), ref_kv)

        temporal = x.ndim == 5
        if temporal:
            b5, c5, t5, h5, w5 = x.shape
            x = x.reshape(b5 * t5, c5, h5, w5)
        h0, w0 = x.shape[-2], x.shape[-1]
        x = comfy.ldm.common_dit.pad_to_patch_size(x, (p, p))
        hp, wp = x.shape[-2] // p, x.shape[-1] // p
        ctx = dit.txtmlp(dit.txtfusion(dit._unpack_context(context), mask=None, transformer_options=transformer_options))
        img = dit.first(rearrange(x, "b c (h ph) (w pw) -> b (h w) (c ph pw)", ph=p, pw=p))
        t = dit.tmlp(timestep_embedding(timesteps, dit.tdim).unsqueeze(1).to(img.dtype))
        tv = dit.tproj(t)
        tl, il = ctx.shape[1], img.shape[1]
        comb = torch.cat((ctx, img), dim=1)
        tp = torch.zeros(x.shape[0], tl, 3, device=x.device, dtype=torch.float32)
        ii = torch.zeros(hp, wp, 3, device=x.device, dtype=torch.float32)
        ii[..., 1] = torch.arange(hp, device=x.device, dtype=torch.float32)[:, None]
        ii[..., 2] = torch.arange(wp, device=x.device, dtype=torch.float32)[None, :]
        frq = dit.pe_embedder(torch.cat((tp, ii.reshape(1, hp * wp, 3).repeat(x.shape[0], 1, 1)), dim=1))
        to = {**transformer_options, "total_blocks": len(dit.blocks), "block_type": "single", "img_slice": [tl, comb.shape[1]]}
        for idx, (blk, kv) in enumerate(zip(dit.blocks, ref_kv)):
            to["block_index"] = idx
            comb = _blk_fwd(blk, comb, tv, frq, kv_cached=kv, topts=to)
        out = rearrange(dit.last(comb, t)[:, tl : tl + il, :], "b (h w) (c ph pw) -> b c (h ph) (w pw)", h=hp, w=wp, ph=p, pw=p, c=dit.channels)[:, :, :h0, :w0]
        return out.reshape(b5, t5, dit.channels, h0, w0).movedim(1, 2) if temporal else out

    patched.add_object_patch("extra_conds", extra_conds)
    patched.add_object_patch("extra_conds_shapes", extra_conds_shapes)
    patched.add_object_patch("diffusion_model.forward", forward)
    return patched
