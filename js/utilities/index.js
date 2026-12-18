// Compact friendly UIs for Image Size ◈, Show Text ◈, Step Preview ◈, and Close Tabs ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange, showToast } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { ensureNodeMinHeight, fillNodeHeight, holdNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs";
import { observeRun } from "../shared/run_events.mjs";
import { forceCloseComfyTabs, getOpenTabInfo } from "../shared/tab_closer.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { limitsLabel, wiredLimits } from "../shared/wired_limits.mjs";

const CSS_ID = "fc-utils-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-showtext{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:12px ${FONT_UI};color:${T.inkSoft}}
.fc-showtext-body{flex:1 1 auto;min-height:70px;overflow:auto;padding:8px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.well};font:12px/1.45 ${FONT_MONO};white-space:pre-wrap;user-select:text}
.fc-step{container-type:inline-size;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-step-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex:none}
.fc-step-stop{height:22px;padding:0 10px;border:none;border-radius:${RADIUS_XS}px;background:${T.dangerSoft};color:${T.dangerInk};font:700 10.5px ${FONT_UI};cursor:pointer}
.fc-step-stop:disabled{cursor:default;opacity:.6}
@container (max-width:295px){.fc-step-bar{flex-direction:column;align-items:stretch}}
.fc-step-stage{position:relative;flex:1 1 auto;min-height:90px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-step-stage img{position:absolute;inset:0;margin:auto;max-width:100%;max-height:100%;object-fit:contain}
.fc-size-bar{box-sizing:border-box;padding:6px 8px;overflow:hidden;background:transparent;color:${T.brandInk};font:600 11.5px ${FONT_MONO};text-align:center}
.fc-closetabs{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;padding:7px 8px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-ct-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.fc-ct-stat{font:500 11px ${FONT_UI};color:${T.label};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fc-ct-badge{flex:none;padding:2px 7px;border-radius:999px;background:${T.brandSoft};color:${T.brandInk};font:600 10.5px ${FONT_MONO}}
.fc-closetabs{container-type:inline-size}
.fc-ct-options{display:grid;gap:4px}
.fc-ct-options label{display:flex;align-items:center;justify-content:space-between;gap:5px}
.fc-ct-options select{height:24px;min-width:0;width:70%;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.ink};font:inherit}
.fc-ct-options input{appearance:none;position:relative;width:30px;height:17px;margin:1px 0;border:1px solid ${T.borderSoft};border-radius:12px;background:${T.fill};cursor:pointer}
.fc-ct-options input::before{content:"";position:absolute;inset:2px auto 2px 2px;width:11px;border-radius:50%;background:${T.ink}}
.fc-ct-options input:checked{background:${T.dangerSoft};border-color:${T.dangerInk}}
.fc-ct-options input:checked::before{left:15px;background:${T.dangerInk}}
.fc-ct-options input:focus-visible{outline:2px solid ${T.brandInk};outline-offset:1px}
@container (min-width:440px){.fc-ct-options{grid-template-columns:1fr 1fr}.fc-ct-options label:last-child{grid-column:1/-1}}
.fc-ct-go{height:30px;width:100%;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.brand};color:${T.onBrand};font:700 11.5px ${FONT_UI};cursor:pointer}
.fc-ct-go.danger{background:${T.dangerSoft};color:${T.dangerInk}}
.fc-ct-go:disabled{opacity:.6;cursor:wait}
.fc-num-box{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;padding:6px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-num-box .fc-scrub{width:100%;height:34px;background:rgba(10,12,22,.82);border-color:rgba(108,123,255,.22)}
.fc-num-box .fc-scrub-input{font:700 15px ${FONT_MONO};color:${T.brandGlow}}
.fc-num-meta{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:14px;padding:0 2px;font:600 10px/1.2 ${FONT_UI};color:#8793bf}
.fc-num-meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fc-num-chips{display:flex;gap:4px}
.fc-num-chips button{flex:1;min-width:0;height:22px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_MONO};cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-num-chips button:hover{background:${T.fillHover};color:${T.inkHover}}
.fc-num-chips button.on{background:${T.brand};color:${T.onBrand}}
.fc-txt-const{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;min-height:0;padding:6px 8px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-txt-const .fc-ct-head{flex:none}
.fc-txt-const textarea{flex:1 1 auto;min-height:0;width:100%;height:100%;box-sizing:border-box;padding:8px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.well};color:${T.ink};font:11.5px/1.45 ${FONT_MONO};resize:none;overflow:auto}
.fc-txt-const textarea:focus{outline:none;border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-ct-pop{position:fixed;z-index:10050;width:264px;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column;gap:7px;padding:10px;border-radius:10px;border:1px solid ${T.rule};border-top:2px solid ${T.brand};background:${T.card};color:${T.inkSoft};font:11.5px ${FONT_UI};box-shadow:0 14px 36px rgba(8,10,18,.68)}
.fc-ct-pop-title{display:flex;align-items:center;justify-content:space-between;gap:6px;color:${T.ink};font:700 12.5px ${FONT_UI}}
.fc-ct-pop-btn{height:29px;width:100%;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.inkSoft};font:600 11px ${FONT_UI};cursor:pointer}
.fc-ct-pop-btn.danger{background:${T.dangerSoft};color:${T.dangerInk};border-color:rgba(248,113,113,.38);font-weight:700}
.fc-ct-pop-btn.brand{background:${T.brand};color:${T.onBrand};border-color:${T.brand};font-weight:700}
.fc-ct-pop-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:4px;border-top:1px solid ${T.rule};font:10.5px ${FONT_UI};color:${T.faint}}
.fc-ct-pop-link{border:none;background:none;padding:0;color:${T.brandInk};font:600 10.5px ${FONT_UI};cursor:pointer}
`;
  document.head.append(s);
}

async function runTabClose(options) {
  const res = await forceCloseComfyTabs({ appObj: app, ...options });
  const msg = `Closed ${res.closedCount} · Skipped ${res.skippedCount}`;
  showToast({ severity: res.reason ? "warn" : "info", detail: [msg, res.reason].filter(Boolean).join(". ") });
  return { ...res, message: msg };
}

function addCloseTabsNodeToCanvas() {
  const LG = globalThis.LiteGraph;
  const graph = app.graph;
  if (!LG?.createNode || !graph) return;
  const node = LG.createNode("FRAMECRAFT_CloseTabs");
  if (!node) return;
  const ds = app.canvas?.ds;
  if (ds && app.canvas?.canvas) {
    const cx = (app.canvas.canvas.width * 0.5 - ds.offset[0] * ds.scale) / ds.scale;
    const cy = (app.canvas.canvas.height * 0.5 - ds.offset[1] * ds.scale) / ds.scale;
    node.pos = [Math.round(cx - 140), Math.round(cy - 80)];
  }
  graph.add(node);
  app.canvas?.selectNode?.(node);
  app.canvas?.setDirty?.(true, true);
}

let activePopover = null;
function closeTabsPopover() {
  activePopover?.cleanup?.();
  activePopover = null;
}

function openCloseTabsPopover(anchorEl) {
  if (activePopover) {
    closeTabsPopover();
    return;
  }
  ensureCss();
  let forceDiscard = true;

  const pop = document.createElement("div");
  pop.className = "fc-ct-pop";
  const hdr = document.createElement("div");
  hdr.className = "fc-ct-pop-title";
  const title = document.createElement("span");
  title.textContent = "Close Tabs ◈";
  const countBadge = document.createElement("span");
  countBadge.className = "fc-ct-badge";
  countBadge.textContent = `${getOpenTabInfo({ appObj: app }).count} open`;
  hdr.append(title, countBadge);

  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "fc-ct-pop-btn danger";
  allBtn.textContent = "Force Close All Tabs";
  allBtn.onclick = async () => {
    closeTabsPopover();
    await runTabClose({ scope: "all_tabs", forceDiscard });
  };

  const otherBtn = document.createElement("button");
  otherBtn.type = "button";
  otherBtn.className = "fc-ct-pop-btn brand";
  otherBtn.textContent = "Keep Active · Close Others";
  otherBtn.onclick = async () => {
    closeTabsPopover();
    await runTabClose({ scope: "keep_active", forceDiscard });
  };

  const forceBtn = document.createElement("button");
  forceBtn.type = "button";
  forceBtn.className = "fc-ct-pop-btn";
  const syncForce = () => {
    allBtn.textContent = forceDiscard ? "Force Close All Tabs" : "Close All Tabs";
    otherBtn.textContent = forceDiscard ? "Force Close Other Tabs" : "Close Other Tabs";
    forceBtn.setAttribute("role", "switch");
    forceBtn.setAttribute("aria-checked", String(forceDiscard));
    forceBtn.textContent = forceDiscard ? "Unsaved Prompts: Force Discard (ON)" : "Unsaved Prompts: Ask First (OFF)";
  };
  forceBtn.onclick = () => { forceDiscard = !forceDiscard; syncForce(); };
  syncForce();

  const foot = document.createElement("div");
  foot.className = "fc-ct-pop-foot";
  const hint = document.createElement("span");
  hint.textContent = "Alt+Shift+W · Shift+Click";
  const addNodeBtn = document.createElement("button");
  addNodeBtn.type = "button";
  addNodeBtn.className = "fc-ct-pop-link";
  addNodeBtn.textContent = "+ Canvas Node";
  addNodeBtn.onclick = () => {
    closeTabsPopover();
    addCloseTabsNodeToCanvas();
  };
  foot.append(hint, addNodeBtn);

  pop.append(hdr, allBtn, otherBtn, forceBtn, foot);
  document.body.append(pop);

  const rect = anchorEl?.getBoundingClientRect?.();
  const top = rect ? Math.min(window.innerHeight - 190, rect.bottom + 8) : 52;
  const left = rect ? Math.max(8, Math.min(window.innerWidth - 272, rect.right - 264)) : Math.max(8, window.innerWidth - 280);
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;

  const onDown = (e) => {
    if (!pop.contains(e.target) && (!anchorEl || !anchorEl.contains?.(e.target))) closeTabsPopover();
  };
  const onKey = (e) => {
    if (e.key === "Escape") closeTabsPopover();
  };
  const attach = setTimeout(() => {
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
  }, 0);
  activePopover = {
    cleanup() {
      clearTimeout(attach);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      pop.remove();
    },
  };
}

app.registerExtension({
  name: "FrameCraft.Utilities",
  actionBarButtons: [
    {
      icon: "pi pi-times-circle",
      label: "Close Tabs ◈",
      tooltip: "Close Tabs ◈ (Click: options · Shift+Click: force-close all · Alt+Shift+W)",
      onClick(event) {
        if (event?.shiftKey) {
          closeTabsPopover();
          void runTabClose({ scope: "all_tabs", forceDiscard: true });
        } else {
          openCloseTabsPopover(event?.currentTarget);
        }
      },
    },
  ],
  commands: [
    {
      id: "FrameCraft.ForceCloseAllTabs",
      icon: "pi pi-times-circle",
      label: "Force Close All Tabs ◈",
      menubarLabel: "Force Close All Tabs ◈",
      function: () => runTabClose({ scope: "all_tabs", forceDiscard: true }),
    },
    {
      id: "FrameCraft.CloseOtherTabs",
      icon: "pi pi-times",
      label: "Force Close Other Tabs ◈",
      menubarLabel: "Force Close Other Tabs ◈",
      function: () => runTabClose({ scope: "keep_active", forceDiscard: true }),
    },
    {
      id: "FrameCraft.OpenCloseTabsMenu",
      icon: "pi pi-times-circle",
      label: "Close Tabs Menu ◈",
      function: () => openCloseTabsPopover(null),
    },
  ],
  menuCommands: [
    {
      path: ["File"],
      commands: ["FrameCraft.ForceCloseAllTabs", "FrameCraft.CloseOtherTabs"],
    },
  ],
  keybindings: [
    {
      combo: { key: "W", alt: true, shift: true },
      commandId: "FrameCraft.ForceCloseAllTabs",
    },
  ],
  setup() {
    const proto = globalThis.LGraphCanvas?.prototype;
    if (typeof proto?.getCanvasMenuOptions === "function" && !proto.getCanvasMenuOptions.__fcCloseTabsMenu) {
      const prior = proto.getCanvasMenuOptions;
      proto.getCanvasMenuOptions = function (...args) {
        const items = prior.apply(this, args);
        if (!Array.isArray(items)) return items;
        items.push(null, {
          content: "Close Tabs ◈",
          has_submenu: true,
          submenu: {
            options: [
              { content: "Force Close All Tabs", callback: () => { void runTabClose({ scope: "all_tabs", forceDiscard: true }); } },
              { content: "Keep Active · Close Others", callback: () => { void runTabClose({ scope: "keep_active", forceDiscard: true }); } },
              null,
              { content: "Add Close Tabs ◈ Node", callback: () => addCloseTabsNodeToCanvas() },
            ],
          },
        });
        return items;
      };
      proto.getCanvasMenuOptions.__fcCloseTabsMenu = true;
    }
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    const name = nodeData?.name;

    if (name === "FRAMECRAFT_ShowText") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const root = document.createElement("div");
        root.className = "fc-showtext";
        const body = document.createElement("div");
        body.className = "fc-showtext-body";
        body.textContent = "Run workflow to view incoming text.";
        for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest(".fc-showtext-body")) e.stopPropagation();
          });
        }
        root.append(body);
        const dom = this.addDOMWidget("fc_showtext", "fc_showtext", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 260, minHeight: 110, minNodeSize: [260, 110], exactMinWidth: true });
        ensureNodeMinHeight(this);
        chainCallback(this, "onExecuted", (out) => {
          const txt = out?.fc_text?.[0];
          if (txt !== undefined) body.textContent = String(txt);
        });
      });
    }

    if (name === "FRAMECRAFT_ImageSize") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const root = document.createElement("div");
        root.className = "fc-size-bar";
        root.textContent = "Run to read dimensions";
        const dom = this.addDOMWidget("fc_size", "fc_size", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        dom.computeSize = (w) => [Math.max(220, Number(w || 220)), 44];
        pinVuePanelHeight(dom);
        dom.options.minNodeSize = [220, 44];
        holdNodeMinWidth(dom, 220);
        chainCallback(this, "onExecuted", (out) => {
          const s = out?.fc_size;
          if (Array.isArray(s) && s.length >= 5) root.textContent = `${s[0]} × ${s[1]} px  (batch ${s[4]})`;
        });
      });
    }

    if (name === "FRAMECRAFT_StepPreview") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const root = document.createElement("div");
        root.className = "fc-step";
        const bar = document.createElement("div");
        bar.className = "fc-step-bar";
        const status = document.createElement("span");
        status.textContent = "Waiting for sampler...";
        const stopBtn = document.createElement("button");
        stopBtn.type = "button";
        stopBtn.className = "fc-step-stop";
        stopBtn.textContent = "Stop this run";
        stopBtn.disabled = true;
        status.setAttribute("role", "status");
        bar.append(status, stopBtn);

        const stage = document.createElement("div");
        stage.className = "fc-step-stage";
        let img = document.createElement("img");
        stage.append(img);
        root.append(bar, stage);

        const dom = this.addDOMWidget("fc_step_preview", "fc_step_preview", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 260, minHeight: 180, minNodeSize: [260, 180], exactMinWidth: true });
        ensureNodeMinHeight(this);

        const abort = new AbortController();
        let pending, frame = 0, release;
        const clearPending = () => {
          cancelAnimationFrame(frame);
          frame = 0;
          pending = null;
          release?.();
        };
        const current = observeRun(api, this, abort.signal, (label) => {
          clearPending();
          status.textContent = label;
          stopBtn.disabled = label !== "Running" || typeof api.cancelJob !== "function";
        }, (blob) => {
          if (!(blob instanceof Blob)) return;
          pending = blob;
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            release?.();
            if (!current()) return;
            const url = URL.createObjectURL(pending);
            pending = null;
            const probe = new Image();
            release = () => {
              probe.onload = probe.onerror = null;
              URL.revokeObjectURL(url);
              release = null;
            };
            probe.onload = () => {
              release();
              if (!current()) return;
              img.replaceWith(probe);
              img = probe;
              status.textContent = "Sampling live";
            };
            probe.onerror = () => {
              release();
              status.textContent = "Preview unavailable";
            };
            probe.src = url;
          });
        });
        stopBtn.onclick = async () => {
          const id = current();
          stopBtn.disabled = true;
          if (!id || typeof api.cancelJob !== "function") {
            status.textContent = "Run unavailable";
            return;
          }
          status.textContent = "Stopping…";
          try {
            const result = await api.cancelJob(id);
            if (current() === id && !result?.cancelled) status.textContent = "Run unavailable";
          } catch {
            if (current() === id) {
              status.textContent = "Stop failed. Retry";
              stopBtn.disabled = false;
            }
          }
        };
        chainCallback(this, "onRemoved", () => {
          abort.abort();
          clearPending();
          img.removeAttribute("src");
          stopBtn.onclick = null;
        });
      });
    }

    if (name === "FRAMECRAFT_CloseTabs") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const scopeW = this.widgets?.find((w) => w.name === "scope");
        const trigW = this.widgets?.find((w) => w.name === "trigger");
        const forceW = this.widgets?.find((w) => w.name === "force_discard");
        hideWidget(scopeW);
        hideWidget(trigW);
        hideWidget(forceW);

        const root = document.createElement("div");
        root.className = "fc-closetabs";

        const head = document.createElement("div");
        head.className = "fc-ct-head";
        const stat = document.createElement("span");
        stat.className = "fc-ct-stat";
        stat.textContent = "Ready";
        const badge = document.createElement("span");
        badge.className = "fc-ct-badge";
        badge.textContent = "Tabs: --";
        head.append(stat, badge);

        const opts = document.createElement("div");
        opts.className = "fc-ct-options";
        stat.setAttribute("role", "status");
        function field(title, widget, choices) {
          const label = document.createElement("label");
          const el = document.createElement(choices ? "select" : "input");
          if (choices) {
            for (const [value, text] of choices) el.add(new Option(text, value));
          } else {
            el.type = "checkbox";
            el.setAttribute("role", "switch");
          }
          el.onchange = () => {
            widget.value = choices ? el.value : el.checked;
            widget.callback?.(widget.value);
            sync();
            notifyChange();
          };
          label.append(title, el);
          opts.append(label);
          return el;
        }
        const scopeField = field("Scope", scopeW, [["all_tabs", "All Tabs"], ["keep_active", "Keep Active"]]);
        const trigger = field("Trigger", trigW, [["button_only", "Button Only"], ["button_and_execute", "Button + Queue"]]);
        const discard = field("Discard unsaved changes", forceW);
        for (const event of ["pointerdown", "mousedown", "dblclick", "keydown"]) {
          opts.addEventListener(event, e => e.stopPropagation());
        }

        const goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "fc-ct-go";

        let busy = false;
        const refreshCount = () => {
          const info = getOpenTabInfo({ appObj: app });
          badge.textContent = `${info.count} open`;
        };

        const sync = () => {
          const scope = scopeW?.value === "keep_active" ? "keep_active" : "all_tabs";
          const onExec = trigW?.value === "button_and_execute";
          const force = forceW?.value !== false;
          scopeField.value = scope;
          trigger.value = onExec ? "button_and_execute" : "button_only";
          discard.checked = force;
          discard.title = force ? "Discard without asking" : "Ask First";
          goBtn.classList.toggle("danger", force);
          goBtn.textContent = scope === "all_tabs"
            ? (force ? "Force Close All Tabs" : "Close All Tabs · Ask First")
            : (force ? "Force Close Other Tabs" : "Close Other Tabs · Ask First");
          refreshCount();
        };

        let disposed = false, pending = 0;
        const isCurrent = () => !disposed && this.graph?.getNodeById?.(this.id) === this &&
          (this.graph === app.graph || this.graph?.rootGraph === app.rootGraph);
        const runAction = async (overrideScope, overrideForce) => {
          if (busy || !isCurrent()) return;
          busy = true;
          goBtn.disabled = true;
          try {
            const scope = overrideScope ?? (scopeW?.value === "keep_active" ? "keep_active" : "all_tabs");
            const forceDiscard = overrideForce ?? (forceW?.value !== false);
            const res = await runTabClose({ scope, forceDiscard, isCurrent });
            if (disposed) return;
            stat.textContent = res.message;
            stat.title = res.reason;
            refreshCount();
          } finally {
            busy = false;
            goBtn.disabled = false;
          }
        };

        goBtn.onclick = () => { void runAction(); };

        root.append(head, opts, goBtn);
        const dom = this.addDOMWidget("fc_closetabs", "fc_closetabs", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        dom.computeSize = (w) => [Math.max(290, Number(w || 290)), 168];
        pinVuePanelHeight(dom);
        dom.options.minNodeSize = [290, 168];
        holdNodeMinWidth(dom, 290);
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", sync);
        chainCallback(this, "onMouseEnter", refreshCount);

        // An onExecuted callback can be replayed without a new run. Require
        // ComfyUI's matching stamped event and the original set of open tabs.
        const events = new AbortController();
        const { signal } = events;
        const delivered = new WeakSet();
        let run;
        const manager = () => app.extensionManager?.workflow;
        const reset = () => {
          run = null;
          clearTimeout(pending);
        };
        api.addEventListener("execution_start", ({ detail }) => {
          if (trigW?.value !== "button_and_execute" || !isCurrent()) return;
          reset();
          const owner = manager()?.activeWorkflow;
          const rootGraph = this.graph.rootGraph ?? this.graph;
          if (!owner || !detail?.prompt_id || !detail.workflow_id || detail.workflow_id !== rootGraph.id ||
              owner.graph !== rootGraph || !Array.isArray(manager().openWorkflows)) return;
          run = { id: detail.prompt_id, owner, tabs: manager().openWorkflows.map(tab => [tab, tab.path]) };
        }, { signal });
        for (const type of ["execution_interrupted", "execution_error"]) {
          api.addEventListener(type, ({ detail }) => {
            if (run && detail?.prompt_id === run.id) reset();
          }, { signal });
        }
        api.addEventListener("reconnecting", reset, { signal });
        chainCallback(this, "onRemoved", () => {
          disposed = true;
          events.abort();
          reset();
        });
        chainCallback(this, "onExecuted", (out) => {
          if (out?.fc_close_tabs) delivered.add(out);
        });
        api.addEventListener("executed", ({ detail }) => {
          const info = detail?.output?.fc_close_tabs?.[0];
          if (!info?.execute || !isCurrent()) return;
          const root = this.graph.rootGraph ?? this.graph;
          const direct = this.graph === root && String(detail.display_node || detail.node) === String(this.id);
          if (!run || detail.prompt_id !== run.id || detail.workflow_id !== root.id) {
            if (direct) stat.textContent = "Run unavailable";
            return;
          }
          if (!direct && this.graph === root) return;
          const started = run;
          clearTimeout(pending);
          pending = setTimeout(() => {
            // A subgraph's local id alone is ambiguous. Require host routing.
            if (!direct && !delivered.has(detail.output)) return;
            const mgr = manager();
            if (started !== run || started.owner !== mgr?.activeWorkflow ||
                started.tabs.length !== mgr.openWorkflows.length ||
                !started.tabs.every(([tab, path]) => mgr.openWorkflows.includes(tab) && tab.path === path) ||
                trigW?.value !== "button_and_execute" || info.scope !== scopeW?.value ||
                info.force_discard !== forceW?.value) {
              stat.textContent = "Tabs changed or run unavailable";
              return;
            }
            reset();
            void runAction(info.scope, info.force_discard);
          }, 75);
        }, { signal });
      });
    }

    if (name === "FRAMECRAFT_IntConstant" || name === "FRAMECRAFT_FloatConstant") {
      const isFloat = name === "FRAMECRAFT_FloatConstant";
      const presets = isFloat ? [0.5, 1.0, 3.5, 7.0] : [512, 768, 1024, 1536];
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const valW = this.widgets?.find((w) => w.name === "value");
        hideWidget(valW);
        const root = document.createElement("div");
        root.className = "fc-num-box";
        const meta = document.createElement("div");
        meta.className = "fc-num-meta";
        const limitTxt = document.createElement("span");
        const modeHint = document.createElement("span");
        modeHint.textContent = "drag · math ok";
        meta.append(limitTxt, modeHint);

        const commitVal = (next) => {
          if (!valW || next === null || !Number.isFinite(next)) return;
          const clean = isFloat ? next : Math.round(next);
          if (valW.value !== clean) {
            valW.value = clean;
            valW.callback?.(clean);
          }
          highlightChips();
        };

        const scrub = makeScrubInput({
          value: Number(valW?.value ?? 0),
          min: isFloat ? -1e15 : Number(valW?.options?.min ?? -9007199254740991),
          max: isFloat ? 1e15 : Number(valW?.options?.max ?? 9007199254740991),
          step: isFloat ? 0.1 : 1,
          fineStep: isFloat ? 0.01 : 1,
          decimals: isFloat ? 3 : 0,
          minDecimals: isFloat ? 1 : 0,
          title: isFloat ? "Float value" : "Integer value",
          onChange: (next) => commitVal(next),
          onSettle: () => notifyChange(),
        });

        const chips = document.createElement("div");
        chips.className = "fc-num-chips";
        const chipBtns = [];
        const highlightChips = () => {
          const cur = Number(valW?.value ?? 0);
          for (const [p, b] of chipBtns) b.classList.toggle("on", Math.abs(cur - p) < 1e-6);
        };
        for (const p of presets) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = String(p);
          b.onclick = () => {
            scrub.set(p);
            commitVal(p);
            notifyChange();
          };
          chips.append(b);
          chipBtns.push([p, b]);
        }

        const refreshLimits = () => {
          const lim = wiredLimits(this, 0);
          limitTxt.textContent = limitsLabel(lim) || (isFloat ? "float" : "integer");
          scrub.setRange({
            min: lim ? Math.max(isFloat ? -1e15 : -9007199254740991, lim.min) : (isFloat ? -1e15 : -9007199254740991),
            max: lim ? Math.min(isFloat ? 1e15 : 9007199254740991, lim.max) : (isFloat ? 1e15 : 9007199254740991),
            step: lim?.step ? lim.step : (isFloat ? 0.1 : 1),
            fineStep: lim?.step && lim.step < (isFloat ? 0.1 : 1) ? lim.step : (isFloat ? 0.01 : 1),
          });
        };

        const sync = () => {
          refreshLimits();
          scrub.set(Number(valW?.value ?? 0));
          highlightChips();
        };

        for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
          root.addEventListener(ev, (e) => {
            if (e.target.closest(".fc-scrub,button,input")) e.stopPropagation();
          });
        }

        root.append(scrub.root, meta, chips);
        const dom = this.addDOMWidget("fc_num", "fc_num", root, { serialize: false, hideOnZoom: false, getMinHeight: () => 86 });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        dom.computeSize = (w) => [Math.max(240, Number(w || this.size?.[0] || 240)), 86];
        pinVuePanelHeight(dom);
        dom.options.minNodeSize = [240, 86];
        holdNodeMinWidth(dom, 240);
        sync();
        if (valW) chainCallback(valW, "callback", () => sync());
        chainCallback(this, "onConfigure", () => queueMicrotask(sync));
        chainCallback(this, "onConnectionsChange", () => requestAnimationFrame(refreshLimits));
        chainCallback(this, "onDrawForeground", function () {
          if (this.flags?.collapsed) return;
          const natural = this.computeSize?.()[1];
          if (natural && this.size[1] !== natural) {
            this.setSize?.([this.size[0], natural]);
            this.setDirtyCanvas?.(true, false);
          }
        });
      });
    }

    if (name === "FRAMECRAFT_TextConstant") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const txtW = this.widgets?.find((w) => w.name === "text");
        hideWidget(txtW);
        const root = document.createElement("div");
        root.className = "fc-txt-const";
        const hdr = document.createElement("div");
        hdr.className = "fc-ct-head";
        const stat = document.createElement("span");
        stat.className = "fc-ct-stat";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "fc-ct-badge";
        copyBtn.style.cursor = "pointer";
        copyBtn.style.border = "none";
        copyBtn.textContent = "Copy";
        hdr.append(stat, copyBtn);

        const area = document.createElement("textarea");
        area.placeholder = "Type prompt or text constant...";
        area.spellcheck = false;
        let typing = false;
        const sync = () => {
          const v = String(txtW?.value ?? "");
          if (!typing && document.activeElement !== area) area.value = v;
          const lines = v.trim() ? v.trim().split(/\r?\n/).length : 0;
          stat.textContent = `${v.length} chars · ${lines} lines`;
        };
        area.addEventListener("input", () => {
          typing = true;
          if (txtW) txtW.value = area.value;
          sync();
          typing = false;
        });
        area.addEventListener("change", () => notifyChange());
        area.addEventListener("keydown", (e) => {
          keepKeyInField(e, { weights: true });
          if (e.key === "Escape") area.blur();
        });
        for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest("textarea,button")) e.stopPropagation();
          });
        }
        let copyTimer = null;
        copyBtn.onclick = () => {
          void navigator.clipboard?.writeText?.(String(txtW?.value ?? area.value ?? ""));
          copyBtn.textContent = "Copied";
          if (copyTimer) clearTimeout(copyTimer);
          copyTimer = setTimeout(() => { copyBtn.textContent = "Copy"; }, 1100);
        };
        if (txtW) chainCallback(txtW, "callback", () => sync());

        root.append(hdr, area);
        const dom = this.addDOMWidget("fc_txt_const", "fc_txt_const", root, {
          serialize: false,
          hideOnZoom: false,
          getMinHeight: () => 144,
        });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 280, minHeight: 144, minNodeSize: [280, 144], exactMinWidth: true });
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", () => {
          sync();
          ensureNodeMinHeight(this);
        });
        chainCallback(this, "onRemoved", () => {
          if (copyTimer) clearTimeout(copyTimer);
        });
      });
    }

    if (name === "FRAMECRAFT_PromptLines" || name === "FRAMECRAFT_PromptMatrix") {
      const isMat = name === "FRAMECRAFT_PromptMatrix";
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const root = document.createElement("div");
        root.className = "fc-size-bar";
        const txtW = this.widgets?.find((w) => w.name === "text");
        const countInfo = () => {
          const v = String(txtW?.value ?? "");
          if (isMat) {
            const groups = [...v.matchAll(/\{([^{}]*\|[^{}]*)\}/g)];
            const total = groups.reduce((acc, m) => acc * m[1].split("|").length, groups.length ? 1 : 0);
            root.textContent = total > 0 ? `${groups.length} group(s) · ~${total} combos` : "Add {option A|option B} sets";
          } else {
            const mode = this.widgets?.find((w) => w.name === "split")?.value || "each line";
            const items = (mode === "blank line" ? v.split(/\n[ \t]*(?:\n[ \t]*)+/) : v.split(/\r?\n/)).filter((s) => s.trim());
            root.textContent = `${items.length} item(s) queued`;
          }
        };
        if (txtW) {
          const orig = txtW.callback;
          txtW.callback = function (...args) { orig?.apply(this, args); countInfo(); };
        }
        const dom = this.addDOMWidget("fc_prompt_stat", "fc_prompt_stat", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        dom.computeSize = (w) => [Math.max(240, Number(w || 240)), 38];
        pinVuePanelHeight(dom);
        dom.options.minNodeSize = [240, 38];
        holdNodeMinWidth(dom, 240);
        countInfo();
        chainCallback(this, "onConfigure", countInfo);
      });
    }

    if (name === "FRAMECRAFT_PhotoCamera") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const root = document.createElement("div");
        root.className = "fc-size-bar";
        root.textContent = "Run to compute FoV & 360 strip";
        const dom = this.addDOMWidget("fc_cam_stat", "fc_cam_stat", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        dom.computeSize = (w) => [Math.max(250, Number(w || 250)), 40];
        pinVuePanelHeight(dom);
        dom.options.minNodeSize = [250, 40];
        holdNodeMinWidth(dom, 250);
        chainCallback(this, "onExecuted", (out) => {
          const s = out?.fc_photo_camera;
          if (Array.isArray(s) && s.length >= 5) {
            root.textContent = `FoV ${s[0]}° → Crop ${s[1]}° | Strip W:${s[2]} (${s[3]}, ${s[4]})`;
          }
        });
      });
    }
  },
});
