# ComfyUI-FrameCraft ◈

A clean-room, studio-grade ComfyUI node suite (62 nodes) for **image & video framing, masking, inpainting, pixel-accurate edit protection, finishing, model loading, and canvas workflow craft** — with a friendly indigo-slate UI, WebGL2 real-time shader previews, universal name-keyed widget saving, and zero required extra pip dependencies.

> **Full Manual:** See [DOCS.md](DOCS.md) for complete documentation of every node (all inputs, options, defaults, outputs, studio settings, and shortcuts) and [js/docs/FRAMECRAFT_RunTimer.md](js/docs/FRAMECRAFT_RunTimer.md) for the in-app **Run Timer ◈** guide.

## Highlights

- **Friendly Indigo & Coral Studio UI**: Rounded slate controls, drag-to-scrub inputs (with inline math like `1024*1.5`), segmented pills, collapsible sections, per-node theme overrides (`FrameCraft theme ◈`), and 6 themes (`FrameCraft Indigo`, `Sunrise Coral`, `Forest Mint`, `Ocean Cobalt`, `Warm Graphite`, `Theme default`, plus `Custom`) under **`Settings → ◈ FrameCraft → Appearance`**.
- **Universal Name-Keyed Serialization (`framecraft_kv`)**: Every FrameCraft node stores widget values by name, keeping older saved workflows resilient across future updates.
- **WebGL2 GPU Live Previews**: `Film Grain ◈`, `Detail Restore ◈`, and `Color Transfer ◈` render real-time previews right on the node with an interactive **`Split A/B`** wipe slider before you queue.
- **Classic + Nodes 2.0 Support**: Consistent panel sizing, wheel-zoom passthrough, `8 px` snap alignment guides (`Shift` to bypass), `?` quick help badges, and **`Recreate node ◈`**.

---

## Quick Start: How to Use `Run Timer ◈`

1. **Add the node anywhere on the canvas** via **`Add Node → ◈ FrameCraft/Workflow → Run Timer ◈`** (or double-click search for `run timer` / `stopwatch` / `benchmark`).
2. **Leave all sockets unwired** — `Run Timer ◈` has zero inputs/outputs and listens directly to ComfyUI queue execution events.
3. **Queue a prompt**:
   - Idle shows `0.00s` (`Ready`).
   - While running (`execution_start`), digits turn highlighted and tick every `80 ms` (`Running...`, switching from `0.00s` to `Xm YY.Ys` past 1 minute).
   - When the run ends (`Finished`, `Error`, or `Stopped`), the final duration locks into the main display and appends to the **5-run history strip** saved in the workflow JSON (`properties.fc_history`).

See the [Run Timer section in DOCS.md](DOCS.md#how-to-use-run-timer-) for full timing details and workflow tips.

---

## Nodes (62 Total)

| Category | Nodes | What They Do |
|---|---|---|
| **Canvas** | `Canvas Size ◈` | Visual `W × H` picker + empty `LATENT` (`16ch` / `4ch` / `128ch`) |
| **Loaders** | `Smart Load Image ◈`, `Load & Extend Image ◈`, `Image Folder ◈` | Load/resize/crop on load, pad borders for outpainting with stitcher, batch/step folder gallery |
| **Transform** | `Image Stage Transform ◈` | Interactive rotate, crop, and pad stage emitting canvas, mask, stitcher, and `prompt_image` |
| **Image** | `Image Resize ◈`, `Align Image ◈`, `Image Size ◈`, `Image Toolbox ◈`, `Realign to Source ◈`, `Photo Camera ◈`, `Edit Guard ◈`, `Edit Restore ◈` | Resize/align/measure, split sheets/cut pieces, undo edit zoom drift, 3D FoV calculation, mask-free edit locking & restore |
| **Inpaint** | `Inpaint Crop ◈`, `Inpaint Stitch ◈`, `LaMa Clean & Inpaint ◈` | Context-aware crop/paste-back stitching + local TorchScript LaMa object/watermark removal |
| **Upscale** | `Tile Split ◈`, `Tile Merge ◈`, `FlashVSR Video Upscale ◈` | Megapixel tiled upscale/redraw stitching + local FlashVSR video super-resolution |
| **Mask** | `Mask Refine ◈`, `Prompt Mask ◈`, `Touch & Brush Mask ◈`, `Alpha Cutout ◈` | Expand/blur/hole-fill/guided refine, SAM 3 text masking, brush/wand/click masking, edge-cleaned RGBA cutouts |
| **Finish** | `Color Transfer ◈`, `Film Grain ◈`, `Detail Restore ◈` | LAB/RGB/MKL/Histogram/Kept color match, animated film grain, high-frequency texture restore (all with live WebGL2 `Split A/B`) |
| **Preview** | `Compare Studio ◈` | On-node A/B wipe slider, side-by-side compare, and diff heatmap |
| **Models** | `LoRA Stack ◈`, `Strength Curve ◈`, `Krea 2 Encode ◈`, `Krea 2 Outpaint Patch ◈` | Multi-row LoRA manager + step curves + Krea 2 reference/RoPE outpaint conditioning |
| **Batch** | `Every Nth Frame ◈`, `Split Batch ◈`, `Merge Batches ◈` | Thin frames with FPS adjustment, split batches, concatenate mismatched batches |
| **Video & Audio** | `Load Video ◈`, `Pick Frame ◈`, `Video Frame Transform ◈`, `Video Clip Transform ◈`, `Frame Interpolate ◈`, `Load Audio ◈` | Stream-seek clip decoding, single-frame extract, video rotate/crop/pad (`8n+1`/`4n+1`), blend/RAFT FPS convert, audio trim & voice cleanup |
| **Output** | `Pro Save Image ◈`, `Pro Save Video ◈` | Safe `output/` PNG/WebP/JXL + caption sidecars, and MP4 (H.264/H.265/NVENC)/WebM/ProRes/FFV1/GIF/WebP encoding |
| **Prompt** | `Prompt Lines ◈`, `Prompt Matrix ◈`, `Layout Canvas ◈`, `Director Script Prompt ◈` | Line/paragraph list splitting, `{A\|B}` variation expansion, visual bbox regional layout, timed multi-ref storyboard builder |
| **Workflow** | `Seed ◈`, `Math Expression ◈`, `Show Text ◈`, `Text Constant ◈`, `Int Constant ◈`, `Float Constant ◈`, `Free Memory ◈`, `Step Preview ◈`, `Run Timer ◈`, `3D Pause Shot ◈`, `Close Tabs ◈`, `Flow Switchboard ◈`, `Workflow Note ◈`, `Note Tile ◈`, `Callout ◈`, `Link Tile ◈` | Shared seed controller, safe arithmetic, live text/debug viewer, constants, VRAM purge, live step preview/stop, live stopwatch, 3D pause gate, tab closer, group/node switchboard, notes/callouts/tiles |

---

## Validation & Tests

```bash
python scripts/validate_nodes.py
python scripts/release_preflight.py
python scripts/run_python_tests.py
node --test tests/*.test.mjs
```
