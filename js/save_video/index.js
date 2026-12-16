// Pro Save Video ◈ — responsive matte-black in-node video & animation player.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange, suppressCorePreview } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight, scheduleVueSlotSync } from "../shared/panel_layout.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";

const NODE_NAME = "FRAMECRAFT_SaveVideo";
const CSS_ID = "fc-save-video-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-sv{box-sizing:border-box;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;padding:2px 8px 8px;overflow:hidden;font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-sv *{box-sizing:border-box}
.fc-sv-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:22px}
.fc-sv-info{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 10.5px ${FONT_MONO};color:#98a5d4}
.fc-sv-loop{flex:none;height:21px;padding:0 9px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:700 10px ${FONT_UI};cursor:pointer}
.fc-sv-loop.on{background:${T.brand};border-color:${T.brand};color:${T.onBrand}}
.fc-sv-stage{position:relative;flex:1 1 auto;min-height:130px;border:1px solid rgba(255,255,255,.06);border-radius:${RADIUS_CONTROL}px;background:#07090d;overflow:hidden;display:flex;align-items:center;justify-content:center}
.fc-sv-stage video,.fc-sv-stage img{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;display:none}
.fc-sv-hint{padding:12px;color:#7884ad;font:500 11px/1.35 ${FONT_UI};text-align:center}
.lg-node:has(.fc-sv) .lg-node-content{display:none!important}
`;
  document.head.append(s);
}

function pickVideoMeta(out) {
  return out?.fc_video?.[0] ?? out?.images?.[0] ?? null;
}

function buildViewUrl(meta) {
  const params = new URLSearchParams({
    filename: String(meta.filename || ""),
    type: String(meta.type || "output"),
  });
  if (meta.subfolder) params.set("subfolder", String(meta.subfolder));
  params.set("t", String(Date.now()));
  return api.apiURL(`/view?${params.toString()}`);
}

function isStillAnim(filename) {
  return /\.(gif|webp|png|jpg|jpeg)$/i.test(String(filename || ""));
}

function buildPlayer(node) {
  if (node.__fcSaveVideo) return node.__fcSaveVideo;
  ensureCss();
  suppressCorePreview(node);

  const root = document.createElement("div");
  root.className = "fc-sv";
  const bar = document.createElement("div");
  bar.className = "fc-sv-bar";
  const info = document.createElement("span");
  info.className = "fc-sv-info";
  info.textContent = "Run to preview saved video";
  const loopBtn = document.createElement("button");
  loopBtn.type = "button";
  loopBtn.className = "fc-sv-loop";
  loopBtn.textContent = "LOOP";
  loopBtn.title = "Toggle video looping";
  bar.append(info, loopBtn);

  const stage = document.createElement("div");
  stage.className = "fc-sv-stage";
  const hint = document.createElement("div");
  hint.className = "fc-sv-hint";
  hint.textContent = "Run workflow to preview saved video.";
  const video = document.createElement("video");
  video.controls = true;
  video.preload = "metadata";
  video.playsInline = true;
  const img = document.createElement("img");
  stage.append(hint, video, img);
  root.append(bar, stage);

  node.properties ??= {};
  if (node.properties.fc_save_video_loop === undefined) node.properties.fc_save_video_loop = true;

  const updateLoop = () => {
    const on = Boolean(node.properties.fc_save_video_loop);
    video.loop = on;
    loopBtn.classList.toggle("on", on);
  };
  updateLoop();

  loopBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  loopBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    node.properties.fc_save_video_loop = !node.properties.fc_save_video_loop;
    updateLoop();
    notifyChange();
  });
  for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
    video.addEventListener(ev, (e) => e.stopPropagation());
  }

  let curMeta = null;
  let lastMetaObj = null;
  const loadMeta = (meta) => {
    if (!meta?.filename || meta === lastMetaObj) return;
    lastMetaObj = meta;
    const playMeta = meta.preview?.filename ? meta.preview : meta;
    curMeta = { saved: meta, play: playMeta, isProxy: Boolean(meta.preview?.filename) };
    const url = buildViewUrl(playMeta);
    hint.style.display = "none";
    if (isStillAnim(playMeta.filename)) {
      video.pause();
      video.removeAttribute("src");
      video.style.display = "none";
      img.style.display = "block";
      img.src = url;
      info.textContent = meta.filename;
    } else {
      img.removeAttribute("src");
      img.style.display = "none";
      video.style.display = "block";
      video.src = url;
      video.load();
      info.textContent = `Loading ${meta.filename}...`;
    }
  };

  video.addEventListener("loadedmetadata", () => {
    const w = video.videoWidth || 0;
    const h = video.videoHeight || 0;
    const dur = Number.isFinite(video.duration) ? `${video.duration.toFixed(1)}s` : "";
    const savedName = curMeta?.saved?.filename;
    if (!w || !h) {
      hint.textContent = savedName
        ? `Saved ${savedName} — browser cannot decode this codec directly.`
        : "Browser cannot decode this video codec directly.";
      hint.style.display = "block";
      video.style.display = "none";
    }
    const parts = [savedName, w && h ? `${w}×${h}` : "", dur, curMeta?.isProxy ? "preview" : ""].filter(Boolean);
    info.textContent = parts.join(" · ") || "Ready";
  });
  video.addEventListener("error", () => {
    if (video.getAttribute("src")) {
      const savedName = curMeta?.saved?.filename;
      hint.textContent = savedName ? `Preview unavailable for ${savedName}.` : "Preview unavailable.";
      hint.style.display = "block";
      info.textContent = savedName ? `Preview unavailable (${savedName})` : "Preview unavailable";
    }
  });

  const dom = node.addDOMWidget("fc_save_video", "fc_save_video", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => 152,
  });
  keepDomWidgetWidthAuto(dom);
  dom.serialize = false;
  fillNodeHeight(dom, { minWidth: 300, minHeight: 152, minNodeSize: [300, 152], exactMinWidth: true });
  ensureNodeMinHeight(node);

  return (node.__fcSaveVideo = { loadMeta, video, updateLoop, root });
}

app.registerExtension({
  name: "FrameCraft.SaveVideo",
  onNodeOutputsUpdated() {
    setTimeout(() => {
      for (const n of app.graph?._nodes ?? []) {
        if (n?.comfyClass !== NODE_NAME) continue;
        suppressCorePreview(n);
        const meta = pickVideoMeta(app.nodeOutputs?.[n.id]);
        if (meta) n.__fcSaveVideo?.loadMeta?.(meta);
      }
    }, 0);
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_NAME) return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      buildPlayer(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      queueMicrotask(() => {
        suppressCorePreview(this);
        const st = buildPlayer(this);
        st?.updateLoop?.();
        scheduleVueSlotSync(this, st?.root, { reset: true });
      });
    });
    chainCallback(nodeType.prototype, "onExecuted", function (out) {
      suppressCorePreview(this);
      const st = buildPlayer(this);
      const meta = pickVideoMeta(out);
      if (meta) st?.loadMeta?.(meta);
      scheduleVueSlotSync(this, st?.root, { reset: true });
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      try { this.__fcSaveVideo?.video?.pause(); } catch {}
      this.__fcSaveVideo = null;
    });
  },
});
