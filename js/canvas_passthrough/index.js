// Wheel zoom, middle-mouse pan, and file drop passthrough for FrameCraft panels.

import { app } from "../../../scripts/app.js";
import {
  dragCarriesFiles,
  graphDragStarts,
  panelKeepsWheel,
  panelNeedsDropHelp,
  panelRoot,
  vueBoxKeepsWheel,
} from "../shared/canvas_passthrough.mjs";
import { showToast } from "../shared/index.mjs";

let forwardedPointer = null;

function onWheelFirst(event) {
  if (vueBoxKeepsWheel(event.target, event, { styleOf: (el) => getComputedStyle(el) })) {
    event.stopPropagation();
  }
}

function onWheel(event) {
  const root = panelRoot(event.target);
  const canvas = app.canvas;
  if (!root || !canvas || event.defaultPrevented) return;
  if (panelKeepsWheel(event.target, event, { root, styleOf: (el) => getComputedStyle(el) })) return;
  event.preventDefault();
  canvas.processMouseWheel(event);
}

function onPointerDown(event) {
  const canvas = app.canvas;
  if (!canvas || !panelRoot(event.target)) return;
  if (!graphDragStarts(event, { dragZoomEnabled: canvas.dragZoomEnabled })) return;
  forwardedPointer = event.pointerId;
  event.preventDefault();
  event.stopPropagation();
  canvas.processMouseDown(event);
}

function onPointerMove(event) {
  if (forwardedPointer !== event.pointerId) return;
  app.canvas?.processMouseMove(event);
}

function onPointerEnd(event) {
  if (forwardedPointer !== event.pointerId) return;
  forwardedPointer = null;
  app.canvas?.processMouseUp(event);
}

function nodeUnder(event) {
  const canvas = app.canvas;
  const graph = canvas?.graph;
  if (!graph || typeof canvas.adjustMouseEvent !== "function") return null;
  canvas.adjustMouseEvent(event);
  if (!Number.isFinite(event.canvasX) || !Number.isFinite(event.canvasY)) return null;
  return graph.getNodeOnPos?.(event.canvasX, event.canvasY) ?? null;
}

async function onDrop(event) {
  if (!dragCarriesFiles(event) || !panelNeedsDropHelp(event.target)) return;
  const node = nodeUnder(event);
  if (typeof node?.onDragDrop !== "function" || !node.onDragOver?.(event)) return;
  event.preventDefault();
  event.stopPropagation();
  try {
    await node.onDragDrop(event);
  } catch (err) {
    showToast({ severity: "error", detail: `Could not load file: ${err?.message ?? err}` });
  }
}

app.registerExtension({
  name: "FrameCraft.CanvasPassthrough",
  setup() {
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("wheel", onWheelFirst, { capture: true, passive: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    window.addEventListener("drop", onDrop, true);
  },
});
