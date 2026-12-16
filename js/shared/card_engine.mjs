// Unified FrameCraft Node Card + Stage Engine.
// Keeps LiteGraph widgets as the single source of truth while rendering a
// warm, friendly, reactive DOM interface that works in Classic & Nodes 2.0.

import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "./index.mjs";
import { keepKeyInField } from "./canvas_passthrough.mjs";
import { t } from "./i18n.mjs";
import { createMediaPicker } from "./media_picker.mjs";
import {
  ensureNodeMinHeight,
  fillNodeHeight,
  nodeHeightAfterCardChange,
  pinVuePanelHeight,
  holdNodeMinWidth,
  scheduleVueSlotSync,
} from "./panel_layout.mjs";
import { makeScrubInput, stepDecimals } from "./scrub_input.mjs";
import { CONTROL_HEIGHT, FONT_MONO, FONT_UI, RADIUS_CARD, RADIUS_CONTROL, RADIUS_XS, SELECT_CHEVRON, THEME as T } from "./theme.mjs";
import { hideWidget } from "./widget_visibility.mjs";
import {
  CARD_PADDING,
  GROUP_HEIGHT,
  ROW_GAP,
  ROW_HEIGHT,
  SECTION_HEIGHT,
  SLOT_OFFSET,
  UNIT_SLOT_WIDTH,
  cardHeight,
  choiceLabel,
  comboValues,
  commitWidgetValue,
  liftSocket,
  rowHeight,
  rowInLook,
  rowKind,
  rowMuted,
  rowTops,
  scrubSteps,
  socketWidgetY,
  visibleRows,
  widgetTooltip,
} from "./card_math.mjs";

export * from "./card_math.mjs";

const CSS_ID = "fc-card-css";
export const CARD_WIDGET = "fc_widget_card";
const WRAPPER_INSET = 16;
const WRAPPER_TOP = 10;

export function ensureCardCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.fc-card{position:relative;box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;gap:${ROW_GAP}px;padding:${CARD_PADDING}px 8px;overflow:hidden;border:1px solid transparent;border-radius:${RADIUS_CARD}px;background:transparent;font:12px/1.35 ${FONT_UI};color:${T.inkSoft};pointer-events:none}
.fc-card-row{display:grid;grid-template-columns:minmax(62px,32%) 1fr;align-items:center;gap:8px;height:${ROW_HEIGHT}px;flex:none;min-width:0;pointer-events:auto}
.fc-card .fc-card-row.hidden{display:none}
.fc-card-row.linked{opacity:.52}
.fc-card-row.linked .fc-card-control{pointer-events:none}
.fc-card-row.muted .fc-card-control{opacity:.38;pointer-events:none}
.fc-card-row.muted .fc-card-label{color:${T.faint}}
.fc-card-row.area,.fc-card-row.panel{display:flex;flex-direction:column;align-items:stretch}
.fc-card-row.area.grow,.fc-card-row.panel.grow{flex:1 1 auto;height:auto;min-height:0}
.fc-card-row.panel.grow>*{flex:1 1 auto;min-height:0}
.fc-card-row.area .fc-card-control,.fc-card-row.panel .fc-card-control,.fc-card-row.area .fc-card-field{flex:1 1 auto;min-height:0;width:100%}
.fc-card-label{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:${T.label};font-size:11.5px;font-weight:500;user-select:none}
.fc-card-control{display:flex;align-items:center;gap:6px;min-width:0;height:100%}
.fc-card-field{display:flex;align-items:center;gap:6px;flex:1 1 0;min-width:0;height:100%}
.fc-card-field>.fc-scrub{height:${CONTROL_HEIGHT}px;flex:1 1 0;width:auto;min-width:0}
.fc-card-sep{flex:none;color:${T.faint};font-size:11px;font-weight:600}
.fc-card-note{flex:none;color:${T.brandInk};font:600 10.5px ${FONT_UI};font-variant-numeric:tabular-nums;white-space:nowrap}
.fc-card-section{height:${SECTION_HEIGHT}px;flex:none;display:flex;align-items:flex-end;gap:8px;color:${T.brandInk};font:600 10px/1 ${FONT_UI};letter-spacing:.08em;text-transform:uppercase;user-select:none}
.fc-card-section::after{content:"";flex:1;height:1px;margin-bottom:4px;background:${T.rule}}
.fc-card-section.hidden{display:none}
.fc-card-group{height:${GROUP_HEIGHT}px;flex:none;display:flex;align-items:center;gap:6px;padding:0 5px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:transparent;color:${T.label};font:600 10.5px/1 ${FONT_UI};letter-spacing:.04em;cursor:pointer;text-align:left;pointer-events:auto}
.fc-card-group:hover{color:${T.inkHover};background:rgba(255,255,255,0.03)}
.fc-card-group .glyph{display:inline-block;width:10px;transition:transform .12s;color:${T.brandInk}}
.fc-card-group.open .glyph{transform:rotate(90deg)}
.fc-card-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;width:100%;height:${ROW_HEIGHT}px;padding:2px;box-sizing:border-box;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill}}
.fc-card-seg button{min-width:0;border:none;border-radius:${RADIUS_XS}px;padding:0 4px;background:transparent;color:${T.label};font:600 11px/1 ${FONT_UI};cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .12s,color .12s}
.fc-card-seg button:hover{color:${T.inkHover}}
.fc-card-seg button.on{background:${T.brand};color:${T.onBrand}}
.fc-card-bool button.on:first-child{background:${T.switchOff};color:${T.ink}}
.fc-card-select{flex:1 1 auto;min-width:0;max-width:100%;width:100%;height:${ROW_HEIGHT}px;padding:0 24px 0 9px;box-sizing:border-box;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill} ${SELECT_CHEVRON} no-repeat right 9px center;color:${T.ink};font:500 12px ${FONT_UI};appearance:none;-webkit-appearance:none;cursor:pointer;overflow:hidden;text-overflow:ellipsis;transition:background-color .12s,border-color .12s}
.fc-card-select:hover{background-color:${T.fillHover}}
.fc-card-select:focus-visible{outline:none;border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-card-text{flex:1 1 auto;width:100%;height:${ROW_HEIGHT}px;padding:0 9px;box-sizing:border-box;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.ink};font:12px ${FONT_UI};min-width:0;transition:border-color .12s,background-color .12s}
.fc-card-text:hover{background:${T.fillHover}}
.fc-card-text:focus{outline:none;border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-card-text::placeholder{color:${T.faint};font-style:italic}
.fc-card-area{display:block;flex:1 1 auto;width:100%;height:100%;min-height:0;padding:7px 9px;box-sizing:border-box;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.ink};font:12px/1.45 ${FONT_UI};resize:none;overflow:auto;min-width:0}
.fc-card-area:focus{outline:none;border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-card-swatch{flex:none;width:${ROW_HEIGHT}px;height:${ROW_HEIGHT}px;padding:0;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};cursor:pointer}
.fc-card-swatch::-webkit-color-swatch-wrapper{padding:3px}
.fc-card-swatch::-webkit-color-swatch{border:none;border-radius:3px}
.fc-card-btn{flex:none;height:${ROW_HEIGHT}px;padding:0 11px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.inkSoft};font:600 11px/1 ${FONT_UI};cursor:pointer;white-space:nowrap;transition:background-color .12s,color .12s}
.fc-card-btn:hover{background:${T.brand};color:${T.onBrand}}
.fc-card-corner{position:absolute;top:${CARD_PADDING}px;right:9px;height:${ROW_HEIGHT}px;display:flex;align-items:center;gap:5px;pointer-events:auto}
.fc-card-badge{height:20px;padding:0 8px;border-radius:999px;background:${T.warmSoft};color:${T.warmInk};font:600 10.5px/20px ${FONT_UI};white-space:nowrap}
`;
  document.head.append(style);
}

const el = (tag, className = "", text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const findWidget = (node, name) => node.widgets?.find((w) => w.name === name) ?? null;
const widgetSlot = (node, name) => node.inputs?.find((i) => i?.widget?.name === name || i?.name === name) ?? null;
const widgetLinked = (node, name) => {
  const slot = widgetSlot(node, name);
  return Boolean(slot && slot.link !== null && slot.link !== undefined);
};

function isFloatWidget(widget) {
  const precision = widget?.options?.precision;
  if (precision !== undefined) return Number(precision) > 0;
  const step = widget?.options?.step2 ?? widget?.options?.round;
  return step !== undefined ? !Number.isInteger(Number(step)) : !Number.isInteger(Number(widget?.value));
}

export function mountNodeCard(node, { rows = [], minWidth = 310, hide = [], first = false, corner = null } = {}) {
  ensureCardCss();
  const root = el("div", "fc-card");
  const managed = [];
  const state = { node, root, rows: [], groups: {}, height: 0, widget: null, rowTop: new Map(), rowSpan: new Map(), socketed: [], disposes: [], disposed: false };
  node.__fcCard = state;

  const values = () => Object.fromEntries((node.widgets ?? []).map((w) => [w.name, w.value]));
  const groupProp = (name) => `fc_show_${name}`;
  const groupOpen = (name) => Boolean(node.properties?.[groupProp(name)]);

  const byHand = (run) => {
    state.byHand = true;
    try { return run(); } finally { state.byHand = false; }
  };

  const setWidget = (name, value, { settle = true } = {}) => {
    const widget = findWidget(node, name);
    if (!widget || widget.value === value) return;
    byHand(() => {
      commitWidgetValue(node, widget, value, globalThis.app?.canvas);
      refresh();
    });
    node.graph?.setDirtyCanvas?.(true, true);
    if (settle) notifyChange();
  };

  const buildScrub = (name, row, into) => {
    const widget = findWidget(node, name);
    const isFloat = isFloatWidget(widget);
    const steps = scrubSteps(widget?.options, isFloat, row.pixels ?? row.suffix === "px");
    const step = row.step ?? steps.step;
    const dec = row.decimals ?? steps.decimals;
    const minDecimals = row.trimZeros ? Math.min(dec, Math.max(1, stepDecimals(step))) : null;
    const control = makeScrubInput({
      value: Number(widget?.value) || 0,
      min: Number(widget?.options?.min ?? -Infinity),
      max: Number(widget?.options?.max ?? Infinity),
      step,
      fineStep: steps.fineStep,
      decimals: dec,
      minDecimals,
      title: row.title ?? widgetTooltip(node, name, widget),
      unit: row.suffix ?? "",
      unitWidth: row.pair ? 0 : UNIT_SLOT_WIDTH,
      snap: Boolean(row.snap),
      onChange: (next) => setWidget(name, isFloat ? next : Math.round(next), { settle: false }),
      onSettle: () => notifyChange(),
    });
    into.append(control.root);
    return (vals) => control.set(Number(vals[name]) || 0);
  };

  const buildSegment = (name, row, into) => {
    const widget = findWidget(node, name);
    const seg = el("div", "fc-card-seg");
    const buttons = new Map();
    const rebuild = () => {
      seg.textContent = "";
      buttons.clear();
      const opts = comboValues(widget);
      for (const val of opts) {
        const btn = el("button", "", t(choiceLabel(row, val, opts, node)));
        btn.type = "button";
        btn.title = row.titles?.[val] ?? String(val);
        btn.addEventListener("click", () => setWidget(name, val));
        seg.append(btn);
        buttons.set(val, btn);
      }
    };
    rebuild();
    into.append(seg);
    return (vals) => {
      const opts = comboValues(widget);
      if (opts.length !== buttons.size) rebuild();
      const cur = vals[name];
      for (const [val, btn] of buttons) btn.classList.toggle("on", cur === val);
    };
  };

  const buildSelect = (name, row, into) => {
    const widget = findWidget(node, name);
    if (row.preview) {
      const noun = row.preview.kind === "video" ? "video" : "image";
      const picker = createMediaPicker({
        kind: noun,
        className: "fc-card-select",
        placeholder: row.preview.placeholder ?? `Choose ${noun}…`,
        viewUrl: row.preview.url,
        label: row.label,
        getOptions: () => comboValues(widget),
        getValue: () => widget?.value,
        onChange: (value) => setWidget(name, value),
      });
      state.disposes.push(picker.dispose);
      into.append(picker.element);
      return (vals) => picker.refresh(vals[name]);
    }
    const select = el("select", "fc-card-select");
    select.title = row.title ?? widgetTooltip(node, name, widget);
    const fill = (current) => {
      select.textContent = "";
      const opts = comboValues(widget);
      const list = opts.includes(current) || current === undefined || current === "" ? opts : [...opts, current];
      for (const val of list) {
        const opt = el("option", "", t(choiceLabel(row, val, opts, node)));
        opt.value = String(val);
        select.append(opt);
      }
      select.value = String(current ?? "");
    };
    select.addEventListener("change", () => setWidget(name, select.value));
    into.append(select);
    return (vals) => fill(vals[name]);
  };

  const buildSwitch = (name, row, into) => {
    const widget = findWidget(node, name);
    const seg = el("div", "fc-card-seg fc-card-bool");
    seg.setAttribute("role", "radiogroup");
    const buttons = new Map();
    for (const [val, text] of [[false, t(row.offText ?? "off")], [true, t(row.onText ?? "on")]]) {
      const btn = el("button", "", text);
      btn.type = "button";
      btn.title = row.title ?? widgetTooltip(node, name, widget);
      btn.addEventListener("click", () => setWidget(name, val));
      seg.append(btn);
      buttons.set(val, btn);
    }
    into.append(seg);
    return (vals) => {
      const on = Boolean(vals[name]);
      for (const [val, btn] of buttons) {
        btn.classList.toggle("on", val === on);
        btn.setAttribute("aria-checked", String(val === on));
      }
    };
  };

  const buildText = (name, row, into) => {
    const widget = findWidget(node, name);
    const input = el("input", "fc-card-text");
    input.type = "text";
    input.placeholder = t(row.placeholder ?? "");
    input.title = row.title ?? widgetTooltip(node, name, widget);
    input.spellcheck = false;
    const commit = () => { if (input.value !== String(findWidget(node, name)?.value ?? "")) setWidget(name, input.value); };
    input.addEventListener("change", commit);
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (e) => {
      keepKeyInField(e);
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") { input.value = String(findWidget(node, name)?.value ?? ""); input.blur(); }
    });
    into.append(input);
    return (vals) => { if (document.activeElement !== input) input.value = String(vals[name] ?? ""); };
  };

  const buildTextarea = (name, row, into) => {
    const widget = findWidget(node, name);
    if (widget?.element) widget.element.style.display = "none";
    const area = el("textarea", "fc-card-area");
    if (row.mono) area.style.fontFamily = FONT_MONO;
    area.placeholder = t(row.placeholder ?? row.label ?? name);
    area.title = row.title ?? widgetTooltip(node, name, widget);
    area.spellcheck = false;
    let typing = false;
    area.addEventListener("input", () => { typing = true; setWidget(name, area.value, { settle: false }); typing = false; });
    area.addEventListener("change", () => notifyChange());
    area.addEventListener("keydown", (e) => { keepKeyInField(e, { weights: true }); if (e.key === "Escape") area.blur(); });
    into.append(area);
    return (vals) => { if (!typing && document.activeElement !== area) area.value = String(vals[name] ?? ""); };
  };

  const buildColor = (name, row, into) => {
    const widget = findWidget(node, name);
    const swatch = el("input", "fc-card-swatch");
    swatch.type = "color";
    const input = el("input", "fc-card-text");
    input.type = "text";
    input.spellcheck = false;
    input.title = row.title ?? widgetTooltip(node, name, widget);
    const commit = () => { if (input.value !== String(findWidget(node, name)?.value ?? "")) setWidget(name, input.value.trim()); };
    swatch.addEventListener("input", () => { input.value = swatch.value; setWidget(name, swatch.value, { settle: false }); });
    swatch.addEventListener("change", () => notifyChange());
    input.addEventListener("change", commit);
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (e) => { keepKeyInField(e); if (e.key === "Enter") input.blur(); });
    into.append(swatch, input);
    return (vals) => {
      const text = String(vals[name] ?? "");
      if (document.activeElement !== input) input.value = text;
      if (/^#[0-9a-f]{6}$/i.test(text)) swatch.value = text.toLowerCase();
    };
  };

  const builders = { scrub: buildScrub, segment: buildSegment, select: buildSelect, switch: buildSwitch, text: buildText, textarea: buildTextarea, color: buildColor };

  for (const name of hide) {
    const w = findWidget(node, name);
    if (w) { hideWidget(w); managed.push(name); }
  }
  const topNames = new Set(rows.filter((r) => r.top).flatMap((r) => r.pair ?? (r.widget ? [r.widget] : [])));
  for (const name of topNames) liftSocket(node, name);

  let currentGroup = null;
  for (const row of rows) {
    if (row.section !== undefined) {
      const cap = el("div", "fc-card-section", t(row.section));
      state.rows.push({ row: { ...row, inGroup: currentGroup }, element: cap, syncs: [] });
      root.append(cap);
      continue;
    }
    if (row.panel) {
      const line = el("div", "fc-card-row panel");
      if (row.grow) { line.classList.add("grow"); line.style.minHeight = `${rowHeight(row)}px`; }
      else line.style.height = `${rowHeight(row)}px`;
      const panel = row.panel(node);
      line.append(panel.element);
      if (typeof panel.dispose === "function") state.disposes.push(panel.dispose);
      state.rows.push({ row, element: line, syncs: panel.sync ? [panel.sync] : [] });
      root.append(line);
      continue;
    }
    if (row.group !== undefined && row.widget === undefined && row.pair === undefined) {
      currentGroup = row.group;
      const hdr = el("button", "fc-card-group");
      hdr.type = "button";
      hdr.append(el("span", "glyph", "▸"), el("span", "", t(row.label ?? row.group)));
      hdr.addEventListener("click", () => {
        node.properties ??= {};
        node.properties[groupProp(row.group)] = !groupOpen(row.group);
        byHand(refresh);
      });
      state.rows.push({ row, element: hdr, header: true, syncs: [] });
      root.append(hdr);
      continue;
    }

    const names = row.pair ?? [row.widget];
    for (const name of names) {
      const w = findWidget(node, name);
      if (w) { hideWidget(w); managed.push(name); }
    }
    const line = el("div", "fc-card-row");
    const control = el("div", "fc-card-control");
    const syncs = [];
    if (row.kind === "textarea") {
      line.classList.add("area");
      if (row.grow) { line.classList.add("grow"); line.style.minHeight = `${rowHeight(row)}px`; }
      else line.style.height = `${rowHeight(row)}px`;
    } else {
      const lbl = el("span", "fc-card-label", t(row.label ?? names[0]));
      lbl.title = row.title ?? widgetTooltip(node, names[0], findWidget(node, names[0]));
      line.append(lbl);
    }

    const fields = new Map();
    names.forEach((name, idx) => {
      if (idx > 0) control.append(el("span", "fc-card-sep", row.sep ?? "×"));
      const w = findWidget(node, name);
      const kind = rowKind(row, w);
      if (kind === "skip" || !w) return;
      if (row.prefixes?.[idx]) control.append(el("span", "fc-card-sep", row.prefixes[idx]));
      const field = el("div", "fc-card-field");
      syncs.push(builders[kind](name, row, field));
      control.append(field);
      fields.set(name, field);
    });

    if (row.button) {
      const btn = el("button", "fc-card-btn", t(row.button.text ?? "Action"));
      btn.type = "button";
      btn.title = row.button.title ?? "";
      btn.addEventListener("click", () => row.button.onClick?.(node, state));
      control.append(btn);
    }
    if (typeof row.note === "function") {
      const note = el("span", "fc-card-note");
      control.append(note);
      syncs.push((vals) => { note.textContent = String(row.note(node, vals) ?? ""); });
    }

    line.append(control);
    state.rows.push({ row: { ...row, inGroup: row.group ?? null }, element: line, names, syncs, fields });
    root.append(line);
  }

  const tools = typeof corner === "function" ? corner(node, { values, setWidget, refresh: () => byHand(refresh) }) : null;
  if (tools?.element) {
    const holder = el("div", "fc-card-corner");
    holder.append(tools.element);
    root.append(holder);
  }

  for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
    root.addEventListener(evtName, (e) => {
      if (e.target.closest("button,input,select,textarea,.fc-scrub")) e.stopPropagation();
    });
  }

  const grows = rows.some((r) => r.grow);
  const widget = node.addDOMWidget(CARD_WIDGET, CARD_WIDGET, root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => state.height + WRAPPER_INSET,
  });
  keepDomWidgetWidthAuto(widget);
  widget.serialize = false;
  state.widget = widget;

  if (grows) {
    fillNodeHeight(widget, { minWidth, minHeight: () => state.height + WRAPPER_INSET, minNodeSize: [minWidth, 60], exactMinWidth: true });
  } else {
    widget.computeSize = (w) => [Math.max(minWidth, Number(w || node.size?.[0] || minWidth)), state.height + WRAPPER_INSET];
    pinVuePanelHeight(widget);
    widget.options.minNodeSize = [minWidth, 60];
    holdNodeMinWidth(widget, minWidth);
  }

  if (first && Array.isArray(node.widgets)) {
    const idx = node.widgets.indexOf(widget);
    const firstDom = node.widgets.findIndex((item) => item !== widget && item.element);
    if (idx >= 0 && firstDom >= 0 && firstDom < idx) {
      node.widgets.splice(idx, 1);
      node.widgets.splice(firstDom, 0, widget);
    }
  }

  const socketY = (name) => {
    if (state.disposed) return null;
    const target = findWidget(node, name);
    if (!target?.hidden) return null;
    const cardY = Number(state.widget?.y);
    if (!Number.isFinite(cardY)) return null;
    const top = state.rowTop.get(name);
    const span = state.rowSpan.get(name);
    if (top === undefined) return cardY + WRAPPER_TOP - SLOT_OFFSET;
    return socketWidgetY(cardY, WRAPPER_TOP, top, span ?? ROW_HEIGHT);
  };

  for (const name of new Set(managed)) {
    if (topNames.has(name)) continue;
    const target = findWidget(node, name);
    if (!target || !widgetSlot(node, name)) continue;
    if (Object.getOwnPropertyDescriptor(target, "y")?.get) continue;
    let stored = target.y;
    try {
      Object.defineProperty(target, "y", {
        configurable: true,
        enumerable: true,
        get: () => socketY(name) ?? stored,
        set: (v) => { stored = v; },
      });
      state.socketed.push({ widget: target, restore: () => { delete target.y; target.y = stored; } });
    } catch {}
  }

  function refresh() {
    if (state.disposed) return;
    const vals = values();
    const groups = {};
    for (const entry of state.rows) {
      if (entry.header) groups[entry.row.group] = groupOpen(entry.row.group);
    }
    const visible = visibleRows(state.rows.map((e) => e.row), vals, groups, node);
    const visibleSet = new Set(visible);
    const tops = rowTops(visible);
    state.rowTop = new Map();
    state.rowSpan = new Map();
    visible.forEach((row, idx) => {
      const entry = state.rows.find((e) => e.row === row);
      for (const n of entry?.names ?? []) {
        state.rowTop.set(n, tops[idx]);
        state.rowSpan.set(n, rowHeight(row));
      }
    });

    for (const entry of state.rows) {
      const shown = visibleSet.has(entry.row);
      entry.element.classList.toggle("hidden", !shown);
      if (entry.header) entry.element.classList.toggle("open", Boolean(groups[entry.row.group]));
      if (!shown) continue;
      const linked = Boolean(entry.names?.every((n) => widgetLinked(node, n)) || entry.row.linkedBy?.some((n) => widgetLinked(node, n)));
      entry.element.classList.toggle("linked", linked);
      entry.element.classList.toggle("muted", !linked && rowMuted(entry.row, vals));
      for (const sync of entry.syncs) sync(vals, linked);
    }

    tools?.sync?.(vals);
    const prevHeight = state.height;
    const nextHeight = cardHeight(visible);
    state.height = nextHeight;

    if (prevHeight !== nextHeight) {
      const first = prevHeight === 0;
      const min = Number(node.computeSize?.()?.[1]);
      if (Number.isFinite(min) && node.size) {
        const targetH = nodeHeightAfterCardChange({
          floor: min,
          current: node.size[1],
          saved: state.restoring ? state.savedHeight : undefined,
          change: first ? 0 : nextHeight - prevHeight,
          first,
          restoring: Boolean(state.restoring),
          byHand: Boolean(state.byHand),
        });
        node.setSize?.([Math.max(minWidth, node.size[0]), targetH]);
        node.graph?.setDirtyCanvas?.(true, true);
      }
    }
    node._widgetSlotsDirty = true;
    ensureNodeMinHeight(node);
    scheduleVueSlotSync(node, root, { reset: true });
  }

  for (const name of new Set(managed)) {
    const target = findWidget(node, name);
    if (target) chainCallback(target, "callback", () => refresh());
  }
  queueMicrotask(() => {
    if (state.disposed) return;
    for (const name of managed) {
      const w = findWidget(node, name);
      if (w) hideWidget(w);
    }
    for (const name of topNames) liftSocket(node, name);
  });

  state.refresh = refresh;
  state.refreshByHand = () => byHand(refresh);
  chainCallback(node, "onConfigure", (info) => {
    state.restoring = true;
    state.savedHeight = Number(info?.size?.[1]);
    queueMicrotask(() => {
      try {
        for (const name of managed) {
          const w = findWidget(node, name);
          if (w) hideWidget(w);
        }
        for (const name of topNames) liftSocket(node, name);
        const imgW = findWidget(node, "image");
        if (imgW?.value && !node.imgs?.length && typeof imgW.callback === "function") {
          imgW.callback(imgW.value, globalThis.app?.canvas, node);
        }
        refresh();
      } finally {
        state.restoring = false;
        state.savedHeight = undefined;
      }
      ensureNodeMinHeight(node);
    });
  });
  chainCallback(node, "onConnectionsChange", () => queueMicrotask(() => {
    refresh();
    scheduleVueSlotSync(node, root, { reset: true });
  }));
  chainCallback(node, "onRemoved", () => {
    state.disposed = true;
    for (const fn of state.disposes) fn();
    for (const item of state.socketed) item.restore();
  });

  refresh();
  return state;
}
