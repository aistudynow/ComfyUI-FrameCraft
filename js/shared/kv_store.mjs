// Universal name-keyed widget serialization for every FrameCraft node.
// Pure logic so node:test verifies migration and round-trip behavior cleanly.

export function captureWidgetDefaults(widgets) {
  const defaults = {};
  for (const w of widgets ?? []) {
    if (!w?.name || w.serialize === false) continue;
    defaults[w.name] = w.value;
  }
  return defaults;
}

export function widgetsToDict(widgets) {
  const out = {};
  for (const w of widgets ?? []) {
    if (!w?.name || w.serialize === false) continue;
    out[w.name] = w.value;
  }
  return out;
}

function isReasonableValue(widget, value) {
  if (value === undefined) return false;
  if (widget?.type === "toggle") return typeof value === "boolean";
  if (widget?.type === "number" || widget?.type === "slider") return typeof value === "number" && Number.isFinite(value);
  if (widget?.type === "combo") {
    const opts = typeof widget.options?.values === "function" ? widget.options.values(widget) : widget.options?.values;
    if (!Array.isArray(opts) || opts.length === 0) return true;
    return opts.includes(value);
  }
  return true;
}

export function planWidgetRestore(widgets, stored, defaults = {}) {
  const serializable = (widgets ?? []).filter((w) => w?.name && w.serialize !== false);
  const assignments = [];

  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const w of serializable) {
      if (Object.hasOwn(stored, w.name) && isReasonableValue(w, stored[w.name])) {
        assignments.push({ name: w.name, value: stored[w.name] });
      } else if (Object.hasOwn(defaults, w.name)) {
        assignments.push({ name: w.name, value: defaults[w.name] });
      }
    }
    return { mode: "dict", assignments };
  }

  if (Array.isArray(stored)) {
    serializable.forEach((w, index) => {
      const candidate = stored[index];
      if (index < stored.length && isReasonableValue(w, candidate)) {
        assignments.push({ name: w.name, value: candidate });
      } else if (Object.hasOwn(defaults, w.name)) {
        assignments.push({ name: w.name, value: defaults[w.name] });
      }
    });
    return { mode: "positional", assignments };
  }

  for (const w of serializable) {
    if (Object.hasOwn(defaults, w.name)) {
      assignments.push({ name: w.name, value: defaults[w.name] });
    }
  }
  return { mode: stored == null ? "empty" : "invalid", assignments };
}
