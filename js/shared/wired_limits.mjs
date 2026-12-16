// Pure limit resolver for Float Constant ◈ & Int Constant ◈ when wired to
// downstream inputs (including Reroutes and Subgraphs). Zero DOM/app imports.

const MAX_HOPS = 16;

function linkOf(graph, id) {
  if (id === null || id === undefined || !graph) return null;
  return graph.getLink?.(id) ?? graph.links?.get?.(id) ?? graph.links?.[id] ?? null;
}

export function widgetRange(widget) {
  const options = widget?.options ?? {};
  const min = Number(options.min ?? NaN);
  const max = Number(options.max ?? NaN);
  if (!Number.isFinite(min) && !Number.isFinite(max)) return null;
  const step = Number(options.step2 ?? (options.step ? options.step / 10 : NaN));
  return {
    min: Number.isFinite(min) ? min : -Infinity,
    max: Number.isFinite(max) ? max : Infinity,
    step: Number.isFinite(step) && step > 0 ? step : null,
  };
}

function isNumberWidget(widget) {
  return Boolean(widget) && (widget.type === "number" || widget.type === "slider" || typeof widget.value === "number");
}

function follow(graph, linkId, hops, found) {
  const link = linkOf(graph, linkId);
  if (!link || hops > MAX_HOPS) return;
  const node = graph.getNodeById?.(link.target_id) ?? null;
  if (!node) return;
  if (node.type === "Reroute") {
    for (const id of node.outputs?.[0]?.links ?? []) follow(graph, id, hops + 1, found);
    return;
  }
  const slot = node.inputs?.[link.target_slot];
  const name = slot?.widget?.name ?? slot?.name;
  const widget = name ? node.widgets?.find((entry) => entry.name === name) : null;
  const range = isNumberWidget(widget) ? widgetRange(widget) : null;
  if (range) {
    found.push({ ...range, name: slot?.label ?? slot?.localized_name ?? name, value: Number(widget.value) });
    return;
  }
  const inner = node.subgraph;
  const ids = inner?.inputNode?.slots?.[link.target_slot]?.linkIds ?? inner?.inputs?.[link.target_slot]?.linkIds ?? [];
  for (const id of ids) follow(inner, id, hops + 1, found);
}

export function wiredLimits(node, output = 0) {
  const found = [];
  for (const id of node?.outputs?.[output]?.links ?? []) follow(node.graph, id, 0, found);
  if (!found.length) return null;
  const min = Math.max(...found.map((r) => r.min));
  const max = Math.min(...found.map((r) => r.max));
  if (!(min <= max) || (!Number.isFinite(min) && !Number.isFinite(max))) return null;
  const steps = [...new Set(found.map((r) => r.step).filter(Boolean))];
  return {
    min,
    max,
    step: steps.length === 1 ? steps[0] : null,
    names: [...new Set(found.map((r) => r.name).filter(Boolean))],
    values: found.map((r) => r.value).filter(Number.isFinite),
  };
}

function plainNum(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}

export function limitsLabel(limits) {
  if (!limits) return "";
  const low = Number.isFinite(limits.min) && Math.abs(limits.min) < 1e9;
  const high = Number.isFinite(limits.max) && Math.abs(limits.max) < 1e9;
  const range = low && high ? `${plainNum(limits.min)}\u2013${plainNum(limits.max)}` : low ? `from ${plainNum(limits.min)}` : high ? `up to ${plainNum(limits.max)}` : "";
  if (!range) return "";
  const target = limits.names?.length === 1 ? ` \u00B7 ${limits.names[0]}` : "";
  return `${range}${target}`;
}
