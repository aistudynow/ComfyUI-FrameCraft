// Interactive visual Transform stage on Image Stage Transform ◈ (crop, pad, rotate, aspect presets).

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-transform-css";
const RATIOS = [
  { label: "Free", w: 0, h: 0 },
  { label: "1:1", w: 1, h: 1 },
  { label: "4:3", w: 4, h: 3 },
  { label: "3:2", w: 3, h: 2 },
  { label: "16:9", w: 16, h: 9 },
  { label: "9:16", w: 9, h: 16 },
];

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-xform{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;font:11.5px ${FONT_UI};color:${T.inkSoft};background:${T.card}}
.fc-xform-top{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px}
.fc-xform-info{color:${T.brandInk};font:600 11px ${FONT_UI};font-variant-numeric:tabular-nums}
.fc-xform-chips{flex:none;display:flex;gap:4px;flex-wrap:wrap}
.fc-xform-chip{height:22px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:999px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-xform-chip.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-xform-stage{position:relative;flex:1 1 auto;min-height:170px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-xform-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
.fc-xform-row{flex:none;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;align-items:center}
.fc-xform-mini{display:flex;flex-direction:column;gap:2px}
.fc-xform-mini span{color:${T.faint};font:600 9.5px ${FONT_UI};text-transform:uppercase;letter-spacing:.04em}
.fc-xform-btn{height:22px;padding:0 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.coralSoft};color:${T.coralInk};font:600 10.5px ${FONT_UI};cursor:pointer}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.TransformStage",
  beforeRegisterNodeDef(nodeType, nodeData) {
    const isVideo = nodeData?.name === "FRAMECRAFT_VideoTransformFrame" || nodeData?.name === "FRAMECRAFT_VideoTransformClip";
    if (nodeData?.name !== "FRAMECRAFT_ImageTransform" && !isVideo) return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const hiddenNames = [
        "rotation_degrees", "crop_x", "crop_y", "crop_width", "crop_height",
        "pad_left", "pad_top", "pad_right", "pad_bottom", "feather", "canvas_multiple", "fill_color",
        "resize_to_megapixels", "megapixels", "resize_method", "resolution_steps", "stitch_blend", "stitch_grow", "keep_see_through",
      ];
      for (const n of hiddenNames) hideWidget(this.widgets?.find((w) => w.name === n));
      const getW = (n) => this.widgets?.find((w) => w.name === n);
      const setW = (n, v) => { const w = getW(n); if (w) { w.value = v; w.callback?.(v); } };

      const root = document.createElement("div");
      root.className = "fc-xform";

      const top = document.createElement("div");
      top.className = "fc-xform-top";
      const info = document.createElement("span");
      info.className = "fc-xform-info";
      info.textContent = isVideo ? "Pick video to stage" : "Drop or select image";
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "fc-xform-btn";
      resetBtn.textContent = "Reset";
      top.append(info, resetBtn);

      const chips = document.createElement("div");
      chips.className = "fc-xform-chips";
      let activeRatio = "Free";

      const stage = document.createElement("div");
      stage.className = "fc-xform-stage";
      const canvas = document.createElement("canvas");
      stage.append(canvas);

      const grid = document.createElement("div");
      grid.className = "fc-xform-row";
      const controls = {};
      const makeField = (label, name, opts) => {
        const wrap = document.createElement("div");
        wrap.className = "fc-xform-mini";
        const lbl = document.createElement("span");
        lbl.textContent = label;
        const scrub = makeScrubInput({
          value: Number(getW(name)?.value || 0),
          ...opts,
          onChange: (v) => { setW(name, opts.decimals ? v : Math.round(v)); redraw(); },
          onSettle: () => notifyChange(),
        });
        scrub.root.style.width = "100%";
        wrap.append(lbl, scrub.root);
        grid.append(wrap);
        controls[name] = scrub;
      };
      makeField("Rotate", "rotation_degrees", { min: -180, max: 180, step: 1, fineStep: 0.1, decimals: 1, unit: "°" });
      makeField("Pad L/R", "pad_left", { min: 0, max: 4096, step: 8, decimals: 0, unit: "px" });
      makeField("Pad T/B", "pad_top", { min: 0, max: 4096, step: 8, decimals: 0, unit: "px" });
      makeField("Feather", "feather", { min: 0, max: 256, step: 2, decimals: 0, unit: "px" });

      let loadedImg = null;

      const redraw = () => {
        const w = stage.clientWidth || 320;
        const h = stage.clientHeight || 200;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);

        const imgW = loadedImg?.naturalWidth || 1024;
        const imgH = loadedImg?.naturalHeight || 1024;
        const pl = Number(getW("pad_left")?.value || 0);
        const pr = Number(getW("pad_right")?.value || 0);
        const pt = Number(getW("pad_top")?.value || 0);
        const pb = Number(getW("pad_bottom")?.value || 0);
        const rot = Number(getW("rotation_degrees")?.value || 0);
        const totW = imgW + pl + pr;
        const totH = imgH + pt + pb;
        info.textContent = loadedImg ? `${imgW}×${imgH} → ${totW}×${totH}` : "Select an image above";

        const scale = Math.min((w - 28) / Math.max(1, totW), (h - 28) / Math.max(1, totH));
        const ox = (w - totW * scale) / 2;
        const oy = (h - totH * scale) / 2;

        // Draw padded canvas background
        ctx.fillStyle = String(getW("fill_color")?.value || "#000000");
        ctx.fillRect(ox, oy, totW * scale, totH * scale);

        if (loadedImg) {
          ctx.save();
          ctx.translate(ox + (pl + imgW / 2) * scale, oy + (pt + imgH / 2) * scale);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.drawImage(loadedImg, (-imgW / 2) * scale, (-imgH / 2) * scale, imgW * scale, imgH * scale);
          ctx.restore();
        }

        // Draw friendly warm coral pad frame & indigo inner image outline
        ctx.strokeStyle = T.warm;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox, oy, totW * scale, totH * scale);
        ctx.strokeStyle = T.brand;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(ox + pl * scale, oy + pt * scale, imgW * scale, imgH * scale);
        ctx.setLineDash([]);
      };

      for (const r of RATIOS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `fc-xform-chip${r.label === activeRatio ? " on" : ""}`;
        b.textContent = r.label;
        b.onclick = () => {
          activeRatio = r.label;
          for (const ch of chips.children) ch.classList.toggle("on", ch.textContent === r.label);
          if (r.w === 0) {
            setW("pad_left", 0); setW("pad_right", 0); setW("pad_top", 0); setW("pad_bottom", 0);
          } else {
            const iw = loadedImg?.naturalWidth || 1024;
            const ih = loadedImg?.naturalHeight || 1024;
            const targetAspect = r.w / r.h;
            const curAspect = iw / ih;
            if (curAspect < targetAspect) {
              const targetW = Math.round(ih * targetAspect);
              const side = Math.max(0, Math.round((targetW - iw) / 2));
              setW("pad_left", side); setW("pad_right", side); setW("pad_top", 0); setW("pad_bottom", 0);
            } else {
              const targetH = Math.round(iw / targetAspect);
              const side = Math.max(0, Math.round((targetH - ih) / 2));
              setW("pad_left", 0); setW("pad_right", 0); setW("pad_top", side); setW("pad_bottom", side);
            }
          }
          controls.pad_left.set(Number(getW("pad_left")?.value || 0));
          controls.pad_top.set(Number(getW("pad_top")?.value || 0));
          redraw();
          notifyChange();
        };
        chips.append(b);
      }

      resetBtn.onclick = () => {
        setW("rotation_degrees", 0);
        setW("pad_left", 0); setW("pad_right", 0); setW("pad_top", 0); setW("pad_bottom", 0);
        setW("feather", 0);
        controls.rotation_degrees.set(0);
        controls.pad_left.set(0);
        controls.pad_top.set(0);
        controls.feather.set(0);
        redraw();
        notifyChange();
      };

      // Drag left/right on pad_left control also balances pad_right for fast outpaint framing.
      const imgWidget = getW(isVideo ? "video" : "image");
      const loadFile = () => {
        const name = imgWidget?.value;
        if (!name && !getW("local_path")?.value) return;
        const probe = new Image();
        probe.onload = () => { loadedImg = probe; redraw(); };
        if (isVideo) {
          const qs = new URLSearchParams({
            video: String(name || ""),
            source_mode: String(getW("source_mode")?.value || "input folder"),
            local_path: String(getW("local_path")?.value || ""),
            seek_mode: String(getW("seek_mode")?.value || "frame index"),
            frame_index: String(getW("frame_index")?.value || 0),
            frame_time: String(getW("frame_time")?.value ?? getW("start_seconds")?.value ?? 0),
          });
          probe.src = api.apiURL(`/framecraft/video/frame?${qs.toString()}`);
        } else {
          probe.src = api.apiURL(`/view?filename=${encodeURIComponent(name)}&type=input`);
        }
      };
      for (const watchName of isVideo ? ["video", "source_mode", "local_path", "frame_index", "frame_time", "start_seconds"] : ["image"]) {
        const wWatch = getW(watchName);
        if (!wWatch) continue;
        const origCb = wWatch.callback;
        wWatch.callback = function (...args) {
          origCb?.apply(this, args);
          loadFile();
        };
      }

      root.append(top, chips, stage, grid);
      const w = this.addDOMWidget("fc_xform_stage", "fc_xform_stage", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(w);
      w.serialize = false;
      fillNodeHeight(w, { minWidth: 360, minHeight: 310, minNodeSize: [360, 310], exactMinWidth: true });
      ensureNodeMinHeight(this);
      new ResizeObserver(() => redraw()).observe(stage);
      loadFile();
      chainCallback(this, "onConfigure", () => { loadFile(); redraw(); });
    });
  },
});
