// Friendly color schemes for FrameCraft nodes. Pure logic, zero DOM/app imports.

export const NODE_COLOR_SCHEMES = [
  { name: "FrameCraft Indigo", colors: { title: "#2b3561", body: "#171a26" } },
  { name: "Sunrise Coral", colors: { title: "#542a3b", body: "#1f161d" } },
  { name: "Forest Mint", colors: { title: "#1e4238", body: "#141f1c" } },
  { name: "Ocean Cobalt", colors: { title: "#1d3a5c", body: "#131c29" } },
  { name: "Warm Graphite", colors: { title: "#2e3038", body: "#1b1c21" } },
  { name: "Theme default", colors: null },
];

export const DEFAULT_SCHEME = NODE_COLOR_SCHEMES[0].name;
export const CUSTOM_SCHEME = "Custom";
export const SCHEME_NAMES = [...NODE_COLOR_SCHEMES.map((s) => s.name), CUSTOM_SCHEME];

const normalize = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");

export function normalizeHexColor(value) {
  const raw = normalize(value).replace(/^#/, "");
  const match = /^([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(raw);
  return match ? `#${match[1]}` : null;
}

export function deriveBody(hex) {
  const title = normalizeHexColor(hex);
  if (!title) return null;
  const rgb = parseInt(title.slice(1), 16);
  const channels = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff];
  let body = channels.map((c) => Math.round(c * 0.35 + 0x1e * 0.65));
  const sep = Math.max(...body.map((v, i) => Math.abs(v - channels[i])));
  if (sep < 12) {
    body = channels.map((c) => Math.min(255, c + 14));
  }
  const packed = (body[0] << 16) | (body[1] << 8) | body[2];
  return `#${packed.toString(16).padStart(6, "0")}`;
}

export function customColors(titleHex) {
  const title = normalizeHexColor(titleHex);
  return title ? { title, body: deriveBody(title) } : null;
}

export function schemeColors(name, customTitle) {
  if (name === CUSTOM_SCHEME) return customColors(customTitle);
  return NODE_COLOR_SCHEMES.find((s) => s.name === name)?.colors ?? null;
}

export function titleInk(hex) {
  const match = /^#([0-9a-f]{6})$/.exec(normalize(hex));
  if (!match) return "#ffffff";
  const rgb = parseInt(match[1], 16);
  const lum = (0.299 * ((rgb >> 16) & 0xff) + 0.587 * ((rgb >> 8) & 0xff) + 0.114 * (rgb & 0xff)) / 255;
  return lum > 0.6 ? "#14161f" : "#f8fafc";
}

export function collectGraphNodes(graph, visited = new Set()) {
  if (!graph || visited.has(graph)) return [];
  visited.add(graph);
  const nodes = Array.isArray(graph) ? graph : graph._nodes || graph.nodes || [];
  const collected = [];
  for (const node of nodes) {
    if (!node) continue;
    collected.push(node);
    if (node.subgraph) collected.push(...collectGraphNodes(node.subgraph, visited));
  }
  return collected;
}

export function shouldRecolor(current, previousColors) {
  const color = normalize(current?.color);
  const bgcolor = normalize(current?.bgcolor);
  if (!previousColors) return !color && !bgcolor;
  return color === normalize(previousColors.title) && bgcolor === normalize(previousColors.body);
}
