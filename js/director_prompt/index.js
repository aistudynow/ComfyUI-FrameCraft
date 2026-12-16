// 4-Tab Indigo Storyboard Studio UI for Director Script Prompt ◈.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import { tokenizeDirectorScript } from "../shared/workflow_note_md.mjs";

const CSS_ID = "fc-director-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-dir{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-dir-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;flex:none}
.fc-dir-tabs button{height:24px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-dir-tabs button:hover:not(.on){background:${T.fillHover};color:${T.inkHover}}
.fc-dir-tabs button.on{background:${T.brand};color:${T.onBrand}}
.fc-dir-pane{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:6px;overflow:auto;padding:7px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;background:${T.well}}
.fc-dir-area{flex:1 1 auto;width:100%;height:100%;min-height:0;box-sizing:border-box;padding:7px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.surface};color:${T.ink};font:11.5px/1.45 ${FONT_MONO};resize:none;overflow:auto}
.fc-dir-area:focus{outline:none;border-color:${T.brand}}
.fc-dir-host{position:relative;flex:1 1 auto;min-height:0;height:100%;display:flex}
.fc-dir-colours{position:absolute;inset:0;box-sizing:border-box;margin:0;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;pointer-events:none;color:#dce4ff;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:rgba(10,12,22,.84)}
.fc-dir-area.fc-dir-lit{position:relative;background:transparent !important;color:transparent !important;caret-color:#eef2ff;-webkit-text-fill-color:transparent}
.fc-dir-area.fc-dir-lit::placeholder{color:#5d6990;-webkit-text-fill-color:#5d6990}
.fc-dir-area.fc-dir-lit::selection{background:rgba(108,123,255,.35)}
.fc-dir-colours .at{border-radius:3px;background:rgba(108,123,255,.3);box-shadow:0 0 0 1px rgba(108,123,255,.55);color:#cbd6ff;text-shadow:0 0 8px rgba(108,123,255,.6)}
.fc-dir-colours .at.unknown{background:rgba(245,181,61,.2);box-shadow:0 0 0 1px rgba(245,181,61,.5);color:#f5c76b;text-shadow:none}
.fc-dir-colours .time{color:#f5b53d;text-shadow:0 0 8px rgba(245,181,61,.35)}
.fc-dir-colours .key{color:#7c8bb8}
.fc-dir-colours .say{color:#f2e0ad}
.fc-dir-colours .cut{display:inline-block;width:100%;background:linear-gradient(transparent calc(50% - 1px),rgba(108,123,255,.45) calc(50% - 1px),rgba(108,123,255,.45) 50%,transparent 50%);position:relative}
.fc-dir-colours .cut::after{content:"cut";position:absolute;right:2px;top:0;padding:0 4px;background:rgba(10,12,22,.92);color:#7b88c4;font-size:9px;letter-spacing:.1em;text-transform:uppercase}
.fc-dir-row{display:grid;grid-template-columns:86px 1fr;gap:6px;align-items:center}
.fc-dir-row label{font:600 10.5px ${FONT_UI};color:${T.label}}
.fc-dir-row input,.fc-dir-row select{height:24px;box-sizing:border-box;padding:0 7px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.ink};font:11px ${FONT_UI}}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.DirectorPrompt",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_DirectorPrompt") return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const hidden = [
        "script", "seconds", "camera", "look", "song_start", "cut_on_beat", "language",
        "job_1", "job_2", "job_3", "job_4", "video_job", "sound", "music", "clip_sound", "full_prompt", "tidy",
      ];
      for (const n of hidden) hideWidget(this.widgets?.find((w) => w.name === n));
      const getW = (n) => this.widgets?.find((w) => w.name === n);

      const root = document.createElement("div");
      root.className = "fc-dir";

      const tabBar = document.createElement("div");
      tabBar.className = "fc-dir-tabs";
      const pane = document.createElement("div");
      pane.className = "fc-dir-pane";

      let activeTab = "Beats";
      const panes = {};
      const buttons = [];

      // Tab 1: Script Beats
      const pBeats = document.createElement("div");
      pBeats.style.cssText = "display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-height:0;height:100%";
      const beatHost = document.createElement("div");
      beatHost.className = "fc-dir-host";
      const scriptLayer = document.createElement("div");
      scriptLayer.className = "fc-dir-colours";
      scriptLayer.setAttribute("aria-hidden", "true");
      const scriptBox = document.createElement("textarea");
      scriptBox.className = "fc-dir-area fc-dir-lit";
      scriptBox.placeholder = "0s: @1 walks into frame\n3s: camera pushes in, @1 says \"Ready!\"\n\nBlank line = new shot cut";

      const COPIED_STYLE = [
        "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight",
        "letterSpacing", "wordSpacing", "tabSize", "textIndent",
        "paddingTop", "paddingBottom", "paddingLeft",
        "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
      ];
      const isPictureWired = (num) => {
        const inp = this.inputs?.find((i) => i?.name === `picture_${num}`);
        return Boolean(inp && inp.link != null);
      };
      const drawScriptColours = () => {
        const style = getComputedStyle(scriptBox);
        for (const prop of COPIED_STYLE) scriptLayer.style[prop] = style[prop];
        const bar = scriptBox.offsetWidth - scriptBox.clientWidth
          - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
        scriptLayer.style.paddingRight = `${(parseFloat(style.paddingRight) || 0) + Math.max(0, bar)}px`;
        const rows = tokenizeDirectorScript(scriptBox.value, isPictureWired);
        scriptLayer.replaceChildren();
        rows.forEach((row, idx) => {
          if (idx > 0) scriptLayer.append(document.createTextNode("\n"));
          if (row.kind === "cut") {
            const cutSpan = document.createElement("span");
            cutSpan.className = "cut";
            cutSpan.textContent = "\u200B";
            scriptLayer.append(cutSpan);
          } else if (row.kind === "blank") {
            scriptLayer.append(document.createTextNode(row.text));
          } else {
            for (const tok of row.tokens) {
              if (tok.kind === "plain") {
                scriptLayer.append(document.createTextNode(tok.text));
              } else {
                const sp = document.createElement("span");
                sp.className = tok.kind === "at-unknown" ? "at unknown" : tok.kind;
                sp.textContent = tok.text;
                scriptLayer.append(sp);
              }
            }
          }
        });
        if (scriptBox.value.endsWith("\n")) scriptLayer.append(document.createTextNode(" "));
        scriptLayer.scrollTop = scriptBox.scrollTop;
      };

      scriptBox.addEventListener("input", () => {
        const w = getW("script");
        if (w) w.value = scriptBox.value;
        drawScriptColours();
      });
      scriptBox.addEventListener("scroll", () => { scriptLayer.scrollTop = scriptBox.scrollTop; });
      scriptBox.addEventListener("change", () => { const w = getW("script"); if (w) w.value = scriptBox.value; notifyChange(); });
      scriptBox.addEventListener("keydown", (e) => { keepKeyInField(e, { weights: true }); if (e.key === "Escape") scriptBox.blur(); });
      const scriptObserver = typeof ResizeObserver === "function" ? new ResizeObserver(drawScriptColours) : null;
      scriptObserver?.observe(scriptBox);
      beatHost.append(scriptLayer, scriptBox);
      pBeats.append(beatHost);
      panes["Beats"] = pBeats;

      // Helper for compact rows
      const bindField = (container, label, name, type = "text") => {
        const row = document.createElement("div");
        row.className = "fc-dir-row";
        const lbl = document.createElement("label");
        lbl.textContent = label;
        const w = getW(name);
        let inp;
        if (Array.isArray(w?.options?.values)) {
          inp = document.createElement("select");
          for (const opt of w.options.values) {
            const o = document.createElement("option");
            o.value = opt;
            o.textContent = opt;
            inp.append(o);
          }
          inp.onchange = () => { if (w) w.value = inp.value; notifyChange(); };
        } else if (type === "checkbox") {
          inp = document.createElement("input");
          inp.type = "checkbox";
          inp.style.width = "16px";
          inp.onchange = () => { if (w) w.value = inp.checked; notifyChange(); };
        } else {
          inp = document.createElement("input");
          inp.type = type;
          inp.onchange = () => { if (w) w.value = type === "number" ? Number(inp.value) : inp.value; notifyChange(); };
        }
        inp.dataset.fcBind = name;
        row.append(lbl, inp);
        container.append(row);
        return inp;
      };

      // Tab 2: Cast & Style
      const pCast = document.createElement("div");
      pCast.style.cssText = "display:flex;flex-direction:column;gap:5px";
      for (const [l, n, t] of [
        ["Seconds", "seconds", "number"],
        ["Camera", "camera", "select"],
        ["Visual look", "look", "select"],
        ["Pic 1 role", "job_1", "select"],
        ["Pic 2 role", "job_2", "select"],
        ["Video mode", "video_job", "select"],
      ]) bindField(pCast, l, n, t);
      panes["Cast"] = pCast;

      // Tab 3: Audio & Language
      const pAudio = document.createElement("div");
      pAudio.style.cssText = "display:flex;flex-direction:column;gap:5px";
      for (const [l, n, t] of [
        ["Language", "language", "text"],
        ["Soundscape", "sound", "text"],
        ["Music mood", "music", "text"],
        ["Song start", "song_start", "number"],
        ["Cut on beat", "cut_on_beat", "checkbox"],
        ["Keep video snd", "clip_sound", "checkbox"],
      ]) bindField(pAudio, l, n, t);
      panes["Audio"] = pAudio;

      // Tab 4: Compiled Output
      const pOut = document.createElement("div");
      pOut.style.cssText = "display:flex;flex-direction:column;gap:5px;flex:1 1 auto;min-height:0;height:100%";
      const outBox = document.createElement("textarea");
      outBox.className = "fc-dir-area";
      outBox.placeholder = "Compiled 6-part prompt appears after run (or paste manual override)...";
      outBox.addEventListener("input", () => { const w = getW("full_prompt"); if (w) w.value = outBox.value; });
      outBox.addEventListener("change", () => { const w = getW("full_prompt"); if (w) w.value = outBox.value; notifyChange(); });
      outBox.addEventListener("keydown", (e) => { keepKeyInField(e, { weights: true }); if (e.key === "Escape") outBox.blur(); });
      pOut.append(outBox);
      panes["Output"] = pOut;

      const switchTab = (tab) => {
        activeTab = tab;
        for (const [t, b] of buttons) b.classList.toggle("on", t === activeTab);
        pane.textContent = "";
        pane.append(panes[activeTab]);
        if (tab === "Beats") queueMicrotask(drawScriptColours);
      };

      for (const t of ["Beats", "Cast", "Audio", "Output"]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = t;
        b.onclick = () => switchTab(t);
        tabBar.append(b);
        buttons.push([t, b]);
      }

      const sync = () => {
        scriptBox.value = String(getW("script")?.value || "");
        const fp = String(getW("full_prompt")?.value || "");
        if (fp) outBox.value = fp;
        for (const el of root.querySelectorAll("[data-fc-bind]")) {
          const w = getW(el.dataset.fcBind);
          if (!w) continue;
          if (el.type === "checkbox") el.checked = Boolean(w.value);
          else el.value = String(w.value ?? "");
        }
        queueMicrotask(drawScriptColours);
      };

      for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
        root.addEventListener(evtName, (e) => {
          if (e.target.closest("button,input,select,textarea")) e.stopPropagation();
        });
      }
      root.append(tabBar, pane);
      const dom = this.addDOMWidget("fc_director_prompt", "fc_director_prompt", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 340, minHeight: 220, minNodeSize: [340, 220], exactMinWidth: true });
      ensureNodeMinHeight(this);

      switchTab("Beats");
      sync();
      chainCallback(this, "onConfigure", sync);
      chainCallback(this, "onConnectionsChange", drawScriptColours);
      chainCallback(this, "onExecuted", (out) => {
        const compiled = out?.fc_director_prompt?.[0]?.prompt;
        if (compiled && !getW("full_prompt")?.value) outBox.value = compiled;
      });
      chainCallback(this, "onRemoved", () => {
        scriptObserver?.disconnect();
      });
    });
  },
});
