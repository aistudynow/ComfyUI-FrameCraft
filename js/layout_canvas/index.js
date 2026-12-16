// Indigo/Coral interactive multi-box & rotation studio editor for Layout Canvas ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-layout-canvas-css";
const BOX_PALETTE = [T.brand, T.coral, T.warm, T.success, "#a78bfa", "#38bdf8"];

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-lc{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-lc-bar{display:flex;align-items:center;gap:4px;flex:none}
.fc-lc-bar button{height:23px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-lc-bar button.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-lc-bar button.del{background:${T.dangerSoft};color:${T.dangerInk}}
.fc-lc-stat{margin-left:auto;font:600 10.5px ${FONT_MONO};color:${T.brandInk}}
.fc-lc-stage{position:relative;flex:1 1 auto;min-height:175px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden}
.fc-lc-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
.fc-lc-insp{display:grid;grid-template-columns:68px 1fr 56px;gap:5px;flex:none;align-items:center}
.fc-lc-insp select,.fc-lc-insp input{height:24px;box-sizing:border-box;padding:0 6px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.ink};font:11px ${FONT_UI}}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.LayoutCanvas",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_LayoutCanvas") return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const layoutW = this.widgets?.find((w) => w.name === "layout");
      const wW = this.widgets?.find((w) => w.name === "width");
      const hW = this.widgets?.find((w) => w.name === "height");
      hideWidget(layoutW);

      const root = document.createElement("div");
      root.className = "fc-lc";

      const bar = document.createElement("div");
      bar.className = "fc-lc-bar";
      const addObjBtn = document.createElement("button");
      addObjBtn.type = "button";
      addObjBtn.textContent = "+ Object";
      const addTxtBtn = document.createElement("button");
      addTxtBtn.type = "button";
      addTxtBtn.textContent = "+ Text";
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "del";
      delBtn.textContent = "Remove";
      const clrBtn = document.createElement("button");
      clrBtn.type = "button";
      clrBtn.textContent = "Clear";
      const stat = document.createElement("span");
      stat.className = "fc-lc-stat";
      bar.append(addObjBtn, addTxtBtn, delBtn, clrBtn, stat);

      const stage = document.createElement("div");
      stage.className = "fc-lc-stage";
      const canvas = document.createElement("canvas");
      stage.append(canvas);

      const insp = document.createElement("div");
      insp.className = "fc-lc-insp";
      const typeSel = document.createElement("select");
      for (const [v, l] of [["obj", "Object"], ["text", "Text"]]) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = l;
        typeSel.append(o);
      }
      const descInput = document.createElement("input");
      descInput.type = "text";
      descInput.placeholder = "Describe box object or exact text...";
      const angleInput = document.createElement("input");
      angleInput.type = "number";
      angleInput.min = -90;
      angleInput.max = 90;
      angleInput.step = 1;
      angleInput.title = "Box rotation degrees (-90..90)";
      insp.append(typeSel, descInput, angleInput);

      let boxes = [];
      let selected = -1;
      let fromInput = "";
      let bgImg = null;
      let canvasSize = [1024, 1024];

      const readState = () => {
        try {
          const parsed = JSON.parse(String(layoutW?.value || "{}"));
          boxes = Array.isArray(parsed.boxes) ? parsed.boxes : [];
          fromInput = typeof parsed.from_input === "string" ? parsed.from_input : "";
        } catch {
          boxes = [];
          fromInput = "";
        }
        if (selected >= boxes.length) selected = boxes.length - 1;
      };

      const writeState = () => {
        if (layoutW) {
          layoutW.value = JSON.stringify({ v: 1, boxes, ...(fromInput ? { from_input: fromInput } : {}) });
        }
        syncInspector();
        draw();
        notifyChange();
      };

      const syncInspector = () => {
        const b = boxes[selected];
        insp.style.opacity = b ? "1" : "0.45";
        typeSel.disabled = !b;
        descInput.disabled = !b;
        angleInput.disabled = !b;
        if (b) {
          typeSel.value = b.type === "text" ? "text" : "obj";
          descInput.value = b.type === "text" ? (b.text || b.desc || "") : (b.desc || "");
          angleInput.value = String(Math.round(Number(b.angle || 0)));
        } else {
          descInput.value = "";
          angleInput.value = "0";
        }
        const cw = Number(wW?.value || canvasSize[0]);
        const ch = Number(hW?.value || canvasSize[1]);
        stat.textContent = `${boxes.length} box · ${cw}×${ch}`;
      };

      const viewport = () => {
        const w = stage.clientWidth || 300;
        const h = stage.clientHeight || 190;
        const cw = Math.max(64, Number(wW?.value || canvasSize[0]));
        const ch = Math.max(64, Number(hW?.value || canvasSize[1]));
        const sc = Math.min((w - 16) / cw, (h - 16) / ch);
        return { w, h, ox: (w - cw * sc) / 2, oy: (h - ch * sc) / 2, rw: cw * sc, rh: ch * sc };
      };

      const draw = () => {
        const vp = viewport();
        canvas.width = vp.w;
        canvas.height = vp.h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, vp.w, vp.h);

        ctx.fillStyle = T.surface;
        ctx.fillRect(vp.ox, vp.oy, vp.rw, vp.rh);
        if (bgImg) {
          ctx.globalAlpha = 0.55;
          ctx.drawImage(bgImg, vp.ox, vp.oy, vp.rw, vp.rh);
          ctx.globalAlpha = 1.0;
        }
        ctx.strokeStyle = T.rule;
        ctx.lineWidth = 1;
        ctx.strokeRect(vp.ox, vp.oy, vp.rw, vp.rh);

        boxes.forEach((b, i) => {
          const col = b.palette?.[0] || BOX_PALETTE[i % BOX_PALETTE.length];
          const x = vp.ox + b.x * vp.rw;
          const y = vp.oy + b.y * vp.rh;
          const bw = b.w * vp.rw;
          const bh = b.h * vp.rh;
          const ang = ((Number(b.angle || 0)) * Math.PI) / 180;
          ctx.save();
          ctx.translate(x + bw / 2, y + bh / 2);
          ctx.rotate(ang);
          ctx.fillStyle = `${col}30`;
          ctx.strokeStyle = i === selected ? "#ffffff" : col;
          ctx.lineWidth = i === selected ? 2 : 1.5;
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
          ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);

          ctx.fillStyle = col;
          ctx.fillRect(-bw / 2, -bh / 2, 18, 15);
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 10px ${FONT_MONO}`;
          ctx.fillText(String(i + 1), -bw / 2 + 5, -bh / 2 + 11);

          const lbl = b.type === "text" ? (b.text || b.desc || "") : (b.desc || "");
          if (lbl && bw > 26) {
            ctx.fillStyle = T.ink;
            ctx.font = `600 10.5px ${FONT_UI}`;
            ctx.fillText(lbl.slice(0, 26), -bw / 2 + 4, -bh / 2 + 28);
          }
          ctx.restore();
        });
      };

      const addBox = (kind) => {
        const col = BOX_PALETTE[boxes.length % BOX_PALETTE.length];
        boxes.push({
          x: 0.2 + (boxes.length % 4) * 0.05,
          y: 0.2 + (boxes.length % 4) * 0.05,
          w: 0.32,
          h: 0.24,
          type: kind,
          text: kind === "text" ? "TITLE" : "",
          desc: kind === "text" ? "bold headline" : `subject ${boxes.length + 1}`,
          palette: [col],
        });
        selected = boxes.length - 1;
        writeState();
      };

      addObjBtn.onclick = () => addBox("obj");
      addTxtBtn.onclick = () => addBox("text");
      delBtn.onclick = () => {
        if (selected >= 0 && selected < boxes.length) {
          boxes.splice(selected, 1);
          selected = Math.min(selected, boxes.length - 1);
          writeState();
        }
      };
      clrBtn.onclick = () => { boxes = []; selected = -1; writeState(); };

      typeSel.onchange = () => {
        if (!boxes[selected]) return;
        boxes[selected].type = typeSel.value;
        writeState();
      };
      descInput.onchange = () => {
        const b = boxes[selected];
        if (!b) return;
        if (b.type === "text") { b.text = descInput.value; b.desc = descInput.value; }
        else b.desc = descInput.value;
        writeState();
      };
      angleInput.onchange = () => {
        const b = boxes[selected];
        if (!b) return;
        const a = Math.max(-90, Math.min(90, Number(angleInput.value || 0)));
        if (a) b.angle = a;
        else delete b.angle;
        writeState();
      };

      let drag = null;
      canvas.onpointerdown = (e) => {
        const rect = canvas.getBoundingClientRect();
        const vp = viewport();
        const fx = Math.max(0, Math.min(1, (e.clientX - rect.left - vp.ox) / Math.max(1, vp.rw)));
        const fy = Math.max(0, Math.min(1, (e.clientY - rect.top - vp.oy) / Math.max(1, vp.rh)));

        for (let i = boxes.length - 1; i >= 0; i--) {
          const b = boxes[i];
          if (fx >= b.x && fx <= b.x + b.w && fy >= b.y && fy <= b.y + b.h) {
            selected = i;
            const nearCorner = Math.abs(fx - (b.x + b.w)) < 0.04 && Math.abs(fy - (b.y + b.h)) < 0.04;
            drag = { mode: nearCorner ? "resize" : "move", idx: i, sx: fx, sy: fy, ox: b.x, oy: b.y, ow: b.w, oh: b.h };
            syncInspector();
            draw();
            canvas.setPointerCapture?.(e.pointerId);
            return;
          }
        }
        // Start drawing a new box cleanly.
        const col = BOX_PALETTE[boxes.length % BOX_PALETTE.length];
        boxes.push({ x: fx, y: fy, w: 0.02, h: 0.02, type: "obj", text: "", desc: `item ${boxes.length + 1}`, palette: [col] });
        selected = boxes.length - 1;
        drag = { mode: "create", idx: selected, sx: fx, sy: fy };
        canvas.setPointerCapture?.(e.pointerId);
        draw();
      };
      canvas.onpointermove = (e) => {
        if (!drag || !boxes[drag.idx]) return;
        const rect = canvas.getBoundingClientRect();
        const vp = viewport();
        const fx = Math.max(0, Math.min(1, (e.clientX - rect.left - vp.ox) / Math.max(1, vp.rw)));
        const fy = Math.max(0, Math.min(1, (e.clientY - rect.top - vp.oy) / Math.max(1, vp.rh)));
        const b = boxes[drag.idx];
        if (drag.mode === "move") {
          b.x = Math.max(0, Math.min(1 - b.w, drag.ox + (fx - drag.sx)));
          b.y = Math.max(0, Math.min(1 - b.h, drag.oy + (fy - drag.sy)));
        } else if (drag.mode === "resize") {
          b.w = Math.max(0.03, Math.min(1 - b.x, drag.ow + (fx - drag.sx)));
          b.h = Math.max(0.03, Math.min(1 - b.y, drag.oh + (fy - drag.sy)));
        } else {
          b.x = Math.min(drag.sx, fx);
          b.y = Math.min(drag.sy, fy);
          b.w = Math.max(0.03, Math.abs(fx - drag.sx));
          b.h = Math.max(0.03, Math.abs(fy - drag.sy));
        }
        draw();
      };
      canvas.onpointerup = () => {
        if (drag) {
          drag = null;
          writeState();
        }
      };

      root.append(bar, stage, insp);
      const dom = this.addDOMWidget("fc_layout_canvas", "fc_layout_canvas", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 350, minHeight: 270, minNodeSize: [350, 270], exactMinWidth: true });
      ensureNodeMinHeight(this);
      new ResizeObserver(() => draw()).observe(stage);

      chainCallback(this, "onExecuted", (out) => {
        const info = out?.fc_layout_canvas?.[0];
        if (!info) return;
        if (Array.isArray(info.size)) canvasSize = info.size;
        if (info.incoming?.boxes && info.incoming.fingerprint !== fromInput) {
          boxes = info.incoming.boxes;
          fromInput = info.incoming.fingerprint;
          selected = boxes.length ? 0 : -1;
          writeState();
        }
        if (info.background?.filename) {
          const probe = new Image();
          probe.onload = () => { bgImg = probe; draw(); };
          probe.src = api.apiURL(`/view?filename=${encodeURIComponent(info.background.filename)}&subfolder=${encodeURIComponent(info.background.subfolder || "")}&type=${info.background.type || "temp"}`);
        }
        syncInspector();
        draw();
      });
      chainCallback(this, "onConfigure", () => { readState(); syncInspector(); draw(); });
      readState();
      syncInspector();
      draw();
    });
  },
});
