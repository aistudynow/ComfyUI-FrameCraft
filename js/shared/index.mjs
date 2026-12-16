// Shared runtime helpers for FrameCraft frontend extensions.

import { app } from "../../../scripts/app.js";

export const FRAMECRAFT_JS_VERSION = "1.0.0";
export const PACK_BRAND = "#6c7bff";
export const PACK_BODY = "#171a26";

export function chainCallback(proto, name, fn) {
  const prior = proto[name];
  proto[name] = function (...args) {
    const result = prior?.apply(this, args);
    fn.apply(this, args);
    return result;
  };
}

export function chainHandler(proto, name, fn) {
  const prior = proto[name];
  proto[name] = function (...args) {
    const result = prior?.apply(this, args);
    const handled = fn.apply(this, args);
    return result || handled;
  };
}

export function isFrameCraftNode(node) {
  const comfyClass = node?.comfyClass || "";
  return comfyClass.startsWith("FRAMECRAFT_");
}

export function showToast({ detail, severity = "info", summary = "FrameCraft", life = 4500 } = {}) {
  try {
    const toast = app?.extensionManager?.toast;
    if (typeof toast?.add === "function") {
      toast.add({ severity, summary, detail, life });
      return;
    }
  } catch {
    // Fall back to console when toast service is unavailable.
  }
  const line = `[FrameCraft] ${summary === "FrameCraft" ? "" : `${summary}: `}${detail}`;
  if (severity === "error" || severity === "warn") console.warn(line);
  else console.log(line);
}

let changeTimer = null;

export function notifyChange() {
  if (changeTimer) clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    changeTimer = null;
    try {
      const workflow =
        app?.extensionManager?.workflow?.activeWorkflow ??
        app?.workflowManager?.activeWorkflow;
      const tracker = workflow?.changeTracker;
      if (!tracker) return;
      if (typeof tracker.captureCanvasState === "function") tracker.captureCanvasState();
      else tracker.checkState?.();
    } catch {
      // Best-effort undo snapshot.
    }
  }, 110);
}

export function keepDomWidgetWidthAuto(widget) {
  if (!widget) return widget;
  try {
    Object.defineProperty(widget, "width", {
      get() {
        return undefined;
      },
      set() {},
      configurable: true,
    });
  } catch {
    // Frozen widget object keeps default behavior.
  }
  return widget;
}

export function suppressCorePreview(node) {
  if (!node) return;
  try {
    Object.defineProperty(node, "imgs", {
      configurable: true,
      get: () => undefined,
      set: () => {},
    });
  } catch {
    node.imgs = null;
  }
  try {
    Object.defineProperty(node, "hideOutputImages", {
      configurable: true,
      get: () => true,
      set: () => {},
    });
  } catch {
    node.hideOutputImages = true;
  }
}
