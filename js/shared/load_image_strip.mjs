// Responsive file stepper, live dimension readout, and kept-area crop preview for Smart Load Image ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { notifyChange } from "./index.mjs";
import { commitWidgetValue, comboValues } from "./card_math.mjs";
import {
  LOAD_CROP_MODES,
  changeText,
  cropSideAt,
  keptPart,
  mediaViewQuery,
  placeText,
  planLoadSize,
  shapeText,
  sizeText,
  stepFile,
  thumbSizes,
} from "./load_size.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, THEME as T } from "./theme.mjs";

const CSS_ID = "fc-load-strip-css";
const SIZES_KEPT = 200;
const sizes = new Map();

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-load-strip{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;height:100%;min-width:0;overflow:hidden;font:500 11px/1 ${FONT_UI};color:${T.label}}
.fc-load-step{flex:none;width:26px;height:100%;padding:0;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.inkSoft};font:600 11px/1 ${FONT_UI};cursor:pointer;user-select:none;transition:background-color .12s,color .12s}
.fc-load-step:hover:not(:disabled){background:${T.brand};color:${T.onBrand}}
.fc-load-step:focus-visible{outline:2px solid ${T.brand};outline-offset:1px}
.fc-load-step:disabled{opacity:.4;cursor:default}
.fc-load-place{flex:none;color:${T.faint};font:600 10.5px/1 ${FONT_MONO};font-variant-numeric:tabular-nums;white-space:nowrap;user-select:none}
.fc-load-size{flex:1 1 0;min-width:0;overflow:hidden;text-align:right;white-space:nowrap;text-overflow:ellipsis;color:${T.inkSoft};font:600 11px/1 ${FONT_MONO};font-variant-numeric:tabular-nums}
.fc-load-size b{color:${T.brandInk};font-weight:700}
.fc-load-size i{color:${T.faint};font-style:normal;margin:0 4px}
.fc-load-view{box-sizing:border-box;flex:1 1 auto;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;font:500 10.5px/1.25 ${FONT_UI};color:${T.faint}}
.fc-load-stage{position:relative;flex:1 1 auto;width:100%;height:100%;min-width:0;min-height:96px;border:1px solid rgba(255,255,255,.06);border-radius:${RADIUS_CONTROL}px;background:#07090d;overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-load-full{display:block;max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain}
.fc-load-msg{padding:10px 12px;color:${T.faint};font:500 11px/1.35 ${FONT_UI};text-align:center;word-break:break-word}
.fc-load-view.crop .fc-load-stage{display:none}
.fc-load-view.stage .fc-load-thumb,.fc-load-view.stage .fc-load-note{display:none}
.lg-node:has(.fc-load-strip) .lg-node-content{display:none!important}
.fc-load-thumb{position:relative;flex:none;overflow:hidden;border-radius:3px;background-color:${T.fill};background-repeat:no-repeat}
.fc-load-thumb.in{background-size:100% 100%}
.fc-load-thumb.in.pick{cursor:pointer}
.fc-load-thumb.out{outline:1px solid ${T.brand};outline-offset:0}
.fc-load-kept{position:absolute;box-sizing:border-box;border:1px solid ${T.brand};box-shadow:0 0 0 400px rgba(8,10,18,.68);pointer-events:none}
.fc-load-note{flex:0 1 auto;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center;user-select:none}
.fc-load-note b{color:${T.inkSoft};font:600 10.5px/1.2 ${FONT_MONO};font-variant-numeric:tabular-nums;white-space:nowrap}
.fc-load-note span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
`;
  document.head.append(s);
}

const failedFiles = new Set();

const viewUrl = (value, bust = false) => {
  const q = mediaViewQuery(value);
  return api.apiURL(`/view?${q}${bust ? `&t=${Date.now()}` : ""}`);
};

function readSize(file, done) {
  const known = sizes.get(file);
  if (known) return known;
  const img = new Image();
  let retried = false;
  img.onload = () => {
    failedFiles.delete(file);
    if (sizes.size >= SIZES_KEPT) sizes.delete(sizes.keys().next().value);
    sizes.set(file, { width: img.naturalWidth, height: img.naturalHeight });
    done(false);
  };
  img.onerror = () => {
    if (!retried) {
      retried = true;
      setTimeout(() => { img.src = viewUrl(file, true); }, 450);
      return;
    }
    failedFiles.add(file);
    done(true);
  };
  img.src = viewUrl(file);
  return null;
}

const THUMB_HEIGHT = 66;

export function loadImageStrip(node) {
  ensureCss();
  const root = document.createElement("div");
  root.className = "fc-load-strip";
  const imageW = () => node.widgets?.find((w) => w.name === "image") ?? null;
  const linked = () => {
    const slot = node.inputs?.find((inp) => inp?.widget?.name === "image" || inp?.name === "image");
    return slot?.link != null;
  };
  let last = {};

  const step = (delta, label, title) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fc-load-step";
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const widget = imageW();
      if (!widget) return;
      const next = stepFile(comboValues(widget), widget.value, delta);
      if (next === null || next === widget.value) return;
      commitWidgetValue(node, widget, next, app.canvas);
      notifyChange();
      node.setDirtyCanvas?.(true, true);
    });
    root.append(btn);
    return btn;
  };

  const back = step(-1, "◀", "Previous image in the input folder");
  const nextBtn = step(1, "▶", "Next image in the input folder");
  const place = document.createElement("span");
  place.className = "fc-load-place";
  place.title = "Position in the input folder list";
  const size = document.createElement("span");
  size.className = "fc-load-size";
  root.append(place, size);

  const sync = (values = last) => {
    last = values;
    const widget = imageW();
    const files = comboValues(widget);
    const file = String(values.image ?? widget?.value ?? "");
    place.textContent = placeText(files, file);
    const stuck = linked() || stepFile(files, file, 1) === null;
    back.disabled = stuck;
    nextBtn.disabled = stuck;

    const source = file ? readSize(file, (err) => {
      if (String(last.image ?? imageW()?.value ?? "") === file) sync();
      if (err) size.textContent = "missing";
    }) : null;
    size.replaceChildren();
    if (!source) {
      if (file && failedFiles.has(file)) size.textContent = "missing";
      size.title = "";
      return;
    }
    const plan = planLoadSize(source.width, source.height, values);
    const text = sizeText(source.width, source.height, plan);
    const [from, to] = text.split(" → ");
    size.append(from);
    if (to) {
      const arrow = document.createElement("i");
      arrow.textContent = "→";
      const out = document.createElement("b");
      out.textContent = to;
      size.append(arrow, out);
    } else {
      const ratio = shapeText(source.width, source.height);
      if (ratio) {
        const dot = document.createElement("i");
        dot.textContent = "·";
        size.append(dot, ratio);
      }
    }
    size.title = to ? `Source: ${from} · Output: ${to}` : `Output matches source (${from})`;
  };

  return { element: root, sync };
}

export function loadImagePreview(node) {
  ensureCss();
  const root = document.createElement("div");
  root.className = "fc-load-view stage";
  const stage = document.createElement("div");
  stage.className = "fc-load-stage";
  const fullImg = document.createElement("img");
  fullImg.className = "fc-load-full";
  fullImg.alt = "";
  const msg = document.createElement("div");
  msg.className = "fc-load-msg";
  stage.append(fullImg, msg);

  const input = document.createElement("div");
  input.className = "fc-load-thumb in";
  const kept = document.createElement("div");
  kept.className = "fc-load-kept";
  input.append(kept);
  const note = document.createElement("div");
  note.className = "fc-load-note";
  const output = document.createElement("div");
  output.className = "fc-load-thumb out";
  root.append(stage, input, note, output);
  let last = {};
  let loadedUrl = "";
  let retryCount = 0;

  fullImg.addEventListener("load", () => {
    fullImg.style.display = "block";
    msg.style.display = "none";
  });
  fullImg.addEventListener("error", () => {
    const file = String(last.image ?? node.widgets?.find((w) => w.name === "image")?.value ?? "");
    if (!file) return;
    if (retryCount < 1) {
      retryCount += 1;
      setTimeout(() => { fullImg.src = viewUrl(file, true); }, 500);
      return;
    }
    fullImg.style.display = "none";
    msg.textContent = `Not found in input folder: ${file}`;
    msg.style.display = "block";
  });

  const keepW = () => node.widgets?.find((w) => w.name === "keep") ?? null;
  const keepLinked = () => node.inputs?.find((inp) => inp?.widget?.name === "keep")?.link != null;

  for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
    input.addEventListener(evtName, (e) => {
      if (input.classList.contains("pick")) e.stopPropagation();
    });
  }
  input.addEventListener("click", (e) => {
    e.stopPropagation();
    const widget = keepW();
    if (!widget || !input.classList.contains("pick")) return;
    const box = input.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    const next = cropSideAt((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
    if (next === widget.value) return;
    commitWidgetValue(node, widget, next, app.canvas);
    notifyChange();
    node.setDirtyCanvas?.(true, true);
  });

  const line = (tag, text) => {
    const item = document.createElement(tag);
    item.textContent = text;
    return item;
  };

  const sync = (values = last) => {
    last = values;
    const imageW = node.widgets?.find((w) => w.name === "image") ?? null;
    const file = String(values.image ?? imageW?.value ?? "");
    const sizingOff = String(values.size ?? "off") === "off";
    root.classList.toggle("stage", sizingOff);
    root.classList.toggle("crop", !sizingOff);

    if (sizingOff) {
      root.style.visibility = file ? "" : "hidden";
      if (!file) {
        fullImg.removeAttribute("src");
        loadedUrl = "";
        return;
      }
      const url = viewUrl(file);
      if (loadedUrl !== url) {
        loadedUrl = url;
        retryCount = 0;
        fullImg.style.display = "none";
        msg.textContent = `Loading ${file}...`;
        msg.style.display = "block";
        fullImg.src = url;
      }
      return;
    }

    const source = file ? readSize(file, () => {
      if (String(last.image ?? node.widgets?.find((w) => w.name === "image")?.value ?? "") === file) sync();
    }) : null;
    const plan = source ? planLoadSize(source.width, source.height, values) : null;
    root.style.visibility = plan ? "" : "hidden";
    if (!plan) return;

    const thumbW = Math.min(108, Math.max(72, Math.round((root.clientWidth || 300) * 0.26)));
    const thumbH = Math.min(112, Math.max(52, (root.clientHeight || THUMB_HEIGHT) - 8));
    const picture = `url(${JSON.stringify(viewUrl(file))})`;
    const dims = thumbSizes(source.width, source.height, plan, thumbW, thumbH);
    const part = keptPart(plan);

    Object.assign(input.style, {
      width: `${dims.input[0]}px`,
      height: `${dims.input[1]}px`,
      backgroundImage: picture,
    });
    Object.assign(kept.style, {
      left: `${part.x * 100}%`,
      top: `${part.y * 100}%`,
      width: `${part.width * 100}%`,
      height: `${part.height * 100}%`,
    });

    const spareW = plan.resizeWidth - plan.width;
    const spareH = plan.resizeHeight - plan.height;
    Object.assign(output.style, {
      width: `${dims.output[0]}px`,
      height: `${dims.output[1]}px`,
      backgroundImage: picture,
      backgroundSize: `${(plan.resizeWidth / plan.width) * 100}% ${(plan.resizeHeight / plan.height) * 100}%`,
      backgroundPosition: `${spareW > 0 ? (plan.cropX / spareW) * 100 : 0}% ${spareH > 0 ? (plan.cropY / spareH) * 100 : 0}%`,
    });

    const picks = LOAD_CROP_MODES.includes(values.size) && !keepLinked();
    input.classList.toggle("pick", picks);
    input.title = picks
      ? "Source image (lit box is kept) — click anywhere to move crop anchor"
      : "Source image (lit region is kept)";
    output.title = "Output frame preview";

    const from = shapeText(source.width, source.height);
    const to = shapeText(plan.width, plan.height);
    const change = changeText(source.width, source.height, plan);
    note.replaceChildren(
      line("b", from === to ? from : `${from} → ${to}`),
      ...(change ? change.split(" · ").map((text) => line("span", text)) : [line("span", "no change")]),
    );
  };

  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => sync());
    ro.observe(root);
  }

  return { element: root, sync, dispose: () => ro?.disconnect() };
}
