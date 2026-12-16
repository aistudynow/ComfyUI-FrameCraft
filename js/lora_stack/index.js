// LoRA Stack ◈ — interactive multi-LoRA stack with toggles, search, and trigger chips.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-lora-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-lora{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-lora-bar{flex:none;display:flex;gap:6px;align-items:center}
.fc-lora-bar select{flex:1 1 auto;min-width:0;height:26px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.ink};font:11.5px ${FONT_UI}}
.fc-lora-add{flex:none;height:26px;padding:0 10px;border:none;border-radius:${RADIUS_XS}px;background:${T.brand};color:${T.onBrand};font:600 11px ${FONT_UI};cursor:pointer}
.fc-lora-list{flex:1 1 auto;min-height:80px;overflow:auto;display:flex;flex-direction:column;gap:5px}
.fc-lora-row{display:grid;grid-template-columns:22px 1fr 78px 22px 22px;gap:6px;align-items:center;padding:4px 6px;border-radius:${RADIUS_CONTROL}px;background:${T.surface};border:1px solid ${T.borderSoft}}
.fc-lora-row.off{opacity:.48}
.fc-lora-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:${T.ink}}
.fc-lora-toggle{width:20px;height:20px;border:none;border-radius:5px;background:${T.fill};color:${T.label};cursor:pointer;font-weight:700}
.fc-lora-toggle.on{background:${T.brand};color:${T.onBrand}}
.fc-lora-curve{width:20px;height:20px;border:1px solid ${T.borderSoft};border-radius:5px;background:${T.fill};color:${T.label};cursor:pointer;font:600 10px ${FONT_UI}}
.fc-lora-curve.on{background:${T.warmSoft};color:${T.warmInk};border-color:${T.warm}}
.fc-lora-del{width:20px;height:20px;border:none;border-radius:5px;background:transparent;color:${T.faint};cursor:pointer}
.fc-lora-del:hover{color:${T.dangerInk};background:${T.dangerSoft}}
.fc-lora-empty{padding:14px;text-align:center;color:${T.faint};border:1px dashed ${T.rule};border-radius:${RADIUS_CONTROL}px}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.LoraStack",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_LoraStack") return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const dataWidget = this.widgets?.find((w) => w.name === "loras");
      hideWidget(dataWidget);
      hideWidget(this.widgets?.find((w) => w.name === "trigger_separator"));
      hideWidget(this.widgets?.find((w) => w.name === "on_missing"));

      const root = document.createElement("div");
      root.className = "fc-lora";

      const bar = document.createElement("div");
      bar.className = "fc-lora-bar";
      const picker = document.createElement("select");
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "fc-lora-add";
      addBtn.textContent = "+ Add";
      bar.append(picker, addBtn);

      const list = document.createElement("div");
      list.className = "fc-lora-list";
      root.append(bar, list);

      let rows = [];
      const parseRows = () => {
        try {
          const parsed = JSON.parse(dataWidget?.value || "[]");
          rows = Array.isArray(parsed) ? parsed : [];
        } catch {
          rows = [];
        }
      };
      const saveRows = (settle = true) => {
        if (dataWidget) {
          dataWidget.value = JSON.stringify(rows);
          dataWidget.callback?.(dataWidget.value);
        }
        if (settle) notifyChange();
      };

      const render = () => {
        list.textContent = "";
        if (!rows.length) {
          const empty = document.createElement("div");
          empty.className = "fc-lora-empty";
          empty.textContent = "Pick a LoRA above to add it to your stack.";
          list.append(empty);
          return;
        }
        rows.forEach((row, idx) => {
          const el = document.createElement("div");
          el.className = `fc-lora-row${row.enabled === false ? " off" : ""}`;

          const tog = document.createElement("button");
          tog.type = "button";
          tog.className = `fc-lora-toggle${row.enabled !== false ? " on" : ""}`;
          tog.textContent = row.enabled !== false ? "✓" : "";
          tog.onclick = () => { row.enabled = row.enabled === false; saveRows(); render(); };

          const name = document.createElement("span");
          name.className = "fc-lora-name";
          name.textContent = String(row.lora || "").split(/[\\/]/).pop();
          name.title = row.lora || "";

          const scrub = makeScrubInput({
            value: Number(row.strength_model ?? 1.0),
            min: -4, max: 4, step: 0.05, fineStep: 0.01, decimals: 2, width: 78,
            onChange: (v) => { row.strength_model = v; row.strength_clip = v; saveRows(false); },
            onSettle: () => notifyChange(),
          });

          const curve = document.createElement("button");
          curve.type = "button";
          curve.className = `fc-lora-curve${row.curve ? " on" : ""}`;
          curve.textContent = "~";
          curve.title = "Follow wired Strength Curve ◈";
          curve.onclick = () => { row.curve = !row.curve; saveRows(); render(); };

          const del = document.createElement("button");
          del.type = "button";
          del.className = "fc-lora-del";
          del.textContent = "✕";
          del.onclick = () => { rows.splice(idx, 1); saveRows(); render(); };

          el.append(tog, name, scrub.root, curve, del);
          list.append(el);
        });
      };

      addBtn.onclick = () => {
        if (!picker.value) return;
        rows.push({
          id: `r${Date.now().toString(36)}_${rows.length}`,
          lora: picker.value,
          enabled: true,
          strength_model: 1.0,
          strength_clip: 1.0,
          curve: false,
          triggers: [],
        });
        saveRows();
        render();
      };

      const refreshList = async () => {
        try {
          const resp = await api.fetchApi("/framecraft/loras/list");
          const data = await resp.json();
          picker.textContent = "";
          for (const item of data?.loras ?? []) {
            const opt = document.createElement("option");
            opt.value = item;
            opt.textContent = item;
            picker.append(opt);
          }
        } catch {}
      };

      const dom = this.addDOMWidget("fc_lora_stack", "fc_lora_stack", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 340, minHeight: 190, minNodeSize: [340, 190], exactMinWidth: true });
      ensureNodeMinHeight(this);

      parseRows();
      render();
      refreshList();
      chainCallback(this, "onConfigure", () => { parseRows(); render(); });
    });
  },
});
