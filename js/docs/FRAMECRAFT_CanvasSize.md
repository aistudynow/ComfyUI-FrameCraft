# Canvas Size ◈

**ID:** `FRAMECRAFT_CanvasSize`  
**Category:** `◈ FrameCraft/Canvas`  
**Search Aliases:** `canvas size`, `resolution`, `empty latent`, `aspect ratio`, `framecraft`

Studio visual canvas size and empty latent picker inspired by a full `SHAPE × BUDGET` workflow: orientation glyph flip, proportional ratio chip grid, live dot-grid stage with MP iso-cost curves and ghost previews, grid-snapped `W / H / MP` scrubbers, settings drawer, and dynamic on-grid quick sizes.

---

## Sections & Controls

1. **Shape:**  
   - **Flip box (`Portrait` ↔ `Landscape`):** rotates the canvas rectangle and switches every ratio chip between portrait (`4:7`, `9:16`) and landscape (`7:4`, `16:9`).
   - **Ratio chips (`1:1`, `4:3`, `3:2`, `16:9`, `7:4`, `21:9`):** each displays a proportional glyph box; hovering previews a dashed ghost on the stage, and clicking computes grid-snapped dimensions matching your active megapixel target (ComfyUI `1024×1024` per MP formula).
2. **Stage:**  
   - Displays a dot grid, adaptive equal-cost **MP curves (`0.5 .. 16 MP`)**, top readout (`W × H · X.XX MP · ratio`), and an amber dot whenever off the snap grid.
   - Drag the **right edge**, **bottom edge**, or **corner handle** (`Shift` frees ratio, `Alt` drops snap to `1 px`, `Esc` cancels back to grab size), or focus the stage and use **Arrow keys** (`Shift` = `8 px`).
3. **Size & MP (Resolution Selector Mode):**  
   - **`W` / `⇄` / `H` / `MP`:** drag horizontally to scrub, click to type numbers or math (`1024*1.5`), or click `⇄` to swap dimensions.
   - **Quick Megapixel strip (`0.5M | 1M | 2M | 4M | 6M | 8M | 12M | 16M`):** works like ComfyUI's native `ResolutionSelector` (`1 MP = 1024×1024`, `4 MP = 2048×2048`, `6 MP = 2496×2496` at `/32` or `2512×2512` at `/8`–`/16`) — pick your ratio (`1:1`, `16:9`, etc.) and click any MP pill to auto-calculate `width × height` on the active grid step. Hover any pill to preview its exact target size and ghost frame.
   - **`⚙` Settings drawer:** opens **`Latent`** (`16ch`, `4ch`, `128ch`), **`Grid`** (`8px`, `16px`, `32px`, `64px`), and **`Batch`** (`1..64`).
4. **Presets (MiniMax H3 & Model Resolution Lists):**  
   - **`Ratio`:** on-grid ladder across `0.5M .. 16M` for the currently active ratio and snap step.
   - **`H3 Video`:** MiniMax H3 Video supported `/32` resolutions (`1344×768`, `768×1344`, `768×768`, `1024×768`, `768×1024`, `1152×768`, `768×1152`, `1536×672`, `672×1536`, `864×480` Draft, `1920×1088` 1080p, `2560×1440` 2K Upscale).
   - **`H3 Image`:** MiniMax H3 Image (`2048×2048` / `4 MP` tuned) and `p-h3-image` (`2912×2912`) `/32` presets.
   - **`Models ▾`:** curated lists for **Flux / Qwen / Z-Image**, **SDXL Native (`/64`)**, and **Wan 2.1 / 2.2 Video**.

## Outputs

- `width` (`INT`)
- `height` (`INT`)
- `latent` (`LATENT`)
