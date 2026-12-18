// Interactive Amber/Coral gate UI for 3D Pause Shot ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, showToast } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";

const CSS_ID = "fc-pause-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-pause{box-sizing:border-box;display:flex;flex-direction:column;gap:7px;width:100%;height:100%;padding:8px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-ps-state{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 9px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};font:600 11px ${FONT_MONO};color:${T.label}}
.fc-ps-state.waiting{border-color:${T.warm};color:${T.warmInk};background:${T.warmSoft}}
.fc-ps-row{display:grid;grid-template-columns:1fr auto;gap:6px}
.fc-ps-go{height:28px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.brand};color:${T.onBrand};font:700 11.5px ${FONT_UI};cursor:pointer}
.fc-ps-stop{height:28px;padding:0 12px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.dangerSoft};color:${T.dangerInk};font:700 11px ${FONT_UI};cursor:pointer}
.fc-ps-go:disabled,.fc-ps-stop:disabled{opacity:.45;cursor:default}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.PauseShot",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_PauseShot") return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const root = document.createElement("div");
      root.className = "fc-pause";

      const stateEl = document.createElement("div");
      stateEl.className = "fc-ps-state";
      stateEl.textContent = "Idle — ready to frame";

      const row = document.createElement("div");
      row.className = "fc-ps-row";
      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "fc-ps-go";
      goBtn.textContent = "Resume Shot ◈";
      const stopBtn = document.createElement("button");
      stopBtn.type = "button";
      stopBtn.className = "fc-ps-stop";
      stopBtn.textContent = "Stop";
      row.append(goBtn, stopBtn);
      root.append(stateEl, row);

      const abort = new AbortController();
      const { signal } = abort;
      let waiting = false, generation = 0;
      const syncState = (isWait) => {
        generation++;
        waiting = Boolean(isWait);
        stateEl.classList.toggle("waiting", waiting);
        stateEl.textContent = waiting ? "PAUSED — Frame camera then Resume" : "Idle — ready to frame";
        goBtn.disabled = !waiting;
        stopBtn.disabled = !waiting;
      };
      syncState(false);

      const sendAnswer = async (action) => {
        if (!waiting || signal.aborted || goBtn.disabled) return;
        const ticket = generation;
        goBtn.disabled = stopBtn.disabled = true;
        try {
          const resp = await api.fetchApi("/framecraft/pause_shot/answer", {
            method: "POST", signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ node: String(this.id), action, shot: {} }),
          });
          if (signal.aborted || ticket !== generation) return;
          if (!resp.ok) {
            showToast({ severity: "warn", detail: "Pause gate is not waiting." });
            return;
          }
          syncState(false);
        } catch {
          if (!signal.aborted && ticket === generation) showToast({ severity: "error", detail: "Failed to contact ComfyUI pause endpoint." });
        } finally {
          if (!signal.aborted && ticket === generation) goBtn.disabled = stopBtn.disabled = false;
        }
      };

      goBtn.onclick = () => { void sendAnswer("continue"); };
      stopBtn.onclick = () => { void sendAnswer("stop"); };

      api.addEventListener("framecraft-pause-shot", (ev) => {
        if (String(ev?.detail?.node) === String(this.id)) syncState(true);
      }, { signal });
      api.addEventListener("framecraft-pause-shot-done", (ev) => {
        if (String(ev?.detail?.node) === String(this.id)) syncState(false);
      }, { signal });
      chainCallback(this, "onRemoved", () => abort.abort());

      const dom = this.addDOMWidget("fc_pause_shot", "fc_pause_shot", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 280, minHeight: 88, minNodeSize: [280, 88], exactMinWidth: true });
      ensureNodeMinHeight(this);
    });
  },
});
