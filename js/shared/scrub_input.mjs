// Friendly Adobe-style numeric scrubber: drag to scrub, click to type numbers
// or math expressions (e.g. 1024*1.5), chevron buttons, Shift = fine step.

import { keepKeyInField } from "./canvas_passthrough.mjs";
import { CONTROL_HEIGHT, FONT_UI, RADIUS_CONTROL, THEME as T } from "./theme.mjs";

export const SCRUB_DEAD_ZONE = 3;
export const SCRUB_PIXELS_PER_STEP = 4;
export const SCRUB_SLOW_FACTOR = 4;

export function isScrubGesture(deltaX, deltaY) {
  return Math.abs(deltaX) > SCRUB_DEAD_ZONE && Math.abs(deltaX) >= Math.abs(deltaY);
}

export function quantizeScrubValue(value, { min = -Infinity, max = Infinity, decimals = 2 } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return quantizeScrubValue(min === -Infinity ? 0 : min, { min, max, decimals });
  }
  const clamped = Math.max(min, Math.min(max, num));
  const factor = 10 ** Math.max(0, decimals);
  const rounded = Math.round(clamped * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

const SUM_LIMIT = 200;
const SUM_NUMBER = /(?:\d+\.?\d*|\.\d+)/y;

export function sumValue(text) {
  const source = String(text ?? "");
  if (source.length > SUM_LIMIT) return null;
  let at = 0;
  const skip = () => {
    while (source[at] === " " || source[at] === "\t") at += 1;
  };
  const atom = () => {
    skip();
    const mark = source[at];
    if (mark === "+" || mark === "-") {
      at += 1;
      const val = atom();
      return val === null ? null : mark === "-" ? -val : val;
    }
    if (mark === "(") {
      at += 1;
      const val = sum();
      skip();
      if (val === null || source[at] !== ")") return null;
      at += 1;
      return val;
    }
    SUM_NUMBER.lastIndex = at;
    const match = SUM_NUMBER.exec(source);
    if (!match) return null;
    at += match[0].length;
    return Number(match[0]);
  };
  const product = () => {
    let val = atom();
    while (val !== null) {
      skip();
      const mark = source[at];
      if (mark !== "*" && mark !== "/" && mark !== "%") break;
      at += 1;
      const next = atom();
      if (next === null) return null;
      val = mark === "*" ? val * next : mark === "/" ? val / next : val % next;
    }
    return val;
  };
  function sum() {
    let val = product();
    while (val !== null) {
      skip();
      const mark = source[at];
      if (mark !== "+" && mark !== "-") break;
      at += 1;
      const next = product();
      if (next === null) return null;
      val = mark === "+" ? val + next : val - next;
    }
    return val;
  }
  const val = sum();
  skip();
  if (val === null || at !== source.length || !Number.isFinite(val)) return null;
  return val === 0 ? 0 : val;
}

export function stepDecimals(step) {
  const text = String(Number(Math.abs(Number(step) || 0).toFixed(6)));
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

export function formatScrubValue(value, { decimals = 2, minDecimals = null } = {}) {
  if (value === null || value === undefined) return "";
  const held = Math.max(0, decimals);
  const text = Number(value).toFixed(held);
  if (minDecimals === null || minDecimals === undefined || minDecimals >= held) return text;
  const keep = text.length - (held - Math.max(0, minDecimals));
  let end = text.length;
  while (end > keep && text[end - 1] === "0") end -= 1;
  return text[end - 1] === "." ? text.slice(0, end - 1) : text.slice(0, end);
}

export function steppedValue(start, count, size, snap = false) {
  const num = Number(start);
  if (!snap || !count) return num + count * size;
  const units = num / size;
  const from = count > 0 ? Math.floor(units + 1e-9) : Math.ceil(units - 1e-9);
  return (from + count) * size;
}

export function scrubbedValue(start, deltaX, fine, options = {}) {
  const { step = 1, fineStep = null, snap = false } = options;
  if (Math.abs(deltaX) <= SCRUB_DEAD_ZONE) return quantizeScrubValue(start, options);
  const finer = fineStep != null && fineStep < step;
  const size = fine && finer ? fineStep : step;
  const pixels = fine && !finer ? SCRUB_PIXELS_PER_STEP * SCRUB_SLOW_FACTOR : SCRUB_PIXELS_PER_STEP;
  const travel = deltaX - Math.sign(deltaX) * SCRUB_DEAD_ZONE;
  const steps = Math.round(travel / pixels);
  return quantizeScrubValue(steppedValue(start, steps, size, snap && size === step), options);
}

const CSS_ID = "fc-scrub-css";

function ensureScrubCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
  .fc-scrub{display:flex;width:78px;height:${CONTROL_HEIGHT}px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;
    background:${T.fill};overflow:hidden;flex:none;color:${T.ink};font:500 12px ${FONT_UI};font-variant-numeric:tabular-nums;transition:border-color .12s,background .12s}
  .fc-scrub:hover{background:${T.fillHover}}
  .fc-scrub:focus-within{border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
  .fc-scrub>.fc-scrub-input{flex:1 1 auto;min-width:0;width:100%;height:100%;border:none;
    padding:0 2px;margin:0;background:transparent;color:inherit;text-align:center;cursor:ew-resize;
    user-select:none;font:inherit;outline:none;border-radius:0}
  .fc-scrub>.fc-scrub-input:focus{cursor:text;user-select:text}
  .fc-scrub>.fc-scrub-unit{flex:none;align-self:center;padding:0 4px 0 1px;color:${T.faint};font:600 10px ${FONT_UI};letter-spacing:.03em;text-align:center;user-select:none;pointer-events:none}
  .fc-scrub>.fc-scrub-step{flex:none;width:15px;display:flex;flex-direction:column;
    border-left:1px solid transparent;background:${T.fillHover}}
  .fc-scrub>.fc-scrub-step>button{flex:1 1 0;min-height:0;border:none;background:transparent;
    color:${T.label};cursor:pointer;padding:0;margin:0;display:grid;place-items:center;border-radius:0}
  .fc-scrub>.fc-scrub-step>button:hover{color:${T.brandInk};background:rgba(255,255,255,0.06)}
  `;
  document.head.append(style);
}

function chevronSvg(up) {
  const points = up ? "1.5,4 4.5,1 7.5,4" : "1.5,1 4.5,4 7.5,1";
  return `<svg width="9" height="5" viewBox="0 0 9 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="${points}"/></svg>`;
}

export function makeScrubInput(options = {}) {
  ensureScrubCss();
  const opts = {
    value: 0, min: -Infinity, max: Infinity,
    step: 1, fineStep: null, decimals: 2, minDecimals: null,
    width: null, title: "", onChange: null, onSettle: null,
    unit: "", unitWidth: 0, allowEmpty: false, emptyStart: 0,
    placeholder: "", snap: false,
    ...options,
  };
  const isEmpty = (v) => opts.allowEmpty && (v === null || v === undefined || v === "");
  let current = isEmpty(opts.value) ? null : quantizeScrubValue(opts.value, opts);
  const base = () => (current === null ? quantizeScrubValue(opts.emptyStart, opts) : current);
  const stepped = (dir, fine) => {
    const size = fine ? (opts.fineStep ?? opts.step) : opts.step;
    return steppedValue(base(), dir, size, opts.snap && size === opts.step);
  };

  const box = document.createElement("div");
  box.className = "fc-scrub";
  if (opts.width) box.style.width = `${opts.width}px`;

  const input = document.createElement("input");
  input.className = "fc-scrub-input";
  input.type = "text";
  input.inputMode = "decimal";
  input.readOnly = true;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  const hint = "Drag horizontally to scrub, click to type a number or expression (e.g. 1024*1.5). Hold Shift for fine steps.";
  input.title = opts.title ? `${opts.title} — ${hint}` : hint;

  const format = (v) => formatScrubValue(v, opts);
  input.value = format(current);

  const commit = (val) => {
    const next = isEmpty(val) ? null : quantizeScrubValue(val, opts);
    const changed = next !== current;
    current = next;
    input.value = format(current);
    if (changed) opts.onChange?.(current);
    return current;
  };
  const settle = () => opts.onSettle?.();

  let drag = null;
  input.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !input.readOnly) return;
    drag = { x: event.clientX, y: event.clientY, start: base(), scrubbed: false, fine: event.shiftKey };
    input.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  });
  input.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.scrubbed && isScrubGesture(dx, dy)) {
      drag.scrubbed = true;
      drag.fine = event.shiftKey;
    }
    if (!drag.scrubbed) return;
    if (event.shiftKey !== drag.fine) {
      drag.start = base();
      drag.x = event.clientX - Math.sign(dx || 1) * (SCRUB_DEAD_ZONE + 1);
      drag.fine = event.shiftKey;
    }
    commit(scrubbedValue(drag.start, event.clientX - drag.x, event.shiftKey, opts));
  });
  const endDrag = (event) => {
    if (!drag) return;
    try { input.releasePointerCapture?.(event.pointerId); } catch {}
    const wasClick = !drag.scrubbed;
    const scrubbed = drag.scrubbed;
    drag = null;
    if (wasClick) {
      input.readOnly = false;
      input.focus();
      input.select();
      requestAnimationFrame(() => {
        if (document.activeElement !== input) {
          input.readOnly = false;
          input.focus();
          input.select();
        }
      });
    } else if (scrubbed) {
      settle();
    }
  };
  input.addEventListener("pointerup", endDrag);
  input.addEventListener("pointercancel", endDrag);

  input.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter") input.blur();
    else if (event.key === "Escape") {
      input.value = format(current);
      input.readOnly = true;
      input.blur();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      commit(stepped(event.key === "ArrowUp" ? 1 : -1, event.shiftKey));
      input.select();
      settle();
    }
  });

  input.addEventListener("blur", () => {
    if (!input.readOnly) {
      if (opts.allowEmpty && input.value.trim() === "") {
        if (current !== null) { commit(null); settle(); }
      } else {
        const number = Number(input.value);
        const typed = Number.isFinite(number) ? number : sumValue(input.value);
        if (typed !== null && commit(typed) !== undefined) settle();
      }
      input.readOnly = true;
    }
    input.value = format(current);
  });

  const steppers = document.createElement("div");
  steppers.className = "fc-scrub-step";
  for (const dir of [1, -1]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.title = `Step ${dir > 0 ? "up" : "down"} (Shift = fine)`;
    btn.innerHTML = chevronSvg(dir > 0);
    btn.addEventListener("click", (event) => {
      commit(stepped(dir, event.shiftKey));
      settle();
    });
    steppers.append(btn);
  }

  if (opts.unit || opts.unitWidth > 0) {
    const unit = document.createElement("span");
    unit.className = "fc-scrub-unit";
    unit.textContent = opts.unit;
    if (opts.unitWidth > 0) {
      unit.style.width = `${opts.unitWidth}px`;
      unit.style.padding = "0";
    }
    box.append(input, unit, steppers);
  } else {
    box.append(input, steppers);
  }

  return {
    root: box,
    input,
    get: () => current,
    set: (value) => {
      current = isEmpty(value) ? null : quantizeScrubValue(value, opts);
      if (input.readOnly) input.value = format(current);
    },
    setRange: (range = {}) => {
      for (const k of ["min", "max", "step", "fineStep", "decimals", "minDecimals"]) {
        if (range[k] !== undefined) opts[k] = range[k];
      }
      if (current !== null) current = quantizeScrubValue(current, opts);
      if (input.readOnly) input.value = format(current);
    },
  };
}
