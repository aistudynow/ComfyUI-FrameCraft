// Pure decision logic for Seed ◈ and Run Timer ◈.
// Zero DOM and zero ComfyUI imports so node:test runs every rule cleanly.

export const SEED_HISTORY_LIMIT = 8;
export const SEED_ROLL_MAX = 0x4000000000000;
export const SEED_LOOK_PROPERTY = "fc_seed_look";
export const SEED_LOOKS = ["full", "compact"];
export const TIMER_HISTORY_LIMIT = 5;

function isNonNegSeed(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isRandomSeedMode(mode) {
  return mode === "random" || mode === "randomize";
}

export function resolveSeedModeValue(logicalMode, availableValues) {
  const list = Array.isArray(availableValues) ? availableValues : null;
  if (logicalMode === "random" || logicalMode === "randomize") {
    if (list?.includes("randomize")) return "randomize";
    if (list?.includes("random")) return "random";
    return logicalMode;
  }
  return list && !list.includes(logicalMode) && list.length ? list[0] : logicalMode;
}

export function parseSeedInput(raw, max = Number.MAX_SAFE_INTEGER) {
  const clean = String(raw ?? "").trim().replace(/[\s,_]+/g, "");
  if (!/^\d+$/.test(clean)) return null;
  const num = Number(clean);
  if (!Number.isFinite(num) || num < 0) return null;
  const cap = Number.isFinite(Number(max)) && Number(max) > 0 ? Math.min(Number(max), Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
  return Math.min(Math.floor(num), cap);
}

export function formatSeedValue(seed) {
  return isNonNegSeed(seed) ? String(Math.floor(seed)) : "\u2014";
}

export function pushSeedHistory(history, seed, limit = SEED_HISTORY_LIMIT) {
  const kept = Array.isArray(history) ? history.filter((item) => isNonNegSeed(item) && item !== seed) : [];
  if (!isNonNegSeed(seed)) return kept.slice(0, limit);
  return [seed, ...kept].slice(0, limit);
}

export function seedFromExecuted(message) {
  const value = message?.seed;
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === "string" && /^\d+$/.test(first)) return Number(first);
  return isNonNegSeed(first) ? first : null;
}

export function seedLook(node) {
  return node?.properties?.[SEED_LOOK_PROPERTY] === "compact" ? "compact" : "full";
}

export function setSeedLook(node, look) {
  if (!node) return "full";
  node.properties ??= {};
  if (look === "compact") node.properties[SEED_LOOK_PROPERTY] = "compact";
  else delete node.properties[SEED_LOOK_PROPERTY];
  return seedLook(node);
}

export function nextSeedModeChip(currentMode, availableValues) {
  const cycle = ["random", "fixed", "increment", "decrement"];
  const normalized = isRandomSeedMode(currentMode) ? "random" : currentMode;
  const idx = cycle.indexOf(normalized);
  const next = cycle[(idx + 1) % cycle.length] ?? "fixed";
  return resolveSeedModeValue(next, availableValues);
}

export function seedControlChip(mode) {
  if (isRandomSeedMode(mode)) {
    return { text: "Random", title: "Rolls a new seed after each run. Click for Fixed.", isRandom: true };
  }
  if (mode === "increment") {
    return { text: "+1", title: "Adds 1 after each run. Click for -1.", isRandom: false };
  }
  if (mode === "decrement") {
    return { text: "\u22121", title: "Subtracts 1 after each run. Click for Random.", isRandom: false };
  }
  return { text: "Fixed", title: "Keeps this seed for every run. Click for +1.", isRandom: false };
}

export function rollNewSeedValue(rng = Math.random) {
  return Math.floor(rng() * SEED_ROLL_MAX);
}

export function stepSeedOnModeSwitch(currentMode, nextMode, currentValue, { linked = false, roll = rollNewSeedValue } = {}) {
  const cur = Number(currentValue) || 0;
  if (linked) return { changed: false, seed: cur };
  if (!isRandomSeedMode(currentMode) && isRandomSeedMode(nextMode)) {
    return { changed: true, seed: roll() };
  }
  if (currentMode === "fixed" && nextMode === "increment") {
    return { changed: true, seed: cur + 1 };
  }
  if (currentMode === "fixed" && nextMode === "decrement") {
    return { changed: true, seed: Math.max(0, cur - 1) };
  }
  return { changed: false, seed: cur };
}

export function advanceSeedAfterQueue(mode, currentValue, { linked = false, bypassed = false, roll = rollNewSeedValue } = {}) {
  const cur = Number(currentValue) || 0;
  if (linked || bypassed || mode === "fixed") return { changed: false, seed: cur };
  if (isRandomSeedMode(mode)) return { changed: true, seed: roll() };
  if (mode === "increment") return { changed: true, seed: cur + 1 };
  if (mode === "decrement") return { changed: true, seed: Math.max(0, cur - 1) };
  return { changed: false, seed: cur };
}

// ---------------------------------------------------------------------------
// Run Timer pure logic & formatting
// ---------------------------------------------------------------------------

function isSeconds(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function createRunTimer(history = []) {
  return {
    running: false,
    startedAt: null,
    elapsed: 0,
    outcome: null,
    history: Array.isArray(history) ? history.filter(isSeconds).slice(0, TIMER_HISTORY_LIMIT) : [],
  };
}

export function startRunTimer(state, now) {
  return { ...state, running: true, startedAt: now, elapsed: 0, outcome: null };
}

export function tickRunTimer(state, now) {
  if (!state.running || state.startedAt === null) return state;
  return { ...state, elapsed: Math.max(0, (now - state.startedAt) / 1000) };
}

export function stopRunTimer(state, now, outcome = "done") {
  if (!state.running) return { ...state, outcome };
  const elapsed = state.startedAt === null ? state.elapsed : Math.max(0, (now - state.startedAt) / 1000);
  const history = outcome === "done"
    ? [elapsed, ...state.history].slice(0, TIMER_HISTORY_LIMIT)
    : state.history;
  return { ...state, running: false, startedAt: null, elapsed, outcome, history };
}

export function formatTimerElapsed(seconds) {
  if (!isSeconds(seconds)) return "\u2014";
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  const tenths = Math.floor((seconds - whole) * 10);
  return `${minutes}:${String(rest).padStart(2, "0")}.${tenths}`;
}

export function splitTimerDigits(seconds) {
  if (!isSeconds(seconds)) return { main: "0", tenths: ".0", unit: "s" };
  const whole = Math.floor(seconds);
  const tenths = `.${Math.floor((seconds - whole) * 10)}`;
  if (whole < 60) return { main: String(whole), tenths, unit: "s" };
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  if (hours) return { main: `${hours}:${String(minutes).padStart(2, "0")}:${rest}`, tenths: "", unit: "" };
  return { main: `${minutes}:${rest}`, tenths, unit: "" };
}

export function cachedGlowLayer(cache, key, width, height, paint, createCanvas) {
  if (cache.canvas && cache.key === key) return cache.canvas;
  const canvas = (cache.canvas ??= createCanvas());
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  paint(canvas.getContext("2d"));
  cache.key = key;
  return canvas;
}

export function timerLayerScale(pixelScale, width, maxSide = 2048) {
  const raw = Number.isFinite(pixelScale) && pixelScale > 0 ? pixelScale : 1;
  const stepped = 2 ** (Math.ceil(Math.log2(raw) * 4) / 4);
  return Math.min(stepped, maxSide / Math.max(1, width));
}
