// Indigo Gallery Grid UI for Image Folder ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-folder-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-folder{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-fld-bar{display:flex;align-items:center;gap:5px;flex:none}
.fc-fld-bar button{height:23px;padding:0 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-fld-bar button.on{background:${T.brand};color:${T.onBrand};border-color:${T.brand}}
.fc-fld-stat{margin-left:auto;font:600 10.5px ${FONT_MONO};color:${T.brandInk};white-space:nowrap}
.fc-fld-grid{flex:1 1 auto;min-height:130px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(66px,1fr));gap:5px;padding:6px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};align-content:start}
.fc-fld-tile{position:relative;aspect-ratio:1;border-radius:6px;overflow:hidden;border:2px solid transparent;background:${T.surface};cursor:pointer}
.fc-fld-tile.picked{border-color:${T.brand}}
.fc-fld-tile img{width:100%;height:100%;object-fit:cover;display:block}
.fc-fld-tile span{position:absolute;left:2px;right:2px;bottom:2px;padding:1px 3px;border-radius:3px;background:rgba(16,18,26,.78);color:${T.ink};font:9px ${FONT_MONO};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.FolderGallery",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_ImageFolder") return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const getW = (n) => this.widgets?.find((w) => w.name === n);
      hideWidget(getW("pictures"));

      const root = document.createElement("div");
      root.className = "fc-folder";

      const bar = document.createElement("div");
      bar.className = "fc-fld-bar";
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.textContent = "Select All";
      const noneBtn = document.createElement("button");
      noneBtn.type = "button";
      noneBtn.textContent = "Clear";
      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.textContent = "Reload";
      const stat = document.createElement("span");
      stat.className = "fc-fld-stat";
      stat.textContent = "0 files";
      bar.append(allBtn, noneBtn, refreshBtn, stat);

      const grid = document.createElement("div");
      grid.className = "fc-fld-grid";

      let listed = [], request, disposed = false;
      const selectedCount = picked => picked === null ? listed.length :
        listed.reduce((n, item) => n + Number(picked.has(item.name)), 0);
      const readPicked = () => {
        const raw = String(getW("pictures")?.value || "").trim();
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed) ? new Set(parsed) : null;
        } catch {
          return null;
        }
      };

      const renderTiles = () => {
        grid.textContent = "";
        const picked = readPicked();
        const src = String(getW("source")?.value || "input");
        const fld = String(getW("folder")?.value || "");
        const countPicked = selectedCount(picked);

        for (const item of listed.slice(0, 120)) {
          const isPicked = picked === null || picked.has(item.name);
          const tile = document.createElement("div");
          tile.className = `fc-fld-tile${isPicked ? " picked" : ""}`;
          const img = document.createElement("img");
          img.loading = "lazy";
          img.src = api.apiURL(`/framecraft/folder/thumb?source=${encodeURIComponent(src)}&folder=${encodeURIComponent(fld)}&name=${encodeURIComponent(item.name)}&size=140&v=${encodeURIComponent(item.v || "")}`);
          const cap = document.createElement("span");
          cap.textContent = item.name;
          tile.append(img, cap);
          tile.onclick = () => {
            const w = getW("pictures");
            if (!w) return;
            const cur = picked === null ? new Set(listed.map((x) => x.name)) : new Set(picked);
            if (cur.has(item.name)) cur.delete(item.name);
            else cur.add(item.name);
            w.value = cur.size === listed.length ? "" : JSON.stringify([...cur]);
            renderTiles();
            notifyChange();
          };
          grid.append(tile);
        }
        stat.textContent = picked === null ? `${listed.length} (all)` : `${countPicked}/${listed.length}`;
      };

      const reload = async () => {
        if (disposed) return;
        request?.abort();
        request = new AbortController();
        const { signal } = request;
        listed = [];
        grid.replaceChildren();
        stat.textContent = "Loading…";
        const qs = new URLSearchParams({
          source: String(getW("source")?.value || "input"),
          folder: String(getW("folder")?.value || ""),
          subfolders: getW("subfolders")?.value ? "1" : "0",
          sort: String(getW("sort")?.value || "name"),
        });
        try {
          const r = await api.fetchApi(`/framecraft/folder/list?${qs.toString()}`, { signal });
          if (!r.ok) throw Error();
          const d = await r.json();
          if (signal.aborted) return;
          listed = Array.isArray(d.pictures) ? d.pictures : [];
          renderTiles();
        } catch {
          if (!signal.aborted) stat.textContent = "Unavailable · Reload";
        }
      };

      allBtn.onclick = () => { const w = getW("pictures"); if (w) w.value = ""; renderTiles(); notifyChange(); };
      noneBtn.onclick = () => { const w = getW("pictures"); if (w) w.value = "[]"; renderTiles(); notifyChange(); };
      refreshBtn.onclick = reload;

      for (const watchName of ["source", "folder", "subfolders", "sort"]) {
        const w = getW(watchName);
        if (!w) continue;
        const orig = w.callback;
        w.callback = function (...args) {
          orig?.apply(this, args);
          reload();
        };
      }

      root.append(bar, grid);
      const dom = this.addDOMWidget("fc_folder_gallery", "fc_folder_gallery", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 340, minHeight: 220, minNodeSize: [340, 220], exactMinWidth: true });
      ensureNodeMinHeight(this);

      // Native per-widget callbacks only fire for nodes in the queued graph.
      const posW = getW("position");
      if (posW) chainCallback(posW, "afterQueued", (options) => {
        if (disposed || this.graph?.getNodeById?.(this.id) !== this || options?.isPartialExecution ||
            this.mode === 2 || this.mode === 4 || getW("run")?.value !== "one per run") return;
        const count = selectedCount(readPicked());
        const mode = getW("after_run")?.value || "next";
        const pos = Math.max(1, Number(posW.value) || 1);
        if (!count || mode === "stay") return;
        if (mode === "random") posW.value = 1 + Math.floor(Math.random() * count);
        else if (getW("at_the_end")?.value === "start over") posW.value = (pos % count) + 1;
        else if (pos <= count) posW.value = pos + 1;
        else return;
        posW.callback?.(posW.value);
      });
      chainCallback(this, "onRemoved", () => {
        disposed = true;
        request?.abort();
        listed = [];
        grid.replaceChildren();
      });

      chainCallback(this, "onExecuted", (out) => {
        const info = out?.fc_image_folder?.[0];
        if (info) stat.textContent = `Loaded ${info.loaded?.join(",") || "?"} of ${info.count}`;
      });
      chainCallback(this, "onConfigure", reload);
      reload();
    });
  },
});
