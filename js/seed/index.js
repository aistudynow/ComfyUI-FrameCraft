// Seed ◈ — responsive Full/Compact seed controller with history & bug fixes.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { ensureNodeMinHeight, holdNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideInputsInDef, hideWidget } from "../shared/widget_visibility.mjs";
import {
  advanceSeedAfterQueue,
  formatSeedValue,
  isRandomSeedMode,
  nextSeedModeChip,
  parseSeedInput,
  pushSeedHistory,
  resolveSeedModeValue,
  rollNewSeedValue,
  seedControlChip,
  seedFromExecuted,
  seedLook,
  setSeedLook,
  stepSeedOnModeSwitch,
} from "../shared/seed_timer_math.mjs";

const NODE_CLASS = "FRAMECRAFT_Seed";
const CSS_ID = "fc-seed-css";
const WIDGET_NAME = "fc_seed_panel";
const PROPERTY_HIST = "fc_seed_history";
const LOOK_STORAGE_KEY = "fc.seed.look";
const CARD_HEIGHT = 158;
const COMPACT_CARD_HEIGHT = 50;
const PANEL_INSETS = 20;
const NODE_WIDTH = 300;
const COMPACT_NODE_WIDTH = 280;
const SVG_NS = "http://www.w3.org/2000/svg";

let openPopup = null;

function readSavedDefaultLook() {
  try {
    return window.localStorage?.getItem(LOOK_STORAGE_KEY) === "compact" ? "compact" : "full";
  } catch {
    return "full";
  }
}

function writeSavedDefaultLook(look) {
  try {
    window.localStorage?.setItem(LOOK_STORAGE_KEY, look === "compact" ? "compact" : "full");
  } catch {
    // Storage blocked: per-node setting still works for the session.
  }
}

function panelHeight(node) {
  return (seedLook(node) === "compact" ? COMPACT_CARD_HEIGHT : CARD_HEIGHT) + PANEL_INSETS;
}

function nodeWidthFloor(node) {
  return seedLook(node) === "compact" ? COMPACT_NODE_WIDTH : NODE_WIDTH;
}

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-seed{box-sizing:border-box;width:100%;height:100%;padding:0 6px 6px;overflow:hidden;font:12px/1.3 ${FONT_UI};color:#d4dcf4}
.fc-seed *{box-sizing:border-box}
.fc-seed-card{display:flex;flex-direction:column;justify-content:space-between;gap:7px;width:100%;height:100%;padding:8px;overflow:hidden;border:1px solid rgba(108,123,255,.22);border-radius:8px;background:rgba(0,0,0,.28)}
.fc-seed-top{display:flex;align-items:center;gap:6px;min-width:0;width:100%}
.fc-seed-field{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;height:38px;padding:0 6px 0 11px;border:1px solid rgba(108,123,255,.22);border-radius:${RADIUS_CONTROL}px;background:rgba(10,12,22,.82)}
.fc-seed-field:focus-within{border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-seed-field.linked{opacity:.58}
.fc-seed-tag{flex:none;color:#6e7ca8;font:700 9.5px/1 ${FONT_UI};letter-spacing:.12em;text-transform:uppercase}
.fc-seed-field input{flex:1 1 auto;min-width:0;width:100%;height:100%;border:none;outline:none;background:transparent;color:${T.brandGlow};font:700 17px/1 ${FONT_MONO};font-variant-numeric:tabular-nums;letter-spacing:.01em}
.fc-seed-field input:disabled{color:#8a94b8}
.fc-seed-icon{flex:none;width:26px;height:26px;display:grid;place-items:center;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:transparent;color:#939ec7;font:13px/1 ${FONT_UI};cursor:pointer}
.fc-seed-icon:hover{border-color:${T.borderSoft};background:${T.fillHover};color:#fff}
.fc-seed-seg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px;height:30px;padding:3px;border:1px solid rgba(255,255,255,.07);border-radius:${RADIUS_CONTROL}px;background:rgba(10,12,22,.65)}
.fc-seed-seg button{min-width:0;border:none;border-radius:${RADIUS_XS}px;background:transparent;color:#939ec7;font:600 11.5px/1 ${FONT_UI};cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-seed-seg button:hover{color:#fff}
.fc-seed-seg button.on{background:${T.brand};color:${T.onBrand};box-shadow:0 0 10px rgba(108,123,255,.35)}
.fc-seed-row{display:grid;grid-template-columns:1fr 1fr 30px;gap:6px;height:32px}
.fc-seed-btn{min-width:0;height:100%;border:1px solid rgba(108,123,255,.18);border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:#dfe5fb;font:600 11.5px/1 ${FONT_UI};cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-seed-btn:hover{border-color:${T.brand};background:${T.fillHover};color:#fff}
.fc-seed-btn:disabled{opacity:.38;cursor:default;pointer-events:none}
.fc-seed-hint{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#7e8ab8;font:500 10.5px/1.25 ${FONT_UI};text-align:center}
.fc-seed-hint b{color:#b7c6ff;font:600 10.5px ${FONT_MONO};text-shadow:0 0 8px rgba(108,123,255,.45)}

.fc-seed-chip,.fc-seed-dice{display:none;flex:none;height:32px;border:1px solid rgba(108,123,255,.22);border-radius:${RADIUS_CONTROL}px;background:rgba(10,12,22,.78);color:#dfe5fb;font:600 11px/1 ${FONT_UI};cursor:pointer}
.fc-seed-chip{min-width:56px;padding:0 8px}
.fc-seed-chip.random{border-color:rgba(108,123,255,.6);color:${T.brandInk};text-shadow:0 0 8px rgba(108,123,255,.45)}
.fc-seed-dice{width:32px;font-size:14px}
.fc-seed-chip:hover,.fc-seed-dice:hover{border-color:${T.brand};color:#fff}

.fc-seed-card.compact{gap:0;justify-content:center}
.fc-seed-card.compact .fc-seed-seg,.fc-seed-card.compact .fc-seed-row,.fc-seed-card.compact .fc-seed-hint{display:none}
.fc-seed-card.compact .fc-seed-chip,.fc-seed-card.compact .fc-seed-dice{display:block}
.fc-seed-card.compact .fc-seed-field{height:32px;padding:0 3px 0 9px}
.fc-seed-card.compact .fc-seed-field input{font-size:13.5px;letter-spacing:0}
.fc-seed-card.compact .fc-seed-tag,.fc-seed-card.compact .fc-seed-icon:not(.fc-seed-gear){display:none}

.fc-seed-menu{position:fixed;z-index:10050;min-width:228px;padding:4px;border:1px solid rgba(108,123,255,.32);border-radius:8px;background:#151828;box-shadow:0 12px 34px rgba(0,0,0,.62);font:12px/1.3 ${FONT_MONO};color:#dbe2fa}
.fc-seed-menu-head{padding:5px 8px 6px;border-bottom:1px solid rgba(255,255,255,.08);color:#8793bf;font:700 10px/1 ${FONT_UI};letter-spacing:.08em;text-transform:uppercase}
.fc-seed-menu-item{display:block;width:100%;padding:6px 8px;border:none;border-radius:5px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.fc-seed-menu-item:hover{background:rgba(108,123,255,.22);color:#fff}
.fc-seed-menu-item.current{color:${T.brandInk};font-weight:700}
.fc-seed-look-desc{display:block;margin-top:2px;font:400 10.5px/1.3 ${FONT_UI};color:#8a95bf}
`;
  document.head.append(s);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeGearSvg(size = 13) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "-8 -8 16 16");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  const g = document.createElementNS(SVG_NS, "g");
  for (let i = 0; i < 8; i += 1) {
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", "-1.4");
    r.setAttribute("y", "-8");
    r.setAttribute("width", "2.8");
    r.setAttribute("height", "4.4");
    r.setAttribute("rx", "1");
    r.setAttribute("transform", `rotate(${i * 45})`);
    g.append(r);
  }
  const outer = document.createElementNS(SVG_NS, "circle");
  outer.setAttribute("r", "4.6");
  const hole = document.createElementNS(SVG_NS, "circle");
  hole.setAttribute("r", "2.1");
  hole.setAttribute("fill", "#121524");
  svg.append(g, outer, hole);
  return svg;
}

function btn(className, text, title) {
  const b = el("button", className, text);
  b.type = "button";
  if (title) b.title = title;
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  b.addEventListener("dblclick", (e) => e.stopPropagation());
  return b;
}

function closePopup() {
  if (!openPopup) return;
  openPopup.abort.abort();
  openPopup.element.remove();
  openPopup = null;
}

function seedHistory(node) {
  const stored = node?.properties?.[PROPERTY_HIST];
  return Array.isArray(stored) ? stored : [];
}

function seedWidget(node) {
  return node?.widgets?.find((w) => w.name === "seed");
}

function modeWidget(node) {
  return (
    node?.widgets?.find((w) => w.name === "mode")
    ?? node?.widgets?.find((w) => w.name === "control_after_generate")
  );
}

function modeValues(node) {
  const w = modeWidget(node);
  return Array.isArray(w?.options?.values) ? w.options.values : ["random", "fixed", "increment", "decrement"];
}

function seedLinked(node) {
  const i = node?.inputs?.findIndex(inp => inp?.name === "seed");
  return i >= 0 && (node.inputs[i].link != null || Boolean(node.graph && node.getInputLink?.(i)));
}

function setModeValue(node, logicalMode) {
  const w = modeWidget(node);
  if (!w) return;
  const resolved = resolveSeedModeValue(logicalMode, modeValues(node));
  w.value = resolved;
  w.callback?.(resolved);
}

function setSeedValue(node, value, { pin = true } = {}) {
  const w = seedWidget(node);
  if (!w) return;
  w.value = value;
  w.callback?.(value);
  if (pin) setModeValue(node, "fixed");
  node.setDirtyCanvas?.(true, true);
  notifyChange();
}

function fitSeedDigits(state) {
  const { input } = state;
  const compact = seedLook(state.node) === "compact";
  const maxPx = compact ? 13.5 : 17;
  const minPx = compact ? 8 : 10.5;
  const digits = Math.max(1, String(input.value || "").length);
  const room = input.clientWidth || 0;
  if (!room) {
    input.style.fontSize = "";
    return;
  }
  const fitted = Math.min(maxPx, room / (0.64 * digits));
  input.style.fontSize = fitted < maxPx ? `${Math.max(minPx, fitted).toFixed(1)}px` : "";
}

function render(state) {
  const { node } = state;
  const seeds = seedHistory(node);
  const last = seeds[0];
  const control = modeWidget(node)?.value ?? "random";
  const linked = seedLinked(node);
  const rawSeed = seedWidget(node)?.value;
  if (document.activeElement !== state.input) {
    state.input.value = formatSeedValue(Number(rawSeed));
  }
  fitSeedDigits(state);
  state.input.disabled = linked;
  state.field.classList.toggle("linked", linked);
  state.field.title = linked ? "Seed comes from its input link" : "Click to type a seed";

  const isRand = isRandomSeedMode(control);
  const isFixed = control === "fixed";
  const stepping = control === "increment" || control === "decrement";

  state.tag.textContent = isRand ? "next" : isFixed ? "seed" : control === "decrement" ? "-1" : "+1";
  state.segRandom.classList.toggle("on", isRand);
  state.segFixed.classList.toggle("on", isFixed);
  state.segStep.classList.toggle("on", stepping);
  state.segStep.textContent = control === "decrement" ? "Step \u22121" : "Step +1";
  state.segStep.title = stepping
    ? "Click again to toggle +1 / -1"
    : "Step the seed after each queue";

  const chip = seedControlChip(control);
  state.chip.textContent = chip.text;
  state.chip.title = chip.title;
  state.chip.classList.toggle("random", chip.isRandom);

  const compact = seedLook(node) === "compact";
  state.card.classList.toggle("compact", compact);
  state.useLast.disabled = !seeds.length || linked;
  state.newSeed.disabled = linked;
  state.dice.disabled = linked;
  state.more.disabled = seeds.length < 2 || linked;

  state.hint.textContent = "";
  if (linked) {
    state.hint.textContent = "seed driven by linked input";
  } else if (seeds.length) {
    state.hint.append("last run ");
    state.hint.append(el("b", "", formatSeedValue(last)));
    if (isRand) state.hint.append(" \u00B7 rolls a new seed each queue");
    if (compact) state.field.title = `${state.field.title}. Last run: ${formatSeedValue(last)}`;
  } else {
    state.hint.textContent = isRand
      ? "rolls a new seed each queue"
      : isFixed ? "same seed every queue" : "steps the seed after each queue";
  }
}

function positionPopup(menu, anchorRect) {
  const rect = menu.getBoundingClientRect();
  const left = Math.min(anchorRect.right - rect.width, window.innerWidth - rect.width - 8);
  let top = anchorRect.bottom + 4;
  if (top + rect.height > window.innerHeight - 8) top = Math.max(8, anchorRect.top - rect.height - 4);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${top}px`;
}

function mountPopup(menu, anchorEl) {
  closePopup();
  document.body.append(menu);
  positionPopup(menu, anchorEl.getBoundingClientRect());
  const abort = new AbortController();
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target)) closePopup();
  }, { capture: true, signal: abort.signal });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closePopup();
    }
  }, { capture: true, signal: abort.signal });
  openPopup = { element: menu, abort };
}

function showHistoryMenu(state) {
  const seeds = seedHistory(state.node);
  if (!seeds.length) return;
  const menu = el("div", "fc-seed-menu");
  menu.append(el("div", "fc-seed-menu-head", "seeds this node ran with"));
  const current = Number(seedWidget(state.node)?.value);
  for (const seed of seeds) {
    const item = el("button", "fc-seed-menu-item", formatSeedValue(seed));
    item.type = "button";
    if (seed === current) item.classList.add("current");
    item.title = "Put this seed back and pin as Fixed";
    item.addEventListener("click", () => {
      setSeedValue(state.node, seed, { pin: true });
      render(state);
      closePopup();
    });
    menu.append(item);
  }
  mountPopup(menu, state.more);
}

function applyLook(state, look) {
  const { node } = state;
  const before = seedLook(node);
  const after = setSeedLook(node, look);
  writeSavedDefaultLook(after);
  if (before === after) return;
  render(state);
  if (state.widget) {
    state.widget.options.minNodeSize = [nodeWidthFloor(node), 60];
    holdNodeMinWidth(state.widget, nodeWidthFloor(node));
  }
  const targetW = after === "compact" ? COMPACT_NODE_WIDTH : Math.max(node.size?.[0] ?? 0, NODE_WIDTH);
  node.setSize?.([targetW, node.computeSize?.()[1] ?? node.size?.[1]]);
  node.setDirtyCanvas?.(true, true);
  notifyChange();
}

function showLookMenu(state) {
  const menu = el("div", "fc-seed-menu");
  menu.append(el("div", "fc-seed-menu-head", "Seed look"));
  const current = seedLook(state.node);
  const items = [
    ["full", "Full card", "Mode buttons, New seed, Use last run, and run history."],
    ["compact", "Compact row", "Single compact row with seed, mode chip, and dice."],
  ];
  for (const [val, label, desc] of items) {
    const item = el("button", `fc-seed-menu-item${current === val ? " current" : ""}`, label);
    item.type = "button";
    item.append(el("span", "fc-seed-look-desc", desc));
    item.addEventListener("click", () => {
      applyLook(state, val);
      closePopup();
    });
    menu.append(item);
  }
  mountPopup(menu, state.gear);
}

function buildPanel(node) {
  if (node.__fcSeed) return node.__fcSeed;
  ensureCss();
  const seedW = seedWidget(node);
  const modeW = modeWidget(node);
  if (!seedW) return null;
  hideWidget(seedW);
  if (modeW) hideWidget(modeW);
  // ComfyUI injects an extra control for INT widgets named "seed". Retain
  // its saved key and value, but let the explicit FrameCraft mode advance once.
  const automatic = node.widgets?.find(w => w.name === "control_after_generate");
  if (modeW?.name === "mode" && automatic) {
    hideWidget(automatic);
    automatic.beforeQueued = undefined;
    automatic.afterQueued = undefined;
  }

  const root = el("div", "fc-seed");
  const card = el("div", "fc-seed-card");

  const field = el("div", "fc-seed-field");
  const tag = el("span", "fc-seed-tag", "seed");
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "numeric";
  input.spellcheck = false;
  const copy = btn("fc-seed-icon", "\u29C9", "Copy the current seed");
  const gear = btn("fc-seed-icon fc-seed-gear", "", "Seed settings: Full or Compact look");
  gear.append(makeGearSvg(12));
  field.append(tag, input, copy, gear);
  for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
    field.addEventListener(ev, (e) => e.stopPropagation());
  }

  const seg = el("div", "fc-seed-seg");
  const segRandom = btn("", "Random", "Roll a new seed after each queue");
  const segFixed = btn("", "Fixed", "Keep this seed for every queue");
  const segStep = btn("", "Step +1", "Step the seed after each queue");
  seg.append(segRandom, segFixed, segStep);

  const row = el("div", "fc-seed-row");
  const newSeed = btn("fc-seed-btn", "New seed", "Roll a fresh seed and pin it (Fixed)");
  const useLast = btn("fc-seed-btn", "Use last run", "Put the last executed seed back and pin it (Fixed)");
  const more = btn("fc-seed-btn", "\u25BE", "Recent seeds executed by this node");
  row.append(newSeed, useLast, more);

  const hint = el("div", "fc-seed-hint");
  const chip = btn("fc-seed-chip", "Fixed");
  const dice = btn("fc-seed-dice", "\uD83C\uDFB2", "Roll a fresh seed and pin it (Fixed)");
  const top = el("div", "fc-seed-top");
  top.append(field, chip, dice);
  card.append(top, seg, row, hint);
  root.append(card);

  const abort = new AbortController();
  const state = (node.__fcSeed = {
    node, abort, root, card, field, tag, input, copy, gear,
    chip, dice, segRandom, segFixed, segStep, newSeed, useLast, more, hint,
  });

  const commitTyped = () => {
    if (seedLinked(node)) {
      render(state);
      return;
    }
    const maxCap = seedW.options?.max ?? Number.MAX_SAFE_INTEGER;
    const parsed = parseSeedInput(input.value, maxCap);
    if (parsed !== null && parsed !== Number(seedW.value)) {
      setSeedValue(node, parsed, { pin: false });
    }
    render(state);
  };

  input.addEventListener("keydown", (e) => {
    keepKeyInField(e);
    if (e.key === "Enter") {
      e.preventDefault();
      input.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      input.value = formatSeedValue(Number(seedW.value));
      input.blur();
    }
  });
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", commitTyped);

  let copyTimer = null;
  copy.addEventListener("click", async () => {
    let ok = false;
    try {
      await navigator.clipboard?.writeText?.(formatSeedValue(Number(seedW.value)));
      ok = true;
    } catch {
      ok = false;
    }
    copy.textContent = ok ? "\u2713" : "\u2715";
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copy.textContent = "\u29C9"; }, ok ? 750 : 1400);
  });

  segRandom.addEventListener("click", () => {
    const curMode = modeWidget(node)?.value ?? "fixed";
    const nextMode = resolveSeedModeValue("random", modeValues(node));
    setModeValue(node, "random");
    const step = stepSeedOnModeSwitch(curMode, nextMode, seedW.value, { linked: seedLinked(node) });
    if (step.changed) setSeedValue(node, step.seed, { pin: false });
    else notifyChange();
    render(state);
  });
  segFixed.addEventListener("click", () => {
    setModeValue(node, "fixed");
    notifyChange();
    render(state);
  });
  segStep.addEventListener("click", () => {
    const curMode = modeWidget(node)?.value ?? "fixed";
    const nextMode = curMode === "increment" ? "decrement" : "increment";
    setModeValue(node, nextMode);
    const step = stepSeedOnModeSwitch(curMode, nextMode, seedW.value, { linked: seedLinked(node) });
    if (step.changed) setSeedValue(node, step.seed, { pin: false });
    else notifyChange();
    render(state);
  });

  newSeed.addEventListener("click", () => {
    if (seedLinked(node)) return;
    setSeedValue(node, rollNewSeedValue(), { pin: true });
    render(state);
  });
  dice.addEventListener("click", () => {
    if (seedLinked(node)) return;
    setSeedValue(node, rollNewSeedValue(), { pin: true });
    render(state);
  });
  chip.addEventListener("click", () => {
    const curMode = modeWidget(node)?.value ?? "fixed";
    const nextMode = nextSeedModeChip(curMode, modeValues(node));
    setModeValue(node, nextMode);
    const step = stepSeedOnModeSwitch(curMode, nextMode, seedW.value, { linked: seedLinked(node) });
    if (step.changed) setSeedValue(node, step.seed, { pin: false });
    else notifyChange();
    render(state);
  });

  gear.addEventListener("click", () => (openPopup ? closePopup() : showLookMenu(state)));
  useLast.addEventListener("click", () => {
    if (seedLinked(node)) return;
    const seeds = seedHistory(node);
    if (seeds.length) {
      setSeedValue(node, seeds[0], { pin: true });
      render(state);
    }
  });
  more.addEventListener("click", () => (openPopup ? closePopup() : showHistoryMenu(state)));

  chainCallback(seedW, "callback", () => render(state));
  if (modeW) chainCallback(modeW, "callback", () => render(state));

  api.addEventListener("promptQueued", () => {
    if (app.graph?.getNodeById?.(node.id) !== node) return;
    const bypassed = node.mode === 2 || node.mode === 4;
    const step = advanceSeedAfterQueue(modeWidget(node)?.value ?? "random", seedW.value, {
      linked: seedLinked(node),
      bypassed,
    });
    if (step.changed) {
      seedW.value = step.seed;
      seedW.callback?.(step.seed);
      render(state);
      node.setDirtyCanvas?.(true, false);
    }
  }, { signal: abort.signal });

  const dom = node.addDOMWidget(WIDGET_NAME, "fc_seed", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => panelHeight(node),
  });
  keepDomWidgetWidthAuto(dom);
  dom.serialize = false;
  dom.computeSize = (width) => [
    Math.max(nodeWidthFloor(node), Number(width || node.size?.[0] || nodeWidthFloor(node))),
    panelHeight(node),
  ];
  pinVuePanelHeight(dom);
  dom.options.minNodeSize = [nodeWidthFloor(node), 60];
  holdNodeMinWidth(dom, nodeWidthFloor(node));
  state.widget = dom;

  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => fitSeedDigits(state))
    : null;
  observer?.observe(input);
  state.cleanup = () => {
    abort.abort();
    observer?.disconnect();
    if (copyTimer) clearTimeout(copyTimer);
  };

  render(state);
  node.setSize?.([
    Math.max(node.size?.[0] ?? 0, nodeWidthFloor(node)),
    node.computeSize?.()[1] ?? node.size?.[1],
  ]);

  chainCallback(node, "onDrawForeground", function () {
    if (this.flags?.collapsed) return;
    const natural = this.computeSize?.()[1];
    if (natural && this.size[1] !== natural) {
      this.setSize?.([this.size[0], natural]);
      this.setDirtyCanvas?.(true, false);
    }
  });
  return state;
}

app.registerExtension({
  name: "FrameCraft.Seed",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    hideInputsInDef(nodeData, ["seed"]);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      this.__fcSeedRemoved = false;
      if (readSavedDefaultLook() === "compact") setSeedLook(this, "compact");
      const state = buildPanel(this);
      if (state && seedLook(this) === "compact") {
        this.setSize?.([COMPACT_NODE_WIDTH, this.computeSize?.()[1] ?? this.size?.[1]]);
      }
      ensureNodeMinHeight(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      queueMicrotask(() => {
        if (this.__fcSeedRemoved) return;
        const state = buildPanel(this);
        if (!state) return;
        render(state);
        if (state.widget) {
          state.widget.options.minNodeSize = [nodeWidthFloor(this), 60];
          holdNodeMinWidth(state.widget, nodeWidthFloor(this));
        }
        ensureNodeMinHeight(this);
      });
    });
    chainCallback(nodeType.prototype, "onConnectionsChange", function () {
      const state = this.__fcSeed;
      if (state) requestAnimationFrame(() => render(state));
    });
    chainCallback(nodeType.prototype, "onExecuted", function (message) {
      const state = buildPanel(this);
      const executed = seedFromExecuted(message);
      if (!state || executed === null) return;
      this.properties ??= {};
      this.properties[PROPERTY_HIST] = pushSeedHistory(seedHistory(this), executed);
      render(state);
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      closePopup();
      this.__fcSeedRemoved = true;
      this.__fcSeed?.cleanup?.();
      this.__fcSeed = null;
    });
  },
});
