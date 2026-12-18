// Model Frames ◈ — model-aware duration slider & live frame formula readout.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { linkSlots } from "../shared/graph_links.mjs";
import { holdNodeMinWidth, pinVuePanelHeight, scheduleVueSlotSync } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import { computeModelFrames, connectedLengthHooks, findLengthHookTargets } from "../shared/video_frames_math.mjs";

const NODE_CLASS = "FRAMECRAFT_VideoFrames";
const CSS_ID = "fc-vframes-css";

let panelId = 0;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-vf-panel{box-sizing:border-box;width:100%;overflow:hidden;container-type:inline-size}
.fc-vf{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;padding:6px 8px 8px;font:11.5px ${FONT_UI};color:#d8e0fa}
.fc-vf *{box-sizing:border-box}
.fc-vf-row{display:grid;grid-template-columns:66px 1fr;gap:8px;align-items:center;min-width:0}
.fc-vf-row label{color:#919dc7;font:600 11px ${FONT_UI};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-vf-sel{min-width:0;width:100%;height:28px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:#f1f4ff;font:600 11.5px ${FONT_UI};cursor:pointer}
.fc-vf-sel:focus{outline:none;border-color:${T.brand}}
.fc-vf-slider-row{display:flex;align-items:center;gap:8px;min-width:0}
.fc-vf-range{flex:1 1 auto;min-width:0;height:24px;margin:0;accent-color:${T.brand};cursor:pointer}
.fc-vf-sec-box{flex:none;width:62px;height:26px;padding:0 6px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:rgba(10,12,22,.82);color:${T.brandGlow};font:700 12.5px ${FONT_MONO};text-align:center}
.fc-vf-sec-box:focus{outline:none;border-color:${T.brand}}
.fc-vf-presets{display:flex;gap:4px;min-width:0}
.fc-vf-presets button{flex:1;min-width:0;height:24px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:#b2bde5;font:600 10.5px ${FONT_MONO};cursor:pointer}
.fc-vf-presets button:hover{background:${T.fillHover};color:#fff}
.fc-vf-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:3px;height:28px;padding:2px;border-radius:${RADIUS_CONTROL}px;background:rgba(10,12,22,.62)}
.fc-vf-seg label{position:relative;display:grid;place-items:center;border-radius:4px;cursor:pointer;font-size:10.5px;color:#b2bde5}
.fc-vf-seg input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0}
.fc-vf-seg label:has(:checked),.fc-vf-presets button.on{background:#4856c4;color:#fff}
.fc-vf-readout{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid rgba(108,123,255,.28);border-radius:${RADIUS_CONTROL}px;background:linear-gradient(135deg,rgba(108,123,255,.14),rgba(10,12,22,.78))}
.fc-vf-frames{color:#eef3ff;font:700 17px/1.1 ${FONT_MONO};text-shadow:0 0 12px rgba(108,123,255,.55)}
.fc-vf-meta{color:#9ca8d6;font:600 10.5px/1.2 ${FONT_MONO};text-align:right;white-space:nowrap}
.fc-vf-custom{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.fc-vf-custom.hidden{display:none}
.fc-vf-cfield{display:flex;flex-direction:column;gap:2px;min-width:0}
.fc-vf-cfield span{font:600 9.5px ${FONT_UI};color:#8490bb;text-transform:uppercase}
.fc-vf-cfield input{width:100%;height:24px;padding:0 4px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:rgba(10,12,22,.75);color:#e6ecff;font:600 11px ${FONT_MONO};text-align:center}
.fc-vf-hook-row{display:flex;align-items:center;gap:6px;min-width:0}
.fc-vf-hook{flex:none;min-width:0;min-height:26px;padding:4px 8px;border:1px solid rgba(108,123,255,.35);border-radius:${RADIUS_CONTROL}px;background:rgba(108,123,255,.16);color:#dce4ff;font:600 11px ${FONT_UI};cursor:pointer;transition:background .12s,border-color .12s}
.fc-vf-hook:hover:not(:disabled){background:${T.brand};border-color:${T.brand};color:${T.onBrand}}
.fc-vf summary{cursor:pointer;padding:6px 4px;color:#c2c9ff;font-weight:600}
.fc-vf-target{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;padding:6px 0;border-top:1px solid ${T.borderSoft};overflow-wrap:anywhere}
.fc-vf-target span{flex:1 1 135px}
.fc-vf-target[data-diff=true] span,.fc-vf-message{color:#ffd59f}
.fc-vf [hidden],.fc-vf-message:empty,.fc-vf-presets:empty{display:none}
.fc-vf :is(input,button,summary,select):focus-visible,.fc-vf-seg label:has(:focus-visible){outline:2px solid #bec9ff;outline-offset:1px}
@container (max-width:360px){
  .fc-vf .fc-vf-row:first-child{grid-template-columns:minmax(0,1fr);gap:3px}
  .fc-vf-target{align-items:stretch;flex-direction:column}
  .fc-vf-target span{flex:auto}
}
.fc-vf-hook:disabled{opacity:.48;cursor:default}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.VideoFrames",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const getW = (n) => this.widgets?.find((w) => w.name === n);
      for (const n of ["model", "seconds", "snap_mode", "custom_fps", "custom_step", "custom_offset", "custom_max_seconds"]) {
        hideWidget(getW(n));
      }

      const root = document.createElement("div");
      root.className = "fc-vf";
      const id = "fc-vf-" + ++panelId;

      // Model row
      const mRow = document.createElement("div");
      mRow.className = "fc-vf-row";
      const mLbl = document.createElement("label");
      mLbl.textContent = "Model";
      const sel = document.createElement("select");
      sel.className = "fc-vf-sel";
      const modelW = getW("model");
      for (const opt of modelW?.options?.values ?? []) {
        const o = document.createElement("option");
        o.value = opt;
        o.textContent = opt;
        sel.append(o);
      }
      mLbl.htmlFor = sel.id = id + "-model";
      mRow.append(mLbl, sel);

      // Slider + Seconds box
      const sRow = document.createElement("div");
      sRow.className = "fc-vf-row";
      const sLbl = document.createElement("label");
      sLbl.textContent = "Duration";
      const sCtrl = document.createElement("div");
      sCtrl.className = "fc-vf-slider-row";
      const range = document.createElement("input");
      range.type = "range";
      range.className = "fc-vf-range";
      range.min = "0.5";
      range.step = "0.1";
      const secBox = document.createElement("input");
      secBox.type = "text";
      secBox.className = "fc-vf-sec-box";
      sLbl.htmlFor = range.id = id + "-duration";
      secBox.setAttribute("aria-label", "Duration in seconds");
      secBox.inputMode = "decimal";
      sCtrl.append(range, secBox);
      sRow.append(sLbl, sCtrl);

      // Quick duration pills
      const presets = document.createElement("div");
      presets.className = "fc-vf-presets";

      // Snap mode
      const gRow = document.createElement("div");
      gRow.className = "fc-vf-row";
      const gLbl = document.createElement("label");
      gLbl.textContent = "Grid snap";
      const seg = document.createElement("div");
      seg.className = "fc-vf-seg";
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-label", "Grid snap");
      const snapBtns = [];
      for (const [val, lbl] of [["nearest", "Nearest"], ["ceil", "Round Up"], ["floor", "Round Dn"]]) {
        const label = document.createElement("label");
        const b = document.createElement("input");
        b.type = "radio";
        b.name = id + "-snap";
        b.value = val;
        b.onchange = () => {
          const w = getW("snap_mode");
          if (w) { w.value = val; w.callback?.(val); }
          sync();
          notifyChange();
        };
        label.append(b, lbl);
        seg.append(label);
        snapBtns.push([val, b]);
      }
      gRow.append(gLbl, seg);

      // Custom formula fields
      const customWrap = document.createElement("div");
      customWrap.className = "fc-vf-custom hidden";
      const customInputs = {};
      for (const [key, title, isInt] of [
        ["custom_fps", "FPS", false],
        ["custom_step", "Step", true],
        ["custom_offset", "Offset", true],
        ["custom_max_seconds", "Max (s)", false],
      ]) {
        const cell = document.createElement("div");
        cell.className = "fc-vf-cfield";
        const sp = document.createElement("span");
        sp.textContent = title;
        const inp = document.createElement("input");
        inp.type = "text";
        inp.setAttribute("aria-label", title);
        inp.inputMode = isInt ? "numeric" : "decimal";
        inp.name = key;
        inp.onchange = () => {
          const w = getW(key);
          if (!w || signal.aborted) return;
          const raw = inp.value.trim();
          const v = Number(raw);
          const { min, max } = w.options ?? {};
          if (!/^\d*\.?\d+$/.test(raw) || !Number.isFinite(v) || (isInt && !Number.isInteger(v)) || v < min || v > max) {
            inp.value = String(w.value);
            const bounds = min != null && max != null ? " from " + min + " to " + max : "";
            message.textContent = "Enter " + (isInt ? "a whole number" : "a number") + bounds + " for " + title + ".";
            return;
          }
          message.textContent = "";
          w.value = v;
          w.callback?.(v);
          sync();
          notifyChange();
        };
        customInputs[key] = inp;
        cell.append(sp, inp);
        customWrap.append(cell);
      }

      // Luminous Readout
      const readout = document.createElement("div");
      readout.className = "fc-vf-readout";
      const big = document.createElement("div");
      big.className = "fc-vf-frames";
      const meta = document.createElement("div");
      meta.className = "fc-vf-meta";
      readout.append(big, meta);

      const panel = document.createElement("div");
      panel.className = "fc-vf-panel";
      panel.append(root);
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      const rows = document.createElement("div");
      const hookRow = document.createElement("div");
      hookRow.className = "fc-vf-hook-row";
      const picker = document.createElement("select");
      picker.className = "fc-vf-sel";
      picker.setAttribute("aria-label", "Length target");
      const hookBtn = document.createElement("button");
      hookBtn.type = "button";
      hookBtn.className = "fc-vf-hook";
      hookBtn.textContent = "Connect";
      hookRow.append(picker, hookBtn);
      const message = document.createElement("div");
      message.className = "fc-vf-message";
      message.setAttribute("role", "status");
      details.append(summary, rows);
      root.append(mRow, sRow, presets, gRow, customWrap, readout, details, message);
      const lifetime = new AbortController();
      const { signal } = lifetime;
      let height = 206;
      let repaint = null;
      let graphRefresh = null;
      let links = [];
      let presetKey = "";
      let candidates = [];

      const currentFramesInfo = () => computeModelFrames(
        getW("model")?.value ?? sel.value,
        getW("seconds")?.value ?? 5,
        getW("snap_mode")?.value ?? "nearest",
        {
          fps: getW("custom_fps")?.value ?? 24,
          step: getW("custom_step")?.value ?? 17,
          offset: getW("custom_offset")?.value ?? 5,
          maxSeconds: getW("custom_max_seconds")?.value ?? 15,
        },
      );

      const paintLinks = (frames) => {
        let differences = 0;
        for (const { target, slotName, widget, label, button, row } of links) {
          const local = widget?.value;
          const known = Number.isInteger(local);
          const diff = known && local !== frames;
          if (diff) differences++;
          if (!details.open) continue;
          const name = "#" + target.id + " · " + slotName;
          label.textContent = name + (known ? " · Local " + local : " · Linked");
          row.dataset.diff = String(diff);
          button.hidden = !known;
          button.disabled = !diff || frames < widget?.options?.min || frames > widget?.options?.max;
          button.textContent = diff ? (button.disabled ? "Outside limits" : "Set local length to " + frames) : "Matches";
          button.setAttribute("aria-label", button.textContent + " for " + name);
        }
        summary.textContent = links.length + " connected" + (differences
          ? " · " + differences + (differences === 1 ? " local value differs" : " local values differ") : "");
      };

      const refreshPicker = () => {
        const g = this.graph;
        if (!g || signal.aborted) return;
        const prior = candidates[picker.value];
        candidates = findLengthHookTargets(g.nodes ?? g._nodes, this.id)
          .filter(({ node, slotIndex }) => slotIndex < 0 || !(node.isInputConnected?.(slotIndex) ?? (node.inputs[slotIndex].link != null)));
        const selection = new Set(app.canvas?.selectedItems ?? Object.values(app.canvas?.selected_nodes ?? {}));
        const selected = candidates.filter(c => selection.has(c.node));
        const pick = candidates.find(c => c.node === prior?.node && c.slotName === prior.slotName)
          ?? (selected.length === 1 ? selected[0] : null);
        const empty = candidates.length ? "Choose length target" : "No free INT length inputs";
        const labels = candidates.map(({ node, title, slotName }) => "#" + node.id + " · " + title + " · " + slotName);
        if (picker.length !== labels.length + 1 || labels.some((s, i) => picker.options[i + 1].textContent !== s)) {
          picker.replaceChildren(new Option(empty, ""), ...labels.map((s, i) => new Option(s, String(i))));
        }
        const value = pick ? String(candidates.indexOf(pick)) : candidates.length === 1 ? "0" : "";
        if (picker.value !== value) picker.value = value;
        if (hookBtn.disabled !== !value) hookBtn.disabled = !value;
        const hidden = !!links.length && !candidates.length;
        if (hookRow.hidden !== hidden) hookRow.hidden = hidden;
      };

      const refreshConnections = () => {
        if (signal.aborted) return;
        links = connectedLengthHooks(this).map(link => {
          const row = document.createElement("div");
          row.className = "fc-vf-target";
          const label = document.createElement("span");
          const button = document.createElement("button");
          button.className = "fc-vf-hook";
          button.type = "button";
          row.append(label, button);
          return { ...link, row, label, button };
        });
        // Populate controls off the canvas. Classic can retain detached controls
        // when their options and disabled state change during a graph update.
        paintLinks(currentFramesInfo().frames);
        rows.replaceChildren(...links.map(item => item.row));
        details.hidden = !links.length;
        hookRow.remove();
        refreshPicker();
        if (links.length) details.append(hookRow);
        else root.insertBefore(hookRow, message);
      };

      const setLocalLength = (link) => {
        const g = this.graph;
        if (!g || signal.aborted) return;
        const live = connectedLengthHooks(this).find(item => item.target === link.target &&
          item.slotIndex === link.slotIndex && item.linkId === link.linkId && item.widget === link.widget);
        const widget = live?.widget;
        const { frames } = currentFramesInfo();
        if (!Number.isInteger(widget?.value) || frames < widget.options?.min || frames > widget.options?.max) {
          message.textContent = "Length input changed. Check the connection.";
          refreshConnections();
          return;
        }
        if (widget.value === frames) return;
        g.beforeChange?.();
        try {
          if (typeof widget.setValue === "function") widget.setValue(frames);
          else {
            widget.value = frames;
            widget.callback?.(frames, app.canvas, live.target);
          }
          message.textContent = widget.value === frames
            ? "Local length updated on #" + live.target.id + ". Use Undo to restore it."
            : "Target rejected this length. Check its limits.";
        } finally {
          g.afterChange?.();
          g.setDirtyCanvas?.(true, true);
          paintLinks(frames);
          const tracker = app.extensionManager?.workflow?.activeWorkflow?.changeTracker;
          if (typeof tracker?.captureCanvasState === "function") tracker.captureCanvasState();
          else notifyChange();
        }
      };

      rows.onclick = (event) => {
        const link = links.find(item => item.button === event.target);
        if (link) setLocalLength(link);
      };
      details.ontoggle = () => {
        if (!details.open || signal.aborted) return;
        refreshConnections();
      };
      picker.onchange = () => { hookBtn.disabled = !picker.value; };
      picker.onfocus = refreshPicker;
      hookBtn.onclick = () => {
        const g = this.graph;
        const picked = candidates[picker.value];
        if (!g || signal.aborted || !picked) return;
        const { node, slotName, widget } = picked;
        if (g.getNodeById(node.id) !== node) {
          message.textContent = "Target removed. Choose another length input.";
          refreshConnections();
          return;
        }
        let slot = picked.slotIndex;
        const findSlot = () => node.inputs?.findIndex(i => i.name === slotName || i.widget?.name === slotName) ?? -1;
        let added = false;
        try {
          if (slot < 0 && widget && node.widgets?.includes(widget) && findSlot() < 0) {
            if (typeof node.convertWidgetToInput === "function") node.convertWidgetToInput(widget);
            else if (typeof node.addInput === "function" && typeof node.removeInput === "function") {
              node.addInput(slotName, "INT", { widget: { name: slotName } });
              added = true;
            }
            slot = findSlot();
          }
          if (slot >= 0 && slot === findSlot() && linkSlots(this, 0, node, slot, { onlyIfFree: true })) {
            added = false;
            message.textContent = "";
            g.setDirtyCanvas?.(true, true);
            notifyChange();
          } else {
            message.textContent = "Input occupied or incompatible. Choose a free INT length input.";
          }
        } catch {
          message.textContent = "Could not connect. Check the target and try wiring it manually.";
        } finally {
          if (added && slot >= 0 && node.inputs[slot]?.link == null) node.removeInput(slot);
          refreshConnections();
        }
      };

      // A drag changes values, never the graph topology or the preset list.
      const paintDuration = (info) => {
        if (document.activeElement !== secBox) secBox.value = info.seconds + "s";
        for (const b of presets.children) {
          const on = Number(b.value) === info.seconds;
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", String(on));
        }
        big.textContent = info.frames + " frames";
        meta.textContent = info.actualSeconds.toFixed(2) + "s · " + info.fps + " fps · " + info.formula;
        paintLinks(info.frames);
      };

      const sync = () => {
        if (signal.aborted) return;
        const info = currentFramesInfo();
        sel.value = getW("model")?.value ?? sel.value;
        range.max = String(info.maxSeconds);
        range.value = String(info.seconds);
        const key = info.presets.join(",");
        if (key !== presetKey) {
          presetKey = key;
          presets.replaceChildren(...info.presets.map(p => {
            const b = document.createElement("button");
            b.type = "button";
            b.value = String(p);
            b.textContent = p + "s";
            b.onclick = () => commitSeconds(p);
            return b;
          }));
        }
        for (const [val, radio] of snapBtns) radio.checked = val === getW("snap_mode")?.value;
        customWrap.classList.toggle("hidden", sel.value !== "Custom Formula");
        for (const [k, inp] of Object.entries(customInputs)) {
          if (document.activeElement !== inp) inp.value = String(getW(k)?.value ?? "");
        }
        paintDuration(info);
      };

      const commitSeconds = (seconds) => {
        const w = getW("seconds");
        if (!w || signal.aborted) return;
        w.value = seconds;
        w.callback?.(seconds);
        message.textContent = "";
        sync();
        notifyChange();
      };
      sel.onchange = () => {
        const w = getW("model");
        if (w) { w.value = sel.value; w.callback?.(sel.value); }
        sync();
        notifyChange();
      };
      range.oninput = () => {
        const w = getW("seconds");
        if (!w || signal.aborted) return;
        // Keep the prompt correct even when queued before the next paint.
        w.value = range.valueAsNumber;
        if (repaint === null) repaint = requestAnimationFrame(() => {
          repaint = null;
          if (!signal.aborted) paintDuration(currentFramesInfo());
        });
      };
      range.onchange = () => commitSeconds(range.valueAsNumber);
      secBox.onchange = () => {
        const raw = secBox.value.trim().replace(/s$/i, "").trim();
        const parsed = Number(raw);
        if (!/^\d*\.?\d+$/.test(raw) || !Number.isFinite(parsed) || parsed < 0.5 || parsed > Number(range.max)) {
          message.textContent = "Enter a duration from 0.5 to " + range.max + " seconds.";
          secBox.value = currentFramesInfo().seconds + "s";
          return;
        }
        commitSeconds(parsed);
      };

      root.addEventListener("keydown", (e) => {
        if (e.target.matches("input,select,summary,button")) keepKeyInField(e);
        if (e.target.matches("input[type=text]")) {
          if (e.key === "Escape") {
            e.target.value = e.target === secBox ? currentFramesInfo().seconds + "s" : String(getW(e.target.name)?.value ?? "");
          }
          if (e.key === "Enter" || e.key === "Escape") e.target.blur();
        }
      });
      for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
        root.addEventListener(ev, e => {
          if (e.target.closest("input,label,select,summary,button")) e.stopPropagation();
        });
      }

      const dom = this.addDOMWidget("fc_video_frames", "fc_video_frames", panel, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => height,
      });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      dom.computeSize = w => [Math.max(330, Number(w || this.size?.[0] || 330)), height];
      pinVuePanelHeight(dom);
      dom.options.minNodeSize = [330, 190];
      holdNodeMinWidth(dom, 330, { signal });

      // Measure the inner content, not the height allocated by the renderer.
      let autoHeight = 0;
      const resize = new ResizeObserver(() => {
        if (signal.aborted || !panel.isConnected || !root.offsetHeight) return;
        // Classic subtracts the widget's vertical margins from its drawing area.
        height = root.offsetHeight + 2 * (dom.margin ?? 10);
        const min = Math.max(height + 20, this.computeSize?.()[1] ?? 0);
        const [width, current] = this.size;
        if (current < min || (current === autoHeight && min < autoHeight)) {
          this.setSize([Math.max(width, 330), min]);
          autoHeight = this.size[1];
        }
        scheduleVueSlotSync(this, panel, { reset: true });
      });
      resize.observe(root);

      const scheduleConnections = () => {
        if (signal.aborted || graphRefresh !== null) return;
        graphRefresh = requestAnimationFrame(() => {
          graphRefresh = null;
          refreshConnections();
        });
      };
      sync();
      scheduleConnections();
      chainCallback(this, "onConfigure", () => queueMicrotask(() => {
        if (signal.aborted) return;
        sync();
        scheduleConnections();
      }));
      chainCallback(this, "onAdded", scheduleConnections);
      chainCallback(this, "onConnectionsChange", scheduleConnections);
      chainCallback(this, "onMouseEnter", () => {
        if (!signal.aborted && (!links.length || details.open)) refreshPicker();
      });
      chainCallback(this, "onRemoved", () => {
        lifetime.abort();
        resize.disconnect();
        if (repaint !== null) cancelAnimationFrame(repaint);
        if (graphRefresh !== null) cancelAnimationFrame(graphRefresh);
        // A native select can outlive its panel after its option list changes.
        picker.onfocus = picker.onchange = hookBtn.onclick = null;
        hookRow.replaceChildren();
        rows.onclick = null;
        rows.replaceChildren();
        candidates = [];
        links = [];
      });
    });
  },
});
