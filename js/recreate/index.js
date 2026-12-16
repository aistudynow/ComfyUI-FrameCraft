// Right-click "Recreate node ◈" to rebuild saved nodes cleanly on updated schemas.

import { app } from "../../../scripts/app.js";
import { linkSlots, restoreOutputLinks, snapshotLinks } from "../shared/graph_links.mjs";
import { isFrameCraftNode, showToast } from "../shared/index.mjs";

function rebuildNode(node) {
  const graph = node.graph || app.graph;
  if (!graph) return;
  let fresh = null;
  let shot = null;
  try {
    const values = new Map((node.widgets ?? []).map((w) => [w.name, w.value]));
    shot = {
      values,
      ...snapshotLinks(node, graph),
      pos: [...node.pos],
      size: [...node.size],
      title: node.title,
      color: node.color,
      bgcolor: node.bgcolor,
      mode: node.mode,
      properties: { ...(node.properties || {}) },
    };
    fresh = globalThis.LiteGraph.createNode(node.comfyClass || node.type);
    if (!fresh) throw new Error(`Missing definition for ${node.type}`);
    graph.add(fresh);
    fresh.pos = [...shot.pos];
    if (shot.title != null) fresh.title = shot.title;
    fresh.color = shot.color ?? undefined;
    fresh.bgcolor = shot.bgcolor ?? undefined;
    if (typeof shot.mode === "number") fresh.mode = shot.mode;
    fresh.properties = { ...(fresh.properties || {}), ...shot.properties };
    for (const w of fresh.widgets ?? []) {
      if (shot.values.has(w.name)) w.value = shot.values.get(w.name);
    }
    for (const inp of shot.inputs) {
      const origin = graph.getNodeById(inp.originId);
      const slot = fresh.findInputSlot?.(inp.name);
      if (origin && slot != null && slot >= 0) linkSlots(origin, inp.originSlot, fresh, slot);
    }
    for (const out of shot.outputs) {
      const slot = fresh.findOutputSlot?.(out.name);
      if (slot == null || slot < 0) continue;
      for (const t of out.targets) {
        const targetNode = graph.getNodeById(t.nodeId);
        if (targetNode) linkSlots(fresh, slot, targetNode, t.slot);
      }
    }
    const min = fresh.computeSize?.() || [0, 0];
    fresh.setSize?.([Math.max(shot.size[0], min[0]), Math.max(shot.size[1], min[1])]);
    graph.remove(node);
    graph.afterChange?.();
    app.canvas?.setDirty?.(true, true);
    showToast({ detail: `Recreated ${fresh.title || fresh.type}.`, life: 2500 });
  } catch (err) {
    if (fresh) graph.remove(fresh);
    if (shot) restoreOutputLinks(node, shot.outputs, graph);
    showToast({ severity: "warn", detail: `Could not recreate node: ${err?.message ?? err}` });
  }
}

app.registerExtension({
  name: "FrameCraft.RecreateNode",
  getNodeMenuItems(node) {
    if (!isFrameCraftNode(node)) return [];
    return [{ content: "Recreate node ◈", callback: () => rebuildNode(node) }];
  },
});
