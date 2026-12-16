// Workflow Note ◈, Callout ◈, Note Tile ◈ & Link Tile ◈
// Rich Markdown, glowing lighting text, clickable links, node/group jumps,
// auto-fitted callouts, and modal readers with zero raw innerHTML injection.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import {
  CALLOUT_ARROW_ANGLE,
  CALLOUT_ARROW_CHOICES,
  CALLOUT_DOUBLE_ARROWS,
  calloutArrowText,
  calloutLinkTarget,
  calloutToggleSmall,
  fitCalloutFontSize,
  frameTargetBounds,
  isCalloutCardText,
  parseCalloutBlocks,
  parseCalloutCard,
  parseNoteDocument,
  parseNoteMarkdown,
  safeNoteUrl,
  serializeNoteDocument,
  tileLinkFields,
  tileLinkText,
  toggleLinePrefix,
  urlHostLabel,
  wrapNoteSelection,
} from "../shared/workflow_note_md.mjs";

const CSS_ID = "fc-notes-css";
const SVG_NS = "http://www.w3.org/2000/svg";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-note{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 8px 8px;overflow:hidden;background:transparent;font:12.5px/1.5 ${FONT_UI};color:#d7def5}
.fc-note-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;padding:2px 4px 5px;border-bottom:1px solid rgba(108,123,255,.2)}
.fc-note-title-wrap{display:flex;flex-direction:column;min-width:0;gap:1px}
.fc-note-title-row{display:flex;align-items:center;gap:7px;min-width:0}
.fc-note-dot{width:7px;height:7px;border-radius:999px;flex:none;background:var(--fc-accent,${T.brand});box-shadow:0 0 8px var(--fc-accent,${T.brand})}
.fc-note-hdr b{color:#f3f6ff;font:700 13.5px/1.2 ${FONT_UI};letter-spacing:.01em;text-shadow:0 0 12px rgba(108,123,255,.32);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-note-sub{font:500 11px/1.25 ${FONT_UI};color:#99a4cc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-note-actions{display:flex;align-items:center;gap:4px;flex:none}
.fc-note-btn{height:22px;padding:0 9px;border:1px solid transparent;border-radius:6px;background:${T.fill};color:${T.brandInk};font:600 11px ${FONT_UI};cursor:pointer;transition:background .12s,border-color .12s,color .12s}
.fc-note-btn:hover{background:${T.fillHover};border-color:${T.borderSoft};color:#fff}
.fc-note-btn.is-primary{background:${T.brand};color:${T.onBrand}}
.fc-note-btn.is-primary:hover{filter:brightness(1.08)}

.fc-note-body{flex:1 1 auto;min-height:0;overflow:auto;padding:8px 10px 10px;border-radius:${RADIUS_CONTROL}px;background:rgba(12,14,24,.46);color:#d7def5;line-height:1.54}
.fc-note-body::-webkit-scrollbar{width:7px;height:7px}
.fc-note-body::-webkit-scrollbar-thumb{background:rgba(130,144,210,.26);border-radius:999px}
.fc-note-empty{color:#8490b8;font-style:italic;padding:8px 2px}
.fc-note-body>:first-child{margin-top:0}
.fc-note-body>:last-child{margin-bottom:0}
.fc-note-body h1,.fc-note-body h2,.fc-note-body h3,.fc-note-body h4{margin:10px 0 6px;font-weight:700;line-height:1.25;letter-spacing:-.01em;color:#f4f7ff}
.fc-note-body h1{font-size:16.5px;text-shadow:0 0 14px rgba(108,123,255,.38);padding-bottom:4px;border-bottom:1px solid rgba(108,123,255,.28)}
.fc-note-body h2{font-size:14.5px;color:#edf1ff;text-shadow:0 0 12px rgba(108,123,255,.28);padding-bottom:3px;border-bottom:1px solid rgba(108,123,255,.18)}
.fc-note-body h3{font-size:13px;color:#cbd6ff}
.fc-note-body h4{font-size:12.5px;color:#b2c0f6}
.fc-note-body p{margin:5px 0}
.fc-note-body ul,.fc-note-body ol{margin:6px 0;padding-left:20px}
.fc-note-body li{margin:3px 0;padding-left:2px}
.fc-note-body li::marker{color:#8f9eff;font-weight:700}
.fc-note-body strong{color:#f8faff;font-weight:700;text-shadow:0 0 10px rgba(140,158,255,.26)}
.fc-note-body strong.fc-lead-key{color:#b7c6ff;text-shadow:0 0 11px rgba(108,123,255,.52)}
.fc-note-body em{color:#b7c3eb;font-style:italic}
.fc-note-body code{padding:1px 5px;border-radius:4px;background:rgba(108,123,255,.16);border:1px solid rgba(108,123,255,.28);color:#dce4ff;font:500 .91em/1.35 ${FONT_MONO}}
.fc-note-body pre{margin:7px 0;padding:8px 10px;border-radius:6px;background:rgba(8,10,18,.78);border:1px solid rgba(255,255,255,.07);overflow:auto}
.fc-note-body pre code{padding:0;border:none;background:none;color:#dbe4ff;font-size:11.5px;line-height:1.45}
.fc-note-body hr{margin:9px 0;border:none;height:1px;background:linear-gradient(90deg,rgba(108,123,255,.45),rgba(108,123,255,.06))}
.fc-note-body blockquote{margin:7px 0;padding:6px 10px;border-left:2.5px solid ${T.brand};border-radius:0 6px 6px 0;background:linear-gradient(90deg,rgba(108,123,255,.14),rgba(108,123,255,.02));color:#e3e9ff}
.fc-note-body table{width:100%;border-collapse:collapse;margin:7px 0;font-size:11.8px}
.fc-note-body th,.fc-note-body td{padding:5px 7px;border:1px solid rgba(255,255,255,.08)}
.fc-note-body th{background:rgba(108,123,255,.14);color:#eff3ff;font-weight:700}
.fc-note-link{color:#78c8ff;text-decoration:none;border-bottom:1px solid rgba(120,200,255,.35);cursor:pointer;transition:color .12s,text-shadow .12s}
.fc-note-link:hover{color:#c0e7ff;text-shadow:0 0 9px rgba(120,200,255,.55);border-bottom-color:rgba(192,231,255,.75)}

.fc-tone-glow{color:#c8dcff;font-weight:600;text-shadow:0 0 8px rgba(108,123,255,.82),0 0 18px rgba(0,180,170,.42)}
.fc-tone-indigo{color:#9dadff;font-weight:600;text-shadow:0 0 10px rgba(108,123,255,.45)}
.fc-tone-teal{color:#56ece0;font-weight:600;text-shadow:0 0 9px rgba(0,196,184,.42)}
.fc-tone-amber{color:#f5c056;font-weight:600;text-shadow:0 0 8px rgba(245,181,61,.35)}
.fc-tone-green{color:#72e6b0;font-weight:600;text-shadow:0 0 8px rgba(111,224,173,.32)}
.fc-tone-red{color:#ff8f99;font-weight:600;text-shadow:0 0 8px rgba(255,107,122,.35)}

.fc-note-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,.07)}
.fc-note-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:rgba(108,123,255,.14);border:1px solid rgba(108,123,255,.28);color:#cfd8ff;font:600 11px ${FONT_UI};text-decoration:none}
.fc-note-chip:hover{background:rgba(108,123,255,.26);color:#fff}

.fc-note-editor{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:5px}
.fc-note-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:3px;flex:none}
.fc-note-tool{height:20px;padding:0 6px;border:1px solid rgba(255,255,255,.07);border-radius:4px;background:rgba(255,255,255,.04);color:#c5ceef;font:600 10px ${FONT_UI};cursor:pointer}
.fc-note-tool:hover{background:rgba(108,123,255,.22);border-color:${T.borderSoft};color:#fff}
.fc-note-tool.t-glow{color:#b7ceff}
.fc-note-tool.t-teal{color:#56ece0}
.fc-note-tool.t-amber{color:#f5c056}
.fc-note-tool.t-green{color:#72e6b0}
.fc-note-edit{flex:1 1 auto;min-height:0;width:100%;height:100%;box-sizing:border-box;padding:8px 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_CONTROL}px;background:${T.well};color:#ecf0ff;font:12px/1.48 ${FONT_MONO};resize:none}
.fc-note-edit:focus{outline:none;border-color:${T.brand}}

.fc-callout{box-sizing:border-box;position:relative;width:100%;height:100%;padding:8px 10px;overflow:hidden;background:transparent;display:flex;flex-direction:column}
.fc-callout-card{position:relative;flex:1 1 auto;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:${RADIUS_CONTROL}px}
.fc-callout-inner{width:100%;max-height:100%;padding:6px 8px;box-sizing:border-box;display:flex;flex-direction:column;gap:.45em;font:600 20px/1.32 ${FONT_UI};color:#e5ebff;word-break:break-word;overflow-wrap:anywhere}
.fc-callout-empty{color:#7f8bb4;font:500 13px/1.4 ${FONT_UI};text-align:center}
.fc-callout-point{padding:3px 2px 3px 10px;border-left:2.5px solid rgba(108,123,255,.85);background:linear-gradient(90deg,rgba(108,123,255,.1),transparent 78%);border-radius:0 5px 5px 0;text-align:left}
.fc-callout-point b,.fc-callout-card-row.is-mark{color:#a8b6ff;text-shadow:0 0 11px rgba(108,123,255,.55),0 0 22px rgba(0,180,170,.2)}
.fc-callout-point code{padding:0 .3em;border-radius:4px;background:rgba(108,123,255,.18);border:1px solid rgba(108,123,255,.28);color:#dce4ff;font:600 .88em ${FONT_MONO}}
.fc-callout-small{margin-top:.22em;font-size:.66em;line-height:1.36;color:#99a5ce;font-weight:500}
.fc-callout-arrow{display:inline-flex;align-items:center;justify-content:center;width:1.1em;height:1.1em;vertical-align:-.16em;margin:0 .1em;filter:drop-shadow(0 0 .32em rgba(108,123,255,.72))}
.fc-callout-arrow svg{width:100%;height:100%}
.fc-callout-arrow.is-link{cursor:pointer}
.fc-callout-arrow.is-link:hover{transform:scale(1.14)}
.fc-callout-arrow.is-gone,.fc-callout-jump.is-gone{opacity:.48}
.fc-callout-url,.fc-callout-jump{color:#78c8ff;text-decoration:none;border-bottom:1px solid rgba(120,200,255,.4);cursor:pointer;text-shadow:0 0 9px rgba(120,200,255,.32)}
.fc-callout-url:hover,.fc-callout-jump:hover{color:#c7ebff;border-bottom-color:#c7ebff}
.fc-callout-out{font-size:.75em;margin-left:.2em;opacity:.85}
.fc-callout-card-block{display:flex;flex-direction:column;gap:.24em;padding:4px 6px;border-radius:6px;background:rgba(12,14,24,.38)}
.fc-callout-card-title{font-weight:700;color:#f3f6ff;text-shadow:0 0 12px rgba(108,123,255,.4)}
.fc-callout-card-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:1px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:.82em}
.fc-callout-card-row:last-child{border-bottom:none}
.fc-callout-tools{position:absolute;top:2px;right:2px;display:flex;gap:4px;opacity:0;transition:opacity .12s;z-index:2}
.fc-callout:hover .fc-callout-tools,.fc-callout:focus-within .fc-callout-tools{opacity:1}
.fc-callout-tool{height:20px;padding:0 8px;border:1px solid ${T.borderSoft};border-radius:5px;background:rgba(18,21,36,.9);color:${T.brandInk};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-callout-tool:hover{background:${T.brand};color:${T.onBrand}}
.fc-callout-editor{position:absolute;inset:2px;z-index:4;display:flex;flex-direction:column;gap:4px;padding:6px;box-sizing:border-box;border:1px solid ${T.brand};border-radius:${RADIUS_CONTROL}px;background:${T.well}}
.fc-callout-edit{flex:1 1 auto;min-height:0;width:100%;box-sizing:border-box;padding:6px;border:none;border-radius:5px;background:rgba(8,10,18,.75);color:#f0f4ff;font:600 13px/1.4 ${FONT_UI};resize:none}
.fc-callout-edit:focus{outline:none}
.fc-callout-bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px;flex:none}
.fc-callout-pick{width:22px;height:20px;padding:2px;display:inline-flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.08);border-radius:4px;background:rgba(255,255,255,.04);cursor:pointer}
.fc-callout-pick:hover{background:rgba(108,123,255,.25)}
.fc-callout-pick svg{width:14px;height:14px}

.fc-tile{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;height:100%;padding:7px 10px;overflow:hidden;background:linear-gradient(135deg,rgba(24,28,46,.88),rgba(17,20,34,.92));border-radius:${RADIUS_CONTROL}px;font:600 12.5px ${FONT_UI};color:#edf1ff}
.fc-tile-badge{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 10px;border-radius:999px;background:rgba(108,123,255,.18);border:1px solid rgba(108,123,255,.32);color:#cdd7ff;font:700 11.5px ${FONT_UI};text-shadow:0 0 10px rgba(108,123,255,.45)}
.fc-tile-link{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8cd3ff;text-decoration:none;font:600 12.5px ${FONT_UI};text-shadow:0 0 9px rgba(108,123,255,.35)}
.fc-tile-link:hover{color:#d0eeff}
.fc-tile-btn{flex:none;height:24px;padding:0 10px;border:1px solid ${T.borderSoft};border-radius:999px;background:${T.brand};color:${T.onBrand};font:600 11px ${FONT_UI};cursor:pointer}
.fc-tile-btn.is-ghost{background:${T.fill};color:${T.brandInk};border-color:transparent}

.fc-dialog{max-width:min(760px,92vw);max-height:84vh;width:660px;padding:0;border:1px solid rgba(108,123,255,.35);border-radius:12px;background:#121524;color:#e7ecff;box-shadow:0 24px 64px rgba(0,0,0,.65);overflow:hidden}
.fc-dialog::backdrop{background:rgba(5,7,14,.72);backdrop-filter:blur(4px)}
.fc-dialog-in{display:flex;flex-direction:column;max-height:84vh;padding:14px 16px;gap:10px}
.fc-dialog-hdr{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:8px;border-bottom:1px solid rgba(108,123,255,.22)}
.fc-dialog-hdr h3{margin:0;font:700 15px ${FONT_UI};color:#f4f7ff;text-shadow:0 0 12px rgba(108,123,255,.35)}
.fc-dialog-scroll{flex:1 1 auto;min-height:160px;overflow:auto;padding-right:4px}
.fc-dialog-field{display:flex;flex-direction:column;gap:4px;font:600 11.5px ${FONT_UI};color:#b4bfeb}
.fc-dialog-field input,.fc-dialog-field textarea{box-sizing:border-box;width:100%;padding:7px 9px;border:1px solid rgba(108,123,255,.28);border-radius:7px;background:#0b0d17;color:#eef2ff;font:12.5px/1.45 ${FONT_UI}}
.fc-dialog-field textarea{min-height:220px;font-family:${FONT_MONO};resize:vertical}
.fc-dialog-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-top:4px}
`;
  document.head.append(s);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function svg(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function stopLinkBubbling(node) {
  node.addEventListener("pointerdown", (e) => e.stopPropagation());
  node.addEventListener("click", (e) => e.stopPropagation());
}

function externalLink(url, className, label) {
  const safe = safeNoteUrl(url);
  if (!safe) return el("span", className, label || url);
  const a = el("a", className, label || urlHostLabel(safe) || safe);
  a.href = safe;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = `Open ${safe} in new tab`;
  stopLinkBubbling(a);
  return a;
}

function renderInlineSpans(into, spans, { markLeadKey = false } = {}) {
  spans.forEach((span, idx) => {
    if (span.type === "br") {
      into.append(document.createElement("br"));
      return;
    }
    if (span.type === "strong") {
      const strong = document.createElement("strong");
      if (markLeadKey && idx === 0 && /:\s*$/.test(span.text || "")) {
        strong.className = "fc-lead-key";
      }
      if (Array.isArray(span.spans) && span.spans.length) renderInlineSpans(strong, span.spans);
      else strong.textContent = span.text ?? "";
      into.append(strong);
      return;
    }
    if (span.type === "em") {
      into.append(el("em", "", span.text));
      return;
    }
    if (span.type === "code") {
      into.append(el("code", "", span.text));
      return;
    }
    if (span.type === "tone") {
      const wrap = el("span", `fc-tone-${span.tone}`);
      if (Array.isArray(span.spans) && span.spans.length) renderInlineSpans(wrap, span.spans);
      else wrap.textContent = span.text ?? "";
      into.append(wrap);
      return;
    }
    if (span.type === "link") {
      const a = externalLink(span.url, "fc-note-link", span.text);
      a.append(el("span", "fc-callout-out", "↗"));
      into.append(a);
      return;
    }
    into.append(document.createTextNode(span.text ?? ""));
  });
}

function renderMarkdownInto(container, markdownText) {
  container.replaceChildren();
  const blocks = parseNoteMarkdown(markdownText);
  if (!blocks.length) {
    container.append(el("div", "fc-note-empty", "Double-click or click Edit to add Markdown & lighting notes."));
    return;
  }
  for (const block of blocks) {
    if (block.type === "heading") {
      const h = document.createElement(`h${Math.min(4, Math.max(1, block.level))}`);
      renderInlineSpans(h, block.spans);
      container.append(h);
    } else if (block.type === "paragraph") {
      const p = document.createElement("p");
      renderInlineSpans(p, block.spans, { markLeadKey: true });
      container.append(p);
    } else if (block.type === "blockquote") {
      const bq = document.createElement("blockquote");
      renderInlineSpans(bq, block.spans, { markLeadKey: true });
      container.append(bq);
    } else if (block.type === "hr") {
      container.append(document.createElement("hr"));
    } else if (block.type === "code") {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = block.text;
      pre.append(code);
      container.append(pre);
    } else if (block.type === "list") {
      const list = document.createElement(block.ordered ? "ol" : "ul");
      if (block.ordered && block.start > 1) list.start = block.start;
      for (const itemSpans of block.items) {
        const li = document.createElement("li");
        renderInlineSpans(li, itemSpans, { markLeadKey: true });
        list.append(li);
      }
      container.append(list);
    } else if (block.type === "table") {
      const table = document.createElement("table");
      const thead = document.createElement("thead");
      const htr = document.createElement("tr");
      block.headers.forEach((cellSpans, ci) => {
        const th = document.createElement("th");
        th.style.textAlign = block.align[ci] || "left";
        renderInlineSpans(th, cellSpans);
        htr.append(th);
      });
      thead.append(htr);
      table.append(thead);
      const tbody = document.createElement("tbody");
      for (const row of block.rows) {
        const tr = document.createElement("tr");
        row.forEach((cellSpans, ci) => {
          const td = document.createElement("td");
          td.style.textAlign = block.align[ci] || "left";
          renderInlineSpans(td, cellSpans);
          tr.append(td);
        });
        tbody.append(tr);
      }
      table.append(tbody);
      container.append(table);
    }
  }
}

function appendDocumentChips(container, doc) {
  const items = [];
  for (const row of doc.links || []) {
    if (row.url) items.push(externalLink(row.url, "fc-note-chip", row.label));
    else if (row.label) items.push(el("span", "fc-note-chip", row.label));
  }
  for (const m of doc.models || []) {
    const label = m.size ? `${m.name} (${m.size})` : m.name;
    items.push(m.url ? externalLink(m.url, "fc-note-chip", label) : el("span", "fc-note-chip", label));
  }
  if (!items.length) return;
  const bar = el("div", "fc-note-chips");
  for (const chip of items) bar.append(chip);
  container.append(bar);
}

function applyTextTransform(area, transform) {
  const next = transform(area.value, area.selectionStart, area.selectionEnd);
  area.setRangeText(next.insert, next.from, next.to, "preserve");
  area.setSelectionRange(next.selectionStart, next.selectionEnd);
  area.focus();
}

function openNoteReaderModal({ title, getRaw, onSave }) {
  const dialog = el("dialog", "fc-dialog");
  const inner = el("div", "fc-dialog-in");
  const hdr = el("div", "fc-dialog-hdr");
  const h3 = el("h3", "", title || "Workflow Guide");
  const btns = el("div", "fc-note-actions");
  const copyBtn = el("button", "fc-note-btn", "Copy");
  copyBtn.type = "button";
  const modeBtn = el("button", "fc-note-btn", "Edit");
  modeBtn.type = "button";
  const closeBtn = el("button", "fc-note-btn is-primary", "Close");
  closeBtn.type = "button";
  btns.append(copyBtn, modeBtn, closeBtn);
  hdr.append(h3, btns);

  const scroll = el("div", "fc-dialog-scroll fc-note-body");
  const editWrap = el("div", "fc-dialog-field");
  editWrap.style.display = "none";
  const area = document.createElement("textarea");
  editWrap.append(area);
  inner.append(hdr, scroll, editWrap);
  dialog.append(inner);

  let editing = false;
  const renderView = () => {
    const doc = parseNoteDocument(getRaw());
    h3.textContent = doc.title || title || "Workflow Guide";
    renderMarkdownInto(scroll, doc.body);
    appendDocumentChips(scroll, doc);
    area.value = doc.body;
  };
  renderView();

  copyBtn.onclick = () => {
    void navigator.clipboard?.writeText?.(String(getRaw() ?? ""));
    copyBtn.textContent = "Copied";
    setTimeout(() => { copyBtn.textContent = "Copy"; }, 1100);
  };
  modeBtn.onclick = () => {
    if (!editing) {
      editing = true;
      modeBtn.textContent = "Save";
      scroll.style.display = "none";
      editWrap.style.display = "flex";
      area.focus();
    } else {
      const doc = parseNoteDocument(getRaw());
      onSave?.(serializeNoteDocument(doc, area.value));
      editing = false;
      modeBtn.textContent = "Edit";
      editWrap.style.display = "none";
      scroll.style.display = "block";
      renderView();
    }
  };
  closeBtn.onclick = () => dialog.close();
  dialog.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (editing && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      modeBtn.click();
    }
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

// ---------------------------------------------------------------------------
// Callout arrow, link-jump, and Card helpers.
// ---------------------------------------------------------------------------

function makeArrowSvg(kind, color = "#8ea0ff") {
  const root = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  const group = svg("g", {
    transform: `rotate(${CALLOUT_ARROW_ANGLE[kind] ?? 0} 12 12)`,
    fill: color,
    stroke: color,
  });
  const dbl = CALLOUT_DOUBLE_ARROWS.has(kind);
  group.append(
    svg("path", { d: `M${dbl ? 5 : 3} 12H${dbl ? 19 : 15.5}`, fill: "none", "stroke-width": "2.8", "stroke-linecap": "round" }),
    svg("path", { d: "M13.5 5.8L22 12L13.5 18.2Z", "stroke-width": "1.6", "stroke-linejoin": "round" }),
  );
  if (dbl) {
    group.append(svg("path", { d: "M10.5 5.8L2 12L10.5 18.2Z", "stroke-width": "1.6", "stroke-linejoin": "round" }));
  }
  root.append(group);
  return root;
}

function bringGraphTargetIntoView(target) {
  const canvas = app?.canvas;
  if (!target || !canvas || !target.pos || !target.size) return;
  const isGrp = Boolean(target.constructor?.name === "LGraphGroup" || target.nodes !== undefined);
  const titleH = isGrp ? 0 : (globalThis.LiteGraph?.NODE_TITLE_HEIGHT ?? 30);
  const targetRect = [target.pos[0], target.pos[1] - titleH, target.size[0], target.size[1] + titleH];
  const viewRect = canvas.canvas?.getBoundingClientRect?.();
  const rect = frameTargetBounds(targetRect, [viewRect?.width, viewRect?.height], 0.72);
  if (typeof canvas.animateToBounds === "function") {
    canvas.animateToBounds(rect, { zoom: 0.72 });
  } else if (typeof canvas.ds?.fitToBounds === "function") {
    canvas.ds.fitToBounds(rect, { zoom: 0.72 });
    canvas.setDirty?.(true, true);
  }
}

function resolveCalloutPlace(node, piece) {
  const graph = node?.graph ?? app?.graph;
  if (piece.group !== undefined) {
    const group = (graph?.groups ?? graph?._groups ?? []).find((g) => String(g?.id) === String(piece.group)) ?? null;
    return { item: group, title: group ? `Jump to group "${group.title ?? ""}"` : "Group not in workflow" };
  }
  if (piece.link !== undefined) {
    const hit = graph?.getNodeById?.(piece.link) ?? graph?.getNodeById?.(Number(piece.link)) ?? null;
    const label = hit?.getTitle?.() ?? hit?.title ?? hit?.type ?? `#${piece.link}`;
    return { item: hit, title: hit ? `Jump to "${label}"` : "Node not in workflow" };
  }
  return null;
}

function appendCalloutPieces(node, into, line) {
  let run = null;
  let wrap = null;
  const closeWrap = () => {
    if (wrap?.classList.contains("fc-callout-url")) wrap.append(el("span", "fc-callout-out", "↗"));
  };
  for (const piece of line) {
    if (piece.run !== run) {
      closeWrap();
      run = piece.run;
      if (run === undefined) {
        wrap = null;
      } else if (piece.url !== undefined) {
        wrap = externalLink(piece.url, "fc-callout-url");
        into.append(wrap);
      } else {
        const place = resolveCalloutPlace(node, piece);
        wrap = el("span", "fc-callout-jump");
        wrap.setAttribute("role", "link");
        wrap.title = place?.title || "";
        if (!place?.item) wrap.classList.add("is-gone");
        wrap.addEventListener("pointerdown", (e) => e.stopPropagation());
        wrap.addEventListener("click", (e) => {
          e.stopPropagation();
          bringGraphTargetIntoView(place?.item);
        });
        into.append(wrap);
      }
    }
    const target = wrap ?? into;
    if (piece.arrow) {
      const span = el("span", "fc-callout-arrow");
      span.append(makeArrowSvg(piece.arrow));
      const place = piece.run === undefined ? resolveCalloutPlace(node, piece) : null;
      if (place) {
        span.classList.add("is-link");
        if (!place.item) span.classList.add("is-gone");
        span.title = place.title;
        span.addEventListener("pointerdown", (e) => e.stopPropagation());
        span.addEventListener("click", (e) => {
          e.stopPropagation();
          bringGraphTargetIntoView(place.item);
        });
      }
      target.append(span);
    } else if (piece.tone) {
      target.append(el("span", `fc-tone-${piece.tone}`, piece.text));
    } else if (piece.code) {
      target.append(el("code", "", piece.text));
    } else if (piece.bold) {
      target.append(el("b", "", piece.text));
    } else {
      target.append(document.createTextNode(piece.text ?? ""));
    }
  }
  closeWrap();
}

// ---------------------------------------------------------------------------
// Extension Registration
// ---------------------------------------------------------------------------

app.registerExtension({
  name: "FrameCraft.Notes",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name === "FRAMECRAFT_WorkflowNote") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const noteW = this.widgets?.find((w) => w.name === "note");
        hideWidget(noteW);

        const root = el("div", "fc-note");
        const hdr = el("div", "fc-note-hdr");
        const titleWrap = el("div", "fc-note-title-wrap");
        const titleRow = el("div", "fc-note-title-row");
        const dot = el("span", "fc-note-dot");
        const titleEl = document.createElement("b");
        titleEl.textContent = "Workflow Guide";
        titleRow.append(dot, titleEl);
        const subEl = el("div", "fc-note-sub");
        subEl.style.display = "none";
        titleWrap.append(titleRow, subEl);

        const actions = el("div", "fc-note-actions");
        const expandBtn = el("button", "fc-note-btn", "Expand");
        expandBtn.type = "button";
        expandBtn.title = "Open full reader view";
        const copyBtn = el("button", "fc-note-btn", "Copy");
        copyBtn.type = "button";
        copyBtn.title = "Copy note text";
        const editBtn = el("button", "fc-note-btn", "Edit");
        editBtn.type = "button";
        actions.append(expandBtn, copyBtn, editBtn);
        hdr.append(titleWrap, actions);

        const body = el("div", "fc-note-body");

        const editorWrap = el("div", "fc-note-editor");
        editorWrap.style.display = "none";
        const toolbar = el("div", "fc-note-toolbar");
        const area = el("textarea", "fc-note-edit");
        area.placeholder = "Write Markdown guide... Use **bold**, ## heading, `code`, [glow]lit text[/glow], [teal]highlight[/teal]";

        const addTool = (label, cls, fn) => {
          const b = el("button", `fc-note-tool ${cls || ""}`.trim(), label);
          b.type = "button";
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => applyTextTransform(area, fn));
          toolbar.append(b);
        };
        addTool("Glow", "t-glow", (v, s, e) => wrapNoteSelection(v, s, e, "[glow]", "[/glow]", "lit"));
        addTool("Teal", "t-teal", (v, s, e) => wrapNoteSelection(v, s, e, "[teal]", "[/teal]", "tip"));
        addTool("Amber", "t-amber", (v, s, e) => wrapNoteSelection(v, s, e, "[amber]", "[/amber]", "note"));
        addTool("Green", "t-green", (v, s, e) => wrapNoteSelection(v, s, e, "[green]", "[/green]", "ok"));
        addTool("Bold", "", (v, s, e) => wrapNoteSelection(v, s, e, "**", "**", "bold"));
        addTool("Code", "", (v, s, e) => wrapNoteSelection(v, s, e, "`", "`", "code"));
        addTool("H2", "", (v, s, e) => toggleLinePrefix(v, s, e, "## "));
        addTool("Quote", "", (v, s, e) => toggleLinePrefix(v, s, e, "> "));

        editorWrap.append(toolbar, area);
        root.append(hdr, body, editorWrap);

        let editing = false;
        let currentDoc = parseNoteDocument("");
        let copyTimer = null;

        const sync = () => {
          currentDoc = parseNoteDocument(String(noteW?.value || ""));
          if (currentDoc.accent) root.style.setProperty("--fc-accent", currentDoc.accent);
          else root.style.removeProperty("--fc-accent");
          titleEl.textContent = currentDoc.title || "Workflow Guide";
          if (currentDoc.subtitle) {
            subEl.textContent = currentDoc.author ? `${currentDoc.subtitle} · ${currentDoc.author}` : currentDoc.subtitle;
            subEl.style.display = "block";
          } else if (currentDoc.author) {
            subEl.textContent = currentDoc.author;
            subEl.style.display = "block";
          } else {
            subEl.style.display = "none";
          }
          renderMarkdownInto(body, currentDoc.body);
          appendDocumentChips(body, currentDoc);
          if (!editing) area.value = currentDoc.body;
        };

        const toggle = (force, save = true) => {
          editing = force ?? !editing;
          editBtn.textContent = editing ? "Done" : "Edit";
          editBtn.classList.toggle("is-primary", editing);
          body.style.display = editing ? "none" : "block";
          editorWrap.style.display = editing ? "flex" : "none";
          if (!editing) {
            if (save && noteW) {
              const nextRaw = serializeNoteDocument(currentDoc, area.value);
              if (nextRaw !== noteW.value) {
                noteW.value = nextRaw;
                notifyChange();
              }
            }
            sync();
          } else {
            area.value = currentDoc.body;
            area.focus();
          }
        };

        editBtn.onclick = () => toggle();
        expandBtn.onclick = () => openNoteReaderModal({
          title: currentDoc.title || "Workflow Guide",
          getRaw: () => String(noteW?.value || ""),
          onSave: (next) => {
            if (noteW) {
              noteW.value = next;
              notifyChange();
              sync();
            }
          },
        });
        copyBtn.onclick = () => {
          void navigator.clipboard?.writeText?.(String(noteW?.value || ""));
          copyBtn.textContent = "Copied";
          if (copyTimer) clearTimeout(copyTimer);
          copyTimer = setTimeout(() => { copyBtn.textContent = "Copy"; }, 1100);
        };
        body.ondblclick = (e) => {
          if (e.target.closest("a,button")) return;
          e.stopPropagation();
          toggle(true);
        };
        area.addEventListener("keydown", (e) => {
          keepKeyInField(e);
          if (e.key === "Escape") toggle(false, false);
          else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            toggle(false, true);
          }
        });
        for (const evtName of ["pointerdown", "mousedown"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest("button,textarea,a,.fc-note-body")) e.stopPropagation();
          });
        }

        const dom = this.addDOMWidget("fc_note", "fc_note", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 320, minHeight: 180, minNodeSize: [320, 180], exactMinWidth: true });
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", sync);
        chainCallback(this, "onRemoved", () => {
          if (copyTimer) clearTimeout(copyTimer);
        });
      });
    }

    if (nodeData?.name === "FRAMECRAFT_Callout") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const textW = this.widgets?.find((w) => w.name === "text");
        hideWidget(textW);

        const root = el("div", "fc-callout");
        const card = el("div", "fc-callout-card");
        const inner = el("div", "fc-callout-inner");
        const tools = el("div", "fc-callout-tools");
        const editBtn = el("button", "fc-callout-tool", "Edit");
        editBtn.type = "button";
        tools.append(editBtn);

        const editor = el("div", "fc-callout-editor");
        editor.style.display = "none";
        const area = el("textarea", "fc-callout-edit");
        area.placeholder = "Write points... **Bold** lights up, -> adds arrow, [glow]...[/glow] glows, ###### small print.";
        const bar = el("div", "fc-callout-bar");
        for (const [kind, emoji] of CALLOUT_ARROW_CHOICES) {
          const pick = el("button", "fc-callout-pick");
          pick.type = "button";
          pick.title = `Insert ${kind} arrow`;
          pick.append(makeArrowSvg(kind));
          pick.addEventListener("mousedown", (e) => e.preventDefault());
          pick.addEventListener("click", () => {
            const ins = calloutArrowText(emoji);
            area.setRangeText(ins, area.selectionStart, area.selectionEnd, "end");
            area.focus();
          });
          bar.append(pick);
        }
        const addCalloutTool = (label, fn) => {
          const b = el("button", "fc-callout-tool", label);
          b.type = "button";
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => applyTextTransform(area, fn));
          bar.append(b);
        };
        addCalloutTool("Glow", (v, s, e) => wrapNoteSelection(v, s, e, "[glow]", "[/glow]", "lit"));
        addCalloutTool("Bold", (v, s, e) => wrapNoteSelection(v, s, e, "**", "**", "key"));
        addCalloutTool("Small", (v, s, e) => calloutToggleSmall(v, s, e));
        const doneBtn = el("button", "fc-callout-tool", "Done");
        doneBtn.type = "button";
        bar.append(doneBtn);
        editor.append(area, bar);

        card.append(inner, tools, editor);
        root.append(card);

        let editing = false;
        let isEmpty = true;
        let fitFrame = 0;

        const fit = () => {
          if (isEmpty) {
            inner.style.fontSize = "";
            return;
          }
          const h = card.clientHeight;
          const w = card.clientWidth;
          if (!h || !w) return;
          const fits = (px) => {
            inner.style.fontSize = `${px}px`;
            return inner.offsetHeight <= h && inner.scrollWidth <= w + 1;
          };
          const maxPx = isCalloutCardText(textW?.value) ? 20 : 28;
          inner.style.fontSize = `${fitCalloutFontSize(fits, 12, maxPx)}px`;
        };

        const sync = () => {
          const val = String(textW?.value || "");
          inner.replaceChildren();
          const asCard = isCalloutCardText(val);
          const blocks = asCard ? parseCalloutCard(val) : parseCalloutBlocks(val);
          isEmpty = blocks.length === 0;
          if (isEmpty) {
            inner.append(el("div", "fc-callout-empty", "Double-click to write a lit callout"));
            inner.style.fontSize = "";
          } else if (asCard) {
            for (const lines of blocks) {
              const block = el("div", "fc-callout-card-block");
              for (const line of lines) {
                let row;
                if (line.kind === "title") {
                  row = el("div", "fc-callout-card-title");
                  appendCalloutPieces(this, row, line.pieces);
                } else if (line.kind === "row") {
                  row = el("div", `fc-callout-card-row${line.highlight ? " is-mark" : ""}`);
                  for (const cell of line.cells) {
                    const side = el("span");
                    appendCalloutPieces(this, side, cell);
                    row.append(side);
                  }
                } else {
                  row = el("div");
                  appendCalloutPieces(this, row, line.pieces);
                }
                if (line.small) row.classList.add("fc-callout-small");
                block.append(row);
              }
              inner.append(block);
            }
          } else {
            for (const lines of blocks) {
              const point = el("div", "fc-callout-point");
              lines.forEach((line, idx) => {
                const into = line.small ? el("div", "fc-callout-small") : point;
                if (idx && !line.small && !lines[idx - 1].small) point.append(document.createElement("br"));
                appendCalloutPieces(this, into, line);
                if (line.small) point.append(into);
              });
              inner.append(point);
            }
          }
          if (!editing) area.value = val;
          fit();
        };

        const stopEdit = (save = true) => {
          if (!editing) return;
          editing = false;
          editor.style.display = "none";
          if (save && textW && area.value !== textW.value) {
            textW.value = area.value;
            notifyChange();
          }
          sync();
        };
        const startEdit = () => {
          if (editing) return;
          editing = true;
          area.value = String(textW?.value || "");
          editor.style.display = "flex";
          area.focus();
        };

        editBtn.onclick = startEdit;
        doneBtn.onclick = () => stopEdit(true);
        card.ondblclick = (e) => {
          if (!e.target.closest("a,button,.fc-callout-jump,.fc-callout-arrow.is-link,.fc-callout-editor")) startEdit();
        };
        area.addEventListener("keydown", (e) => {
          keepKeyInField(e);
          if (e.key === "Escape") stopEdit(false);
          else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            stopEdit(true);
          }
        });
        for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest("button,textarea,a,.fc-callout-jump,.fc-callout-editor")) e.stopPropagation();
          });
        }

        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
          cancelAnimationFrame(fitFrame);
          fitFrame = requestAnimationFrame(fit);
        }) : null;
        observer?.observe(card);

        const dom = this.addDOMWidget("fc_callout", "fc_callout", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 260, minHeight: 96, minNodeSize: [260, 96], exactMinWidth: true });
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", sync);
        chainCallback(this, "onRemoved", () => {
          observer?.disconnect();
          cancelAnimationFrame(fitFrame);
        });
      });
    }

    if (nodeData?.name === "FRAMECRAFT_NoteTile") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const noteW = this.widgets?.find((w) => w.name === "note");
        hideWidget(noteW);
        const root = el("div", "fc-tile");
        const badge = el("span", "fc-tile-badge", "Workflow Guide");
        const btn = el("button", "fc-tile-btn", "Open Guide");
        btn.type = "button";
        root.append(badge, btn);

        const sync = () => {
          const doc = parseNoteDocument(String(noteW?.value || ""));
          badge.textContent = doc.title || "Workflow Guide";
        };
        btn.onclick = () => openNoteReaderModal({
          title: badge.textContent,
          getRaw: () => String(noteW?.value || ""),
          onSave: (next) => {
            if (noteW) {
              noteW.value = next;
              sync();
              notifyChange();
            }
          },
        });
        for (const evtName of ["pointerdown", "mousedown"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest("button")) e.stopPropagation();
          });
        }
        const dom = this.addDOMWidget("fc_note_tile", "fc_note_tile", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 240, minHeight: 54, minNodeSize: [240, 54], exactMinWidth: true });
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", sync);
      });
    }

    if (nodeData?.name === "FRAMECRAFT_LinkTile") {
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        ensureCss();
        const textW = this.widgets?.find((w) => w.name === "text");
        hideWidget(textW);
        const root = el("div", "fc-tile");
        const slot = el("div");
        slot.style.cssText = "min-width:0;overflow:hidden;display:flex;align-items:center";
        const act = el("button", "fc-tile-btn is-ghost", "Edit");
        act.type = "button";
        root.append(slot, act);

        const sync = () => {
          slot.replaceChildren();
          const raw = String(textW?.value || "").trim();
          const link = tileLinkFields(raw);
          if (link) {
            const a = externalLink(link.url, "fc-tile-link", link.label);
            a.append(el("span", "fc-callout-out", "↗"));
            slot.append(a);
          } else {
            const span = el("span", "fc-tile-badge");
            span.textContent = raw || "◈ Section / Link Tile";
            slot.append(span);
          }
        };

        const openLinkModal = () => {
          const cur = String(textW?.value || "");
          const existing = tileLinkFields(cur);
          const dialog = el("dialog", "fc-dialog");
          dialog.style.width = "420px";
          const inner = el("div", "fc-dialog-in");
          const hdr = el("div", "fc-dialog-hdr");
          hdr.append(el("h3", "", "Edit Tile / Link"));

          const lblField = el("label", "fc-dialog-field", "Label / Title");
          const lblIn = document.createElement("input");
          lblIn.value = existing ? existing.label : cur;
          lblField.append(lblIn);

          const urlField = el("label", "fc-dialog-field", "Optional URL (https://...)");
          const urlIn = document.createElement("input");
          urlIn.type = "url";
          urlIn.placeholder = "https://...";
          urlIn.value = existing ? existing.url : "";
          urlField.append(urlIn);

          const err = el("div", "fc-tone-red");
          err.style.fontSize = "11px";

          const foot = el("div", "fc-dialog-foot");
          const cancel = el("button", "fc-note-btn", "Cancel");
          cancel.type = "button";
          const save = el("button", "fc-note-btn is-primary", "Save");
          save.type = "button";
          foot.append(cancel, save);
          inner.append(hdr, lblField, urlField, err, foot);
          dialog.append(inner);

          save.onclick = () => {
            let next = lblIn.value;
            if (urlIn.value.trim()) {
              try {
                next = tileLinkText(lblIn.value || urlHostLabel(urlIn.value) || "Link", urlIn.value);
              } catch (ex) {
                err.textContent = ex.message;
                return;
              }
            }
            if (textW) {
              textW.value = next;
              sync();
              notifyChange();
            }
            dialog.close();
          };
          cancel.onclick = () => dialog.close();
          dialog.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); save.click(); }
          });
          dialog.addEventListener("close", () => dialog.remove(), { once: true });
          document.body.append(dialog);
          dialog.showModal();
          lblIn.focus();
          lblIn.select();
        };

        act.onclick = openLinkModal;
        for (const evtName of ["pointerdown", "mousedown"]) {
          root.addEventListener(evtName, (e) => {
            if (e.target.closest("button,a")) e.stopPropagation();
          });
        }
        const dom = this.addDOMWidget("fc_link_tile", "fc_link_tile", root, { serialize: false, hideOnZoom: false });
        keepDomWidgetWidthAuto(dom);
        dom.serialize = false;
        fillNodeHeight(dom, { minWidth: 220, minHeight: 54, minNodeSize: [220, 54], exactMinWidth: true });
        ensureNodeMinHeight(this);
        sync();
        chainCallback(this, "onConfigure", sync);
      });
    }
  },
});
