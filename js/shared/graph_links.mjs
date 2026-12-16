// Slot-name based graph linking utilities. Uses graph.addLink instead of index-based connect.

export function linkSlots(originNode, originSlot, targetNode, targetSlot) {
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

  if (typeof targetNode.disconnectInput === "function" && inInfo.link != null) {
    targetNode.disconnectInput(targetSlot);
  }
  if (typeof graph.addLink === "function") {
    return graph.addLink(originNode.id, originSlot, targetNode.id, targetSlot);
  }
  if (typeof LiteGraph?.LLink === "function") {
    const id = ++graph.last_link_id;
    const link = new LiteGraph.LLink(id, outInfo.type, originNode.id, originSlot, targetNode.id, targetSlot);
    graph.links[id] = link;
    outInfo.links ??= [];
    outInfo.links.push(id);
    inInfo.link = id;
    return link;
  }
  return null;
}

export function snapshotLinks(node, graph) {
  const g = graph ?? node?.graph;
  const linksMap = g?.links;
  const getLink = (id) => (linksMap instanceof Map ? linksMap.get(id) : linksMap?.[id]);
  const inputs = [];
  for (let i = 0; i < (node?.inputs?.length ?? 0); i += 1) {
    const slot = node.inputs[i];
    if (slot?.link == null) continue;
    const link = getLink(slot.link);
    if (link) inputs.push({ slot: i, name: slot.name, originId: link.origin_id, originSlot: link.origin_slot });
  }
  const outputs = [];
  for (let i = 0; i < (node?.outputs?.length ?? 0); i += 1) {
    const slot = node.outputs[i];
    const targets = [];
    for (const id of slot?.links ?? []) {
      const link = getLink(id);
      if (link) targets.push({ nodeId: link.target_id, slot: link.target_slot });
    }
    if (targets.length) outputs.push({ slot: i, name: slot.name, targets });
  }
  return { inputs, outputs };
}

export function restoreOutputLinks(node, outputs, graph) {
  const g = graph ?? node?.graph;
  if (!g) return;
  for (const out of outputs ?? []) {
    for (const target of out.targets ?? []) {
      const targetNode = g.getNodeById?.(target.nodeId);
      if (targetNode) linkSlots(node, out.slot, targetNode, target.slot);
    }
  }
}
