// Pure layout & widget decisions behind card_engine.mjs (tested under node:test).

export const ROW_HEIGHT = 27;
export const ROW_GAP = 6;
export const SECTION_HEIGHT = 18;
export const GROUP_HEIGHT = 22;
export const CARD_PADDING = 8;
export const UNIT_SLOT_WIDTH = 22;
export const SLOT_OFFSET = 10;

const SEGMENT_MAX_OPTIONS = 4;
const SEGMENT_MAX_CHARS = 28;

export function visibleRows(rows, values, groups = {}, node = null) {
  return rows.filter((row) => {
    if (row.group !== undefined && row.widget === undefined && row.pair === undefined && row.section === undefined) {
      return true;
    }
    if (row.when && row.when(values, node) === false) return false;
    if (row.inGroup && !groups[row.inGroup]) return false;
    return true;
  });
}

export function rowMuted(row, values) {
  return typeof row?.mute === "function" && row.mute(values) === true;
}

export function rowInLook(row, look = null) {
  const own = look ? row?.looks?.[look] : null;
  return own && typeof own === "object" ? { ...row, ...own } : row;
}

export function rowHeight(row, look = null) {
  if (row.section !== undefined) return SECTION_HEIGHT;
  if (row.panel) return Number(row.height) || ROW_HEIGHT;
  if (row.widget === undefined && row.pair === undefined) return GROUP_HEIGHT;
  const h = Number(rowInLook(row, look).height);
  return h > 0 ? h : ROW_HEIGHT;
}

export function cardHeight(rows, look = null) {
  if (!rows.length) return CARD_PADDING * 2;
  return CARD_PADDING * 2 + rows.reduce((sum, r) => sum + rowHeight(r, look), 0) + ROW_GAP * (rows.length - 1);
}

export function rowTops(rows, look = null) {
  let y = CARD_PADDING;
  return rows.map((row) => {
    const top = y;
    y += rowHeight(row, look) + ROW_GAP;
    return top;
  });
}

export function socketWidgetY(cardY, insetTop, rowTop, height) {
  return cardY + insetTop + rowTop + Math.min(height / 2, 13.5) - SLOT_OFFSET;
}

export function segmentFits(labels) {
  if (!Array.isArray(labels) || labels.length < 2 || labels.length > SEGMENT_MAX_OPTIONS) return false;
  return labels.reduce((sum, l) => sum + String(l).length, 0) <= SEGMENT_MAX_CHARS;
}

export function scrubSteps(options = {}, isFloat = true, pixels = false) {
  const fine = Number(options.step2 ?? (options.step ? options.step / 10 : null) ?? (isFloat ? 0.01 : 1)) || (isFloat ? 0.01 : 1);
  const range = Number(options.max ?? Infinity) - Number(options.min ?? -Infinity);
  let step;
  if (!isFloat) step = pixels && Number.isFinite(range) && range > 2048 ? 8 : Math.max(1, fine);
  else if (Number.isFinite(range) && range <= 2) step = Math.max(fine, 0.05);
  else step = fine * 10;
  const decimals = isFloat ? Number(options.precision ?? Math.max(0, -Math.floor(Math.log10(fine)))) : 0;
  return { step, fineStep: fine, decimals };
}

export function comboValues(widget) {
  let values = widget?.options?.values;
  if (typeof values === "function") values = values(widget);
  return Array.isArray(values) ? values : [];
}

export function choiceLabel(row, value, values = [], node = null) {
  const own = typeof row?.labels === "function" ? row.labels(value, values, node) : row?.labels?.[value];
  return own ?? String(value);
}

function comboLabels(row, widget) {
  const values = comboValues(widget);
  return values.map((v) => choiceLabel(row, v, values));
}

export function rowKind(row, widget) {
  if (row.kind) return row.kind;
  const type = String(widget?.type ?? "");
  if (type === "number" || type === "slider") return "scrub";
  if (type === "combo") return segmentFits(comboLabels(row, widget)) ? "segment" : "select";
  if (type === "toggle") return "switch";
  if (type === "customtext") return "skip";
  if (/color/i.test(String(row.widget ?? "")) && /^#[0-9a-f]{3,8}$/i.test(String(widget?.value ?? ""))) return "color";
  return "text";
}

export function commitWidgetValue(node, widget, value, canvas) {
  const prev = widget.value;
  widget.value = value;
  widget.callback?.(value, canvas, node);
  node.onWidgetChanged?.(widget.name, value, prev, widget);
}

export function widgetTooltip(node, name, widget = null) {
  const own = widget?.options?.tooltip ?? widget?.tooltip;
  if (typeof own === "string" && own) return own;
  const inputs = node?.constructor?.nodeData?.input;
  const spec = inputs?.required?.[name] ?? inputs?.optional?.[name];
  const text = Array.isArray(spec) ? spec[1]?.tooltip : undefined;
  return typeof text === "string" ? text : "";
}

export function liftSlot(slot) {
  delete slot.widget;
  slot._widget = undefined;
  delete slot.pos;
}

export function liftSocket(node, name) {
  const slot = node.inputs?.find((input) => input?.widget?.name === name);
  if (!slot) return false;
  liftSlot(slot);
  return true;
}

export const SOCKETLESS_TEXT = "FRAMECRAFT_SOCKETLESS_TEXT";
export const SOCKETLESS_CHOICE = "FRAMECRAFT_SOCKETLESS_COMBO";

export function markSocketless(nodeData, names) {
  for (const name of names) {
    const spec = nodeData?.input?.optional?.[name] ?? nodeData?.input?.required?.[name];
    const type = Array.isArray(spec) ? spec[0] : nodeData?.inputs?.[name]?.type;
    const widgetType = type === "STRING" ? SOCKETLESS_TEXT : SOCKETLESS_CHOICE;
    for (const options of [nodeData?.input?.optional?.[name]?.[1], nodeData?.input?.required?.[name]?.[1], nodeData?.inputs?.[name]]) {
      if (options && typeof options === "object") Object.assign(options, { widgetType, socketless: true });
    }
  }
}
