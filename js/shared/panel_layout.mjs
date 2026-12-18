// Classic LiteGraph + Nodes 2.0 (Vue) layout coordination. Zero ComfyUI imports.

export const WIDGET_FRAME = 20;

const PROBE_WIDTH = 100000;
let probing = false;
let layoutWidthPadding = null;

const FLOORS = Symbol("fc.widthFloors");
const WATCHED = Symbol("fc.floorWatched");
const SLOT_SYNC = Symbol("fc.vueSlotSync");

const resolveValue = (v) => {
  const n = Number(typeof v === "function" ? v() : v);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

export function measureLayoutWidthPadding(node, widget) {
  if (probing || typeof node?.computeSize !== "function" || !widget) return null;
  const own = widget.computeLayoutSize;
  probing = true;
  widget.computeLayoutSize = () => ({ minWidth: PROBE_WIDTH, minHeight: 0 });
  let width = NaN;
  try {
    width = Number(node.computeSize()?.[0]);
  } catch {
  } finally {
    widget.computeLayoutSize = own;
    probing = false;
  }
  return Number.isFinite(width) && width >= PROBE_WIDTH ? width - PROBE_WIDTH : null;
}

function whenLaidOut(panel, name, task, signal) {
  if (!panel || typeof ResizeObserver !== "function") return;
  if (!panel[WATCHED]) {
    const tasks = new Map();
    panel[WATCHED] = tasks;
    const observer = new ResizeObserver(() => {
      for (const run of tasks.values()) run();
    });
    observer.observe(panel);
    signal?.addEventListener("abort", () => {
      observer.disconnect();
      tasks.clear();
      delete panel[WATCHED];
    }, { once: true });
  }
  panel[WATCHED].set(name, task);
}

function nodeWidthFloor(node) {
  let floor = 0;
  for (const val of node?.[FLOORS]?.values() ?? []) {
    floor = Math.max(floor, resolveValue(val));
  }
  return floor;
}

function holdClassicFloor(node) {
  const inherited = node.computeSize;
  if (typeof inherited !== "function") return;
  node.computeSize = function (out) {
    const size = inherited.call(this, out);
    const floor = nodeWidthFloor(this);
    if (size && size[0] < floor) size[0] = floor;
    return size;
  };
}

export function holdVueNodeMinWidth(panel, width) {
  const host = panel?.closest?.("[data-node-id]");
  const value = Number(width);
  if (!host?.style || !Number.isFinite(value) || value <= 0) return false;
  const css = `${Math.round(value)}px`;
  if (host.style.minWidth === css) return false;
  host.style.minWidth = css;
  return true;
}

export function holdVuePanelMinHeight(panel, height) {
  if (!panel?.style) return false;
  const value = Number(height);
  const inside = Boolean(panel.closest?.("[data-node-id]"));
  const css = inside && Number.isFinite(value) && value > 0 ? `${Math.round(value)}px` : "";
  if ((panel.style.minHeight || "") === css) return false;
  panel.style.minHeight = css;
  return true;
}

export function holdNodeMinWidth(widget, minWidth, { signal } = {}) {
  const node = widget?.node;
  if (!node) return widget;
  if (!node[FLOORS]) {
    node[FLOORS] = new Map();
    holdClassicFloor(node);
  }
  node[FLOORS].set(widget, minWidth);
  const panel = widget.element;
  whenLaidOut(panel, "width", () => {
    holdVueNodeMinWidth(panel, nodeWidthFloor(node));
    scheduleVueSlotSync(node, panel);
  }, signal);
  registerVueSlotSync(node, panel, signal);
  return widget;
}

export function growToNodeFloor(widget, passes = 2) {
  const node = widget?.node;
  if (!node?.[FLOORS]) return false;
  const floor = nodeWidthFloor(node);
  holdVueNodeMinWidth(widget.element, floor);
  const width = Number(node.size?.[0]);
  if (!Number.isFinite(width) || width >= floor) return false;
  node.setSize?.([floor, node.size[1]]);
  node.setDirtyCanvas?.(true, true);
  if (passes > 1 && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => growToNodeFloor(widget, passes - 1));
  }
  return true;
}

export function fillNodeHeight(widget, { minWidth = 0, minHeight = 0, minNodeSize, exactMinWidth = true } = {}) {
  if (!widget) return widget;
  const padding = (node) => {
    if (!exactMinWidth) return 0;
    if (layoutWidthPadding === null) {
      layoutWidthPadding = measureLayoutWidthPadding(node ?? widget.node, widget);
    }
    return layoutWidthPadding ?? 0;
  };
  const panel = widget.element;
  const holdHeight = (h) => holdVuePanelMinHeight(panel, h - WIDGET_FRAME);
  delete widget.computeSize;
  widget.computeLayoutSize = (node) => {
    const height = resolveValue(minHeight);
    holdHeight(height);
    return {
      minWidth: Math.max(0, resolveValue(minWidth) - padding(node)),
      minHeight: height,
    };
  };
  widget.options ??= {};
  if (minNodeSize) widget.options.minNodeSize = minNodeSize;
  if (exactMinWidth) holdNodeMinWidth(widget, minWidth);
  whenLaidOut(panel, "height", () => {
    holdHeight(resolveValue(minHeight));
    scheduleVueSlotSync(widget.node, panel);
  });
  registerVueSlotSync(widget.node, panel);
  return widget;
}

export function slotPosMismatch(node, host) {
  if (!node || !host || host.dataset?.collapsed === "true") return false;
  if (typeof node.getSlotPosition !== "function" || !Array.isArray(node.pos)) return false;
  const slotEls = host.querySelectorAll?.("[data-slot-key]");
  if (!slotEls?.length) return false;
  const hostRect = host.getBoundingClientRect();
  const cssW = host.offsetWidth || 0;
  const scale = cssW > 0 && hostRect.width > 0 ? hostRect.width / cssW : 1;
  const titleH = Number(globalThis.LiteGraph?.NODE_TITLE_HEIGHT ?? 30);

  for (const el of slotEls) {
    const match = String(el.dataset.slotKey || "").match(/-(in|out)-(\d+)$/);
    if (!match) continue;
    const isInput = match[1] === "in";
    const index = Number(match[2]);
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    const stored = node.getSlotPosition(index, isInput);
    if (!Array.isArray(stored)) return true;
    const domRelX = (r.left + r.width * 0.5 - hostRect.left) / scale;
    const domRelY = (r.top + r.height * 0.5 - hostRect.top) / scale - titleH;
    const storedRelX = stored[0] - node.pos[0];
    const storedRelY = stored[1] - node.pos[1];
    if (Math.abs(storedRelX - domRelX) > 4 || Math.abs(storedRelY - domRelY) > 4) return true;
  }
  return false;
}

export function scheduleVueSlotSync(node, panel, { reset = false } = {}) {
  if (!node || !panel || typeof requestAnimationFrame !== "function") return;
  let state = node[SLOT_SYNC];
  if (!state) {
    state = { syncing: false, attempts: 0, timer: null, bodyRo: null };
    node[SLOT_SYNC] = state;
  }
  if (state.disposed) return;
  if (reset) state.attempts = 0;
  if (state.syncing || state.timer !== null) return;

  state.timer = requestAnimationFrame(() => {
    state.timer = null;
    const host = panel.closest?.("[data-node-id]");
    if (!host?.isConnected) return;
    attachBodyObserver(node, panel, host, state);
    if (!slotPosMismatch(node, host) || state.attempts >= 4) return;

    const curW = Math.round(Math.max(host.offsetWidth || 0, parseFloat(host.style?.minWidth) || 0, node.size?.[0] || 0));
    if (!(curW > 0)) return;
    state.syncing = true;
    state.attempts += 1;
    const prevStyleW = host.style.width;
    const savedSize = Array.isArray(node.size) ? [...node.size] : null;
    host.style.width = `${curW + 1}px`;

    // Only one frame in the correction sequence is outstanding at a time.
    const next = fn => {
      state.correctionFrame = requestAnimationFrame(() => {
        state.correctionFrame = null;
        if (!state.disposed) fn();
      });
    };
    state.restore = () => { host.style.width = prevStyleW; };
    next(() =>
      next(() => {
        state.restore();
        state.restore = null;
        if (savedSize && typeof node.setSize === "function") node.setSize(savedSize);
        node.graph?.setDirtyCanvas?.(true, true);
        next(() =>
          next(() => {
            state.syncing = false;
            node.graph?.setDirtyCanvas?.(true, true);
            if (slotPosMismatch(node, host) && state.attempts < 4) {
              scheduleVueSlotSync(node, panel);
            }
          }),
        );
      }),
    );
  });
}

function attachBodyObserver(node, panel, host, state) {
  if (state.bodyRo || typeof ResizeObserver !== "function") return;
  const body = host.querySelector?.('[data-testid^="node-body-"]');
  if (!body) return;
  state.bodyRo = new ResizeObserver(() => {
    if (!state.syncing) scheduleVueSlotSync(node, panel, { reset: true });
  });
  state.bodyRo.observe(body);
  const priorRemoved = node.onRemoved;
  node.onRemoved = function (...args) {
    state.bodyRo?.disconnect();
    state.bodyRo = null;
    if (state.timer && typeof cancelAnimationFrame === "function") cancelAnimationFrame(state.timer);
    state.timer = null;
    return priorRemoved?.apply(this, args);
  };
}

export function registerVueSlotSync(node, panel, signal) {
  if (!node || !panel || typeof requestAnimationFrame !== "function") return;
  scheduleVueSlotSync(node, panel, { reset: true });
  const timers = [];
  if (typeof setTimeout === "function") {
    for (const ms of [120, 420]) {
      timers.push(setTimeout(() => scheduleVueSlotSync(node, panel, { reset: true }), ms));
    }
  }
  signal?.addEventListener("abort", () => {
    timers.forEach(clearTimeout);
    const state = node[SLOT_SYNC];
    state.disposed = true;
    state.bodyRo?.disconnect();
    if (state.timer !== null) cancelAnimationFrame(state.timer);
    if (state.correctionFrame != null) cancelAnimationFrame(state.correctionFrame);
    state.restore?.();
    state.restore = null;
  }, { once: true });
}

export function pinVuePanelHeight(widget) {
  if (widget) widget.computeLayoutSize = undefined;
  return widget;
}

export function ensureNodeMinHeight(node) {
  const min = Number(node?.computeSize?.()?.[1]);
  const current = Number(node?.size?.[1]);
  if (!Number.isFinite(min) || !Number.isFinite(current) || current >= min) return false;
  node.setSize?.([node.size[0], min]);
  return true;
}

export function nodeHeightAfterCardChange({ floor, current, saved, change = 0, first = false, restoring = false, byHand = false } = {}) {
  const min = Number(floor);
  const now = Number(current);
  if (!Number.isFinite(min)) return Number.isFinite(now) ? now : 0;
  if (first || !Number.isFinite(now)) return min;
  if (restoring) return Math.max(min, Number.isFinite(Number(saved ?? NaN)) ? Number(saved) : now);
  const delta = Number(change) || 0;
  const spare = now - (min - delta);
  if (spare < 1) return min;
  return Math.max(min, byHand ? now + delta : now);
}
