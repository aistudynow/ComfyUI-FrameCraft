// Compare Studio ◈ — A/B Wipe Slider, Side-by-Side, Diff, and Flip modes.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";

const CSS_ID = "fc-compare-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-cmp{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-cmp-bar{flex:none;display:flex;gap:5px;align-items:center}
.fc-cmp-bar button{height:22px;padding:0 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-cmp-bar button.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-cmp-stage{position:relative;flex:1 1 auto;min-height:170px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;user-select:none}
.fc-cmp-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}
.fc-cmp-line{position:absolute;top:0;bottom:0;width:2px;background:${T.brand};box-shadow:0 0 8px rgba(108,123,255,.7);pointer-events:none}
.fc-cmp-hint{position:absolute;inset:0;display:grid;place-items:center;color:${T.faint};font-size:11px;pointer-events:none}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.CompareStudio",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_CompareStudio") return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const root = document.createElement("div");
      root.className = "fc-cmp";
      const bar = document.createElement("div");
      bar.className = "fc-cmp-bar";

      let mode = "wipe";
      let split = 0.5;
      let flipped = false;

      const stage = document.createElement("div");
      stage.className = "fc-cmp-stage";
      const imgB = document.createElement("img");
      const imgA = document.createElement("img");
      const line = document.createElement("div");
      line.className = "fc-cmp-line";
      const hint = document.createElement("div");
      hint.className = "fc-cmp-hint";
      hint.textContent = "Run workflow to compare A and B";
      stage.append(imgB, imgA, line, hint);

      const render = () => {
        if (mode === "wipe") {
          imgA.style.display = "block";
          imgB.style.display = "block";
          imgA.style.clipPath = `inset(0 ${(1 - split) * 100}% 0 0)`;
          imgB.style.clipPath = "";
          imgA.style.width = "100%";
          imgB.style.width = "100%";
          imgB.style.left = "0";
          line.style.display = "block";
          line.style.left = `${split * 100}%`;
        } else if (mode === "split") {
          imgA.style.display = "block";
          imgB.style.display = "block";
          imgA.style.clipPath = "";
          imgB.style.clipPath = "";
          imgA.style.width = "50%";
          imgB.style.width = "50%";
          imgB.style.left = "50%";
          line.style.display = "block";
          line.style.left = "50%";
        } else {
          imgA.style.display = flipped ? "none" : "block";
          imgB.style.display = flipped ? "block" : "none";
          imgA.style.clipPath = "";
          imgA.style.width = "100%";
          imgB.style.width = "100%";
          imgB.style.left = "0";
          line.style.display = "none";
        }
      };

      for (const [id, label] of [["wipe", "Wipe"], ["split", "Side by Side"], ["flip", "Hold to Flip"]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.className = id === mode ? "on" : "";
        b.onclick = () => {
          mode = id;
          for (const btn of bar.children) btn.classList.toggle("on", btn === b);
          render();
        };
        bar.append(b);
      }

      stage.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        if (mode === "flip") { flipped = true; render(); return; }
        const r = stage.getBoundingClientRect();
        split = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / Math.max(1, r.width)));
        render();
      });
      stage.addEventListener("pointermove", (e) => {
        if (mode !== "wipe" || !(e.buttons & 1)) return;
        const r = stage.getBoundingClientRect();
        split = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / Math.max(1, r.width)));
        render();
      });
      stage.addEventListener("pointerup", () => { if (mode === "flip") { flipped = false; render(); } });

      root.append(bar, stage);
      const w = this.addDOMWidget("fc_compare", "fc_compare", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(w);
      w.serialize = false;
      fillNodeHeight(w, { minWidth: 320, minHeight: 230, minNodeSize: [320, 230], exactMinWidth: true });
      ensureNodeMinHeight(this);

      chainCallback(this, "onExecuted", function (out) {
        const a = out?.fc_compare_a?.[0];
        const b = out?.fc_compare_b?.[0];
        if (!a || !b) return;
        const q = (e) => api.apiURL(`/view?filename=${encodeURIComponent(e.filename)}&type=${encodeURIComponent(e.type || "temp")}&t=${Date.now()}`);
        imgA.src = q(a);
        imgB.src = q(b);
        hint.style.display = "none";
        render();
      });
    });
  },
});
