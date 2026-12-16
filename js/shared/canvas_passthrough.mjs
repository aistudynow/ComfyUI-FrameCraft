// Pure helper decisions for wheel-zoom passthrough and key isolation in inputs.

const PANEL_SELECTOR = "[class*='fc-']";

const FIELD_EDIT_KEYS = new Set([
  "a", "c", "v", "x", "z", "y", "backspace", "delete",
  "arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end",
]);

export function isAppShortcut(event) {
  if (!event || !(event.ctrlKey || event.metaKey)) return false;
  return !FIELD_EDIT_KEYS.has(String(event.key ?? "").toLowerCase());
}

export function keepKeyInField(event, { weights = false } = {}) {
  if (!event) return;
  if (weights && event.ctrlKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    return; // Let ComfyUI handle Ctrl+Up/Down prompt weight nudging.
  }
  if (!isAppShortcut(event)) event.stopPropagation();
}

export function panelRoot(target) {
  return target?.closest?.(".fc-card, .fc-panel, .fc-modal") ?? null;
}

export function panelHost(target) {
  return target?.closest?.("[data-node-id]") ?? null;
}

function canScrollElement(el, deltaY, styleOf) {
  if (!el || el.nodeType !== 1) return false;
  const style = styleOf ? styleOf(el) : null;
  const overflowY = style?.overflowY ?? el.style?.overflowY ?? "";
  if (!/(auto|scroll|overlay)/.test(overflowY)) return false;
  if (el.scrollHeight <= el.clientHeight + 1) return false;
  if (deltaY > 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  if (deltaY < 0) return el.scrollTop > 0;
  return false;
}

export function panelKeepsWheel(target, event, { root, styleOf } = {}) {
  let cur = target;
  while (cur && cur !== root?.parentElement) {
    if (canScrollElement(cur, event.deltaY, styleOf)) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function vueBoxKeepsWheel(target, event, { styleOf } = {}) {
  if (!target?.closest?.(PANEL_SELECTOR)) return false;
  let cur = target;
  while (cur && cur !== document.body) {
    if (canScrollElement(cur, event.deltaY, styleOf)) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function graphDragStarts(event, { dragZoomEnabled = false } = {}) {
  if (!event) return false;
  if (event.button === 1) return true;
  if (dragZoomEnabled && event.button === 0 && event.ctrlKey && event.shiftKey) return true;
  return false;
}

export function dragCarriesFiles(event) {
  const types = event?.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

export function panelNeedsDropHelp(target) {
  return Boolean(panelRoot(target) && !target?.closest?.("[data-node-id]"));
}
