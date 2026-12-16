// Searchable virtual-scrolled Media Picker with live image/video hover preview for FrameCraft loaders.

import { isAppShortcut, keepKeyInField } from "./canvas_passthrough.mjs";
import { browseMediaRows, mediaFolderOf, mediaLabel, moveHighlight, visibleMediaRange } from "./media_list.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "./theme.mjs";

const CSS_ID = "fc-media-picker-css";
const ROW_HEIGHT = 26;
const OVERSCAN = 8;
const PREVIEW_DELAY_MS = 65;

let openMenu = null;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-media-pick{display:flex;align-items:center;min-width:0;max-width:100%;flex:1 1 auto;text-align:left;cursor:pointer}
.fc-media-pick-text{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fc-media-pick-text.empty{color:${T.faint};font-weight:500}
.fc-media-pick.open{border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-media-menu{position:fixed;z-index:10050;display:flex;gap:8px;padding:7px;border:1px solid ${T.rule};border-radius:9px;background:${T.card};box-shadow:0 14px 36px rgba(6,8,16,.68);color:${T.inkSoft};font:12px/1.3 ${FONT_UI}}
.fc-media-col{display:flex;flex-direction:column;gap:6px;width:276px;min-width:0}
.fc-media-filter{box-sizing:border-box;width:100%;height:28px;padding:0 9px;border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;outline:0;background:${T.well};color:${T.ink};font:12px ${FONT_MONO}}
.fc-media-filter:focus{border-color:${T.brand};box-shadow:0 0 0 2px ${T.brandSoft}}
.fc-media-list{max-height:min(320px,50vh);overflow:auto;overscroll-behavior:contain}
.fc-media-space{position:relative;width:100%}
.fc-media-space .fc-media-item{position:absolute;left:0;right:0;box-sizing:border-box;height:26px;align-items:center}
.fc-media-path{padding:0 5px 2px;min-height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:${T.faint};font:10.5px ${FONT_MONO}}
.fc-media-nav{font-weight:600}
.fc-media-folder-icon{flex:none;display:flex;align-items:center;width:18px;color:${T.faint}}
.fc-media-folder-icon svg{width:12px;height:12px}
.fc-media-item{display:flex;min-width:0;padding:5px 8px;border-radius:${RADIUS_XS}px;cursor:pointer;white-space:nowrap;font:12px ${FONT_MONO}}
.fc-media-item.hot{background:${T.fillHover};color:${T.inkHover}}
.fc-media-item.current .fc-media-name{color:${T.brandInk};font-weight:600}
.fc-media-folder{flex:none;color:${T.faint}}
.fc-media-name{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fc-media-more{padding:8px;color:${T.faint};font-size:11px}
.fc-media-pane{display:flex;flex-direction:column;gap:6px;width:236px}
.fc-media-stage{display:flex;align-items:center;justify-content:center;height:236px;overflow:hidden;border-radius:${RADIUS_CONTROL}px;background:${T.well} repeating-conic-gradient(#161a24 0 25%,${T.well} 0 50%) 0 0/16px 16px}
.fc-media-stage img,.fc-media-stage video{display:block;max-width:100%;max-height:100%;object-fit:contain}
.fc-media-caption{min-height:14px;color:${T.label};font:11px ${FONT_MONO};text-align:center}
.fc-media-note{padding:0 12px;color:${T.faint};font-size:11px;text-align:center}
`;
  document.head.append(s);
}

const ICONS = {
  folder: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 3a1 1 0 0 1 1-1h2.6l1.2 1.2H10a1 1 0 0 1 1 1V9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  back: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10V2.5M2.5 6 6 2.5 9.5 6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const el = (tag, cls = "", text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function closeMediaMenu() {
  openMenu?.close();
}

export function createMediaPicker({ kind = "image", className = "", placeholder, viewUrl, getOptions, getValue, onChange, label, folder = "input", emptyNote }) {
  ensureCss();
  const noun = kind === "video" ? "video" : "image";
  const button = el("button", `fc-media-pick ${className}`.trim());
  button.type = "button";
  button.setAttribute("aria-haspopup", "listbox");
  if (label) button.setAttribute("aria-label", label);
  const text = el("span", "fc-media-pick-text");
  button.append(text);

  const tail = folder === "input" ? "" : ` [${folder}]`;
  const bare = (v) => (tail && v.endsWith(tail) ? v.slice(0, -tail.length) : v);

  const refresh = (value = getValue()) => {
    const shown = value == null ? "" : bare(String(value));
    text.textContent = shown || placeholder;
    text.classList.toggle("empty", !shown);
    button.title = shown ? `${shown}\nClick to search or browse ${noun}s` : placeholder;
  };

  const open = () => {
    closeMediaMenu();
    const all = (getOptions() || []).map(String);
    const current = String(getValue() ?? "");
    const menu = el("div", "fc-media-menu");
    const col = el("div", "fc-media-col");
    const filter = el("input", "fc-media-filter");
    filter.type = "text";
    filter.spellcheck = false;
    filter.placeholder = all.length ? `Search ${all.length} ${noun}${all.length === 1 ? "" : "s"}…` : `No ${noun}s in ${folder}`;
    const list = el("div", "fc-media-list");
    list.setAttribute("role", "listbox");
    const pathBar = el("div", "fc-media-path");
    col.append(filter, pathBar, list);

    const pane = el("div", "fc-media-pane");
    const stage = el("div", "fc-media-stage");
    const caption = el("div", "fc-media-caption");
    pane.append(stage, caption);
    menu.append(col, pane);

    let directory = all.includes(current) ? mediaFolderOf(current, bare) : [];
    let shown = [];
    const items = new Map();
    let highlight = -1;
    let timer = null;
    let serial = 0;
    let viewport = null;
    let visibleRange = "";

    const showPreview = (value) => {
      const mine = ++serial;
      stage.replaceChildren();
      caption.textContent = "";
      if (value == null) return;
      const failed = () => {
        if (mine === serial) stage.replaceChildren(el("div", "fc-media-note", `Can't preview ${noun}`));
      };
      if (kind === "video") {
        const v = document.createElement("video");
        v.muted = true;
        v.loop = true;
        v.autoplay = true;
        v.playsInline = true;
        v.preload = "auto";
        v.addEventListener("loadedmetadata", () => {
          if (mine !== serial) return;
          const sec = Number.isFinite(v.duration) ? ` · ${v.duration.toFixed(1)}s` : "";
          caption.textContent = `${v.videoWidth} × ${v.videoHeight}${sec}`;
        });
        v.addEventListener("error", failed);
        v.src = viewUrl(value);
        stage.append(v);
      } else {
        const img = new Image();
        img.decoding = "async";
        img.alt = "";
        img.addEventListener("load", () => {
          if (mine === serial) caption.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
        });
        img.addEventListener("error", failed);
        img.src = viewUrl(value);
        stage.append(img);
      }
    };

    const navigate = (entry) => {
      directory = entry.directory;
      filter.value = "";
      render(true);
      filter.focus();
    };

    const renderViewport = () => {
      if (!viewport) return;
      const visibleH = list.clientHeight || 320;
      const { first, last } = visibleMediaRange(shown.length, list.scrollTop, visibleH, ROW_HEIGHT, OVERSCAN);
      const key = `${first}:${last}`;
      if (key === visibleRange) return;
      visibleRange = key;
      const frag = document.createDocumentFragment();
      const searching = Boolean(filter.value.trim());
      items.clear();
      for (let i = first; i < last; i++) {
        const entry = shown[i];
        const value = entry.value;
        const { folder: under, name } = entry.kind === "file" ? mediaLabel(bare(value)) : { folder: "", name: entry.label };
        const item = el("div", "fc-media-item");
        item.setAttribute("role", "option");
        item.style.top = `${i * ROW_HEIGHT}px`;
        if (i === highlight) item.classList.add("hot");
        if (entry.kind === "file" && value === current) item.classList.add("current");
        if (entry.kind !== "file") {
          item.classList.add("fc-media-nav");
          const icon = el("span", "fc-media-folder-icon");
          icon.innerHTML = ICONS[entry.kind === "back" ? "back" : "folder"];
          item.append(icon);
        }
        if (under && searching) item.append(el("span", "fc-media-folder", under));
        item.append(el("span", "fc-media-name", entry.kind === "folder" ? `${name}/` : name));
        item.title = entry.kind === "file" ? bare(value) : entry.label;
        item.addEventListener("mousemove", () => setHighlight(i, false));
        item.addEventListener("click", () => (entry.kind === "file" ? choose(entry.value) : navigate(entry)));
        frag.append(item);
        items.set(i, item);
      }
      viewport.replaceChildren(frag);
    };

    const setHighlight = (index, scroll) => {
      if (scroll && index >= 0 && index < shown.length) {
        const top = index * ROW_HEIGHT;
        const h = list.clientHeight || 320;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (top + ROW_HEIGHT > list.scrollTop + h) list.scrollTop = Math.max(0, top + ROW_HEIGHT - h);
        renderViewport();
      }
      if (index === highlight) return;
      items.get(highlight)?.classList.remove("hot");
      highlight = index;
      clearTimeout(timer);
      const item = items.get(index);
      const entry = index >= 0 ? shown[index] : null;
      if (!item) {
        showPreview(entry?.kind === "file" ? entry.value : null);
        return;
      }
      item.classList.add("hot");
      timer = setTimeout(() => showPreview(entry?.kind === "file" ? entry.value : null), PREVIEW_DELAY_MS);
    };

    const render = (startAtTop = false) => {
      shown = browseMediaRows(all, filter.value, directory, bare);
      pathBar.textContent = filter.value.trim()
        ? `Search all folders (${shown.length})`
        : [folder.charAt(0).toUpperCase() + folder.slice(1), ...directory].join(" / ");
      list.replaceChildren();
      list.scrollTop = 0;
      items.clear();
      highlight = -1;
      clearTimeout(timer);
      viewport = null;
      visibleRange = "";
      if (!shown.length) {
        list.append(el("div", "fc-media-more", all.length ? "No matches" : emptyNote || `Upload a ${noun} first`));
        showPreview(null);
        return;
      }
      viewport = el("div", "fc-media-space");
      viewport.style.height = `${shown.length * ROW_HEIGHT}px`;
      list.append(viewport);
      const selected = shown.findIndex((e) => e.kind === "file" && e.value === current);
      const start = startAtTop === true ? 0 : selected >= 0 ? selected : 0;
      renderViewport();
      setHighlight(start, true);
    };
    list.addEventListener("scroll", renderViewport, { passive: true });

    const abort = new AbortController();
    const close = () => {
      clearTimeout(timer);
      abort.abort();
      menu.querySelector("video")?.pause();
      menu.remove();
      button.classList.remove("open");
      if (openMenu?.menu === menu) openMenu = null;
    };
    const choose = (value) => {
      close();
      if (value !== String(getValue() ?? "")) onChange(value);
      refresh(value);
      button.focus();
    };

    filter.addEventListener("input", () => render(false));
    filter.addEventListener("keydown", (e) => {
      keepKeyInField(e);
      if (isAppShortcut(e)) return;
      const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
      if (step) {
        e.preventDefault();
        setHighlight(moveHighlight(highlight, step, shown.length), true);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const entry = shown[highlight];
        if (entry) entry.kind === "file" ? choose(entry.value) : navigate(entry);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
        button.focus();
      }
    });

    for (const evtName of ["pointerdown", "mousedown", "wheel"]) {
      menu.addEventListener(evtName, (e) => e.stopPropagation());
    }
    const outside = (e) => !menu.contains(e.target) && !button.contains(e.target);
    window.addEventListener("pointerdown", (e) => { if (outside(e)) close(); }, { capture: true, signal: abort.signal });
    window.addEventListener("wheel", (e) => { if (outside(e)) close(); }, { capture: true, passive: true, signal: abort.signal });
    window.addEventListener("resize", close, { signal: abort.signal });
    window.addEventListener("blur", close, { signal: abort.signal });

    openMenu = { owner: button, menu, close };
    button.classList.add("open");
    document.body.append(menu);
    render(false);
    const box = button.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let top = box.bottom + 4;
    if (top + h > window.innerHeight - 8 && box.top - h - 4 >= 8) top = box.top - h - 4;
    menu.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - w - 8))}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    filter.focus();
  };

  for (const evtName of ["pointerdown", "mousedown", "dblclick"]) {
    button.addEventListener(evtName, (e) => e.stopPropagation());
  }
  button.addEventListener("click", () => (openMenu?.owner === button ? openMenu.close() : open()));
  refresh();

  const closeOwn = () => {
    if (openMenu?.owner === button) openMenu.close();
  };
  return { element: button, refresh, close: closeOwn, dispose: closeOwn };
}
