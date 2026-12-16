# Run Timer ◈

**ID:** `FRAMECRAFT_RunTimer`  
**Category:** `◈ FrameCraft/Workflow`  
**Search Aliases:** `run timer`, `stopwatch`, `benchmark`, `elapsed time`, `framecraft`

A live stopwatch and 5-run benchmark history strip on the ComfyUI canvas that times queued workflow runs without requiring any wires.

---

## How to Use Run Timer ◈

1. **Add the node anywhere on the canvas**  
   Double-click the canvas (or open the node menu under **`◈ FrameCraft/Workflow`**) and search for **`Run Timer ◈`** (or `stopwatch` / `benchmark`).
2. **Do not connect any wires**  
   `Run Timer ◈` has **no inputs and no outputs**. It listens directly to ComfyUI frontend execution events (`execution_start`, `execution_success`, `execution_error`, `execution_interrupted`).
3. **Queue a prompt**  
   - **Before running:** shows `0.00s` and status **`Ready`**.
   - **While running (`execution_start`):** switches to warm highlight digits, sets status to **`Running...`**, and ticks every `80 ms` (`0.00s` under 1 minute, switching to `Xm Y.Ys` at `>= 60 s`).
   - **On completion (`execution_success`):** freezes the final elapsed seconds, changes status to **`Finished`**, and pushes the duration (rounded to 2 decimal places) to the front of the **5-slot history strip** below the readout.
   - **On error or cancel (`execution_error` / `execution_interrupted`):** stops the timer, marks status **`Error`** or **`Stopped`**, and logs the partial elapsed time into the history strip if execution had already started.
4. **Compare & share benchmarks**  
   The last **5** runs are saved inside the node's workflow properties (`properties.fc_history`). When you save/export a workflow JSON and reopen it later (or share it), the recorded run times remain visible in the history strip for easy A/B speed comparisons after changing resolution, sampler steps, or LoRAs.

---

## Behavior & Timing Notes

- **What is timed:** browser-side `performance.now()` elapsed time from when ComfyUI begins executing the prompt (`execution_start`) until execution finishes, errors, or is interrupted.
- **Includes model loads, excludes queue wait:** time spent waiting behind an earlier queued prompt is *not* counted; loading checkpoints/LoRAs and VAE decoding *during* execution *are* counted.
- **Multiple timers on one graph:** every `Run Timer ◈` node on the canvas listens to the same prompt execution events and shows the same run timing.
- **Pair with `Step Preview ◈`:** place `Run Timer ◈` alongside **`Step Preview ◈`** if you want both live intermediate sampler previews with a one-click **`STOP RUN`** button and total elapsed timing.

*No wire outputs.*
