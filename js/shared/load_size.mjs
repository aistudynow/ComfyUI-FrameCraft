// Pure size & crop planning math for Smart Load Image ◈ (mirrors nodes/node_load_image.py & _resize_helpers.py).

export const LOAD_SIZE_MODES = Object.freeze([
  "off",
  "megapixels",
  "longest side",
  "scale",
  "fit inside",
  "crop to fill",
  "crop",
]);

export const LOAD_KEEP_ANCHORS = Object.freeze([
  "top left",
  "top",
  "top right",
  "left",
  "center",
  "right",
  "bottom left",
  "bottom",
  "bottom right",
]);

export const LOAD_CROP_MODES = Object.freeze(["crop to fill", "crop"]);

const whole = (value, fallback) => (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback);

export function snapMultiple(value, multiple) {
  const m = Math.max(1, whole(multiple, 1));
  if (m === 1) return Math.max(1, Math.trunc(value));
  return Math.max(m, Math.round(value / m) * m);
}

function cropStart(spare, keep, low, high) {
  if (spare <= 0) return 0;
  if (keep.includes(low)) return 0;
  if (keep.includes(high)) return spare;
  return Math.floor(spare / 2);
}

export function planLoadSize(sourceWidth, sourceHeight, values = {}) {
  const srcW = whole(sourceWidth, 0);
  const srcH = whole(sourceHeight, 0);
  const size = String(values.size ?? "off");
  if (srcW <= 0 || srcH <= 0 || !LOAD_SIZE_MODES.includes(size)) return null;

  const same = { resizeWidth: srcW, resizeHeight: srcH, cropX: 0, cropY: 0, width: srcW, height: srcH };
  if (size === "off") return same;

  const mult = Math.max(1, whole(values.multiple, 8));
  const boxW = Math.max(1, whole(values.width, 1024));
  const boxH = Math.max(1, whole(values.height, 1024));
  const keep = LOAD_KEEP_ANCHORS.includes(values.keep) ? values.keep : "center";

  if (size === "megapixels") {
    const mp = Number(values.megapixels);
    if (!(mp > 0)) return { resizeWidth: snapMultiple(srcW, mult), resizeHeight: snapMultiple(srcH, mult), cropX: 0, cropY: 0, width: snapMultiple(srcW, mult), height: snapMultiple(srcH, mult) };
    const s = Math.sqrt((mp * 1_048_576) / Math.max(1, srcW * srcH));
    const w = snapMultiple(Math.max(1, Math.round(srcW * s)), mult);
    const h = snapMultiple(Math.max(1, Math.round(srcH * s)), mult);
    return { resizeWidth: w, resizeHeight: h, cropX: 0, cropY: 0, width: w, height: h };
  }

  if (size === "longest side") {
    const edge = whole(values.longest_side, 1024);
    let w = srcW;
    let h = srcH;
    if (edge > 0) {
      if (srcW >= srcH) {
        w = edge;
        h = Math.max(1, Math.round(srcH * (edge / srcW)));
      } else {
        h = edge;
        w = Math.max(1, Math.round(srcW * (edge / srcH)));
      }
    }
    const outW = snapMultiple(w, mult);
    const outH = snapMultiple(h, mult);
    return { resizeWidth: outW, resizeHeight: outH, cropX: 0, cropY: 0, width: outW, height: outH };
  }

  if (size === "scale") {
    const sf = Number(values.scale);
    const w = sf > 0 ? Math.max(1, Math.round(srcW * sf)) : srcW;
    const h = sf > 0 ? Math.max(1, Math.round(srcH * sf)) : srcH;
    const outW = snapMultiple(w, mult);
    const outH = snapMultiple(h, mult);
    return { resizeWidth: outW, resizeHeight: outH, cropX: 0, cropY: 0, width: outW, height: outH };
  }

  if (size === "fit inside") {
    const s = Math.min(boxW / srcW, boxH / srcH);
    const outW = snapMultiple(Math.max(1, Math.round(srcW * s)), mult);
    const outH = snapMultiple(Math.max(1, Math.round(srcH * s)), mult);
    return { resizeWidth: outW, resizeHeight: outH, cropX: 0, cropY: 0, width: outW, height: outH };
  }

  // crop to fill | crop
  let rw = srcW;
  let rh = srcH;
  if (size === "crop to fill") {
    const s = Math.max(boxW / srcW, boxH / srcH);
    rw = Math.max(boxW, Math.round(srcW * s));
    rh = Math.max(boxH, Math.round(srcH * s));
  }
  const cw = Math.min(rw, snapMultiple(boxW, mult));
  const ch = Math.min(rh, snapMultiple(boxH, mult));
  return {
    resizeWidth: rw,
    resizeHeight: rh,
    cropX: cropStart(rw - cw, keep, "left", "right"),
    cropY: cropStart(rh - ch, keep, "top", "bottom"),
    width: cw,
    height: ch,
  };
}

export function sizeText(sourceWidth, sourceHeight, plan) {
  if (!(sourceWidth > 0 && sourceHeight > 0)) return "";
  const from = `${sourceWidth} × ${sourceHeight}`;
  if (!plan || (plan.width === sourceWidth && plan.height === sourceHeight)) return from;
  return `${from} → ${plan.width} × ${plan.height}`;
}

export function changeText(sourceWidth, sourceHeight, plan) {
  if (!plan || !(sourceWidth > 0 && sourceHeight > 0)) return "";
  const parts = [];
  const pct = Math.round((plan.resizeWidth / sourceWidth) * 100);
  if (plan.resizeWidth !== sourceWidth || plan.resizeHeight !== sourceHeight) parts.push(`${pct}% size`);
  const cutW = Math.round(((plan.resizeWidth - plan.width) * sourceWidth) / plan.resizeWidth);
  const cutH = Math.round(((plan.resizeHeight - plan.height) * sourceHeight) / plan.resizeHeight);
  if (cutW > 0 && cutH > 0) parts.push(`cuts ${cutW} × ${cutH} px`);
  else if (cutW > 0) parts.push(`cuts ${cutW} px wide`);
  else if (cutH > 0) parts.push(`cuts ${cutH} px tall`);
  return parts.join(" · ");
}

const SHAPES = [[1, 1], [5, 4], [4, 3], [3, 2], [16, 10], [16, 9], [2, 1], [21, 9]];

export function shapeText(width, height) {
  if (!(width > 0 && height > 0)) return "";
  const wide = width >= height;
  const val = wide ? width / height : height / width;
  const near = SHAPES.find(([a, b]) => Math.abs(val - a / b) <= (a / b) * 0.01);
  if (near) return wide ? `${near[0]}:${near[1]}` : `${near[1]}:${near[0]}`;
  const rounded = Math.round(val * 100) / 100;
  return wide ? `~${rounded}:1` : `~1:${rounded}`;
}

export function keptPart(plan) {
  if (!plan) return { x: 0, y: 0, width: 1, height: 1 };
  return {
    x: plan.cropX / plan.resizeWidth,
    y: plan.cropY / plan.resizeHeight,
    width: Math.min(1, plan.width / plan.resizeWidth),
    height: Math.min(1, plan.height / plan.resizeHeight),
  };
}

export function thumbSizes(sourceWidth, sourceHeight, plan, maxWidth, maxHeight, least = 10) {
  const outW = plan?.width ?? sourceWidth;
  const outH = plan?.height ?? sourceHeight;
  const scale = Math.min(maxWidth / Math.max(sourceWidth, outW), maxHeight / Math.max(sourceHeight, outH));
  const at = (v) => Math.max(least, Math.round(v * scale));
  return { input: [at(sourceWidth), at(sourceHeight)], output: [at(outW), at(outH)] };
}

export function cropSideAt(x, y) {
  const third = (v) => (v < 1 / 3 ? 0 : v < 2 / 3 ? 1 : 2);
  return LOAD_KEEP_ANCHORS[third(y) * 3 + third(x)];
}

export function stepFile(files, current, delta) {
  const list = (Array.isArray(files) ? files : []).filter((n) => n !== "" && n != null);
  if (!list.length) return null;
  const idx = list.indexOf(current);
  if (idx < 0) return delta < 0 ? list[list.length - 1] : list[0];
  if (list.length === 1) return null;
  return list[(idx + (delta < 0 ? -1 : 1) + list.length) % list.length];
}

export function placeText(files, current) {
  const list = (Array.isArray(files) ? files : []).filter((n) => n !== "" && n != null);
  if (!list.length) return "";
  const idx = list.indexOf(current);
  return `${idx < 0 ? "–" : idx + 1} / ${list.length}`;
}

export function mediaViewQuery(value, defaultFolder = "input") {
  let raw = String(value ?? "").replace(/\\/g, "/").trim();
  let type = defaultFolder;
  const match = raw.match(/\s+\[(input|output|temp)\]$/i);
  if (match) {
    type = match[1].toLowerCase();
    raw = raw.slice(0, match.index);
  }
  const slash = raw.lastIndexOf("/");
  const subfolder = slash >= 0 ? raw.slice(0, slash) : "";
  const filename = slash >= 0 ? raw.slice(slash + 1) : raw;
  const params = new URLSearchParams({ filename, type });
  if (subfolder) params.set("subfolder", subfolder);
  return params.toString();
}
