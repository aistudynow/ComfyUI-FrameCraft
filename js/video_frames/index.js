// Model Frames ◈ — model-aware duration slider & live frame formula readout.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange, showToast } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { linkSlots } from "../shared/graph_links.mjs";
import { holdNodeMinWidth, pinVuePanelHeight, scheduleVueSlotSync } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import { computeModelFrames, connectedLengthHook, findLengthHookTargets } from "../shared/video_frames_math.mjs";

const NODE_CLASS = "FRAMECRAFT_VideoFrames";
const CSS_ID = "fc-vframes-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-vf{box-sizing:border-box;display:flex;flex-direction:column;gap:7px;width:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:#d8e0fa}
.fc-vf *{box-sizing:border-box}
.fc-vf-row{display:grid;grid-template-columns:66px 1fr;gap:8px;align-items:center;min-width:0}
.fc-vf-row label{color:#919dc7;font:600 11px ${FONT_UI};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-vf-sel{min-width:0;width:100%;height:28px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:#f1f4ff;font:600 11.5px ${FONT_UI};cursor:pointer}
.fc-vf-sel:focus{outline:none;border-color:${T.brand}}
.fc-vf-slider-row{display:flex;align-items:center;gap:8px;min-width:0}
.fc-vf-range{flex:1 1 auto;min-width:0;height:6px;margin:0;accent-color:${T.brand};cursor:pointer}
.fc-vf-sec-box{flex:none;width:62px;height:26px;padding:0 6px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:rgba(10,12,22,.82);color:${T.brandGlow};font:700 12.5px ${FONT_MONO};text-align:center}
.fc-vf-sec-box:focus{outline:none;border-color:${T.brand}}
.fc-vf-presets{display:flex;gap:4px;min-width:0}
.fc-vf-presets button{flex:1;min-width:0;height:22px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:#b2bde5;font:600 10.5px ${FONT_MONO};cursor:pointer}
.fc-vf-presets button:hover{background:${T.fillHover};color:#fff}
.fc-vf-presets button.on{background:${T.brand};color:${T.onBrand}}
.fc-vf-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:3px;height:26px;padding:2px;border-radius:${RADIUS_CONTROL}px;background:rgba(10,12,22,.62)}
.fc-vf-seg button{min-width:0;border:none;border-radius:${RADIUS_XS}px;background:transparent;color:#939ec7;font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-vf-seg button.on{background:${T.brand};color:${T.onBrand}}
.fc-vf-readout{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid rgba(108,123,255,.28);border-radius:${RADIUS_CONTROL}px;background:linear-gradient(135deg,rgba(108,123,255,.14),rgba(10,12,22,.78))}
.fc-vf-frames{color:#eef3ff;font:700 17px/1.1 ${FONT_MONO};text-shadow:0 0 12px rgba(108,123,255,.55)}
.fc-vf-meta{color:#9ca8d6;font:600 10.5px/1.2 ${FONT_MONO};text-align:right;white-space:nowrap}
.fc-vf-custom{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.fc-vf-custom.hidden{display:none}
.fc-vf-cfield{display:flex;flex-direction:column;gap:2px;min-width:0}
.fc-vf-cfield span{font:600 9.5px ${FONT_UI};color:#8490bb;text-transform:uppercase}
.fc-vf-cfield input{width:100%;height:24px;padding:0 4px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:rgba(10,12,22,.75);color:#e6ecff;font:600 11px ${FONT_MONO};text-align:center}
.fc-vf-hook-row{display:flex;align-items:center;gap:6px;min-width:0}
.fc-vf-hook{flex:1 1 auto;min-width:0;height:26px;padding:0 10px;border:1px solid rgba(108,123,255,.35);border-radius:${RADIUS_CONTROL}px;background:rgba(108,123,255,.16);color:#dce4ff;font:600 11px ${FONT_UI};cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .12s,border-color .12s}
.fc-vf-hook:hover:not(:disabled){background:${T.brand};border-color:${T.brand};color:${T.onBrand}}
.fc-vf-hook.linked{background:rgba(46,232,220,.14);border-color:rgba(46,232,220,.45);color:#7ef5ec}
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
      const snapBtns = [];
      for (const [val, lbl] of [["nearest", "Nearest"], ["ceil", "Round Up"], ["floor", "Round Dn"]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = lbl;
        b.onclick = () => {
          const w = getW("snap_mode");
          if (w) { w.value = val; w.callback?.(val); }
          sync();
          notifyChange();
        };
        seg.append(b);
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
        inp.onchange = () => {
          const w = getW(key);
          const v = isInt ? Number.parseInt(inp.value, 10) : Number.parseFloat(inp.value);
          if (Number.isFinite(v) && w) { w.value = v; w.callback?.(v); }
          sync();
          notifyChange();
        };
        inp.addEventListener("keydown", (e) => { keepKeyInField(e); if (e.key === "Enter") inp.blur(); });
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

      // Direct 1-click Length Hook for MiniMax H3 Reference to Video & video nodes
      const hookRow = document.createElement("div");
      hookRow.className = "fc-vf-hook-row";
      const hookBtn = document.createElement("button");
      hookBtn.type = "button";
      hookBtn.className = "fc-vf-hook";
      hookRow.append(hookBtn);

      const panelHeight = () => (sel.value === "Custom Formula" ? 248 : 206);

      const selectedNodesMap = () => app.canvas?.selected_nodes ?? {};
      const allGraphNodes = (g) => g?._nodes ?? g?.nodes ?? [];
      const currentFramesInfo = () =>
        computeModelFrames(
          String(getW("model")?.value || ""),
          Number(getW("seconds")?.value ?? 5),
          String(getW("snap_mode")?.value || "nearest"),
          {
            fps: Number(getW("custom_fps")?.value ?? 24),
            step: Number(getW("custom_step")?.value ?? 17),
            offset: Number(getW("custom_offset")?.value ?? 5),
            maxSeconds: Number(getW("custom_max_seconds")?.value ?? 15),
          },
        );
      const findSlotIdx = (node, slotName) =>
        (node?.inputs ?? []).findIndex((i) => i?.name === slotName || i?.widget?.name === slotName);

      const refreshHookState = (latestFrames) => {
        const g = this.graph ?? app.graph;
        const candidates = findLengthHookTargets(allGraphNodes(g), this.id);
        const dupTitles = candidates.filter((c) => c.title === candidates[0]?.title).length > 1;
        const selected = selectedNodesMap();
        const selectedCandidate = candidates.find((c) => Boolean(selected[c.node?.id]));
        const connected = connectedLengthHook(this, g);

        if (connected && (!selectedCandidate || selectedCandidate.node?.id === connected.target?.id)) {
          hookBtn.classList.add("linked");
          hookBtn.disabled = false;
          const suffix = dupTitles && connected.target?.id != null ? ` #${connected.target.id}` : "";
          hookBtn.textContent = `Hooked \u2192 ${connected.targetTitle}${suffix} (${connected.slotName})`;
          hookBtn.title = "Click to sync value (or select another target node and click to hook it)";
          if (latestFrames != null) {
            const w = connected.target?.widgets?.find((x) => x?.name === connected.slotName);
            if (w && w.value !== latestFrames) w.value = latestFrames;
          }
          return;
        }

        const picked = selectedCandidate ?? candidates[0];
        if (picked) {
          hookBtn.classList.remove("linked");
          hookBtn.disabled = false;
          const suffix = dupTitles && picked.node?.id != null ? ` #${picked.node.id}` : "";
          hookBtn.textContent = `Hook \u2192 ${picked.title}${suffix} (${picked.slotName})`;
          hookBtn.title = `Connect frames output to ${picked.title}${suffix}.${picked.slotName}`;
        } else {
          hookBtn.classList.remove("linked");
          hookBtn.disabled = true;
          hookBtn.textContent = "Place MiniMax H3 node to hook length";
          hookBtn.title = "Add MiniMax H3 Reference to Video (or compatible video node) to connect frames";
        }
      };

      hookBtn.onclick = () => {
        const g = this.graph ?? app.graph;
        if (!g) return;
        const candidates = findLengthHookTargets(allGraphNodes(g), this.id);
        if (!candidates.length) return;
        const selected = selectedNodesMap();
        const picked = candidates.find((c) => Boolean(selected[c.node?.id])) ?? candidates[0];
        let slotIdx = picked.slotIndex >= 0 ? picked.slotIndex : findSlotIdx(picked.node, picked.slotName);
        if (slotIdx < 0 && picked.widget) {
          if (typeof picked.node.addInput === "function") {
            picked.node.addInput(picked.slotName, "INT", { widget: { name: picked.slotName } });
            slotIdx = findSlotIdx(picked.node, picked.slotName);
          }
          if (slotIdx < 0 && typeof picked.node.convertWidgetToInput === "function") {
            picked.node.convertWidgetToInput(picked.widget);
            slotIdx = findSlotIdx(picked.node, picked.slotName);
          }
        }
        if (slotIdx < 0) {
          showToast({ severity: "warn", detail: `Could not expose '${picked.slotName}' socket on ${picked.title}.` });
          return;
        }
        const linked = linkSlots(this, 0, picked.node, slotIdx);
        const curInfo = currentFramesInfo();
        if (linked) {
          if (picked.widget) picked.widget.value = curInfo.frames;
          scheduleVueSlotSync(this, root, { reset: true });
          g.setDirtyCanvas?.(true, true);
          notifyChange();
          showToast({ severity: "success", detail: `Hooked frames \u2192 ${picked.title} (${picked.slotName})` });
        }
        refreshHookState(curInfo.frames);
      };

      const sync = () => {
        const curModel = String(getW("model")?.value || modelW?.options?.values?.[0] || "MiniMax H3 / Hailuo (24 fps · 17n+5)");
        const curSec = Number(getW("seconds")?.value ?? 5);
        const curSnap = String(getW("snap_mode")?.value || "nearest");
        const isCustom = curModel === "Custom Formula";
        sel.value = curModel;

        const custom = {
          fps: Number(getW("custom_fps")?.value ?? 24),
          step: Number(getW("custom_step")?.value ?? 17),
          offset: Number(getW("custom_offset")?.value ?? 5),
          maxSeconds: Number(getW("custom_max_seconds")?.value ?? 15),
        };
        const info = computeModelFrames(curModel, curSec, curSnap, custom);
        range.max = String(info.maxSeconds);
        range.value = String(info.seconds);
        if (document.activeElement !== secBox) secBox.value = `${info.seconds}s`;
        if (getW("seconds") && Number(getW("seconds").value) !== info.seconds) {
          getW("seconds").value = info.seconds;
        }

        presets.replaceChildren();
        for (const p of info.presets) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = `${p}s`;
          b.classList.toggle("on", Math.abs(info.seconds - p) < 0.05);
          b.onclick = () => {
            const w = getW("seconds");
            if (w) { w.value = p; w.callback?.(p); }
            sync();
            notifyChange();
          };
          presets.append(b);
        }

        for (const [val, b] of snapBtns) b.classList.toggle("on", val === curSnap);
        customWrap.classList.toggle("hidden", !isCustom);
        for (const [k, inp] of Object.entries(customInputs)) {
          if (document.activeElement !== inp) inp.value = String(getW(k)?.value ?? "");
        }

        big.textContent = `${info.frames} frames`;
        meta.textContent = `${info.actualSeconds.toFixed(2)}s · ${info.fps} fps · ${info.formula}`;
        refreshHookState(info.frames);
        const targetH = panelHeight() + 20;
        if (this.size && this.size[1] !== targetH) {
          this.setSize?.([Math.max(330, this.size[0] || 330), targetH]);
        }
        scheduleVueSlotSync(this, root);
      };

      sel.onchange = () => {
        const w = getW("model");
        if (w) { w.value = sel.value; w.callback?.(sel.value); }
        sync();
        notifyChange();
      };
      range.oninput = () => {
        const w = getW("seconds");
        const val = Number.parseFloat(range.value);
        if (w && Number.isFinite(val)) w.value = val;
        secBox.value = `${range.value}s`;
        sync();
      };
      range.onchange = () => notifyChange();
      secBox.onchange = () => {
        const parsed = Number.parseFloat(secBox.value.replace(/[^0-9.\-]/g, ""));
        const w = getW("seconds");
        if (w && Number.isFinite(parsed)) {
          const clamped = Math.max(0.5, Math.min(Number(range.max) || 60, parsed));
          w.value = clamped;
          w.callback?.(clamped);
        }
        sync();
        notifyChange();
      };
      secBox.addEventListener("keydown", (e) => {
        keepKeyInField(e);
        if (e.key === "Enter") secBox.blur();
      });

      for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
        root.addEventListener(ev, (e) => {
          if (e.target.closest("input,select,button")) e.stopPropagation();
        });
      }

      root.append(mRow, sRow, presets, gRow, customWrap, readout, hookRow);
      const dom = this.addDOMWidget("fc_video_frames", "fc_video_frames", root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: panelHeight,
      });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      dom.computeSize = (w) => [Math.max(330, Number(w || this.size?.[0] || 330)), panelHeight()];
      pinVuePanelHeight(dom);
      dom.options.minNodeSize = [330, 190];
      holdNodeMinWidth(dom, 330);

      sync();
      chainCallback(this, "onConfigure", () => queueMicrotask(() => {
        sync();
        scheduleVueSlotSync(this, root, { reset: true });
      }));
      chainCallback(this, "onConnectionsChange", () => requestAnimationFrame(() => {
        refreshHookState();
        scheduleVueSlotSync(this, root, { reset: true });
      }));
      chainCallback(this, "onMouseEnter", () => refreshHookState());
    });
  },
});
