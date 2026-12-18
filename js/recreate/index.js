// Right-click "Recreate node ◈" to rebuild saved nodes cleanly on updated schemas.

import { app } from "../../../scripts/app.js";
import { replaceConnectedNode } from "../shared/graph_links.mjs";
import { isFrameCraftNode, showToast } from "../shared/index.mjs";
import { widgetsToDict } from "../shared/kv_store.mjs";

function rebuildNode(node) {
  if (!node.graph) return;
  let fresh;
  try {
    fresh = globalThis.LiteGraph.createNode(node.comfyClass || node.type);
    if (!fresh) throw new Error("Node definition unavailable.");
    fresh.pos = [...node.pos];
    for (const key of ["title", "color", "bgcolor", "mode", "shape"]) {
      if (node[key] != null) fresh[key] = node[key];
    }
    fresh.flags = { ...fresh.flags, ...node.flags };
    fresh.properties = { ...fresh.properties, ...node.properties };
    // Multiline inputs also have DOM elements. Only exclude non-serialized panels.
    const values = widgetsToDict(node.widgets);
    for (const w of fresh.widgets ?? []) {
      if (w.serialize !== false && Object.hasOwn(values, w.name)) w.value = values[w.name];
    }
    // Let panels restore their visible controls from the same state as a normal reload.
    fresh.onConfigure?.({ type: fresh.type, properties: fresh.properties, widgets_values: values });
    const min = fresh.computeSize?.() || [0, 0];
    fresh.setSize?.([Math.max(node.size[0], min[0]), Math.max(node.size[1], min[1])]);
    const owner = app.extensionManager?.workflow?.activeWorkflow;
    const tracker = owner?.graph === (node.graph.rootGraph ?? node.graph) ? owner.changeTracker : null;
    const track = tracker?.beforeChange && tracker?.afterChange;
    if (track) {
      tracker.captureCanvasState?.();
      tracker.beforeChange();
    }
    try {
      replaceConnectedNode(node, fresh);
    } finally {
      if (track) tracker.afterChange();
    }
  } catch (err) {
    if (fresh && !fresh.graph && String(fresh.id) === "-1") fresh.onRemoved?.();
    showToast({ severity: "warn", detail: err?.recovery || "Could not recreate node. Check the node definition and connections." });
    return;
  }
  app.canvas?.setDirty?.(true, true);
  showToast({ detail: `Recreated ${fresh.title || fresh.type}.`, life: 2500 });
}

app.registerExtension({
  name: "FrameCraft.RecreateNode",
  getNodeMenuItems(node) {
    if (!isFrameCraftNode(node)) return [];
    return [{ content: "Recreate node ◈", callback: () => rebuildNode(node) }];
  },
});
