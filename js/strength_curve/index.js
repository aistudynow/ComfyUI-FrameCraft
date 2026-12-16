// Strength Curve ◈ — interactive curve canvas with preset buttons.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const PRESETS = {
  "Flat": [[0, 1], [1, 1]],
  "Fade Out": [[0, 1], [0.6, 0.85], [1, 0]],
  "Fade In": [[0, 0], [0.4, 0.15], [1, 1]],
  "Bell": [[0, 0], [0.5, 1], [1, 0]],
};

const CSS_ID = "fc-curve-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-curve{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-curve-bar{flex:none;display:flex;gap:4px;flex-wrap:wrap}
.fc-curve-bar button{height:22px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:999px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-curve-bar button:hover{background:${T.brand};color:${T.onBrand}}
.fc-curve-stage{position:relative;flex:1 1 auto;min-height:130px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden}
.fc-curve-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:pointer}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.StrengthCurve",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_StrengthCurve") return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const ptsWidget = this.widgets?.find((w) => w.name === "points");
      hideWidget(ptsWidget);

      const root = document.createElement("div");
      root.className = "fc-curve";
      const bar = document.createElement("div");
      bar.className = "fc-curve-bar";
      const stage = document.createElement("div");
      stage.className = "fc-curve-stage";
      const canvas = document.createElement("canvas");
      stage.append(canvas);
      root.append(bar, stage);

      let points = [[0, 1], [1, 1]];
      let draggingIdx = -1;

      const loadPoints = () => {
        try {
          const parsed = JSON.parse(ptsWidget?.value || "[]");
          if (Array.isArray(parsed) && parsed.length >= 2) points = parsed;
        } catch {}
      };
      const savePoints = (settle = true) => {
        points.sort((a, b) => a[0] - b[0]);
        if (ptsWidget) {
          ptsWidget.value = JSON.stringify(points);
          ptsWidget.callback?.(ptsWidget.value);
        }
        if (settle) notifyChange();
      };

      const draw = () => {
        const w = stage.clientWidth || 300;
        const h = stage.clientHeight || 130;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);

        // Subtle grid
        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          ctx.beginPath(); ctx.moveTo((w * i) / 4, 0); ctx.lineTo((w * i) / 4, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, (h * i) / 4); ctx.lineTo(w, (h * i) / 4); ctx.stroke();
        }

        const pad = 12;
        const px = (x) => pad + x * (w - pad * 2);
        const py = (y) => h - pad - y * (h - pad * 2);

        ctx.beginPath();
        ctx.strokeStyle = T.brand;
        ctx.lineWidth = 2.5;
        points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(px(p[0]), py(p[1]));
          else ctx.lineTo(px(p[0]), py(p[1]));
        });
        ctx.stroke();

        for (const p of points) {
          ctx.beginPath();
          ctx.arc(px(p[0]), py(p[1]), 5.5, 0, Math.PI * 2);
          ctx.fillStyle = T.warm;
          ctx.fill();
          ctx.strokeStyle = T.card;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      };

      for (const [label, preset] of Object.entries(PRESETS)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.onclick = () => { points = preset.map((p) => [...p]); savePoints(); draw(); };
        bar.append(btn);
      }

      const normCoords = (e) => {
        const r = canvas.getBoundingClientRect();
        const pad = 12;
        const x = Math.max(0, Math.min(1, (e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2)));
        const y = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - pad) / Math.max(1, r.height - pad * 2)));
        return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
      };

      canvas.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        const [nx, ny] = normCoords(e);
        draggingIdx = points.findIndex(([x, y]) => Math.hypot(x - nx, y - ny) < 0.08);
        if (draggingIdx < 0) {
          points.push([nx, ny]);
          points.sort((a, b) => a[0] - b[0]);
          draggingIdx = points.findIndex(([x, y]) => x === nx && y === ny);
        }
        canvas.setPointerCapture?.(e.pointerId);
        savePoints(false);
        draw();
      });
      canvas.addEventListener("pointermove", (e) => {
        if (draggingIdx < 0) return;
        const [nx, ny] = normCoords(e);
        if (draggingIdx === 0) points[0] = [0, ny];
        else if (draggingIdx === points.length - 1) points[points.length - 1] = [1, ny];
        else points[draggingIdx] = [Math.max(0.02, Math.min(0.98, nx)), ny];
        savePoints(false);
        draw();
      });
      canvas.addEventListener("pointerup", () => { if (draggingIdx >= 0) { draggingIdx = -1; notifyChange(); } });
      canvas.addEventListener("dblclick", (e) => {
        const [nx, ny] = normCoords(e);
        const idx = points.findIndex(([x, y], i) => i > 0 && i < points.length - 1 && Math.hypot(x - nx, y - ny) < 0.08);
        if (idx > 0) { points.splice(idx, 1); savePoints(); draw(); }
      });

      const dom = this.addDOMWidget("fc_curve", "fc_curve", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 310, minHeight: 185, minNodeSize: [310, 185], exactMinWidth: true });
      ensureNodeMinHeight(this);

      loadPoints();
      new ResizeObserver(() => draw()).observe(stage);
      chainCallback(this, "onConfigure", () => { loadPoints(); draw(); });
    });
  },
});
