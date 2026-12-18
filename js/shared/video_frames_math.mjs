// Pure frame-formula math for Model Frames ◈ (mirrors nodes/node_video_frames.py).
// Zero DOM or ComfyUI imports so node:test exercises every model preset cleanly.

export const VIDEO_MODEL_SPECS = {
  "MiniMax H3 / Hailuo (24 fps · 17n+5)": {
    fps: 24,
    step: 17,
    offset: 5,
    minFrames: 5,
    maxSeconds: 15,
    formula: "17n + 5",
    presets: [3, 5, 8, 10, 15],
  },
  "MiniMax Hailuo 02 (25 fps)": {
    fps: 25,
    step: 1,
    offset: 0,
    minFrames: 25,
    maxSeconds: 10,
    formula: "exact 25 fps",
    presets: [2, 4, 6, 8, 10],
  },
  "Wan 2.1 / 2.2 (16 fps · 4n+1)": {
    fps: 16,
    step: 4,
    offset: 1,
    minFrames: 5,
    maxSeconds: 15,
    formula: "4n + 1",
    presets: [3, 5, 8, 10, 15],
  },
  "LTX-Video / LTX-2 (24 fps · 8n+1)": {
    fps: 24,
    step: 8,
    offset: 1,
    minFrames: 9,
    maxSeconds: 15,
    formula: "8n + 1",
    presets: [3, 5, 8, 10, 15],
  },
  "HunyuanVideo (24 fps · 4n+1)": {
    fps: 24,
    step: 4,
    offset: 1,
    minFrames: 5,
    maxSeconds: 15,
    formula: "4n + 1",
    presets: [3, 5, 8, 10, 15],
  },
  "CogVideoX (8 fps · 4n+1)": {
    fps: 8,
    step: 4,
    offset: 1,
    minFrames: 9,
    maxSeconds: 15,
    formula: "4n + 1",
    presets: [3, 6, 9, 12, 15],
  },
  "Custom Formula": {
    fps: 24,
    step: 1,
    offset: 0,
    minFrames: 1,
    maxSeconds: 30,
    formula: "step*n + offset",
    presets: [3, 5, 10, 15, 20],
  },
};

export function resolveModelSpec(model, custom = {}) {
  if (model && model !== "Custom Formula" && Object.hasOwn(VIDEO_MODEL_SPECS, model)) {
    return VIDEO_MODEL_SPECS[model];
  }
  const fps = Math.max(1, Number(custom.fps) || 24);
  const step = Math.max(1, Math.round(Number(custom.step) || 1));
  const offset = Math.max(0, Math.round(Number(custom.offset) || 0));
  const maxSeconds = Math.max(0.5, Number(custom.maxSeconds) || 15);
  const minFrames = Math.max(1, offset > 0 ? offset : 1);
  return {
    fps,
    step,
    offset,
    minFrames,
    maxSeconds,
    formula: step === 1 && offset === 0 ? `exact ${fps} fps` : `${step}n + ${offset}`,
    presets: [3, 5, 8, 10, 15].filter((s) => s <= maxSeconds),
  };
}

export function computeModelFrames(model, seconds, snapMode = "nearest", custom = {}) {
  const spec = resolveModelSpec(model, custom);
  const reqSec = Math.max(0.5, Math.min(spec.maxSeconds, Number(seconds) || 0.5));
  const raw = reqSec * spec.fps;
  const kRaw = (raw - spec.offset) / spec.step;
  let k;
  if (snapMode === "ceil") k = Math.ceil(kRaw - 1e-9);
  else if (snapMode === "floor") k = Math.floor(kRaw + 1e-9);
  else k = Math.floor(kRaw + 0.5);

  const frames = Math.max(spec.minFrames, k * spec.step + spec.offset);
  const actualSeconds = frames / spec.fps;
  const maxFrames = Math.max(
    spec.minFrames,
    Math.floor((spec.maxSeconds * spec.fps - spec.offset) / spec.step + 0.5) * spec.step + spec.offset,
  );
  return {
    frames,
    seconds: reqSec,
    actualSeconds,
    fps: spec.fps,
    maxSeconds: spec.maxSeconds,
    maxFrames,
    formula: spec.formula,
    presets: spec.presets,
  };
}

function getLinkRecord(graph, linkId) {
  if (!graph || linkId === null || linkId === undefined) return null;
  return graph.getLink?.(linkId) ?? graph.links?.get?.(linkId) ?? graph.links?.[linkId] ?? null;
}

const LENGTH_NAMES = ["length", "num_frames", "frames", "frame_count"];

function lengthSlotOfNode(node) {
  const inputs = Array.isArray(node?.inputs) ? node.inputs : [];
  for (const preferred of LENGTH_NAMES) {
    const idx = inputs.findIndex((i) => i?.type === "INT" && (i.name === preferred || i.widget?.name === preferred));
    if (idx >= 0) return { slotIndex: idx, slotName: inputs[idx].name || preferred, needsConvert: false };
  }
  const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
  for (const preferred of LENGTH_NAMES) {
    if (inputs.some(i => i?.name === preferred || i?.widget?.name === preferred)) continue;
    const w = widgets.find((entry) => entry?.name === preferred);
    if (!w || !Number.isInteger(w.value)) continue;
    const schema = node.constructor?.nodeData?.input;
    const type = (schema?.required?.[preferred] ?? schema?.optional?.[preferred])?.[0];
    if (type ? type !== "INT" : w.type && !["number", "slider", "INT"].includes(w.type)) continue;
    return { slotIndex: -1, slotName: w.name, widget: w, needsConvert: true };
  }
  return null;
}

function targetPriority(node) {
  const kind = String(node?.comfyClass || node?.type || "");
  if (kind === "MiniMaxH3ReferenceToVideo") return 0;
  if (/MiniMaxH3/i.test(kind)) return 1;
  if (/Wan|LTX|Hunyuan|CogVideo|Empty.*LatentVideo|Video/i.test(kind)) return 2;
  return 3;
}

export function findLengthHookTargets(nodes, excludeNodeId = null) {
  const out = [];
  for (const node of nodes ?? []) {
    if (!node || (excludeNodeId !== null && node.id === excludeNodeId)) continue;
    const hit = lengthSlotOfNode(node);
    if (!hit) continue;
    out.push({
      node,
      slotIndex: hit.slotIndex,
      slotName: hit.slotName,
      widget: hit.widget ?? null,
      needsConvert: hit.needsConvert,
      title: String(node.title || node.getTitle?.() || node.comfyClass || node.type || "Target"),
      priority: targetPriority(node),
    });
  }
  out.sort((a, b) => a.priority - b.priority);
  return out;
}

// Read direct wires in this graph only. A target's local widget is a fallback,
// not the effective value of its linked input.
export function connectedLengthHooks(origin, graph = origin?.graph) {
  if (!graph || !origin || (origin.graph && origin.graph !== graph)) return [];
  const result = [];
  const visit = (target, slotIndex, link, id) => {
    if (!target || (target.graph && target.graph !== graph)) return;
    const input = target.inputs?.[slotIndex];
    if (input?.type !== "INT" || !LENGTH_NAMES.includes(input.name) && !LENGTH_NAMES.includes(input.widget?.name)) return;
    if (!link || String(link.origin_id) !== String(origin.id) || link.origin_slot !== 0 ||
        String(link.target_id) !== String(target.id) || link.target_slot !== slotIndex) return;
    const name = input.widget?.name ?? input.name;
    result.push({
      target, slotIndex, slotName: input.name || name, linkId: id,
      targetTitle: String(target.title || target.getTitle?.() || target.comfyClass || target.type || "Target"),
      widget: target.widgets?.find(w => w.name === name) ?? null,
    });
  };
  if (typeof origin.getOutputNodes === "function") {
    for (const target of new Set(origin.getOutputNodes(0) ?? [])) {
      target.inputs?.forEach((input, index) => {
        if (input?.type !== "INT") return;
        const link = typeof target.getInputLink === "function"
          ? target.getInputLink(index) : getLinkRecord(graph, input.link);
        if (link) visit(target, index, link, link.id);
      });
    }
  } else {
    for (const id of new Set(origin.outputs?.[0]?.links ?? [])) {
      const link = getLinkRecord(graph, id);
      if (!link) continue;
      const target = graph.getNodeById?.(link.target_id);
      if (target?.inputs?.[link.target_slot]?.link === id) visit(target, link.target_slot, link, id);
    }
  }
  return result;
}

export function connectedLengthHook(origin, graph) {
  return connectedLengthHooks(origin, graph)[0] ?? null;
}
