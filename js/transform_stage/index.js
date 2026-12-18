// Interactive visual Transform stage on Image Stage Transform ◈ (crop, pad, rotate, aspect presets).

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { stageGeometry } from "../shared/transform_geometry.mjs";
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
.fc-xform{container-type:inline-size;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;font:11.5px ${FONT_UI};color:${T.inkSoft};background:${T.card}}
.fc-xform-top{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px}
.fc-xform-info{color:${T.brandInk};font:600 11px ${FONT_UI};font-variant-numeric:tabular-nums}
.fc-xform-chips{flex:none;display:flex;gap:4px;flex-wrap:wrap}
.fc-xform-chip{height:22px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:999px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-xform-chip.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-xform-stage{position:relative;flex:1 1 auto;min-height:72px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-xform-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
.fc-xform-row{flex:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;align-items:center}
@container (max-width:455px){.fc-xform-row{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fc-xform-mini{min-width:0;display:flex;flex-direction:column;gap:2px}
.fc-xform-mini span{color:${T.faint};font:600 9.5px ${FONT_UI};text-transform:uppercase;letter-spacing:.04em}
.fc-xform-btn{white-space:nowrap;height:22px;padding:0 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.coralSoft};color:${T.coralInk};font:600 10.5px ${FONT_UI};cursor:pointer}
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
      info.setAttribute("role", "status");
      info.textContent = isVideo ? "Pick video to stage" : "Drop or select image";
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "fc-xform-btn";
      resetBtn.textContent = "Reset framing";
      resetBtn.title = "Reset crop, padding, rotation and feather. Keep resize settings.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "fc-xform-btn";
      retry.textContent = "Retry";
      retry.hidden = true;
      top.append(info, retry, resetBtn);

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
          ...opts, title: label,
          onChange: (v) => { setW(name, opts.decimals ? v : Math.round(v)); redraw(); },
          onSettle: () => notifyChange(),
        });
        scrub.root.style.width = "100%";
        scrub.input.setAttribute("aria-label", label);
        scrub.input.addEventListener("focus", () => { scrub.input.readOnly = false; });
        wrap.append(lbl, scrub.root);
        grid.append(wrap);
        controls[name] = scrub;
      };
      for (const side of ["Left", "Right", "Top", "Bottom"]) {
        makeField(side, "pad_" + side.toLowerCase(), { min: 0, max: 8192, step: 1, decimals: 0, unit: "px" });
      }
      makeField("Rotate", "rotation_degrees", { min: -180, max: 180, step: 1, fineStep: 0.1, decimals: 1, unit: "°" });
      makeField("Feather", "feather", { min: 0, max: 256, step: 1, decimals: 0, unit: "px" });

      let loadedImg, sourceW, sourceH, request, disposed = false, paint = 0;
      const read = name => getW(name)?.value;
      const geometry = () => stageGeometry(sourceW, sourceH, read);
      const sync = () => {
        for (const [key, control] of Object.entries(controls)) control.set(Number(read(key) || 0));
        for (const button of chips.children) {
          button.classList.toggle("on", button.textContent === activeRatio);
          button.setAttribute("aria-pressed", String(button.textContent === activeRatio));
          button.disabled = !loadedImg && button.textContent !== "Free";
        }
        redraw();
      };
      const redraw = () => {
        if (disposed || paint) return;
        paint = requestAnimationFrame(() => {
          paint = 0;
          const w = stage.clientWidth || 320, h = stage.clientHeight || 200;
          if (canvas.width !== w) canvas.width = w;
          if (canvas.height !== h) canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, w, h);
          if (!loadedImg) return;
          const g = geometry();
          info.textContent = `Output size ${g.outW} × ${g.outH}${g.expanded ? " · Rounded up" : ""}`;
          const scale = Math.max(0, Math.min((w - 20) / g.outW, (h - 20) / g.outH));
          const sx = scale * g.outW / g.outerW, sy = scale * g.outH / g.outerH;
          const ox = (w - g.outW * scale) / 2, oy = (h - g.outH * scale) / 2;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.scale(sx, sy);
          ctx.fillStyle = String(read("fill_color") || "#000000");
          ctx.fillRect(0, 0, g.outerW, g.outerH);
          ctx.beginPath();
          ctx.rect(g.left, g.top, g.cw, g.ch);
          ctx.clip();
          ctx.translate(g.left - g.cx + g.rw / 2, g.top - g.cy + g.rh / 2);
          ctx.rotate(g.angle);
          ctx.drawImage(loadedImg, -sourceW / 2, -sourceH / 2, sourceW, sourceH);
          ctx.restore();
          ctx.strokeStyle = T.warm;
          ctx.strokeRect(ox, oy, g.outW * scale, g.outH * scale);
          ctx.strokeStyle = T.brand;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(ox + g.left * sx, oy + g.top * sy, g.cw * sx, g.ch * sy);
          ctx.setLineDash([]);
        });
      };

      for (const r of RATIOS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `fc-xform-chip${r.label === activeRatio ? " on" : ""}`;
        b.textContent = r.label;
        b.onclick = () => {
          if (!loadedImg && r.w) return;
          const g = loadedImg && geometry();
          const dx = r.w ? Math.max(0, Math.round(g.ch * r.w / r.h) - g.cw) : 0;
          const dy = r.w ? Math.max(0, Math.round(g.cw * r.h / r.w) - g.ch) : 0;
          if (Math.max(dx, dy) > 16384) {
            info.textContent = "Padding exceeds 8192 px per side";
            return;
          }
          setW("pad_left", Math.floor(dx / 2)); setW("pad_right", Math.ceil(dx / 2));
          setW("pad_top", Math.floor(dy / 2)); setW("pad_bottom", Math.ceil(dy / 2));
          activeRatio = r.label;
          sync();
          notifyChange();
        };
        chips.append(b);
      }

      resetBtn.onclick = () => {
        for (const key of [...Object.keys(controls), "crop_x", "crop_y", "crop_width", "crop_height"]) setW(key, 0);
        activeRatio = "Free";
        sync();
        notifyChange();
      };

      const loadFile = async () => {
        if (disposed) return;
        request?.abort();
        request = new AbortController();
        const { signal } = request;
        loadedImg = null;
        retry.hidden = true;
        info.textContent = "Preview size unknown";
        activeRatio = "Free";
        sync();
        const name = read(isVideo ? "video" : "image");
        if (!name && !read("local_path")) return;
        let url;
        try {
          const probe = new Image();
          if (isVideo) {
            const qs = new URLSearchParams({
              video: name || "", source_mode: read("source_mode") || "input folder",
              local_path: read("local_path") || "",
              seek_mode: read("seek_mode") || "time seconds",
              frame_index: read("frame_index") || 0,
              frame_time: read("frame_time") ?? read("start_seconds") ?? 0,
            });
            const response = await api.fetchApi(`/framecraft/video/frame?${qs}`, { signal });
            if (!response.ok || signal.aborted) throw Error();
            const width = Number(response.headers.get("X-Frame-Width"));
            const height = Number(response.headers.get("X-Frame-Height"));
            if (!(width > 0 && height > 0)) throw Error();
            const blob = await response.blob();
            if (signal.aborted) return;
            sourceW = width;
            sourceH = height;
            url = URL.createObjectURL(blob);
            probe.src = url;
          } else {
            probe.src = api.apiURL(`/view?filename=${encodeURIComponent(name)}&type=input`);
          }
          signal.addEventListener("abort", () => probe.removeAttribute("src"), { once: true });
          await probe.decode();
          if (signal.aborted) return;
          if (!isVideo) {
            sourceW = probe.naturalWidth;
            sourceH = probe.naturalHeight;
          }
          loadedImg = probe;
          sync();
        } catch {
          if (!signal.aborted) retry.hidden = false;
        } finally {
          if (url) URL.revokeObjectURL(url);
        }
      };
      retry.onclick = loadFile;
      for (const key of isVideo ? ["video", "source_mode", "local_path", "seek_mode", "frame_index", "frame_time", "start_seconds"] : ["image"]) {
        const widget = getW(key);
        if (widget) chainCallback(widget, "callback", loadFile);
      }
      for (const key of hiddenNames) {
        const widget = getW(key);
        if (widget) chainCallback(widget, "callback", () => {
          if (key !== "feather") activeRatio = "Free";
          sync();
        });
      }

      root.append(top, chips, stage, grid);
      const w = this.addDOMWidget("fc_xform_stage", "fc_xform_stage", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(w);
      w.serialize = false;
      fillNodeHeight(w, { minWidth: 360, minHeight: 310, minNodeSize: [360, 310], exactMinWidth: true });
      ensureNodeMinHeight(this);
      const observer = new ResizeObserver(redraw);
      observer.observe(stage);
      let scheduled = false;
      const scheduleLoad = () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => { scheduled = false; void loadFile(); });
      };
      scheduleLoad();
      chainCallback(this, "onConfigure", scheduleLoad);
      chainCallback(this, "onRemoved", () => {
        disposed = true;
        observer.disconnect();
        cancelAnimationFrame(paint);
        request?.abort();
        loadedImg = null;
      });
    });
  },
});
