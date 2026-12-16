// Hide mirrored standard widgets cleanly in both Classic & Nodes 2.0 without losing API values or slots.

const STASH = "__fcVisibilityStash";
const PAINT_KEYS = ["computeSize", "computeLayoutSize", "draw"];

export function hideInputsInDef(nodeData, names) {
  if (!nodeData || !Array.isArray(names) || !names.length) return 0;
  nodeData.__fcHiddenInputs ??= new Set();
  for (const name of names) nodeData.__fcHiddenInputs.add(name);

  const groups = nodeData.input;
  if (!groups || typeof groups !== "object") return 0;
  let marked = 0;
  for (const name of names) {
    for (const group of ["required", "optional"]) {
      const spec = groups[group]?.[name];
      if (!Array.isArray(spec)) continue;
      const options = spec[1] && typeof spec[1] === "object" ? spec[1] : {};
      if (options.hidden === true) {
        marked += 1;
        continue;
      }
      try {
        options.hidden = true;
        if (spec[1] !== options) spec[1] = options;
        if (spec[1]?.hidden === true) {
          marked += 1;
          continue;
        }
      } catch {
        // Frozen options object falls through to replacing the spec tuple.
      }
      try {
        groups[group][name] = [spec[0], { ...options, hidden: true }, ...spec.slice(2)];
        if (groups[group][name]?.[1]?.hidden === true) marked += 1;
      } catch {
        // Frozen group leaves live hideWidget to handle visibility.
      }
    }
  }
  return marked;
}

export function hideWidget(widget) {
  if (!widget) return widget;
  if (widget[STASH]) {
    if (widget.options) widget.options.hidden = true;
    widget.hidden = true;
    if (widget.element) widget.element.style.display = "none";
    return widget;
  }

  let options = widget.options ?? {};
  widget[STASH] = {
    computeSize: widget.computeSize,
    computeLayoutSize: widget.computeLayoutSize,
    draw: widget.draw,
    own: Object.fromEntries(PAINT_KEYS.map((key) => [key, Object.prototype.hasOwnProperty.call(widget, key)])),
    hidden: widget.hidden,
    optionsHidden: options.hidden,
    optionsDescriptor: Object.getOwnPropertyDescriptor(widget, "options"),
    elementDisplay: widget.element ? widget.element.style.display : undefined,
  };

  widget.__fcHidden = true;
  widget.hidden = true;
  options.hidden = true;
  try {
    Object.defineProperty(widget, "options", {
      configurable: true,
      enumerable: true,
      get: () => options,
      set: (next) => {
        options = next && typeof next === "object" ? next : {};
        options.hidden = true;
      },
    });
  } catch {
    widget.options = options;
  }

  widget.computeSize = () => [0, -4];
  widget.computeLayoutSize = () => ({ minWidth: 0, minHeight: 0 });
  widget.draw = () => {};
  if (widget.element) widget.element.style.display = "none";
  return widget;
}

export function showWidget(widget) {
  const stash = widget?.[STASH];
  if (!stash) return widget;
  for (const key of PAINT_KEYS) {
    if (stash.own && !stash.own[key]) delete widget[key];
    else widget[key] = stash[key];
  }
  widget.hidden = stash.hidden;
  widget.__fcHidden = false;
  const options = widget.options;
  try {
    delete widget.options;
  } catch {
    // Non-configurable property stays wrapped.
  }
  if (stash.optionsDescriptor && "value" in stash.optionsDescriptor) {
    Object.defineProperty(widget, "options", { ...stash.optionsDescriptor, value: options });
  } else {
    widget.options = options;
  }
  if (widget.options) {
    if (stash.optionsHidden === undefined) delete widget.options.hidden;
    else widget.options.hidden = stash.optionsHidden;
  }
  if (widget.element) widget.element.style.display = stash.elementDisplay ?? "";
  widget[STASH] = undefined;
  return widget;
}

export function setWidgetVisible(widget, visible) {
  if (!widget) return;
  if (visible) showWidget(widget);
  else hideWidget(widget);
}
