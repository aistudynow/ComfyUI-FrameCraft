# Model Frames ◈

**ID:** `FRAMECRAFT_VideoFrames`  
**Category:** `◈ FrameCraft/Video`

Interactive duration slider that automatically computes model-valid frame counts and playback FPS for MiniMax H3 / Hailuo (`24 fps`, `17n + 5`, up to `15s`: `5s = 124`, `10s = 243`, `15s = 362`), MiniMax Hailuo 02 (`25 fps`), Wan 2.1/2.2 (`16 fps`, `4n + 1`), LTX-Video (`24 fps`, `8n + 1`), HunyuanVideo (`24 fps`, `4n + 1`), CogVideoX (`8 fps`, `4n + 1`), or a custom `step*n + offset` formula.

## Using the panel

Choose a model and a grid snap mode. Drag the slider for tenths of a second or type a precise duration and press Enter. Escape cancels a text edit. With H3 and Nearest, `5.52s` gives 124 frames and `5.521s` gives 141 frames.

Use **Connect** to wire a free integer length input. Expand **connected** to inspect direct length connections. Each **Local** value is the fallback stored on that target. While connected, the wire supplies its length. Editing the duration leaves the fallbacks alone.

**Set local length to …** changes only that target’s fallback. Use Undo to restore it. The panel previews the local formula. Upstream wires can override its inputs at execution.

## Outputs

- `frames` (`INT`) — snapped valid frame count
- `seconds` (`FLOAT`) — requested duration capped to the model limit, rounded to four decimals
- `actual_seconds` (`FLOAT`) — snapped clip length (`frames / fps`) rounded to four decimals
- `fps` (`FLOAT`) — model playback frame rate
- `fps_int` (`INT`) — integer frame rate
