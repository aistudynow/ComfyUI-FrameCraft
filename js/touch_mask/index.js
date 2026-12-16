// Interactive Click + Magic-Wand + Brush + Tag masking UI for Touch & Brush Mask ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-touchmask-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-tm{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-tm-bar{display:flex;align-items:center;gap:4px;flex:none;flex-wrap:wrap}
.fc-tm-bar button{height:23px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-tm-bar button.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-tm-bar button.erase.on{background:${T.coral};color:#10121a;border-color:${T.coral}}
.fc-tm-stage{position:relative;flex:1 1 auto;min-height:175px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-tm-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair}
.fc-tm-tags{display:flex;gap:5px;flex:none;align-items:center}
.fc-tm-tags input{flex:1 1 auto;height:25px;box-sizing:border-box;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.ink};font:11px ${FONT_UI}}
.fc-tm-count{font:600 10.5px ${FONT_MONO};color:${T.brandInk};white-space:nowrap}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.TouchMask",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_TouchMask") return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const touchesW = this.widgets?.find((w) => w.name === "touches");
      hideWidget(touchesW);

      const root = document.createElement("div");
      root.className = "fc-tm";

      const bar = document.createElement("div");
      bar.className = "fc-tm-bar";
      let tool = "paint";
      let brushPx = 22;

      const tools = [["paint", "+ Brush"], ["erase", "- Erase"], ["point", "+ Wand/Tap"]];
      const toolBtns = [];
      for (const [id, lbl] of tools) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = id === "erase" ? "erase" : "";
        b.textContent = lbl;
        b.onclick = () => {
          tool = id;
          for (const [k, btn] of toolBtns) btn.classList.toggle("on", tool === k);
        };
        bar.append(b);
        toolBtns.push([id, b]);
      }

      const sizeScrub = makeScrubInput({
        value: brushPx, min: 4, max: 140, step: 1, decimals: 0, unit: "px",
        onChange: (v) => { brushPx = Math.round(v); },
      });
      sizeScrub.root.style.width = "64px";

      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.textContent = "Undo";
      const clrBtn = document.createElement("button");
      clrBtn.type = "button";
      clrBtn.textContent = "Clear";
      bar.append(sizeScrub.root, undoBtn, clrBtn);

      const stage = document.createElement("div");
      stage.className = "fc-tm-stage";
      const canvas = document.createElement("canvas");
      stage.append(canvas);

      const tagRow = document.createElement("div");
      tagRow.className = "fc-tm-tags";
      const wordInput = document.createElement("input");
      wordInput.type = "text";
      wordInput.placeholder = "Add SAM 3 tag (press Enter)...";
      const addWordBtn = document.createElement("button");
      addWordBtn.type = "button";
      addWordBtn.className = "fc-tm-bar-btn";
      Object.assign(addWordBtn.style, { height: "25px", padding: "0 9px", border: `1px solid ${T.borderSoft}`, borderRadius: `${RADIUS_XS}px`, background: T.brandSoft, color: T.brandInk, font: `600 10.5px ${FONT_UI}`, cursor: "pointer" });
      addWordBtn.textContent = "+ Tag";
      const cntLbl = document.createElement("span");
      cntLbl.className = "fc-tm-count";
      tagRow.append(wordInput, addWordBtn, cntLbl);

      let items = [];
      let bgImg = null;
      const readItems = () => {
        try {
          const parsed = JSON.parse(String(touchesW?.value || "{}"));
          items = Array.isArray(parsed.items) ? parsed.items : (Array.isArray(parsed) ? parsed : []);
        } catch {
          items = [];
        }
        cntLbl.textContent = `${items.length} picks`;
      };
      const saveItems = () => {
        if (touchesW) touchesW.value = JSON.stringify({ items });
        cntLbl.textContent = `${items.length} picks`;
        draw();
        notifyChange();
      };

      for (const [k, btn] of toolBtns) btn.classList.toggle("on", tool === k);

      const viewRect = () => {
        const w = stage.clientWidth || 300;
        const h = stage.clientHeight || 190;
        const iw = bgImg?.naturalWidth || 512;
        const ih = bgImg?.naturalHeight || 512;
        const sc = Math.min((w - 12) / iw, (h - 12) / ih);
        return { w, h, ox: (w - iw * sc) / 2, oy: (h - ih * sc) / 2, rw: iw * sc, rh: ih * sc };
      };

      const draw = () => {
        const vr = viewRect();
        canvas.width = vr.w;
        canvas.height = vr.h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, vr.w, vr.h);
        if (bgImg) ctx.drawImage(bgImg, vr.ox, vr.oy, vr.rw, vr.rh);
        else {
          ctx.fillStyle = T.surface;
          ctx.fillRect(vr.ox, vr.oy, vr.rw, vr.rh);
          ctx.fillStyle = T.faint;
          ctx.font = `11px ${FONT_UI}`;
          ctx.fillText("Run once to preview image, or paint right away", vr.ox + 12, vr.oy + 24);
        }

        for (const it of items) {
          if (it.kind === "paint" && Array.isArray(it.points) && it.points.length) {
            ctx.save();
            ctx.strokeStyle = it.add === false ? "rgba(255,122,107,0.75)" : "rgba(108,123,255,0.72)";
            ctx.lineWidth = Math.max(4, (Number(it.radius || 20) / (bgImg?.naturalWidth || 512)) * vr.rw * 2);
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            it.points.forEach(([px, py], i) => {
              const cx = vr.ox + px * vr.rw;
              const cy = vr.oy + py * vr.rh;
              if (i === 0) ctx.moveTo(cx, cy);
              else ctx.lineTo(cx, cy);
            });
            ctx.stroke();
            ctx.restore();
          } else if (it.kind === "point") {
            const cx = vr.ox + Number(it.x || 0.5) * vr.rw;
            const cy = vr.oy + Number(it.y || 0.5) * vr.rh;
            ctx.beginPath();
            ctx.arc(cx, cy, 5, 0, Math.PI * 2);
            ctx.fillStyle = it.add === false ? T.coral : T.brand;
            ctx.fill();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }
      };

      let stroke = null;
      canvas.onpointerdown = (e) => {
        const rect = canvas.getBoundingClientRect();
        const vr = viewRect();
        const fx = Math.max(0, Math.min(1, (e.clientX - rect.left - vr.ox) / Math.max(1, vr.rw)));
        const fy = Math.max(0, Math.min(1, (e.clientY - rect.top - vr.oy) / Math.max(1, vr.rh)));
        if (tool === "point") {
          items.push({ kind: "point", x: fx, y: fy, add: !e.shiftKey });
          saveItems();
          return;
        }
        stroke = { kind: "paint", add: tool !== "erase", radius: brushPx, points: [[fx, fy]] };
        items.push(stroke);
        canvas.setPointerCapture?.(e.pointerId);
        draw();
      };
      canvas.onpointermove = (e) => {
        if (!stroke) return;
        const rect = canvas.getBoundingClientRect();
        const vr = viewRect();
        const fx = Math.max(0, Math.min(1, (e.clientX - rect.left - vr.ox) / Math.max(1, vr.rw)));
        const fy = Math.max(0, Math.min(1, (e.clientY - rect.top - vr.oy) / Math.max(1, vr.rh)));
        stroke.points.push([fx, fy]);
        draw();
      };
      canvas.onpointerup = () => {
        if (stroke) { stroke = null; saveItems(); }
      };

      const pushWord = () => {
        const w = wordInput.value.trim();
        if (!w) return;
        items.push({ kind: "word", word: w, add: true });
        wordInput.value = "";
        saveItems();
      };
      addWordBtn.onclick = pushWord;
      wordInput.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); pushWord(); } };
      undoBtn.onclick = () => { if (items.length) { items.pop(); saveItems(); } };
      clrBtn.onclick = () => { items = []; saveItems(); };

      root.append(bar, stage, tagRow);
      const dom = this.addDOMWidget("fc_touch_mask", "fc_touch_mask", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 340, minHeight: 260, minNodeSize: [340, 260], exactMinWidth: true });
      ensureNodeMinHeight(this);
      new ResizeObserver(() => draw()).observe(stage);

      chainCallback(this, "onExecuted", (out) => {
        const imgInfo = out?.images?.[0];
        if (imgInfo?.filename) {
          const probe = new Image();
          probe.onload = () => { bgImg = probe; draw(); };
          probe.src = api.apiURL(`/view?filename=${encodeURIComponent(imgInfo.filename)}&subfolder=${encodeURIComponent(imgInfo.subfolder || "")}&type=${imgInfo.type || "temp"}`);
        }
      });
      chainCallback(this, "onConfigure", () => { readItems(); draw(); });
      readItems();
      draw();
    });
  },
});
