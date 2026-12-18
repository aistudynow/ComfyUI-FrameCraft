// Keep the non-destructive Model Frames path separate from node replacement.
import { parseCalloutBlocks } from "./workflow_note_md.mjs";

export function linkSlots(originNode, originSlot, targetNode, targetSlot, { onlyIfFree = false } = {}) {
  if (!originNode || !targetNode) return null;
  if (originSlot == null || originSlot < 0 || targetSlot == null || targetSlot < 0) return null;
  const graph = originNode.graph ?? targetNode.graph;
  if (!graph) return null;
  const outInfo = originNode.outputs?.[originSlot];
  const inInfo = targetNode.inputs?.[targetSlot];
  if (!outInfo || !inInfo) return null;

  const LiteGraph = globalThis.LiteGraph;
  if (typeof LiteGraph?.isValidConnection === "function") {
    if (!LiteGraph.isValidConnection(outInfo.type, inInfo.type)) return null;
  }

  // Model Frames adds a wire. Recreate Node deliberately replaces wires.
  if (onlyIfFree) {
    if (originNode.graph !== graph || targetNode.graph !== graph || originNode === targetNode ||
        outInfo.type !== inInfo.type) return null;
    const inputLinkId = () => typeof targetNode.getInputLink === "function"
      ? targetNode.getInputLink(targetSlot)?.id : inInfo.link;
    if (targetNode.isInputConnected?.(targetSlot) || inputLinkId() != null) return null;
    const link = typeof originNode.connectSlots === "function"
      ? originNode.connectSlots(outInfo, targetNode, inInfo)
      : graph.addLink?.(originNode.id, originSlot, targetNode.id, targetSlot);
    return link?.id != null && inputLinkId() === link.id ? link : null;
  }
  return originNode.connectSlots?.(outInfo, targetNode, inInfo) ?? null;
}

function requireLink(ok) {
  if (!ok) throw new Error("Cannot preserve these connections.");
}

function inputId(node, index) {
  return node.getInputLink ? node.getInputLink(index)?.id : node.inputs[index]?.link;
}

function verified(graph, id, from, out, to, input) {
  const link = graph.getLink?.(id) ?? graph.links?.get?.(id) ?? graph.links?.[id];
  return id != null && link?.id === id && link.origin_id === from.id && link.origin_slot === out &&
    link.target_id === to.id && link.target_slot === input && inputId(to, input) === id &&
    graph.getNodeById(from.id) === from && graph.getNodeById(to.id) === to;
}

function mappedSlot(before, after, index) {
  const slot = before[index];
  const unique = slots => slots.filter(s => s.name === slot.name).length === 1;
  requireLink(slot && unique(before) && unique(after));
  const next = after.findIndex(s => s.name === slot.name);
  requireLink(next >= 0 && after[next].type === slot.type);
  return next;
}

// Recreating assigns a new node id. Do not silently orphan saved jumps or
// switch memberships. These references are independent of the wire table.
function checkReferences(node) {
  const id = String(node.id);
  for (const other of node.graph._nodes ?? node.graph.nodes ?? []) {
    const switches = other.properties?.fc_switchboard?.switches;
    const member = switches?.some(s => s.nodes?.some(key => String(key) === id));
    const callout = ["FRAMECRAFT_Callout", "FRAMECRAFT_LinkTile"].includes(other.comfyClass ?? other.type);
    const text = callout && other.widgets?.find(w => w.name === "text")?.value;
    if (member || (text && parseCalloutBlocks(text).flat(2).some(p => p.link === id))) {
      const recovery = "This node is referenced by a switch or callout. Remove that reference before recreating.";
      throw Object.assign(new Error(recovery), { recovery });
    }
  }
}

// Plan from the graph's link table. Modern LiteGraph does not always mirror
// topology into the legacy slot.link / slot.links properties.
export function replaceConnectedNode(node, fresh) {
  const graph = node.graph;
  requireLink(graph?.getNodeById(node.id) === node && !node.ignore_remove && !fresh.graph);
  checkReferences(node);
  const table = graph.links;
  requireLink(table);
  const all = typeof table.values === "function" ? [...table.values()] : Object.values(table);
  const edges = [];
  for (const link of all) {
    const { id, origin_id, origin_slot, target_id, target_slot } = link;
    if (origin_id !== node.id && target_id !== node.id) continue;
    const from = graph.getNodeById(origin_id), to = graph.getNodeById(target_id);
    requireLink(from && to && from !== to && link.parentId == null &&
      verified(graph, id, from, origin_slot, to, target_slot));
    const origin = from === node ? fresh : from;
    const target = to === node ? fresh : to;
    const out = from === node ? mappedSlot(node.outputs, fresh.outputs, origin_slot) : origin_slot;
    const input = to === node ? mappedSlot(node.inputs, fresh.inputs, target_slot) : target_slot;
    requireLink(from.connectSlots && origin.connectSlots && origin.outputs[out] && target.inputs[input]);
    edges.push({ id, from, to, origin_slot, target_slot, origin, out, target, input });
  }
  const ids = new Set(edges.map(e => e.id));
  for (const slot of node.outputs ?? []) for (const id of slot.links ?? []) requireLink(ids.has(id));
  for (const [i] of (node.inputs ?? []).entries()) {
    const id = inputId(node, i);
    requireLink(id == null || ids.has(id));
  }
  // Attach all inputs first. Existing input wires stay on the original until commit.
  edges.sort((a, b) => Number(a.from === node) - Number(b.from === node));
  graph.beforeChange?.();
  try {
    graph.add(fresh);
    requireLink(graph.getNodeById(fresh.id) === fresh);
    for (const edge of edges) {
      const { origin, out, target, input } = edge;
      const link = linkSlots(origin, out, target, input);
      requireLink(verified(graph, link?.id, origin, out, target, input));
      edge.newId = link.id;
    }
    for (const e of edges) requireLink(verified(graph, e.newId, e.origin, e.out, e.target, e.input));
    graph.remove(node);
    requireLink(!graph.getNodeById(node.id));
  } catch (error) {
    if (graph.getNodeById(node.id) !== node) throw error;
    if (graph.getNodeById(fresh.id) === fresh) graph.remove(fresh);
    let restored = true;
    for (const { id, from, to, origin_slot: out, target_slot: input } of edges) {
      if (verified(graph, id, from, out, to, input)) continue;
      try {
        if (inputId(to, input) == null) {
          from.connectSlots(from.outputs[out], to, to.inputs[input], undefined, { requestedId: id });
        }
        if (!verified(graph, id, from, out, to, input)) restored = false;
      } catch { restored = false; }
    }
    if (!restored) {
      const recovery = "Check the original wires and use Undo before saving.";
      throw Object.assign(new Error(recovery), { recovery });
    }
    throw error;
  } finally {
    graph.afterChange?.();
  }
}
