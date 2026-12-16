// Pure graph-group & switch state logic behind Flow Switchboard ◈.
// Handles both plain Arrays and LiteGraph Float32Arrays across Classic & Nodes 2.0.
// Zero DOM or ComfyUI imports so Node tests can verify every rule directly.

export const MODE_ALWAYS = 0;
export const MODE_NEVER = 2;
export const MODE_BYPASS = 4;

export const DEFAULT_CONFIG = Object.freeze({
  offMode: "bypass",
  exclusive: false,
  switches: Object.freeze([]),
});

export function cleanOffMode(value) {
  return value === "mute" ? "mute" : "bypass";
}

export function cleanTitle(value, fallback = "Switch") {
  const txt = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return txt ? txt.slice(0, 80) : fallback;
}

function isArrayLike(v, minLen = 2) {
  return v != null && typeof v !== "string" && typeof v.length === "number" && v.length >= minLen;
}

function usableRect(rect) {
  return (
    isArrayLike(rect, 4)
    && [0, 1, 2, 3].every((i) => Number.isFinite(Number(rect[i])))
    && (Number(rect[2]) > 0 || Number(rect[3]) > 0)
  );
}

function toBoundsObj(rect) {
  return { x: Number(rect[0]), y: Number(rect[1]), w: Number(rect[2]), h: Number(rect[3]) };
}

export function getGroupBounds(group) {
  if (!group || typeof group !== "object") return null;
  for (const r of [group.boundingRect, group._bounding, group.bounding]) {
    if (usableRect(r)) return toBoundsObj(r);
  }
  const pos = isArrayLike(group.pos, 2) ? group.pos : isArrayLike(group._pos, 2) ? group._pos : null;
  const size = isArrayLike(group.size, 2) ? group.size : isArrayLike(group._size, 2) ? group._size : null;
  if (pos && size) {
    const x = Number(pos[0]);
    const y = Number(pos[1]);
    const w = Number(size[0]);
    const h = Number(size[1]);
    if ([x, y, w, h].every(Number.isFinite) && (w > 0 || h > 0)) return { x, y, w, h };
  }
  return null;
}

export function getNodeBounds(node, titleHeight = 30, collapsedWidth = 80) {
  if (!node || typeof node !== "object") return null;
  if (usableRect(node.boundingRect)) return toBoundsObj(node.boundingRect);
  const pos = isArrayLike(node.pos, 2) ? node.pos : isArrayLike(node._pos, 2) ? node._pos : null;
  const size = isArrayLike(node.size, 2) ? node.size : isArrayLike(node._size, 2) ? node._size : null;
  if (!pos) return null;
  const bar = node.title_mode === 1 || node.title_mode === 2 ? 0 : titleHeight;
  const x = Number(pos[0]) || 0;
  const y = (Number(pos[1]) || 0) - bar;
  if (node.flags?.collapsed) {
    return { x, y, w: Number(node._collapsed_width) || collapsedWidth, h: titleHeight };
  }
  const nw = size ? Math.max(40, Number(size[0]) || 0) : 160;
  const nh = size ? Math.max(20, Number(size[1]) || 0) : 60;
  return { x, y, w: nw, h: nh + bar };
}

export function isNodeInsideGroup(node, group, excludeNodeId = null) {
  if (!node || (excludeNodeId != null && node.id === excludeNodeId)) return false;
  const gb = getGroupBounds(group);
  const nb = getNodeBounds(node);
  if (gb && nb) {
    const cx = nb.x + nb.w * 0.5;
    const cy = nb.y + nb.h * 0.5;
    if (cx >= gb.x && cx < gb.x + gb.w && cy >= gb.y && cy < gb.y + gb.h) {
      return true;
    }
  }
  const groupNodes = group?._nodes ?? group?.nodes;
  if (isArrayLike(groupNodes, 1)) {
    for (const n of groupNodes) {
      if (n === node || (n?.id != null && n.id === node.id)) return true;
    }
  }
  return false;
}

export function getGraphGroups(graph) {
  return [...(graph?.groups ?? graph?._groups ?? [])].filter(Boolean);
}

export function getGraphNodes(graph) {
  return [...(graph?.nodes ?? graph?._nodes ?? [])].filter(Boolean);
}

export function sortGroupsForCanvas(groups) {
  return [...(Array.isArray(groups) ? groups : [])]
    .filter(Boolean)
    .sort((a, b) => {
      const ba = getGroupBounds(a);
      const bb = getGroupBounds(b);
      if (ba && bb) {
        const bandA = Math.round(ba.y / 120);
        const bandB = Math.round(bb.y / 120);
        if (bandA !== bandB) return bandA - bandB;
        if (Math.abs(ba.x - bb.x) > 16) return ba.x - bb.x;
        return ba.y - bb.y;
      }
      return String(a.title ?? "").localeCompare(String(b.title ?? ""));
    });
}

export function resolveLiveGroup(graph, { groupId = null, groupTitle = "" } = {}) {
  const groups = getGraphGroups(graph);
  if (groupId != null) {
    const byId = groups.find((g) => g && g.id != null && String(g.id) === String(groupId));
    if (byId) return byId;
  }
  const needle = cleanTitle(groupTitle, "");
  if (needle) {
    return groups.find((g) => g && cleanTitle(g.title, "") === needle) ?? null;
  }
  return null;
}

export function findGroupMembers(graph, sw, excludeNodeId = null) {
  const group = resolveLiveGroup(graph, sw);
  if (!group) return [];
  if (typeof group.recomputeInsideNodes === "function") {
    try { group.recomputeInsideNodes(); } catch {}
  }
  const allNodes = getGraphNodes(graph);
  const byBounds = allNodes.filter((n) => isNodeInsideGroup(n, group, excludeNodeId));
  if (byBounds.length > 0) return byBounds;
  const cached = group._nodes ?? group.nodes;
  if (isArrayLike(cached, 1)) {
    return [...cached].filter((n) => n && n.id !== excludeNodeId);
  }
  return [];
}

export function findSwitchMembers(graph, sw, excludeNodeId = null) {
  if (!sw || typeof sw !== "object") return [];
  if (sw.kind === "group") {
    return findGroupMembers(graph, sw, excludeNodeId);
  }
  const ids = new Set((Array.isArray(sw.nodes) ? sw.nodes : []).map((id) => String(id)));
  return getGraphNodes(graph).filter((n) => n && n.id !== excludeNodeId && ids.has(String(n.id)));
}

export function summarizeSwitchState(members) {
  if (!Array.isArray(members) || members.length === 0) return "empty";
  const allOn = members.every((n) => (n.mode ?? MODE_ALWAYS) === MODE_ALWAYS);
  if (allOn) return "on";
  const allOff = members.every((n) => (n.mode ?? MODE_ALWAYS) !== MODE_ALWAYS);
  return allOff ? "off" : "mixed";
}

export function cleanSwitchEntry(raw, idx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `sw_${idx}`;
  if (raw.kind === "group" || raw.groupId != null || raw.groupTitle) {
    const groupTitle = cleanTitle(raw.groupTitle ?? raw.title, `Group ${idx + 1}`);
    const title = cleanTitle(raw.title, groupTitle);
    const groupId = raw.groupId ?? null;
    return { id, kind: "group", title, groupId, groupTitle };
  }
  const nodes = Array.isArray(raw.nodes)
    ? [...new Set(raw.nodes.filter((v) => v !== null && v !== undefined && v !== ""))]
    : [];
  const title = cleanTitle(raw.title, `Switch ${idx + 1}`);
  return { id, kind: "nodes", title, nodes };
}

export function cleanSwitchConfig(raw) {
  const cfg = raw && typeof raw === "object" ? raw : {};
  const seenIds = new Set();
  const switches = [];
  for (const [idx, item] of (Array.isArray(cfg.switches) ? cfg.switches : []).entries()) {
    const entry = cleanSwitchEntry(item, idx);
    if (!entry) continue;
    let id = entry.id;
    while (seenIds.has(id)) id = `${entry.id}_${idx}_${seenIds.size}`;
    seenIds.add(id);
    entry.id = id;
    switches.push(entry);
  }
  return {
    offMode: cleanOffMode(cfg.offMode),
    exclusive: Boolean(cfg.exclusive),
    switches,
  };
}

export function removeSwitchById(raw, switchId) {
  const cfg = cleanSwitchConfig(raw);
  return cleanSwitchConfig({
    ...cfg,
    switches: cfg.switches.filter((sw) => sw.id !== switchId),
  });
}

export function isGroupObject(item) {
  if (!item || typeof item !== "object") return false;
  const Group = globalThis.LiteGraph?.LGraphGroup;
  if (Group && item instanceof Group) return true;
  if (isArrayLike(item.inputs, 0) || isArrayLike(item.outputs, 0)) return false;
  return Boolean(getGroupBounds(item) || typeof item.recomputeInsideNodes === "function");
}

export function collectCanvasSelection(canvas, graph, excludeNodeId = null) {
  const items = Array.from(canvas?.selectedItems ?? []);
  const selectedGroup =
    (isGroupObject(canvas?.selected_group) ? canvas.selected_group : null)
    ?? items.find((item) => isGroupObject(item))
    ?? getGraphGroups(graph).find((g) => g?.selected)
    ?? null;

  if (selectedGroup) {
    const groupTitle = cleanTitle(selectedGroup.title, "Group");
    return {
      kind: "group",
      title: groupTitle,
      groupId: selectedGroup.id ?? null,
      groupTitle,
    };
  }

  const nodeMap = new Map();
  for (const item of items) {
    if (item && !isGroupObject(item) && item.id != null && item.id !== excludeNodeId) {
      nodeMap.set(String(item.id), item);
    }
  }
  for (const n of Object.values(canvas?.selected_nodes ?? {})) {
    if (n && n.id != null && n.id !== excludeNodeId) {
      nodeMap.set(String(n.id), n);
    }
  }

  const nodes = [...nodeMap.values()];
  if (nodes.length > 0) {
    const title = nodes.length === 1
      ? cleanTitle(nodes[0].title || nodes[0].type, "Node")
      : `Selection (${nodes.length} nodes)`;
    return {
      kind: "nodes",
      title,
      nodes: nodes.map((n) => n.id),
    };
  }
  return null;
}

export function hasMatchingSwitch(switches, candidate) {
  if (!candidate) return false;
  return switches.some((sw) => {
    if (candidate.kind === "group" && sw.kind === "group") {
      if (candidate.groupId != null && sw.groupId != null && String(candidate.groupId) === String(sw.groupId)) {
        return true;
      }
      return cleanTitle(sw.groupTitle, "") === cleanTitle(candidate.groupTitle, "");
    }
    if (candidate.kind === "nodes" && sw.kind === "nodes") {
      const a = [...(sw.nodes ?? [])].map(String).sort().join(",");
      const b = [...(candidate.nodes ?? [])].map(String).sort().join(",");
      return a !== "" && a === b;
    }
    return false;
  });
}
