# Model Frames ◈

**ID:** `FRAMECRAFT_VideoFrames`  
**Category:** `◈ FrameCraft/Video`

Interactive duration slider that automatically computes model-valid frame counts and playback FPS for MiniMax H3 / Hailuo (`24 fps`, `17n + 5`, up to `15s`: `5s = 124`, `10s = 243`, `15s = 362`), MiniMax Hailuo 02 (`25 fps`), Wan 2.1/2.2 (`16 fps`, `4n + 1`), LTX-Video (`24 fps`, `8n + 1`), HunyuanVideo (`24 fps`, `4n + 1`), CogVideoX (`8 fps`, `4n + 1`), or a custom `step*n + offset` formula.

## Outputs

- `frames` (`INT`) — snapped valid frame count
- `seconds` (`FLOAT`) — requested duration from slider
- `actual_seconds` (`FLOAT`) — exact snapped clip length (`frames / fps`)
- `fps` (`FLOAT`) — model playback frame rate
- `fps_int` (`INT`) — integer frame rate
