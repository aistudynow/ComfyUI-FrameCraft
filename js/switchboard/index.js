// Flow Switchboard ◈ — select workflow groups or node sets and bypass/mute them from one card.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange, showToast } from "../shared/index.mjs";
import { holdNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs";
import {
  MODE_ALWAYS,
  MODE_BYPASS,
  MODE_NEVER,
  cleanOffMode,
  cleanSwitchConfig,
  cleanTitle,
  collectCanvasSelection,
  findGroupMembers,
  findSwitchMembers,
  getGraphGroups,
  hasMatchingSwitch,
  removeSwitchById,
  sortGroupsForCanvas,
  summarizeSwitchState,
} from "../shared/switchboard_math.mjs";
import { FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";

const PROP_KEY = "fc_switchboard";
const CSS_ID = "fc-switchboard-css";
const RECHECK_MS = 300;

const livePanels = new Set();
let drawHookedCanvas = null;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-sw{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:12px ${FONT_UI};color:${T.inkSoft}}
.fc-sw button{user-select:none}
.fc-sw-bar,.fc-sw-opts{display:flex;gap:5px;align-items:center}
.fc-sw-select{flex:1 1 auto;min-width:0;height:26px;padding:0 8px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.inkSoft};font:600 11px ${FONT_UI};cursor:pointer}
.fc-sw-select:hover{background:${T.fillHover}}
.fc-sw-select:focus-visible{outline:none;border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-sw-btn{flex:none;height:26px;padding:0 9px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.fill};color:${T.inkSoft};font:600 10.5px ${FONT_UI};cursor:pointer;white-space:nowrap;transition:background-color .12s,color .12s}
.fc-sw-btn:hover{background:${T.brand};color:${T.onBrand}}
.fc-sw-btn.on{background:${T.brandSoft};color:${T.brandInk}}
.fc-sw-btn.ready{background:${T.brand};color:${T.onBrand}}
.fc-sw-list{display:flex;flex-direction:column;gap:5px}
.fc-sw-row{display:flex;align-items:center;gap:6px;padding:4px 7px;border-radius:${RADIUS_CONTROL}px;background:${T.surface};border:1px solid transparent;min-width:0}
.fc-sw-kind{flex:none;padding:1px 5px;border-radius:4px;font:700 9.5px ${FONT_UI};letter-spacing:.03em;text-transform:uppercase;background:${T.fill};color:${T.label}}
.fc-sw-kind.group{background:${T.brandSoft};color:${T.brandInk}}
.fc-sw-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;cursor:text}
.fc-sw-cnt{flex:none;color:${T.faint};font:600 10px ${FONT_UI};font-variant-numeric:tabular-nums}
.fc-sw-pill{flex:none;display:flex;background:${T.fill};border-radius:6px;padding:2px;gap:2px}
.fc-sw-pill button{border:none;border-radius:4px;padding:2px 8px;background:transparent;color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-sw-pill button.on{background:${T.brand};color:${T.onBrand}}
.fc-sw-pill button.off-on{background:${T.switchOff};color:${T.ink}}
.fc-sw-pill button.mix{box-shadow:inset 0 0 0 1px ${T.warm};color:${T.warmInk}}
.fc-sw-del{flex:none;width:22px;height:22px;padding:0;border:none;border-radius:4px;background:transparent;color:${T.faint};font:700 14px/1 ${FONT_UI};cursor:pointer;display:grid;place-items:center}
.fc-sw-del:hover{background:${T.dangerSoft};color:${T.dangerInk}}
.fc-sw-empty{padding:8px;border:1px dashed ${T.rule};border-radius:${RADIUS_CONTROL}px;color:${T.faint};font:11px/1.4 ${FONT_UI};text-align:center}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.Switchboard",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_Switchboard") return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      this.properties ??= {};
      this.properties[PROP_KEY] = cleanSwitchConfig(this.properties[PROP_KEY]);

      const root = document.createElement("div");
      root.className = "fc-sw";

      const bar = document.createElement("div");
      bar.className = "fc-sw-bar";
      const groupPick = document.createElement("select");
      groupPick.className = "fc-sw-select";
      groupPick.title = "Pick a workflow Group to add a Bypass/Mute switch";
      const addSelBtn = document.createElement("button");
      addSelBtn.type = "button";
      addSelBtn.className = "fc-sw-btn";
      addSelBtn.textContent = "+ Selection";
      addSelBtn.title = "Add the currently selected Group or selected Node(s) from the canvas";
      bar.append(groupPick, addSelBtn);

      const opts = document.createElement("div");
      opts.className = "fc-sw-opts";
      const modeBtn = document.createElement("button");
      modeBtn.type = "button";
      modeBtn.className = "fc-sw-btn";
      const exclBtn = document.createElement("button");
      exclBtn.type = "button";
      exclBtn.className = "fc-sw-btn";
      exclBtn.title = "When 1-Active is ON, enabling one switch automatically bypasses/mutes all other switches on this card";
      const allOnBtn = document.createElement("button");
      allOnBtn.type = "button";
      allOnBtn.className = "fc-sw-btn";
      allOnBtn.textContent = "All On";
      const allOffBtn = document.createElement("button");
      allOffBtn.type = "button";
      allOffBtn.className = "fc-sw-btn";
      allOffBtn.textContent = "All Off";
      opts.append(modeBtn, exclBtn, allOnBtn, allOffBtn);

      const list = document.createElement("div");
      list.className = "fc-sw-list";
      const emptyEl = document.createElement("div");
      emptyEl.className = "fc-sw-empty";
      emptyEl.textContent = "Pick a Group above, or select a Group/Nodes on canvas and click + Selection.";

      root.append(bar, opts, list);

      const state = {
        node: this,
        disposed: false,
        checkedAt: 0,
        timer: null,
        lastSig: "",
        lastPick: null,
        rows: new Map(),
        render: null,
      };

      const capturePick = () => {
        const graph = this.graph || app.graph;
        const current = collectCanvasSelection(app.canvas, graph, this.id);
        if (current) state.lastPick = current;
        return current;
      };

      // Capture current selection BEFORE Vue Nodes 2.0 clears it on click, without blocking button events.
      root.addEventListener("pointerdown", () => {
        capturePick();
      }, true);
      // Keep interactive control events inside the panel so ComfyUI node drag/selection doesn't swallow clicks.
      for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
        root.addEventListener(evtName, (e) => {
          if (e.target.closest("button,select,input")) e.stopPropagation();
        });
      }

      const ensureCfg = () => {
        this.properties ??= {};
        const cur = this.properties[PROP_KEY];
        if (!cur || typeof cur !== "object" || !Array.isArray(cur.switches) || cur.switches.some((s) => !s?.id)) {
          this.properties[PROP_KEY] = cleanSwitchConfig(cur);
        } else {
          cur.offMode = cleanOffMode(cur.offMode);
          cur.exclusive = Boolean(cur.exclusive);
        }
        return this.properties[PROP_KEY];
      };

      const writeCfg = (next) => {
        this.properties ??= {};
        const clean = cleanSwitchConfig(next);
        this.properties[PROP_KEY] = clean;
        (this.graph || app.graph)?.setDirtyCanvas?.(true, true);
        notifyChange();
        render(true);
        return clean;
      };

      const offNodeMode = (cfg) => (cfg.offMode === "mute" ? MODE_NEVER : MODE_BYPASS);

      const applySwitch = (sw, turnOn, cfg, graph) => {
        const members = findSwitchMembers(graph, sw, this.id);
        if (!members.length) return false;
        const targetMode = turnOn ? MODE_ALWAYS : offNodeMode(cfg);
        for (const n of members) n.mode = targetMode;

        if (turnOn && cfg.exclusive) {
          const keep = new Set(members);
          const offMode = offNodeMode(cfg);
          for (const other of cfg.switches) {
            if (other === sw) continue;
            for (const m of findSwitchMembers(graph, other, this.id)) {
              if (!keep.has(m)) m.mode = offMode;
            }
          }
        }
        return true;
      };

      const syncGroupPicker = (cfg, graph) => {
        if (document.activeElement === groupPick) return;
        const groups = sortGroupsForCanvas(getGraphGroups(graph));
        groupPick.textContent = "";
        const ph = document.createElement("option");
        ph.value = "";
        ph.textContent = groups.length ? `+ Pick group (${groups.length})...` : "No groups on canvas";
        groupPick.append(ph);
        groups.forEach((g, idx) => {
          const title = cleanTitle(g.title, `Group ${idx + 1}`);
          const opt = document.createElement("option");
          opt.value = String(idx);
          const count = findGroupMembers(graph, { groupId: g.id ?? null, groupTitle: title }, this.id).length;
          const added = hasMatchingSwitch(cfg.switches, {
            kind: "group",
            groupId: g.id ?? null,
            groupTitle: title,
          });
          opt.textContent = `${added ? "✓ " : ""}${title} (${count})`;
          groupPick.append(opt);
        });
        groupPick.value = "";
      };

      const buildRow = (swId) => {
        const row = document.createElement("div");
        row.className = "fc-sw-row";

        const kind = document.createElement("span");
        const lbl = document.createElement("span");
        lbl.className = "fc-sw-title";
        lbl.addEventListener("dblclick", () => {
          const cfg = ensureCfg();
          const liveSw = cfg.switches.find((item) => item.id === swId);
          if (!liveSw) return;
          const next = typeof prompt === "function" ? prompt("Switch label:", liveSw.title) : null;
          if (next !== null && next.trim()) {
            liveSw.title = cleanTitle(next, liveSw.title);
            writeCfg(cfg);
          }
        });

        const cnt = document.createElement("span");
        cnt.className = "fc-sw-cnt";

        const pill = document.createElement("div");
        pill.className = "fc-sw-pill";
        const offB = document.createElement("button");
        offB.type = "button";
        offB.textContent = "off";
        const onB = document.createElement("button");
        onB.type = "button";
        onB.textContent = "on";

        const toggleRow = (turnOn) => {
          const cfg = ensureCfg();
          const graph = this.graph || app.graph;
          const liveSw = cfg.switches.find((item) => item.id === swId);
          if (!liveSw) return;
          if (!applySwitch(liveSw, turnOn, cfg, graph)) {
            showToast({ severity: "warn", detail: `No nodes found inside '${liveSw.title}'.` });
            return;
          }
          graph?.change?.();
          app.canvas?.setDirty?.(true, true);
          notifyChange();
          render(true);
        };
        offB.onclick = () => toggleRow(false);
        onB.onclick = () => toggleRow(true);
        pill.append(offB, onB);

        const delB = document.createElement("button");
        delB.type = "button";
        delB.className = "fc-sw-del";
        delB.textContent = "×";
        delB.title = "Remove this switch";
        delB.onclick = (e) => {
          e.stopPropagation();
          writeCfg(removeSwitchById(ensureCfg(), swId));
        };

        row.append(kind, lbl, cnt, pill, delB);

        const sync = (sw, idx, members, summary) => {
          kind.className = `fc-sw-kind${sw.kind === "group" ? " group" : ""}`;
          kind.textContent = sw.kind === "group" ? "Grp" : "Node";
          lbl.textContent = sw.title || `Switch ${idx + 1}`;
          lbl.title = `${lbl.textContent} (${members.length} node(s) · double-click to rename)`;
          cnt.textContent = String(members.length);
          cnt.title = `${members.length} node(s) controlled`;
          offB.className = summary === "off" ? "off-on" : summary === "mixed" ? "mix" : "";
          onB.className = summary === "on" ? "on" : "";
        };

        return { row, sync };
      };

      const render = (forceResize = false) => {
        if (state.disposed) return;
        const cfg = ensureCfg();
        const graph = this.graph || app.graph;
        const livePick = capturePick();
        const groups = getGraphGroups(graph);

        modeBtn.textContent = `Off: ${cfg.offMode === "mute" ? "Mute" : "Bypass"}`;
        exclBtn.textContent = cfg.exclusive ? "1-Active: On" : "1-Active: Off";
        exclBtn.classList.toggle("on", cfg.exclusive);
        allOnBtn.style.display = cfg.switches.length && !cfg.exclusive ? "" : "none";
        allOffBtn.style.display = cfg.switches.length ? "" : "none";

        const activePick = livePick ?? state.lastPick;
        const canAddPick = Boolean(activePick && !hasMatchingSwitch(cfg.switches, activePick));
        addSelBtn.classList.toggle("ready", Boolean(livePick && canAddPick));
        addSelBtn.textContent = livePick
          ? livePick.kind === "group"
            ? "+ Add Group"
            : `+ Add (${livePick.nodes.length})`
          : "+ Selection";

        const sigParts = [
          cfg.offMode,
          cfg.exclusive,
          livePick ? `${livePick.kind}:${livePick.title}` : "none",
          groups.map((g) => `${g?.id}:${g?.title}`).join(","),
        ];
        const rowsData = cfg.switches.map((sw, idx) => {
          const members = findSwitchMembers(graph, sw, this.id);
          const summary = summarizeSwitchState(members);
          sigParts.push(`${sw.id}:${sw.title}:${members.length}:${summary}`);
          return { sw, idx, members, summary };
        });

        const sig = sigParts.join("|");
        if (!forceResize && sig === state.lastSig) return;
        state.lastSig = sig;

        syncGroupPicker(cfg, graph);

        if (!rowsData.length) {
          for (const [id, entry] of state.rows) {
            entry.row.remove();
            state.rows.delete(id);
          }
          if (emptyEl.parentElement !== list) list.replaceChildren(emptyEl);
        } else {
          if (emptyEl.parentElement === list) emptyEl.remove();
          const seen = new Set();
          let cursor = list.firstElementChild;
          for (const { sw, idx, members, summary } of rowsData) {
            let entry = state.rows.get(sw.id);
            if (!entry) {
              entry = buildRow(sw.id);
              state.rows.set(sw.id, entry);
            }
            entry.sync(sw, idx, members, summary);
            if (cursor === entry.row) cursor = cursor.nextElementSibling;
            else list.insertBefore(entry.row, cursor);
            seen.add(sw.id);
          }
          for (const [id, entry] of state.rows) {
            if (seen.has(id)) continue;
            entry.row.remove();
            state.rows.delete(id);
          }
        }

        const w = Math.max(330, this.size?.[0] || 365);
        const h = this.computeSize?.()[1] || Math.max(120, root.scrollHeight + 18);
        if (forceResize || Math.abs((this.size?.[0] ?? 0) - w) > 0.5 || Math.abs((this.size?.[1] ?? 0) - h) > 0.5) {
          this.setSize?.([w, h]);
        }
      };

      state.render = render;

      groupPick.addEventListener("change", () => {
        const idx = Number.parseInt(groupPick.value, 10);
        const graph = this.graph || app.graph;
        const groups = sortGroupsForCanvas(getGraphGroups(graph));
        const g = Number.isInteger(idx) ? groups[idx] : null;
        if (!g) return;
        const cfg = ensureCfg();
        const groupTitle = cleanTitle(g.title, `Group ${idx + 1}`);
        const candidate = {
          id: `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: "group",
          title: groupTitle,
          groupId: g.id ?? null,
          groupTitle,
        };
        if (hasMatchingSwitch(cfg.switches, candidate)) {
          showToast({ severity: "info", detail: `Group '${groupTitle}' is already on this switchboard.` });
          groupPick.value = "";
          return;
        }
        cfg.switches.push(candidate);
        groupPick.value = "";
        groupPick.blur();
        writeCfg(cfg);
      });

      addSelBtn.onclick = () => {
        const graph = this.graph || app.graph;
        const picked = collectCanvasSelection(app.canvas, graph, this.id) ?? state.lastPick;
        if (!picked) {
          showToast({
            severity: "warn",
            detail: "Pick a Group from the dropdown above, or select a Group/Nodes on the canvas first.",
          });
          return;
        }
        const cfg = ensureCfg();
        if (hasMatchingSwitch(cfg.switches, picked)) {
          showToast({ severity: "info", detail: `'${picked.title}' is already on this switchboard.` });
          return;
        }
        cfg.switches.push({
          id: `sw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ...picked,
        });
        state.lastPick = null;
        writeCfg(cfg);
      };

      modeBtn.onclick = () => {
        const cfg = ensureCfg();
        cfg.offMode = cfg.offMode === "mute" ? "bypass" : "mute";
        writeCfg(cfg);
      };

      exclBtn.onclick = () => {
        const cfg = ensureCfg();
        cfg.exclusive = !cfg.exclusive;
        writeCfg(cfg);
      };

      allOnBtn.onclick = () => {
        const cfg = ensureCfg();
        const graph = this.graph || app.graph;
        for (const sw of cfg.switches) {
          for (const m of findSwitchMembers(graph, sw, this.id)) m.mode = MODE_ALWAYS;
        }
        graph?.change?.();
        app.canvas?.setDirty?.(true, true);
        notifyChange();
        render(true);
      };

      allOffBtn.onclick = () => {
        const cfg = ensureCfg();
        const graph = this.graph || app.graph;
        const offMode = offNodeMode(cfg);
        for (const sw of cfg.switches) {
          for (const m of findSwitchMembers(graph, sw, this.id)) m.mode = offMode;
        }
        graph?.change?.();
        app.canvas?.setDirty?.(true, true);
        notifyChange();
        render(true);
      };

      const dom = this.addDOMWidget("fc_switchboard", "fc_switchboard", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      dom.computeSize = (w) => [Math.max(330, Number(w || 330)), Math.max(114, root.scrollHeight + 18)];
      pinVuePanelHeight(dom);
      dom.options.minNodeSize = [330, 114];
      holdNodeMinWidth(dom, 330);

      livePanels.add(state);
      if (app.canvas && app.canvas !== drawHookedCanvas) {
        drawHookedCanvas = app.canvas;
        chainCallback(app.canvas, "onDrawForeground", () => {
          for (const st of livePanels) {
            if (st.disposed || st.timer !== null) continue;
            const wait = Math.max(0, st.checkedAt + RECHECK_MS - performance.now());
            st.timer = setTimeout(() => {
              st.timer = null;
              st.checkedAt = performance.now();
              st.render?.(false);
            }, wait);
          }
        });
      }

      render(true);
      chainCallback(this, "onConfigure", () => {
        this.properties ??= {};
        this.properties[PROP_KEY] = cleanSwitchConfig(this.properties[PROP_KEY]);
        render(true);
      });
      chainCallback(this, "onRemoved", () => {
        state.disposed = true;
        if (state.timer !== null) clearTimeout(state.timer);
        livePanels.delete(state);
      });
    });
  },
});
