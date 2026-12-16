# ComfyUI-FrameCraft Documentation (v1.0.0)

Full reference guide for **ComfyUI-FrameCraft** — covering Studio UI features, **how to use `Run Timer ◈`**, and complete documentation for all **62 nodes** across 16 categories.

---

## Table of Contents

1. [Pack-Wide Studio Features & Shortcuts](#pack-wide-studio-features--shortcuts)
2. [How to Use Run Timer ◈](#how-to-use-run-timer-)
3. [All 62 Nodes by Category](#all-62-nodes-by-category)
   - [Canvas (1)](#canvas)
   - [Loaders (3)](#loaders)
   - [Transform (1)](#transform)
   - [Image (8)](#image)
   - [Inpaint (3)](#inpaint)
   - [Upscale (3)](#upscale)
   - [Mask (4)](#mask)
   - [Finish (3)](#finish)
   - [Preview (1)](#preview)
   - [Models (4)](#models)
   - [Batch (3)](#batch)
   - [Video & Audio (6)](#video--audio)
   - [Output (2)](#output)
   - [Prompt (4)](#prompt)
   - [Workflow (16)](#workflow)

---

## Pack-Wide Studio Features & Shortcuts

- **Color Themes (`Settings → ◈ FrameCraft → Appearance`):**
  - Built-in palettes: `FrameCraft Indigo` (default), `Sunrise Coral`, `Forest Mint`, `Ocean Cobalt`, `Warm Graphite`, `Theme default`, plus `Custom` (custom title hex color automatically derives a matching dark card body and legible light/dark title ink).
  - **Per-node override:** right-click any FrameCraft node → **`FrameCraft theme ◈`** to theme individual nodes differently (`fcColorOverride`).
- **Built-in Node Help (`?` Badge & Menu):**
  - Click the **`?`** badge in the top-right title bar of classic nodes, or right-click → **`About this node ◈`**, for a quick description modal. Full markdown docs for every node live in [js/docs/](file:///c:/Users/Administrator/Desktop/ComfyUI-FrameCraft/js/docs).
- **Schema Upgrade Recovery (`Recreate node ◈`):**
  - Right-click any FrameCraft node → **`Recreate node ◈`** to rebuild the node on an updated schema while preserving widget values, position, size, colors, custom title, properties, and input/output wires.
- **Snap Alignment Guides (`Settings → ◈ FrameCraft → Canvas → Snap guides`):**
  - Dragging nodes shows indigo alignment guides and gently snaps edges within `8 px`. Hold **`Shift`** while dragging to bypass snapping.
- **WebGL2 Live GPU Previews & A/B Wipe:**
  - `Film Grain ◈`, `Detail Restore ◈`, and `Color Transfer ◈` render real-time WebGL2 shader updates on the node face after an upstream image has run once, including a **`Split A/B`** draggable wipe slider and a **`Preview`** toggle.
  - `Alpha Cutout ◈`, `Mask Refine ◈`, `Prompt Mask ◈`, and `Pro Save Image ◈` render an inline preview stage on the node (`Alpha Cutout ◈` uses a transparency checkerboard).
- **Name-Keyed Persistence (`framecraft_kv`):**
  - Widget values are saved by widget name in addition to LiteGraph's array order so older saved workflows continue loading safely after widget updates.
- **Quick Tab Closing Shortcuts:**
  - Menu: **`File → Force Close All Tabs ◈`** / **`Force Close Other Tabs ◈`**
  - Shortcut: **`Alt+Shift+W`** force-closes all open workflow tabs and discards unsaved changes.
  - Canvas right-click menu: **`Close Tabs ◈`** submenu.

---

## How to Use `Run Timer ◈`

**Node ID:** `FRAMECRAFT_RunTimer` | **Category:** `◈ FrameCraft/Workflow`  
**Search Aliases:** `run timer`, `stopwatch`, `benchmark`, `elapsed time`, `framecraft`

`Run Timer ◈` is a wire-free canvas stopwatch designed to benchmark workflow changes (e.g., comparing sampler step counts, resolutions, compile settings, or LoRA stacks).

### Step-by-Step Guide

1. **Place on Canvas:** Double-click an empty spot on your workflow canvas (or open **`Add Node → ◈ FrameCraft/Workflow`**) and choose **`Run Timer ◈`**.
2. **Leave Unwired:** It has **zero input sockets and zero output sockets**. It attaches automatically to ComfyUI's frontend API events and never slows down Python graph execution.
3. **Run Your Workflow (`Queue Prompt`):**
   - **Idle state:** Displays **`0.00s`** and status **`Ready`**.
   - **Active run (`execution_start`):** Switches to warm amber/highlighted timing digits, updates status to **`Running...`**, and refreshes every **80 ms**. Times under 60 seconds display as `SS.XXs` (for example `14.82s`); runs `>= 60 s` display as `Xm YY.Ys` (for example `1m 23.4s`).
   - **Completed run (`execution_success`):** Locks the final seconds in the main readout, sets status to **`Finished`**, and prepends the rounded duration (`XX.XXs`) to the **5-chip benchmark history strip** at the bottom of the node.
   - **Failed / Canceled run (`execution_error` / `execution_interrupted`):** Stops ticking, displays **`Error`** or **`Stopped`**, and pushes the partial elapsed time into the history strip if execution had begun.
4. **Compare Recent Runs & Share Workflows:**
   - The **5** most recent runs are persisted inside the node's `properties.fc_history` array whenever you save or export your workflow JSON.
   - Loading a saved workflow restores those chips so you immediately see prior run times or the workflow author's reference runtime.

### Practical Notes

- **Measures execution, not queue wait:** Timing begins on `execution_start` (browser `performance.now()`), so waiting behind another queued job is excluded, while checkpoint/VAE/LoRA loading during execution *is* included.
- **Multiple timers:** If you add multiple `Run Timer ◈` nodes across large subgraphs or sections, all of them track the same active run in sync.
- **Combining with other workflow cards:** Place `Run Timer ◈` next to **`Step Preview ◈`** (to watch denoised steps live and click **`STOP RUN`** early) and **`Free Memory ◈`** (to test whether unloading models between stages affects total run time).

---

## All 62 Nodes by Category

> **Conventions used below:**  
> `forceInput: True` means the input is a wire-only socket rather than an inline widget.  
> `OUTPUT_NODE: True` indicates the node executes when queued directly even without downstream consumers (for saving or live previews).

---

### Canvas

#### 1. Canvas Size ◈ (`FRAMECRAFT_CanvasSize`)
Studio visual canvas size and empty latent picker organized into 4 interactive zones:
- **Shape:** orientation flip box (`Portrait` ↔ `Landscape`) + 3-column proportional ratio chips (`1:1`, `4:3`, `3:2`, `16:9`, `7:4`, `21:9`) with ghost hover preview and exact/near matching.
- **Stage:** dot grid + adaptive equal-cost MP curves (`0.5 .. 16 MP`) + top readout (`W × H · MP · ratio` + off-grid amber indicator) + centered resizable rectangle with edge/corner drag handles (`Shift` = free aspect, `Alt` = `1 px`, `Esc` = cancel) and arrow-key nudges.
- **Size & MP:** scrub/typeable `W`, `⇄` swap, `H`, and `MP` budget control (`1024×1024` per MP parity with ComfyUI `ResolutionSelector`), plus quick **`0.5M | 1M | 2M | 4M | 6M | 8M | 12M | 16M`** preset pills (auto-computing `width × height` for the active ratio & grid, e.g. `1:1 @ 4M` → `2048×2048`, `1:1 @ 6M` → `2496×2496` at `/32` or `2512×2512` at `/8`), and `⚙` drawer for **`Latent`** (`16ch`, `4ch`, `128ch`), **`Grid`** (`8 | 16 | 32 | 64 px`), and **`Batch`**.
- **Presets:** quick tabs for **`Ratio`** (dynamic on-grid ladder), **`H3 Video`** (MiniMax H3 Video supported `/32` native `768p`, draft `864×480`, `1080p`, and `2560×1440` 2K upscale list), **`H3 Image`** (`2048×2048` 4 MP & `p-h3-image` `2912×2912` `/32` presets), and **`Models ▾`** (**Flux / Qwen**, **SDXL**, **Wan Video**).
- **Module:** `nodes/node_canvas_size.py` | **Frontend:** `js/canvas_size/index.js` | **Aliases:** `canvas size`, `resolution`, `empty latent`, `aspect ratio`
- **Required Inputs:**
  - `width` (`INT`, default `1024`, step `8`): Canvas width in pixels.
  - `height` (`INT`, default `1024`, step `8`): Canvas height in pixels.
- **Optional Inputs:**
  - `latent_family` (`['16ch', '4ch', '128ch']`, default `'16ch'`): `16ch` for Flux/SD3/Qwen/MiniMax H3 (÷8), `4ch` for SD1.5/SDXL (÷8), `128ch` for Flux 2 Klein (÷16).
  - `batch_size` (`INT`, default `1`, `1..64`): Empty latent batch count.
  - `snap_step` (`INT`, default `32`, `8..128`, step `8`): Grid step applied to stage drags, `W`/`H` scrub steppers, ratio presets, MP scaling, and the quick size ladder.
- **Outputs:** `width: INT`, `height: INT`, `latent: LATENT`

---

### Loaders

#### 2. Smart Load Image ◈ (`FRAMECRAFT_LoadImage`)
Loads an image from `ComfyUI/input` and optionally resizes or crops it right on load, returning both final and original dimensions plus filename stem.
- **Module:** `nodes/node_load_image.py` | **Aliases:** `load image`, `smart load`, `resize on load`
- **Required Inputs:**
  - `image` (file upload picker): Image in `ComfyUI/input`.
  - `size` (`['off', 'megapixels', 'longest side', 'scale', 'fit inside', 'crop to fill', 'crop']`, default `'off'`): Load-time resize/crop strategy.
  - `megapixels` (`FLOAT`, default `1.0`, `0.01..64.0`): Target pixel budget in `megapixels` mode.
  - `longest_side` (`INT`, default `1024`, `16..16384`): Target longest edge for `longest side`.
  - `scale` (`FLOAT`, default `1.0`, `0.05..8.0`): Multiplier in `scale` mode.
  - `width` / `height` (`INT`, default `1024`, `16..16384`): Box dimensions for `fit inside`, `crop to fill`, and `crop`.
  - `multiple` (`INT`, default `8`, `1..512`): Round output dimensions to this divisor.
- **Optional Inputs:**
  - `keep` (`['center', 'top left', 'top', 'top right', 'left', 'right', 'bottom left', 'bottom', 'bottom right']`, default `'center'`): Anchor kept when cropping.
  - `method` (`['lanczos', 'bicubic', 'bilinear', 'area', 'nearest-exact']`, default `'lanczos'`): Resampling filter.
- **Outputs:** `image: IMAGE`, `mask: MASK`, `width: INT`, `height: INT`, `filename: STRING`, `original_width: INT`, `original_height: INT`

#### 3. Load & Extend Image ◈ (`FRAMECRAFT_LoadExtendImage`)
Loads an image (or reads an optional wired `source_image`) and pads its four edges for outpainting using mirror reflection, edge stretch, pillarbox blur, average edge, or solid color. Emits a `FRAMECRAFT_STITCHER` compatible with `Inpaint Stitch ◈` and `Krea 2 Outpaint Patch ◈`.
- **Module:** `nodes/node_load_extend_image.py` | **Aliases:** `load extend`, `pad image`, `outpaint`, `mirror pad`
- **Required Inputs:**
  - `image` (file upload picker): Source file (ignored if `source_image` is wired).
  - `mode` (`['mirror', 'edge stretch', 'average edge', 'pillarbox blur', 'color']`, default `'mirror'`): Border fill method.
  - `fill_color` (`STRING`, default `'#808080'`): Color used in `color` mode.
  - `backdrop_blur` (`FLOAT`, default `24.0`, `1.0..120.0`): Blur radius for `pillarbox blur`.
  - `feather` (`INT`, default `24`, `0..256`): Mask feather inside the kept picture.
  - `canvas_multiple` (`INT`, default `16`, `1..256`): Snap output dimensions to multiple.
  - `target_megapixels` (`FLOAT`, default `0.0`, `0.0..64.0`): Optional pre-padding megapixel resize (`0` = native).
  - `pad_left`, `pad_top`, `pad_right`, `pad_bottom` (`INT`, default `0`, `0..4096`, step `8`): Edge padding in pixels.
- **Optional Inputs:**
  - `source_image` (`IMAGE`): Upstream image override.
- **Outputs:** `image: IMAGE`, `mask: MASK`, `width: INT`, `height: INT`, `stitcher: FRAMECRAFT_STITCHER`, `reference: IMAGE`

#### 4. Image Folder ◈ (`FRAMECRAFT_ImageFolder`)
Visual folder gallery loader scanning `ComfyUI/input` or `ComfyUI/output`. Select specific files or process all files either as one batch (`all in one run`) or one image per prompt (`one per run`).
- **Module:** `nodes/node_image_folder.py` | **Aliases:** `image folder`, `load folder`, `gallery`, `batch images`, `dataset`
- **Required Inputs:**
  - `source` (`['input', 'output']`, default `'input'`): Base ComfyUI folder.
  - `folder` (`STRING`, default `''`): Relative subfolder path.
  - `subfolders` (`BOOLEAN`, default `False`): Include nested folders.
  - `sort` (`['name', 'newest first', 'oldest first']`, default `'name'`): Ordering.
  - `pictures` (`STRING`, default `''`): JSON array of selected relative filenames (`''` = all).
  - `run` (`['all in one run', 'one per run']`, default `'all in one run'`): Emit whole selection or step one per queue.
  - `position` (`INT`, default `1`, `>=1`): 1-based cursor index in `one per run` mode.
  - `after_run` (`['next', 'stay', 'random']`, default `'next'`): Cursor update after run.
  - `at_the_end` (`['stop the run', 'start over']`, default `'stop the run'`): End-of-list behavior.
- **Outputs:** `image: IMAGE`, `mask: MASK`, `filename: STRING`, `index: INT`, `count: INT`

---

### Transform

#### 5. Image Stage Transform ◈ (`FRAMECRAFT_ImageTransform`)
Interactive visual crop, rotate, and pad stage directly on the node or in a full-screen editor. Generates the padded/cropped canvas, outpaint mask, `stitcher`, untouched `original`, and `prompt_image` (with white behind alpha cutouts so VLMs/prompt nodes describe real backdrops instead of gray fill).
- **Module:** `nodes/node_image_transform.py` | **Aliases:** `image transform`, `crop rotate pad`, `outpaint canvas`
- **Required Inputs:**
  - `image` (upload picker), `rotation_degrees` (`FLOAT`, `-180..180`), `crop_x`, `crop_y`, `crop_width`, `crop_height`, `pad_left`, `pad_top`, `pad_right`, `pad_bottom`, `feather` (`INT`, `0..256`), `canvas_multiple` (`INT`, default `8`), `fill_color` (`STRING`, default `'#000000'`).
- **Optional Inputs:**
  - `resize_to_megapixels` (`BOOLEAN`, default `False`), `megapixels` (`FLOAT`, default `1.0`), `resize_method`, `resolution_steps` (`INT`, default `8`), `stitch_blend` (`INT`, default `32`), `stitch_grow` (`INT`, default `0`), `keep_see_through` (`BOOLEAN`, default `False`).
- **Outputs:** `image: IMAGE`, `mask: MASK`, `stitcher: FRAMECRAFT_STITCHER`, `original: IMAGE`, `width: INT`, `height: INT`, `prompt_image: IMAGE`

---

### Image

#### 6. Image Resize ◈ (`FRAMECRAFT_ImageResize`)
Resizes an image batch (and optional mask together) by megapixel budget, explicit `width+height`, `longest_edge`, `shortest_edge`, or `scale_factor`, with dimension snapping (`divisible_by`).
- **Module:** `nodes/node_image_resize.py` | **Aliases:** `image resize`, `scale`, `megapixels`, `letterbox`, `pad`
- **Required Inputs:** `image` (`IMAGE`), `target_mode` (`['megapixels', 'width+height', 'longest_edge', 'shortest_edge', 'scale_factor']`), `width`, `height`, `edge_length`, `megapixels`, `scale_factor`, `keep_proportion` (`['fit', 'stretch', 'cover_crop', 'pad']`), `fill_color` (`'#000000'`), `divisible_by` (`8`), `interpolation`.
- **Optional Inputs:** `mask` (`MASK`).
- **Outputs:** `image: IMAGE`, `mask: MASK`, `width: INT`, `height: INT`

#### 7. Align Image ◈ (`FRAMECRAFT_AlignImage`)
Snaps width and height to a clean divisor multiple (`8`, `16`, `32`, `64`, etc.) via `resize`, `crop`, or `pad`.
- **Module:** `nodes/node_align_image.py` | **Aliases:** `align image`, `multiple`, `divisible by`, `snap size`
- **Required Inputs:** `image` (`IMAGE`), `mode` (`['resize', 'crop', 'pad']`), `multiple` (`INT`, default `16`).
- **Optional Inputs:** `anchor` (9-point anchor, default `'center'`), `pad_fill` (`['edge', 'color']`, default `'edge'`), `pad_color` (`'#000000'`).
- **Outputs:** `image: IMAGE`, `width: INT`, `height: INT`

#### 8. Image Size ◈ (`FRAMECRAFT_ImageSize`)
Measures any `IMAGE` tensor batch and displays `width × height px (batch N)` right on the node face after execution.
- **Module:** `nodes/node_image_size.py` | **Aliases:** `image size`, `dimensions`, `width height`
- **Required Inputs:** `image` (`IMAGE`).
- **Outputs:** `width: INT`, `height: INT`, `longest_edge: INT`, `shortest_edge: INT`, `count: INT`

#### 9. Image Toolbox ◈ (`FRAMECRAFT_ImageToolbox`)
Splits side-by-side character/multi-view sheets cleanly along blank gutters (`split sheet at gaps`) into a uniform batch, or slices an anchored sub-region (`cut a piece`) returning both the piece and remainder.
- **Module:** `nodes/node_image_toolbox.py` | **Aliases:** `image toolbox`, `split sheet`, `character sheet`, `cut piece`, `slice image`
- **Required Inputs:** `image` (`IMAGE`), `job` (`['split sheet at gaps', 'cut a piece']`), `pieces` (`INT`, default `4`, `1..16`).
- **Optional Inputs:** `width` (`512`), `height` (`512`), `position` (9-point anchor, default `'top left'`), `move_right` (`0`), `move_down` (`0`).
- **Outputs:** `images: IMAGE`, `rest: IMAGE`

#### 10. Realign to Source ◈ (`FRAMECRAFT_RealignSource`)
Measures unintended zoom/shift or affine drift added by image-edit models relative to `source`, warps/crops `edited` back onto pixel alignment, and optionally handles padded extend stitchers.
- **Module:** `nodes/node_realign_source.py` | **Aliases:** `realign`, `align to source`, `unzoom`, `drift`, `qwen drift`
- **Required Inputs:** `edited` (`IMAGE`), `source` (`IMAGE`), `fit` (`['zoom + shift', 'affine']`), `empty_fill` (`['edge', 'source', 'gray']`), `max_zoom` (`FLOAT`, default `20.0`).
- **Optional Inputs:** `stitcher` (`FRAMECRAFT_STITCHER`).
- **Outputs:** `image: IMAGE`, `empty_mask: MASK`, `report: STRING`

#### 11. Photo Camera ◈ (`FRAMECRAFT_PhotoCamera`)
Computes perspective 3D camera geometry (`LOAD3D_CAMERA`), square subject crop FoV, and equirectangular 360 strip placement from a photo, subject mask, and horizontal `fov`. Displays computed FoV and strip placement live on the node.
- **Module:** `nodes/node_photo_camera.py` | **Aliases:** `photo camera`, `camera info`, `fov`, `pixal3d`, `360 camera`
- **Required Inputs:** `image` (`IMAGE`), `mask` (`MASK`), `fov` (`55.0`), `pad_factor` (`1.1`), `canvas_width` (`2048`).
- **Outputs:** `crop_fov: FLOAT`, `camera_info: LOAD3D_CAMERA`, `strip_width: INT`, `strip_x: INT`, `strip_y: INT`

#### 12. Edit Guard ◈ (`FRAMECRAFT_EditGuard`)
Protects unedited pixels during diffusion edits without a manual mask (auto-detecting changed regions and stepping aside automatically in `auto` mode if the prompt asks for a full style/lighting restyle). Patch after LoRAs and pair with `Edit Restore ◈` after `VAEDecode`.
- **Module:** `nodes/node_edit_guard.py` | **Aliases:** `edit guard`, `edit lock`, `preserve pixels`, `no drift`
- **Required Inputs:** `model` (`MODEL`), `vae` (`VAE`), `image` (`IMAGE`), `lock` (`['auto', 'always', 'off']`), `tolerance` (`1.0`).
- **Optional Inputs:** `mask` (`MASK`).
- **Outputs:** `model: MODEL`, `edit_guard: FRAMECRAFT_EDIT_GUARD`

#### 13. Edit Restore ◈ (`FRAMECRAFT_EditRestore`)
Companions `Edit Guard ◈` after `VAEDecode` to composite exact source pixels back over untouched areas with feathered blending and optional global tint-cast removal.
- **Module:** `nodes/node_edit_guard.py` | **Aliases:** `edit restore`, `restore pixels`, `remove tint`
- **Required Inputs:** `image` (`IMAGE`), `edit_guard` (`FRAMECRAFT_EDIT_GUARD`), `feather` (`16`).
- **Optional Inputs:** `remove_tint` (`BOOLEAN`, default `True`).
- **Outputs:** `image: IMAGE`, `edit_mask: MASK`, `report: STRING`

---

### Inpaint

#### 14. Inpaint Crop ◈ (`FRAMECRAFT_InpaintCrop`)
Extracts a tight context crop around `mask` (scaled to `output_multiple` or an optional target size/megapixel budget) so you can sample at full local detail while passing `stitcher` downstream.
- **Module:** `nodes/node_inpaint_crop_stitch.py` | **Aliases:** `inpaint crop`, `crop stitch`, `context crop`
- **Required Inputs:** `image` (`IMAGE`), `mask` (`MASK`), `context_factor` (`1.25`), `blend_pixels` (`16`), `output_multiple` (`32`).
- **Optional Inputs:** `keep_inside` (`True`), `mask_grow` (`0`), `mask_blur` (`0.0`), `invert_mask` (`False`), `context_pixels` (`0`), `target_width` (`0`), `target_height` (`0`), `target_megapixels` (`0.0`), `rescale_algorithm`.
- **Outputs:** `image: IMAGE`, `mask: MASK`, `stitcher: FRAMECRAFT_STITCHER`

#### 15. Inpaint Stitch ◈ (`FRAMECRAFT_InpaintStitch`)
Composites an inpainted crop or outpainted canvas back into the source using the `stitcher` from `Inpaint Crop ◈`, `Image Stage Transform ◈`, `Load & Extend Image ◈`, or Video Transform nodes.
- **Module:** `nodes/node_inpaint_crop_stitch.py` | **Aliases:** `inpaint stitch`, `paste back`, `seam blend`
- **Required Inputs:** `image` (`IMAGE`), `stitcher` (`FRAMECRAFT_STITCHER`).
- **Optional Inputs:** `color_match` (`True`), `seam` (`['classic', 'blend_in']`, default `'classic'`).
- **Outputs:** `image: IMAGE`, `blend_mask: MASK`

#### 16. LaMa Clean & Inpaint ◈ (`FRAMECRAFT_LaMaInpaint`) (`OUTPUT_NODE`)
Removes masked watermarks, logos, or unwanted objects across single images or video frame batches using a local TorchScript checkpoint under `ComfyUI/models/lama/`.
- **Module:** `nodes/node_lama_inpaint.py` | **Aliases:** `lama inpaint`, `watermark remover`, `object removal`, `clean mask`
- **Required Inputs:** `image` (`IMAGE`), `mask` (`MASK`), `model` (checkpoint in `ComfyUI/models/lama`).
- **Optional Inputs:** `preview` (`True`).
- **Outputs:** `image: IMAGE`

---

### Upscale

#### 17. Tile Split ◈ (`FRAMECRAFT_TileSplit`)
Plans a target megapixel canvas (optionally pre-upscaling through an `UPSCALE_MODEL`) and slices overlapping tiles passed sequentially into your sampler for low-VRAM high-resolution redraws.
- **Module:** `nodes/node_tile_upscale.py` | **Aliases:** `tile split`, `tiled upscale`, `split tiles`
- **Required Inputs:** `image` (`IMAGE`), `megapixels` (`4.0`, `0` keeps source size).
- **Optional Inputs:** `upscale_model` (`UPSCALE_MODEL`), `tile_megapixels` (`2.0`), `overlap` (`128`), `multiple` (`32`), `max_growth` (`8.0`).
- **Outputs:** `tiles: IMAGE`, `stitcher: FRAMECRAFT_TILE_STITCHER`, `before: IMAGE`, `width: INT`, `height: INT`, `report: STRING`

#### 18. Tile Merge ◈ (`FRAMECRAFT_TileMerge`)
Stitches redrawn tiles back together with smooth overlap ramps and per-tile color stabilization.
- **Module:** `nodes/node_tile_upscale.py` | **Aliases:** `tile merge`, `tiled upscale stitch`, `merge tiles`
- **Required Inputs:** `tiles` (`IMAGE`), `stitcher` (`FRAMECRAFT_TILE_STITCHER`).
- **Optional Inputs:** `keep_colors` (`1.0`, `0.0..1.0`).
- **Outputs:** `image: IMAGE`

#### 19. FlashVSR Video Upscale ◈ (`FRAMECRAFT_FlashVSR`)
Chunked video super-resolution using local FlashVSR weights under `ComfyUI/models/diffusion_models`, with optional Wan 2.1 VAE decoding and frame color matching.
- **Module:** `nodes/node_flashvsr_upscale.py` | **Aliases:** `flashvsr`, `video upscale`, `super resolution`, `upscale video`
- **Required Inputs:** `frames` (`IMAGE`), `model` (weights in `ComfyUI/models/diffusion_models`), `scale` (`2.0`, `1.0..4.0`), `color_match` (`True`).
- **Optional Inputs:** `vae` (`VAE`).
- **Outputs:** `frames: IMAGE`

---

### Mask

#### 20. Mask Refine ◈ (`FRAMECRAFT_MaskRefine`) (`OUTPUT_NODE`)
Adjusts any mask with grow/shrink, Gaussian blur, hole filling (with `%` max area), edge smoothing, black/white contrast clamping, and optional guided-filter or matting refinement snapped to a `guide_image`.
- **Module:** `nodes/node_mask_refine.py` | **Aliases:** `mask refine`, `grow mask`, `blur mask`, `fill holes`
- **Required Inputs:** `mask` (`MASK`), `expand` (`0`, `-256..256`), `blur` (`0.0`, `0.0..100.0`).
- **Optional Inputs:** `guide_image` (`IMAGE`), `fill_holes` (`False`), `max_hole_size` (`0.0`), `smooth` (`0`), `black_point` (`0.0`), `white_point` (`1.0`), `edge_refine` (`['off', 'guided filter', 'matting']`), `preview` (`True`).
- **Outputs:** `mask: MASK`, `mask_inverted: MASK`

#### 21. Prompt Mask ◈ (`FRAMECRAFT_PromptMask`) (`OUTPUT_NODE`)
Segments objects described in plain English (e.g., `"the red jacket"`) using ComfyUI's built-in SAM 3 model and outputs the mask, RGBA cutout, and number of matches.
- **Module:** `nodes/node_prompt_mask.py` | **Aliases:** `prompt mask`, `mask by name`, `sam3`, `segment`
- **Required Inputs:** `image` (`IMAGE`), `model` (`MODEL`, SAM 3), `clip` (`CLIP`, SAM 3), `prompt` (`'the person'`), `several` (`['all', 'largest']`), `if_nothing` (`['stop the run', 'empty mask']`).
- **Optional Inputs:** `threshold` (`0.5`), `fill_holes` (`False`), `free_vram` (`False`), `preview` (`True`).
- **Outputs:** `mask: MASK`, `cut_out: IMAGE`, `found: INT`

#### 22. Touch & Brush Mask ◈ (`FRAMECRAFT_TouchMask`) (`OUTPUT_NODE`)
Interactive on-node canvas supporting brush painting, color magic-wand clicks (standalone without external models), and optional SAM 3 point/word segmentation when `model` and `clip` are wired.
- **Module:** `nodes/node_touch_mask.py` | **Aliases:** `touch mask`, `mask by touch`, `brush mask`, `magic wand`, `sam3`, `point mask`
- **Required Inputs:** `image` (`IMAGE`), `touches` (serialized interactions), `grow` (`0`), `soften` (`0.0`), `smooth` (`0`), `fill_holes` (`False`), `if_nothing` (`['empty mask', 'stop the run']`).
- **Optional Inputs:** `model` (`MODEL`, SAM 3), `clip` (`CLIP`, SAM 3), `wand_tolerance` (`0.14`), `invert` (`False`).
- **Outputs:** `mask: MASK`, `cut_out: IMAGE`, `names: STRING`

#### 23. Alpha Cutout ◈ (`FRAMECRAFT_AlphaCutout`) (`OUTPUT_NODE`)
Applies a mask to produce an RGBA cutout with grow/shrink, feather, and edge color decontamination (`clean_edges`) for clean hair/fur transparency, previewed on a checkerboard.
- **Module:** `nodes/node_alpha_cutout.py` | **Aliases:** `alpha cutout`, `cut out`, `transparent png`, `dehalo`
- **Required Inputs:** `image` (`IMAGE`), `mask` (`MASK`), `keep` (`['white', 'black']`), `grow` (`0`), `feather` (`2`), `clean_edges` (`True`).
- **Optional Inputs:** `preview` (`True`).
- **Outputs:** `image: IMAGE`, `alpha: MASK`

---

### Finish

#### 24. Color Transfer ◈ (`FRAMECRAFT_ColorTransfer`) (`OUTPUT_NODE`)
Matches color statistics from a `reference` image — or stabilizes color drift across video frames against `first_frame` — using `lab`, `rgb`, `mkl`, `histogram`, or `kept` methods. Includes real-time WebGL2 preview and `Split A/B` wipe.
- **Module:** `nodes/node_color_transfer.py` | **Aliases:** `color transfer`, `color match`, `mkl`, `lab`
- **Required Inputs:** `image` (`IMAGE`), `strength` (`1.0`), `method` (`['lab', 'rgb', 'mkl', 'histogram', 'kept']`), `reference_mode` (`['reference', 'first_frame']`), `invert_mask` (`False`).
- **Optional Inputs:** `reference` (`IMAGE`), `mask` (`MASK`), `preview` (`True`).
- **Outputs:** `image: IMAGE`

#### 25. Film Grain ◈ (`FRAMECRAFT_FilmGrain`) (`OUTPUT_NODE`)
Applies organic midtone-weighted grain (animated or locked across frames) with live WebGL2 shader preview and `Split A/B` wipe directly on the node.
- **Module:** `nodes/node_film_grain.py` | **Aliases:** `film grain`, `noise`, `texture`, `cinema grain`
- **Required Inputs:** `image` (`IMAGE`), `amount` (`0.25`), `size` (`1.5`), `roughness` (`0.35`), `color` (`0.2`), `moving` (`True`), `seed` (`1`).
- **Optional Inputs:** `mask` (`MASK`), `preview` (`True`).
- **Outputs:** `image: IMAGE`

#### 26. Detail Restore ◈ (`FRAMECRAFT_DetailRestore`) (`OUTPUT_NODE`)
Re-injects high-frequency surface texture (pores, cloth, fine grain) from an aligned `original` onto `edited` without re-introducing global lighting or hue shifts. Includes WebGL2 live preview and `Split A/B`.
- **Module:** `nodes/node_detail_restore.py` | **Aliases:** `detail restore`, `keep detail`, `high pass`, `texture`
- **Required Inputs:** `edited` (`IMAGE`), `original` (`IMAGE`), `detail_size` (`4`), `strength` (`0.75`), `color_detail` (`False`).
- **Optional Inputs:** `mask` (`MASK`), `preview` (`True`).
- **Outputs:** `image: IMAGE`

---

### Preview

#### 27. Compare Studio ◈ (`FRAMECRAFT_CompareStudio`) (`OUTPUT_NODE`)
On-node A/B comparison viewer supporting interactive slider wipe, side-by-side layout, and difference heatmap while passing `image_a`, `image_b`, and `diff_map` downstream.
- **Module:** `nodes/node_compare_studio.py` | **Aliases:** `compare`, `ab`, `before after`, `diff`
- **Required Inputs:** `image_a` (`IMAGE`), `image_b` (`IMAGE`).
- **Outputs:** `image_a: IMAGE`, `image_b: IMAGE`, `diff_map: IMAGE`

---

### Models

#### 28. LoRA Stack ◈ (`FRAMECRAFT_LoraStack`)
Manages an unlimited stack of LoRAs in one card with per-row bypass switches, searchable LoRA picker, model/CLIP weights, per-row `Strength Curve ◈` step scheduling, and deduplicated trigger words.
- **Module:** `nodes/node_lora_stack.py` | **Aliases:** `lora`, `lora stack`, `lora loader`, `triggers`
- **Required Inputs:** `model` (`MODEL`), `loras` (JSON list managed by the card). (Dynamically adds optional `clip` and curve sockets via card UI.)
- **Outputs:** `model: MODEL`, `clip: CLIP`, `triggers: STRING`

#### 29. Strength Curve ◈ (`FRAMECRAFT_StrengthCurve`)
Interactive bezier/point curve widget mapping sampling progress (`0%` → `100%`) between `low` and `high` to fade LoRAs or references smoothly across denoising steps.
- **Module:** `nodes/node_strength_curve.py` | **Aliases:** `strength curve`, `lora schedule`, `step curve`, `floats`
- **Required Inputs:** `high` (`1.0`, `-4..4`), `low` (`0.0`, `-4..4`), `points` (JSON control points).
- **Outputs:** `curve: FLOATS`

#### 30. Krea 2 Encode ◈ (`FRAMECRAFT_Krea2Encode`)
Encodes Krea 2 positive and negative prompts plus optional VAE reference/extra plates (filling masked outpaint holes with median tone cleanly), optional `vlm_reference`, and `Strength Curve ◈` step hooks.
- **Module:** `nodes/node_krea2.py` | **Aliases:** `krea2 encode`, `krea 2`, `reference encode`, `outpaint encode`
- **Required Inputs:** `clip` (`CLIP`), `prompt` (`STRING`).
- **Optional Inputs:** `negative_prompt` (`STRING`), `vae` (`VAE`), `reference` (`IMAGE`), `extra_image` (`IMAGE`), `vlm_reference` (`False`), `mask` (`MASK`), `reference_curve` (`FLOATS`).
- **Outputs:** `positive: CONDITIONING`, `negative: CONDITIONING`

#### 31. Krea 2 Outpaint Patch ◈ (`FRAMECRAFT_Krea2OutpaintPatch`)
Registers Krea 2 reference latents into the canvas RoPE coordinate grid using placement from a `FRAMECRAFT_STITCHER` and caches reference K/V projections across sampler steps.
- **Module:** `nodes/node_krea2.py` | **Aliases:** `krea2 outpaint`, `krea2 patch`, `registered outpaint`
- **Required Inputs:** `model` (`MODEL`), `stitcher` (`FRAMECRAFT_STITCHER`), `kv_cache` (`True`).
- **Optional Inputs:** `placement` (`['source rectangle', 'whole canvas']`).
- **Outputs:** `model: MODEL`

---

### Batch

#### 32. Every Nth Frame ◈ (`FRAMECRAFT_EveryNthFrame`)
Subsamples an `IMAGE` batch by keeping 1 frame every `nth` after skipping `offset` leading frames, scaling wired `fps` by `1 / nth` to preserve playback duration.
- **Module:** `nodes/node_batch_ops.py` | **Aliases:** `every nth`, `select every nth`, `thin batch`, `skip frames`
- **Required Inputs:** `images` (`IMAGE`), `nth` (`2`), `offset` (`0`).
- **Optional Inputs:** `fps` (`FLOAT`, wire-only).
- **Outputs:** `images: IMAGE`, `fps: FLOAT`

#### 33. Split Batch ◈ (`FRAMECRAFT_SplitBatch`)
Divides an `IMAGE` batch cleanly after 1-based `index` into two non-empty batches `a` and `b`.
- **Module:** `nodes/node_batch_ops.py` | **Aliases:** `split batch`, `cut batch`, `divide frames`
- **Required Inputs:** `images` (`IMAGE`, ≥ 2 frames), `index` (`1`).
- **Outputs:** `a: IMAGE`, `b: IMAGE`

#### 34. Merge Batches ◈ (`FRAMECRAFT_MergeBatches`)
Concatenates batches `a` and `b`, resolving resolution differences via `resize to a`, `resize to b`, or raising an error.
- **Module:** `nodes/node_batch_ops.py` | **Aliases:** `merge batches`, `join batches`, `concat images`
- **Required Inputs:** `a` (`IMAGE`), `b` (`IMAGE`), `on_mismatch` (`['resize to a', 'resize to b', 'error']`).
- **Outputs:** `images: IMAGE`

---

### Video & Audio

#### 35. Load Video ◈ (`FRAMECRAFT_LoadVideo`)
Streams and decodes only the selected `[start_seconds, end_seconds]` clip window directly from `ComfyUI/input`, avoiding loading full long videos into RAM, with frame stepping, optional resize, `single_frame`, and synced `audio`.
- **Module:** `nodes/node_load_video.py` | **Aliases:** `load video`, `trim video`, `video frames`
- **Required Inputs:** `video` (upload picker), `start_seconds` (`0.0`), `end_seconds` (`0.0` = end), `custom_width` (`0`), `custom_height` (`0`).
- **Optional Inputs:** `every_nth` (`1`), `max_frames` (`0`), `single_frame` (`False`).
- **Outputs:** `frames: IMAGE`, `audio: AUDIO`, `frame_count: INT`, `fps: FLOAT`, `width: INT`, `height: INT`, `duration: FLOAT`

#### 36. Pick Frame ◈ (`FRAMECRAFT_PickFrame`) (`OUTPUT_NODE`)
Extracts one frame from a batch (`1` = first, `-1` = last; `0` invalid) and displays it optionally on the node.
- **Module:** `nodes/node_pick_frame.py` | **Aliases:** `pick frame`, `select frame`, `last frame`, `extract frame`
- **Required Inputs:** `frames` (`IMAGE`), `frame_number` (`1`).
- **Optional Inputs:** `preview` (`True`).
- **Outputs:** `image: IMAGE`

#### 37. Video Frame Transform ◈ (`FRAMECRAFT_VideoTransformFrame`)
Seeks a single frame from a video (either in `ComfyUI/input` or `[output]`/`[temp]` via `local_path`) by frame index or timestamp and applies FrameCraft's interactive rotate/crop/pad/resize stage + stitcher.
- **Module:** `nodes/node_video_transform.py` | **Aliases:** `video frame transform`, `video crop rotate pad`, `extract frame`
- **Required Inputs:** `video`, `source_mode` (`['input folder', 'local path']`), `local_path`, `seek_mode` (`['frame index', 'time seconds']`), `frame_index` (`0`), `frame_time` (`0.0`), plus transform inputs (`rotation_degrees`, crop/pad, `feather`, `canvas_multiple`, `fill_color`).
- **Optional Inputs:** `resize_to_megapixels`, `megapixels`, `resize_method`, `resolution_steps`.
- **Outputs:** `image: IMAGE`, `mask: MASK`, `stitcher: FRAMECRAFT_STITCHER`, `original: IMAGE`, `width: INT`, `height: INT`

#### 38. Video Clip Transform ◈ (`FRAMECRAFT_VideoTransformClip`)
Decodes a trimmed video clip window, optionally snaps trailing frames to `8n+1` or `4n+1` (ideal for Wan/Hunyuan/LTX models), and applies consistent rotate/crop/pad/resize across all frames alongside synchronized audio and stitcher.
- **Module:** `nodes/node_video_transform.py` | **Aliases:** `video clip transform`, `video outpaint`, `crop video`, `pad video`, `trim video`
- **Required Inputs:** `video`, `source_mode`, `local_path`, `start_seconds`, `end_seconds`, plus transform + resize inputs.
- **Optional Inputs:** `every_nth` (`1`), `max_frames` (`0`), `frame_snap` (`['free', '8n+1', '4n+1']`), `stitch_blend` (`32`), `stitch_grow` (`0`).
- **Outputs:** `frames: IMAGE`, `mask: MASK`, `audio: AUDIO`, `frame_count: INT`, `fps: FLOAT`, `width: INT`, `height: INT`, `duration: FLOAT`, `stitcher: FRAMECRAFT_STITCHER`, `original: IMAGE`

#### 39. Frame Interpolate ◈ (`FRAMECRAFT_FrameInterpolate`)
Changes clip frame rate cleanly with automatic hard scene-cut detection (`scene_cut_threshold`) using either fast blending or locally cached RAFT optical flow weights (never triggers hidden network downloads).
- **Module:** `nodes/node_frame_interpolate.py` | **Aliases:** `frame interpolate`, `fps convert`, `optical flow`, `smooth motion`
- **Required Inputs:** `frames` (`IMAGE`), `source_fps` (`24.0`), `target_fps` (`30.0`), `method` (`['blend', 'optical flow (requires cached RAFT weights)']`), `scene_cut_threshold` (`0.35`), `batch_size` (`8`).
- **Outputs:** `frames: IMAGE`, `fps: FLOAT`

#### 40. Load Audio ◈ (`FRAMECRAFT_LoadAudio`)
Loads audio or extracts audio from video files inside `ComfyUI/input` with an interactive waveform trim deck, max duration cap, and optional speech DSP cleanup (`clean_up`: 80 Hz rumble high-pass, hiss noise gate, end trim, -18 LUFS normalization).
- **Module:** `nodes/node_load_audio.py` | **Aliases:** `load audio`, `audio loader`, `trim audio`, `waveform`, `clean voice`
- **Required Inputs:** `audio` (upload picker), `start_seconds` (`0.0`), `end_seconds` (`0.0`).
- **Optional Inputs:** `max_seconds` (`0.0`), `clean_up` (`False`).
- **Outputs:** `audio: AUDIO`, `seconds: FLOAT`

---

### Output

#### 41. Pro Save Image ◈ (`FRAMECRAFT_SaveImage`) (`OUTPUT_NODE`)
Saves lossless `png`, `webp lossless`, or `jxl lossless` strictly under `ComfyUI/output`, with `%date:...%` / `%width%` / `%height%` tokens, subfolder support, exact-name overwrite/skip/error policies, embedded workflow metadata, and `.txt` caption sidecar files.
- **Module:** `nodes/node_save_image.py` | **Aliases:** `save image`, `png`, `webp`, `jxl`, `caption`
- **Required Inputs:** `images` (`IMAGE`), `filename_prefix` (`'framecraft'`), `format` (`['png', 'webp lossless', 'jxl lossless']`), `save_metadata` (`True`).
- **Optional Inputs:** `output_dir` (`''`), `exact_name` (`''`), `on_existing` (`['overwrite', 'skip', 'error']`), `counter` (`True`), `caption` (`''`), `filename` (`STRING`, wire-only), `caption_text` (`STRING`, wire-only), `preview` (`True`).
- **Outputs:** `file_path: STRING`, `images: IMAGE`

#### 42. Pro Save Video ◈ (`FRAMECRAFT_SaveVideo`) (`OUTPUT_NODE`)
Encodes frame batches strictly inside `ComfyUI/output` to `mp4 h264`, `mp4 h265`, `mp4 h264 nvenc`, `mp4 h265 nvenc`, `webm vp9`, `mov prores`, `mkv ffv1`, `gif`, or `webp`, supporting optional muxed `audio`, `pingpong` loop, and workflow metadata.
- **Module:** `nodes/node_save_video.py` | **Aliases:** `save video`, `mp4`, `h264`, `h265`, `webm`, `gif`
- **Required Inputs:** `frames` (`IMAGE`), `fps` (`24.0`), `filename_prefix` (`'framecraft_video'`), `format`, `crf` (`19`), `pingpong` (`False`), `save_metadata` (`True`).
- **Optional Inputs:** `audio` (`AUDIO`).
- **Outputs:** `file_path: STRING`

---

### Prompt

#### 43. Prompt Lines ◈ (`FRAMECRAFT_PromptLines`)
Splits multi-line or blank-line-separated prompt lists into ComfyUI execution list items (`line`), running downstream samplers once per item, with optional stripping of `"1."`, `"-"`, or `"Shot 2:"` prefixes. Displays live queued item count on the node.
- **Module:** `nodes/node_prompt_lines.py` | **Aliases:** `prompt lines`, `text lines`, `prompt list`, `batch prompts`, `each line`
- **Required Inputs:** `text` (`STRING`), `split` (`['each line', 'blank line']`), `remove_numbering` (`True`), `limit` (`0` = all).
- **Outputs:** `line: STRING`, `number: INT`, `count: INT`

#### 44. Prompt Matrix ◈ (`FRAMECRAFT_PromptMatrix`)
Deterministically picks from nested `{choice A|choice B}` variation groups using `seed` while keeping raw JSON objects intact. Shows group and combination counts live on the node.
- **Module:** `nodes/node_prompt_matrix.py` | **Aliases:** `prompt matrix`, `prompt variations`, `wildcard`, `dynamic prompt`
- **Required Inputs:** `text` (`STRING`), `seed` (`INT`, wire-only).
- **Outputs:** `prompt: STRING`

#### 45. Layout Canvas ◈ (`FRAMECRAFT_LayoutCanvas`) (`OUTPUT_NODE`)
Interactive canvas editor for regional/typography prompting: draw, resize, color, label, and rotate boxes over an optional `background` image, emitting visual `preview`, `BOUNDING_BOX`, `elements` array, rotated `mask`, `h3_prompt`, and `placement` string.
- **Module:** `nodes/node_layout_canvas.py` | **Aliases:** `layout canvas`, `layout boxes`, `bounding boxes`, `regional prompt`, `bbox`
- **Optional Inputs:** `background` (`IMAGE`), `bboxes` (`BOUNDING_BOX,ARRAY,STRING`), `width`, `height`, `layout` (`STRING`).
- **Outputs:** `preview: IMAGE`, `bboxes: BOUNDING_BOX`, `elements: ARRAY`, `mask: MASK`, `h3_prompt: STRING`, `placement: STRING`

#### 46. Director Script Prompt ◈ (`FRAMECRAFT_DirectorPrompt`) (`OUTPUT_NODE`)
Interactive multi-shot storyboard builder for MiniMax H3 and multi-reference video pipelines: combines timed beat lines (`"3s: @1 turns to camera"`), `@1..@4` subject references, spoken dialogue language, camera/look presets, voice/song/clip audio tracks, and beat-aligned cuts (`cut_on_beat`), outputting ready-to-wire prompt, audio stems, frame count, and dimensions.
- **Module:** `nodes/node_director_prompt.py` | **Aliases:** `director prompt`, `h3 prompt writer`, `minimax prompt`, `scene script`, `cut on beat`
- **Required Inputs:** `script` (`STRING`), `seconds` (`4..15`, default `8`).
- **Optional Inputs:** `clip` (`CLIP`), `picture_1..4` (`IMAGE`), `video` (`IMAGE`), `video_sound`/`voice`/`song` (`AUDIO`), `camera`, `look`, `song_start`, `cut_on_beat` (`True`), `language` (`'English'`), `job_1..4` (`['person', 'place', 'outfit', 'thing', 'style', 'start on it', 'end on it']`), `video_job`, `sound`, `music`, `clip_sound` (`False`), `full_prompt`, `tidy` (`False`).
- **Outputs:** `prompt`, `picture_1..4`, `video`, `video_sound`, `voice`, `song`, `song_under`, `frames`, `width`, `height`, `keeps_clip_sound`

---

### Workflow

#### 47. Run Timer ◈ (`FRAMECRAFT_RunTimer`)
Wire-free live stopwatch & 5-run benchmark history strip on the canvas. See [How to Use Run Timer ◈](#how-to-use-run-timer-) above.
- **Module:** `nodes/node_run_timer.py` | **Aliases:** `run timer`, `stopwatch`, `benchmark`, `elapsed time`
- **Inputs / Outputs:** None (frontend queue listener).

#### 48. Seed ◈ (`FRAMECRAFT_Seed`)
Shared sampler seed controller with visual pill modes (`Random`, `Fixed`, `+1` increment, `-1` decrement), **`Roll New`**, and **`Copy`** buttons. Advances automatically on queue submission (`promptQueued`).
- **Module:** `nodes/node_seed.py` | **Aliases:** `seed`, `random seed`, `shared seed`
- **Required Inputs:** `seed` (`INT`, `0..2^64-1`), `mode` (`['random', 'fixed', 'increment', 'decrement']`).
- **Outputs:** `seed: INT`

#### 49. Math Expression ◈ (`FRAMECRAFT_MathExpression`)
Safely evaluates arithmetic formulas (`+`, `-`, `*`, `/`, `//`, `%`, `**`, `min`, `max`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `clamp`) using up to 3 wired numbers (`a`, `b`, `c`, each defaulting to `0` if unwired) and outputs both exact `float` and half-away-from-zero rounded `int`.
- **Module:** `nodes/node_math_expression.py` | **Aliases:** `math`, `expression`, `calculate`
- **Required Inputs:** `expression` (`STRING`, default `'a + b'`).
- **Optional Inputs:** `a`, `b`, `c` (`FLOAT,INT`, wire-only).
- **Outputs:** `float: FLOAT`, `int: INT`

#### 50. Show Text ◈ (`FRAMECRAFT_ShowText`) (`OUTPUT_NODE`)
Displays any wired `STRING`, number, list, or object inside a scrollable selectable text box on the node and forwards `text: STRING` downstream.
- **Module:** `nodes/node_show_text.py` | **Aliases:** `show text`, `display text`, `debug text`
- **Required Inputs:** `value` (`WILDCARD`, wire-only).
- **Outputs:** `text: STRING`

#### 51. Text Constant ◈ (`FRAMECRAFT_TextConstant`)
Clean prompt/text box card displaying live character and line counts with a one-click **`Copy`** button.
- **Module:** `nodes/node_constants.py` | **Aliases:** `text constant`, `text box`, `string`, `prompt box`
- **Required Inputs:** `text` (`STRING`, multiline).
- **Outputs:** `text: STRING`

#### 52. Int Constant ◈ (`FRAMECRAFT_IntConstant`)
Integer value card with quick pixel/dimension chips (`512`, `768`, `1024`, `1536`).
- **Module:** `nodes/node_constants.py` | **Aliases:** `int constant`, `integer`, `number`, `value`
- **Required Inputs:** `value` (`INT`, default `512`).
- **Outputs:** `int: INT`

#### 53. Float Constant ◈ (`FRAMECRAFT_FloatConstant`)
Decimal constant card with quick CFG/weight preset chips (`0.5`, `1.0`, `3.5`, `7.0`).
- **Module:** `nodes/node_constants.py` | **Aliases:** `float constant`, `decimal`, `number`, `cfg`
- **Required Inputs:** `value` (`FLOAT`, default `1.0`).
- **Outputs:** `float: FLOAT`

#### 54. Free Memory ◈ (`FRAMECRAFT_FreeMemory`)
Inline passthrough node that calls ComfyUI `unload_all_models()`, `soft_empty_cache()`, Python `gc.collect()`, and `torch.cuda.empty_cache()` between heavy workflow stages without breaking data flow.
- **Module:** `nodes/node_free_memory.py` | **Aliases:** `free memory`, `free vram`, `unload models`, `purge vram`
- **Required Inputs:** `value` (`WILDCARD`).
- **Outputs:** `value: WILDCARD`

#### 55. Step Preview ◈ (`FRAMECRAFT_StepPreview`)
Wire-free live denoising step viewer that automatically enables preview decoding (`preview_method = "auto"` when unset) and provides an immediate **`STOP RUN`** (`api.interrupt()`) button right above the preview window.
- **Module:** `nodes/node_step_preview.py` | **Aliases:** `step preview`, `live preview`, `stop run`, `cancel`
- **Inputs / Outputs:** None.

#### 56. Flow Switchboard ◈ (`FRAMECRAFT_Switchboard`)
Dashboard control card for toggling workflow **Groups** or selected **Nodes** anywhere in your graph:
- **`+ Pick group...` dropdown:** lists every ComfyUI group on the canvas so you can pick exact groups (e.g., `04 KJNodes`, `05 Zironic`) directly without needing to fiddle with group selection state.
- **`+ Selection` button:** adds the currently selected canvas group (`selected_group` / `selectedItems`) or selected node(s).
- **`Off: Bypass / Mute`:** chooses between Bypass (`mode = 4`) and Mute (`mode = 2`) when toggled `off`.
- **`1-Active: On / Off`:** exclusive choice mode — enabling one switch automatically turns all other switches `off`.
- **Per-row controls:** live member count badge, `off | on` pill (`mix` indicator when partially bypassed), double-click label rename, and **`×`** remove button.
- **Module:** `nodes/node_switchboard.py` | **Frontend:** `js/switchboard/index.js` | **Aliases:** `switchboard`, `workflow switches`, `bypass`, `mute`, `toggle group`
- **Inputs / Outputs:** None (stores switch rules in node `properties.fc_switchboard`).

#### 57. Close Tabs ◈ (`FRAMECRAFT_CloseTabs`) (`OUTPUT_NODE`)
Force-closes workflow tabs (`all_tabs` or `keep_active`), optionally discarding unsaved changes immediately (`force_discard`), either on button click (`button_only`) or at the end of a wired execution chain (`button_and_execute`).
- **Module:** `nodes/node_close_tabs.py` | **Aliases:** `close tab`, `close tabs`, `force close`, `clear tabs`, `tab closer`
- **Required Inputs:** `scope` (`['all_tabs', 'keep_active']`), `trigger` (`['button_only', 'button_and_execute']`), `force_discard` (`True`).
- **Optional Inputs:** `passthrough` (`WILDCARD`).
- **Outputs:** `passthrough: WILDCARD`

#### 58. 3D Pause Shot ◈ (`FRAMECRAFT_PauseShot`)
Pauses execution right after a 3D viewer while you adjust framing/camera angles, then resumes with updated camera values without re-running upstream model generation; also produces matching 360 equirectangular `backdrop` crops and sliced `mesh`.
- **Module:** `nodes/node_pause_shot.py` | **Aliases:** `pause shot`, `pause 3d`, `camera gate`, `3d backdrop`
- **Required Inputs:** `model_3d_info` (`LOAD3D_MODEL_INFO`), `camera_info` (`LOAD3D_CAMERA`), `width` (`INT`, wire-only), `height` (`INT`, wire-only), `pause` (`BOOLEAN`, default `True`).
- **Optional Inputs:** `panorama` (`IMAGE`), `mesh` (`MESH`), `view` (`STRING`).
- **Outputs:** `model_3d_info: LOAD3D_MODEL_INFO`, `camera_info: LOAD3D_CAMERA`, `width: INT`, `height: INT`, `backdrop: IMAGE`, `mesh: MESH`

#### 59. Workflow Note ◈ (`FRAMECRAFT_WorkflowNote`)
On-canvas Markdown setup guide card with an **`Edit`** toggle for workflow steps, model download checklists, and notes.
- **Module:** `nodes/node_workflow_note.py` | **Aliases:** `workflow note`, `readme`, `setup card`, `documentation`
- **Required Inputs:** `note` (`STRING`, multiline).
- **Outputs:** None.

#### 60. Callout ◈ (`FRAMECRAFT_Callout`)
Large high-contrast annotation banner legible even when zoomed far out across large graphs.
- **Module:** `nodes/node_workflow_note.py` | **Aliases:** `callout`, `sticky note`, `label`, `arrow`
- **Required Inputs:** `text` (`STRING`, multiline).
- **Outputs:** None.

#### 61. Note Tile ◈ (`FRAMECRAFT_NoteTile`)
Compact indigo badge pill tile (`Workflow Guide` + **`Open Guide`** button) for keeping setup notes tidy in complex graphs.
- **Module:** `nodes/node_workflow_note.py` | **Aliases:** `note tile`, `workflow note tile`, `help tile`
- **Required Inputs:** `note` (`STRING`, defaults to `'{"title":"Workflow Guide","layout":"tile"}'`).
- **Outputs:** None.

#### 62. Link Tile ◈ (`FRAMECRAFT_LinkTile`)
Compact colored header/section tile (`◈ Section / Link Tile` + **`Edit`** button) for labeling and organizing workflow zones.
- **Module:** `nodes/node_workflow_note.py` | **Aliases:** `link tile`, `callout tile`, `badge`, `header tile`
- **Required Inputs:** `text` (`STRING`, multiline).
- **Outputs:** None.
