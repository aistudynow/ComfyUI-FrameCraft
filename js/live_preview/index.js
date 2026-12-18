// Unified preview stage + GPU WebGL2 shader live preview on finishing & mask nodes.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange, suppressCorePreview } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight, scheduleVueSlotSync } from "../shared/panel_layout.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { WebGLPreviewRenderer } from "../shared/webgl_preview.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const LIVE_MODES = {
  FRAMECRAFT_FilmGrain: { mode: 1 },
  FRAMECRAFT_DetailRestore: { mode: 2 },
  FRAMECRAFT_ColorTransfer: { mode: 3 },
};

const PREVIEW_NODES = new Set([
  "FRAMECRAFT_FilmGrain",
  "FRAMECRAFT_DetailRestore",
  "FRAMECRAFT_ColorTransfer",
  "FRAMECRAFT_AlphaCutout",
  "FRAMECRAFT_MaskRefine",
  "FRAMECRAFT_PromptMask",
  "FRAMECRAFT_PickFrame",
  "FRAMECRAFT_SaveImage",
]);

const CSS_ID = "fc-preview-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-preview-panel{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;padding:2px 8px 8px;overflow:hidden;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-preview-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:24px;flex-wrap:wrap}
.fc-preview-tag{padding:2px 8px;border-radius:999px;background:${T.brandSoft};color:${T.brandInk};font:600 10px/16px ${FONT_UI}}
.fc-preview-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fc-preview-toggle{height:22px;padding:0 9px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10px ${FONT_UI};cursor:pointer}
.fc-preview-toggle:hover{background:${T.fillHover};color:${T.inkHover}}
.fc-preview-toggle.on{background:${T.brand};color:${T.onBrand}}
.fc-preview-stage{position:relative;flex:1 1 auto;min-height:130px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;display:flex;align-items:center;justify-content:center}
[data-node-id] .fc-preview-stage{min-height:130px}
.fc-preview-stage.checker{background-image:repeating-conic-gradient(#242838 0 25%,#181b26 0 50%);background-size:16px 16px}
.fc-preview-stage img,.fc-preview-stage canvas{position:absolute;inset:0;margin:auto;max-width:100%;max-height:100%;object-fit:contain;pointer-events:none}
.fc-preview-hint{color:${T.faint};font-size:11px;text-align:center;padding:12px}
.fc-preview-wipe{position:absolute;top:0;bottom:0;width:2px;background:${T.warm};box-shadow:0 0 8px rgba(0,0,0,0.6);pointer-events:none;display:none}
.lg-node:has(.fc-preview-panel) .lg-node-content{display:none!important}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.LivePreview",
  beforeRegisterNodeDef(nodeType, nodeData) {
    const typeName = nodeData?.name;
    if (!PREVIEW_NODES.has(typeName)) return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const previewWidget = this.widgets?.find((w) => w.name === "preview");
      if (previewWidget) hideWidget(previewWidget);
      if (typeName === "FRAMECRAFT_PickFrame") suppressCorePreview(this);

      const root = document.createElement("div");
      root.className = "fc-preview-panel";
      const bar = document.createElement("div");
      bar.className = "fc-preview-bar";
      const liveInfo = LIVE_MODES[typeName];
      const tag = document.createElement("span");
      tag.className = "fc-preview-tag";
      tag.textContent = "Last result";
      tag.setAttribute("role", "status");
      const actions = document.createElement("div");
      actions.className = "fc-preview-actions";

      let splitPos = 0.0, estimate = false;
      const estimateBtn = document.createElement("button");
      estimateBtn.type = "button";
      estimateBtn.textContent = "Live estimate";
      estimateBtn.title = "Approximation based on the last result. Run to see the actual output.";
      estimateBtn.className = "fc-preview-toggle";
      estimateBtn.setAttribute("aria-pressed", "false");
      estimateBtn.disabled = true;
      if (liveInfo) actions.append(estimateBtn);
      const splitBtn = document.createElement("button");
      splitBtn.type = "button";
      splitBtn.className = "fc-preview-toggle";
      splitBtn.textContent = "Split A/B";
      splitBtn.style.display = "none";

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "fc-preview-toggle on";
      prevBtn.textContent = "Preview";

      actions.append(splitBtn, prevBtn);
      bar.append(tag, actions);

      const stage = document.createElement("div");
      stage.className = `fc-preview-stage${typeName === "FRAMECRAFT_AlphaCutout" ? " checker" : ""}`;
      const hint = document.createElement("div");
      hint.className = "fc-preview-hint";
      hint.textContent = "Run once to inspect the output here.";
      let img = document.createElement("img");
      img.style.display = "none";
      const canvas = document.createElement("canvas");
      canvas.style.display = "none";
      const wipe = document.createElement("div");
      wipe.className = "fc-preview-wipe";
      stage.append(hint, img, canvas, wipe);
      root.append(bar, stage);

      let glRenderer, uploaded, loadedSource, pending;
      let disposed = false, frame = 0;
      const drawShader = () => {
        if (disposed || frame || !estimate || !loadedSource || stage.style.display === "none") return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (estimate && stage.style.display !== "none") renderEstimate();
        });
      };
      const renderEstimate = () => {
        if (!glRenderer?.ready || !loadedSource) return;
        const vals = Object.fromEntries((this.widgets ?? []).map((w) => [w.name, w.value]));
        if (uploaded !== loadedSource) {
          if (canvas.width !== loadedSource.naturalWidth) canvas.width = loadedSource.naturalWidth;
          if (canvas.height !== loadedSource.naturalHeight) canvas.height = loadedSource.naturalHeight;
          glRenderer.uploadImage(loadedSource);
          uploaded = loadedSource;
        }
        glRenderer.render({
          mode: liveInfo.mode,
          amount: Number(vals.amount ?? vals.strength ?? 0.5),
          size: Number(vals.size ?? vals.detail_size ?? 2.0),
          roughness: Number(vals.roughness ?? 0.35),
          color: Number(vals.color ?? 0.2),
          seed: Number(vals.seed ?? 1),
          split: splitPos,
        });
        canvas.style.display = "block";
        img.style.display = "none";
      };

      const setEstimate = (enabled) => {
        if (disposed) return;
        if (enabled) glRenderer ??= new WebGLPreviewRenderer(canvas);
        estimate = Boolean(enabled && glRenderer?.ready);
        tag.textContent = estimate ? "Live estimate" : "Last result";
        estimateBtn.textContent = estimate ? "Show result" : "Live estimate";
        estimateBtn.title = estimate ? "Return to the last result" : "Approximation based on the last result. Run to see the actual output.";
        estimateBtn.setAttribute("aria-pressed", String(estimate));
        estimateBtn.classList.toggle("on", estimate);
        splitBtn.style.display = estimate ? "" : "none";
        wipe.style.display = estimate && splitPos ? "block" : "none";
        if (estimate) drawShader();
        else {
          canvas.style.display = "none";
          img.style.display = loadedSource ? "block" : "none";
          if (enabled) tag.textContent = "Estimate unavailable";
        }
      };
      estimateBtn.onclick = () => setEstimate(!estimate);
      const syncSwitch = () => {
        const on = previewWidget ? previewWidget.value !== false : true;
        prevBtn.classList.toggle("on", on);
        stage.style.display = on ? "flex" : "none";
        prevBtn.setAttribute("aria-pressed", String(on));
        if (on) drawShader();
      };
      prevBtn.addEventListener("click", () => {
        if (!previewWidget) return;
        previewWidget.value = !(previewWidget.value !== false);
        previewWidget.callback?.(previewWidget.value);
        syncSwitch();
        notifyChange();
      });

      splitBtn.addEventListener("click", () => {
        splitPos = splitPos > 0 ? 0.0 : 0.5;
        splitBtn.classList.toggle("on", splitPos > 0);
        wipe.style.display = splitPos > 0 ? "block" : "none";
        wipe.style.left = `${splitPos * 100}%`;
        drawShader();
      });

      stage.addEventListener("pointermove", (e) => {
        if (splitPos <= 0 || !(e.buttons & 1)) return;
        const r = stage.getBoundingClientRect();
        splitPos = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / Math.max(1, r.width)));
        wipe.style.left = `${splitPos * 100}%`;
        drawShader();
      });

      const domWidget = this.addDOMWidget("fc_preview_stage", "fc_preview_stage", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(domWidget);
      domWidget.serialize = false;
      fillNodeHeight(domWidget, { minWidth: 280, minHeight: 196, minNodeSize: [280, 196], exactMinWidth: true });
      ensureNodeMinHeight(this);
      syncSwitch();

      function cancelLoad() {
        if (!pending) return;
        pending.onload = pending.onerror = null;
        pending.removeAttribute("src");
        pending = null;
      }
      chainCallback(this, "onConfigure", syncSwitch);
      chainCallback(this, "onRemoved", () => {
        disposed = true;
        cancelAnimationFrame(frame);
        cancelLoad();
        img.removeAttribute("src");
        loadedSource = uploaded = null;
        glRenderer?.dispose();
      });
      chainCallback(this, "onWidgetChanged", drawShader);
      chainCallback(this, "onExecuted", function (output) {
        const entry = output?.images?.[0];
        if (disposed) return;
        cancelLoad();
        if (!entry?.filename) return;
        const url = api.apiURL(`/view?filename=${encodeURIComponent(entry.filename)}&type=${encodeURIComponent(entry.type || "temp")}&subfolder=${encodeURIComponent(entry.subfolder || "")}&t=${Date.now()}`);
        const probe = pending = new Image();
        probe.crossOrigin = "anonymous";
        probe.onload = () => {
          if (disposed || pending !== probe) return;
          probe.onload = probe.onerror = null;
          pending = null;
          uploaded = null;
          loadedSource = probe;
          hint.style.display = "none";
          img.replaceWith(probe);
          img = probe;
          estimateBtn.disabled = false;
          setEstimate(false);
        };
        probe.onerror = () => {
          if (disposed || pending !== probe) return;
          cancelLoad();
          tag.textContent = "Preview failed";
        };
        probe.src = url;
        scheduleVueSlotSync(this, root, { reset: true });
      });
    });
  },
});
