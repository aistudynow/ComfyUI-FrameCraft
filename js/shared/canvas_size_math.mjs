// Pure geometry, grid snapping, MP cost curves, stage fit, and quick ladder math for Canvas Size ◈.
// Zero DOM or ComfyUI imports so Node tests verify every path cleanly.

export const DIM_MIN = 64;
export const DIM_MAX = 8192;
export const DEFAULT_SNAP_STEP = 32;
export const PIXEL_PER_MP = 1024 * 1024;
export const SNAP_STEPS = Object.freeze([8, 16, 32, 64]);
export const MP_PRESETS = Object.freeze([0.5, 1, 2, 4, 6, 8, 12, 16]);
export const RING_MP_LEVELS = Object.freeze([0.5, 1, 2, 4, 6, 8, 12, 16]);
export const LADDER_EDGES = Object.freeze([512, 768, 1024, 1280, 1536, 1792, 2048, 2560, 3072, 4096]);

export const RESOLUTION_PRESET_GROUPS = Object.freeze({
  h3_video: Object.freeze({
    id: "h3_video",
    label: "H3 Video",
    title: "MiniMax H3 Video supported resolutions (native 768p /32 grid, draft & 2K upscale)",
    strictMultiple: 32,
    items: Object.freeze([
      { width: 1344, height: 768, ratio: "16:9", tag: "Native" },
      { width: 768, height: 1344, ratio: "9:16", tag: "Native" },
      { width: 768, height: 768, ratio: "1:1", tag: "Native" },
      { width: 1024, height: 768, ratio: "4:3", tag: "Native" },
      { width: 768, height: 1024, ratio: "3:4", tag: "Native" },
      { width: 1152, height: 768, ratio: "3:2", tag: "Native" },
      { width: 768, height: 1152, ratio: "2:3", tag: "Native" },
      { width: 1536, height: 672, ratio: "21:9", tag: "Native" },
      { width: 672, height: 1536, ratio: "9:21", tag: "Native" },
      { width: 864, height: 480, ratio: "16:9", tag: "Draft" },
      { width: 480, height: 864, ratio: "9:16", tag: "Draft" },
      { width: 1920, height: 1088, ratio: "16:9", tag: "1080p" },
      { width: 1088, height: 1920, ratio: "9:16", tag: "1080p" },
      { width: 2560, height: 1440, ratio: "16:9", tag: "2K Up" },
      { width: 1440, height: 2560, ratio: "9:16", tag: "2K Up" },
    ]),
  }),
  h3_image: Object.freeze({
    id: "h3_image",
    label: "H3 Image",
    title: "MiniMax H3 Image (4 MP / 2048²) & p-h3-image (2912²) supported /32 resolutions",
    strictMultiple: 32,
    items: Object.freeze([
      { width: 2048, height: 2048, ratio: "1:1", tag: "4MP" },
      { width: 2720, height: 1536, ratio: "16:9", tag: "4MP" },
      { width: 1536, height: 2720, ratio: "9:16", tag: "4MP" },
      { width: 2368, height: 1760, ratio: "4:3", tag: "4MP" },
      { width: 1760, height: 2368, ratio: "3:4", tag: "4MP" },
      { width: 2496, height: 1664, ratio: "3:2", tag: "4MP" },
      { width: 1664, height: 2496, ratio: "2:3", tag: "4MP" },
      { width: 3136, height: 1344, ratio: "21:9", tag: "4MP" },
      { width: 2912, height: 2912, ratio: "1:1", tag: "p-h3" },
      { width: 3872, height: 2176, ratio: "16:9", tag: "p-h3" },
      { width: 2176, height: 3872, ratio: "9:16", tag: "p-h3" },
      { width: 3360, height: 2528, ratio: "4:3", tag: "p-h3" },
      { width: 2528, height: 3360, ratio: "3:4", tag: "p-h3" },
    ]),
  }),
  flux_qwen: Object.freeze({
    id: "flux_qwen",
    label: "Flux / Qwen",
    title: "Flux, Qwen-Image, and Z-Image Turbo recommended resolutions",
    strictMultiple: 16,
    items: Object.freeze([
      { width: 1024, height: 1024, ratio: "1:1", tag: "1MP" },
      { width: 1440, height: 1440, ratio: "1:1", tag: "2MP" },
      { width: 2048, height: 2048, ratio: "1:1", tag: "4MP" },
      { width: 2496, height: 2496, ratio: "1:1", tag: "6MP" },
      { width: 1344, height: 768, ratio: "16:9", tag: "1MP" },
      { width: 768, height: 1344, ratio: "9:16", tag: "1MP" },
      { width: 1920, height: 1088, ratio: "16:9", tag: "2MP" },
      { width: 1088, height: 1920, ratio: "9:16", tag: "2MP" },
      { width: 1280, height: 960, ratio: "4:3", tag: "1.2M" },
      { width: 960, height: 1280, ratio: "3:4", tag: "1.2M" },
      { width: 1536, height: 1024, ratio: "3:2", tag: "1.5M" },
      { width: 1024, height: 1536, ratio: "2:3", tag: "1.5M" },
    ]),
  }),
  sdxl: Object.freeze({
    id: "sdxl",
    label: "SDXL",
    title: "SDXL trained base bucket resolutions (/64)",
    strictMultiple: 64,
    items: Object.freeze([
      { width: 1024, height: 1024, ratio: "1:1", tag: "1MP" },
      { width: 1152, height: 896, ratio: "9:7", tag: "SDXL" },
      { width: 896, height: 1152, ratio: "7:9", tag: "SDXL" },
      { width: 1216, height: 832, ratio: "3:2", tag: "SDXL" },
      { width: 832, height: 1216, ratio: "2:3", tag: "SDXL" },
      { width: 1344, height: 768, ratio: "16:9", tag: "SDXL" },
      { width: 768, height: 1344, ratio: "9:16", tag: "SDXL" },
      { width: 1536, height: 640, ratio: "21:9", tag: "SDXL" },
    ]),
  }),
  wan_video: Object.freeze({
    id: "wan_video",
    label: "Wan Video",
    title: "Wan 2.1 / 2.2 supported video buckets (/16)",
    strictMultiple: 16,
    items: Object.freeze([
      { width: 832, height: 480, ratio: "16:9", tag: "480p" },
      { width: 480, height: 832, ratio: "9:16", tag: "480p" },
      { width: 640, height: 640, ratio: "1:1", tag: "480p" },
      { width: 1280, height: 720, ratio: "16:9", tag: "720p" },
      { width: 720, height: 1280, ratio: "9:16", tag: "720p" },
      { width: 960, height: 960, ratio: "1:1", tag: "720p" },
      { width: 1280, height: 704, ratio: "16:9", tag: "Wan2.2" },
      { width: 704, height: 1280, ratio: "9:16", tag: "Wan2.2" },
    ]),
  }),
});

export const ASPECT_RATIOS = Object.freeze([
  { label: "1:1", x: 1, y: 1 },
  { label: "4:3", x: 4, y: 3 },
  { label: "3:2", x: 3, y: 2 },
  { label: "16:9", x: 16, y: 9 },
  { label: "7:4", x: 7, y: 4 },
  { label: "21:9", x: 7, y: 3, display: "21:9" },
]);

export function clampDim(value, fallback = 1024) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(DIM_MIN, Math.min(DIM_MAX, n));
}

export function cleanSnapStep(step) {
  const s = Math.round(Number(step));
  if (!Number.isFinite(s) || s < 1) return DEFAULT_SNAP_STEP;
  return Math.max(1, Math.min(128, s));
}

export function snapDim(value, step = DEFAULT_SNAP_STEP) {
  const s = cleanSnapStep(step);
  const floor = Math.max(DIM_MIN, Math.ceil(DIM_MIN / s) * s);
  const raw = Math.round(Number(value) / s) * s;
  if (!Number.isFinite(raw)) return floor;
  const maxGrid = Math.floor(DIM_MAX / s) * s;
  return Math.max(floor, Math.min(maxGrid, raw));
}

export function offGrid(width, height, step = DEFAULT_SNAP_STEP) {
  const s = cleanSnapStep(step);
  return clampDim(width) % s !== 0 || clampDim(height) % s !== 0;
}

export function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) [x, y] = [y, x % y];
  return x || 1;
}

function lcm(a, b) {
  return (a * b) / gcd(a, b);
}

export function ratioStride(ratio, step = DEFAULT_SNAP_STEP) {
  const s = cleanSnapStep(step);
  if (s <= 1) return 1;
  return lcm(s / gcd(s, ratio.x), s / gcd(s, ratio.y));
}

export function strideWarning(ratio, step = DEFAULT_SNAP_STEP, threshold = 256) {
  return ratioStride(ratio, step) * Math.max(ratio.x, ratio.y) > threshold;
}

export function reduceRatio(w, h) {
  const cw = clampDim(w);
  const ch = clampDim(h);
  const d = gcd(cw, ch);
  return { x: Math.round(cw / d), y: Math.round(ch / d) };
}

export function orientRatio(ratio, portrait) {
  const long = Math.max(ratio.x, ratio.y);
  const short = Math.min(ratio.x, ratio.y);
  const x = portrait ? short : long;
  const y = portrait ? long : short;
  const rawName = ratio.display || ratio.label || `${long}:${short}`;
  const parts = String(rawName).split(":").map(Number);
  if (parts.length === 2 && parts.every((n) => n > 0)) {
    const a = Math.max(...parts);
    const b = Math.min(...parts);
    return { x, y, label: a === b ? `${a}:${b}` : portrait ? `${b}:${a}` : `${a}:${b}` };
  }
  return { x, y, label: `${x}:${y}` };
}

export function ratioLabel(w, h) {
  const cw = clampDim(w);
  const ch = clampDim(h);
  const { x, y } = reduceRatio(cw, ch);
  const hit = ASPECT_RATIOS.find((r) => (r.x === x && r.y === y) || (r.x === y && r.y === x));
  if (hit) return orientRatio(hit, ch > cw).label;
  if (x <= 32 && y <= 32) return `${x}:${y}`;
  const val = cw / ch;
  return val >= 1 ? `~${val.toFixed(2)}:1` : `~1:${(1 / val).toFixed(2)}`;
}

function roundHalfToEven(n) {
  const f = Math.floor(n);
  if (Math.abs(n - f - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(n);
}

export function megapixels(w, h) {
  return (clampDim(w) * clampDim(h)) / PIXEL_PER_MP;
}

export function orientationOf(w, h) {
  const cw = clampDim(w);
  const ch = clampDim(h);
  if (cw > ch) return "landscape";
  if (ch > cw) return "portrait";
  return "square";
}

export function fitRectInBox(aspectW, aspectH, boxW, boxH) {
  const scale = Math.min(boxW / Math.max(1, aspectW), boxH / Math.max(1, aspectH));
  return { w: Math.max(2, aspectW * scale), h: Math.max(2, aspectH * scale) };
}

export function fitStage(width, height, boxW, boxH, cornerRoom = 124) {
  const cw = clampDim(width);
  const ch = clampDim(height);
  const pad = 12;
  const fit = (top) => Math.min(Math.max(1, boxW - 2 * pad) / cw, Math.max(1, boxH - top - pad) / ch);
  const full = fit(pad);
  const header = 28;
  if ((boxW - cw * full) / 2 >= cornerRoom || (boxH - ch * full) / 2 >= header) {
    return { scale: full, shift: 0 };
  }
  return { scale: fit(header), shift: (header - pad) / 2 };
}

export function ratioSizeForAxis(ratio, axis, target, step = DEFAULT_SNAP_STEP) {
  const s = cleanSnapStep(step);
  const r = axis === "height" ? ratio.y : ratio.x;
  const kStep = ratioStride(ratio, s);
  const minK = Math.ceil(Math.max(DIM_MIN / ratio.x, DIM_MIN / ratio.y) / kStep) * kStep;
  const maxK = Math.floor(Math.min(DIM_MAX / ratio.x, DIM_MAX / ratio.y) / kStep) * kStep;
  if (minK > maxK || kStep * Math.max(ratio.x, ratio.y) > 512) {
    const factor = Math.min(DIM_MAX / Math.max(ratio.x, ratio.y), Math.max(DIM_MIN / Math.min(ratio.x, ratio.y), target / r));
    return { width: snapDim(ratio.x * factor, s), height: snapDim(ratio.y * factor, s) };
  }
  const k = Math.max(minK, Math.min(maxK, Math.round(target / r / kStep) * kStep));
  return { width: ratio.x * k, height: ratio.y * k };
}

const HANDLE_AXES = {
  e: { x: 1, y: 0 },
  w: { x: 1, y: 0 },
  n: { x: 0, y: 1 },
  s: { x: 0, y: 1 },
  ne: { x: 1, y: 1 },
  nw: { x: 1, y: 1 },
  se: { x: 1, y: 1 },
  sw: { x: 1, y: 1 },
};

export function dragResize({
  handle,
  startWidth,
  startHeight,
  dx,
  dy,
  scale,
  snap = DEFAULT_SNAP_STEP,
  snapOn = true,
  lockRatio = false,
}) {
  const axes = HANDLE_AXES[handle] ?? { x: 1, y: 1 };
  const sx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const sy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  const ox = dx * sx;
  const oy = dy * sy;
  const safeScale = Math.max(0.01, Number(scale) || 0.1);
  // Centered box: moving an outer handle by d shifts total width/height by 2d
  const growX = axes.x ? (ox * 2) / safeScale : 0;
  const growY = axes.y ? (oy * 2) / safeScale : 0;
  const step = snapOn ? cleanSnapStep(snap) : 1;

  if (lockRatio) {
    const ratio = reduceRatio(startWidth, startHeight);
    if (snapOn && strideWarning(ratio, step)) {
      const factor = Math.max(0.05, 1 + (growX / startWidth + growY / startHeight) / 2);
      return {
        width: snapDim(startWidth * factor, step),
        height: snapDim(startHeight * factor, step),
      };
    }
    const useWidth = axes.x && (!axes.y || Math.abs(growX) >= Math.abs(growY));
    return useWidth
      ? ratioSizeForAxis(ratio, "width", startWidth + growX, step)
      : ratioSizeForAxis(ratio, "height", startHeight + growY, step);
  }

  return {
    width: axes.x ? snapDim(startWidth + growX, step) : snapDim(startWidth, 1),
    height: axes.y ? snapDim(startHeight + growY, step) : snapDim(startHeight, 1),
  };
}

/**
 * Compute dimensions from an aspect ratio, target megapixels (1024^2 per MP), and grid step,
 * matching ComfyUI core ResolutionSelector.
 */
export function sizeFromRatioAndMp(ratio, targetMp, step = DEFAULT_SNAP_STEP) {
  const rx = Math.max(0.01, Number(ratio?.x) || 1);
  const ry = Math.max(0.01, Number(ratio?.y) || 1);
  const s = cleanSnapStep(step);
  const mp = Math.max(0.05, Math.min(64.0, Number(targetMp) || 1.0));
  const totalPx = mp * PIXEL_PER_MP;
  const scale = Math.sqrt(totalPx / (rx * ry));
  const floorGrid = Math.max(s, Math.ceil(DIM_MIN / s) * s);
  const maxGrid = Math.floor(DIM_MAX / s) * s;
  return {
    width: Math.max(floorGrid, Math.min(maxGrid, roundHalfToEven((rx * scale) / s) * s)),
    height: Math.max(floorGrid, Math.min(maxGrid, roundHalfToEven((ry * scale) / s) * s)),
  };
}

export function resolveActiveRatio(width, height, preferredRatio = null, portrait = height > width) {
  const cw = clampDim(width);
  const ch = clampDim(height);
  if (preferredRatio) {
    const oriented = orientRatio(preferredRatio, portrait);
    const m = chipMatch(cw, ch, oriented);
    if (m && !m.flipped) return oriented;
  }
  const hit = ASPECT_RATIOS.find((r) => {
    const m = chipMatch(cw, ch, orientRatio(r, portrait));
    return m && !m.flipped && m.state === "exact";
  });
  if (hit) return orientRatio(hit, portrait);
  return reduceRatio(cw, ch);
}

export function applyRatioAtBudget(
  width,
  height,
  ratio,
  step = DEFAULT_SNAP_STEP,
  portrait = height > width,
  targetMp = null,
) {
  const shaped = orientRatio(ratio, portrait);
  const s = cleanSnapStep(step);
  const area = targetMp && Number(targetMp) > 0
    ? Math.max(DIM_MIN * DIM_MIN, Number(targetMp) * PIXEL_PER_MP)
    : Math.max(DIM_MIN * DIM_MIN, clampDim(width) * clampDim(height));
  return sizeFromRatioAndMp(shaped, area / PIXEL_PER_MP, s);
}

export function sizeForMegapixels(width, height, targetMp, step = DEFAULT_SNAP_STEP, explicitRatio = null) {
  const cw = clampDim(width);
  const ch = clampDim(height);
  const ratio = explicitRatio ? { x: explicitRatio.x, y: explicitRatio.y } : reduceRatio(cw, ch);
  return sizeFromRatioAndMp(ratio, targetMp, step);
}

export function chipMatch(width, height, ratio, tolerance = 0.025) {
  const cw = clampDim(width);
  const ch = clampDim(height);
  const cur = reduceRatio(cw, ch);
  const flippedExact = cur.x === ratio.y && cur.y === ratio.x;
  if ((cur.x === ratio.x && cur.y === ratio.y) || (flippedExact && ratio.x !== ratio.y)) {
    return { state: "exact", flipped: flippedExact && ratio.x !== ratio.y };
  }
  const value = cw / ch;
  const chipValue = ratio.x / ratio.y;
  if (Math.abs(Math.log(value / chipValue)) <= tolerance) return { state: "near", flipped: false };
  if (ratio.x !== ratio.y && Math.abs(Math.log(value / (ratio.y / ratio.x))) <= tolerance) {
    return { state: "near", flipped: true };
  }
  return null;
}

export function quickSizes(width, height, step = DEFAULT_SNAP_STEP, count = 8) {
  const s = cleanSnapStep(step);
  const ratio = reduceRatio(width, height);
  const kStep = ratioStride(ratio, s);
  const area = ratio.x * ratio.y;
  const seen = new Set();
  const list = [];
  for (const edge of LADDER_EDGES) {
    const idealK = Math.sqrt((edge * edge) / area);
    const k = Math.max(kStep, Math.round(idealK / kStep) * kStep);
    const w = ratio.x * k;
    const h = ratio.y * k;
    if (w < DIM_MIN || h < DIM_MIN || w > DIM_MAX || h > DIM_MAX) continue;
    const key = `${w}x${h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ width: w, height: h });
  }
  return list.sort((a, b) => a.width * a.height - b.width * b.height).slice(0, count);
}

export function ratioPresetSizes(ratio, step = DEFAULT_SNAP_STEP, mpList = [0.5, 1, 1.5, 2, 4, 6, 8, 16]) {
  const seen = new Set();
  const list = [];
  for (const mp of mpList) {
    const sz = sizeFromRatioAndMp(ratio, mp, step);
    const key = `${sz.width}x${sz.height}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ width: sz.width, height: sz.height, tag: `${mp}M` });
  }
  return list;
}

export function ringLevelsForStage(boxW, boxH, scale) {
  const safeScale = Math.max(0.005, Number(scale) || 0.1);
  const maxVisibleW = (boxW * 0.9) / safeScale;
  const maxVisibleH = (boxH * 0.9) / safeScale;
  const minVisible = 18 / safeScale;
  const candidates = RING_MP_LEVELS.filter((mp) => {
    const side = Math.sqrt(mp * PIXEL_PER_MP);
    return side >= minVisible * 0.55 && side <= Math.max(maxVisibleW, maxVisibleH) * 1.1;
  });
  return (candidates.length ? candidates : [0.5, 1, 2]).slice(-4);
}
