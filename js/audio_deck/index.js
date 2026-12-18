// Indigo Waveform Trim Studio UI for Load Audio ◈.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { AUDIO_COMPANION, createAudioCompanion, prepareAudioUpload } from "../shared/audio_upload.mjs";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { ensureNodeMinHeight, fillNodeHeight } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";

const CSS_ID = "fc-audiodeck-css";

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-audio{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px 9px 9px;overflow:hidden;background:${T.card};font:11.5px ${FONT_UI};color:${T.inkSoft}}
.fc-aud-hdr{display:flex;align-items:center;justify-content:space-between;gap:6px;flex:none}
.fc-aud-meta{font:600 11px ${FONT_MONO};color:${T.brandInk};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fc-aud-btn{height:22px;padding:0 10px;border:1px solid ${T.borderSoft};border-radius:999px;background:${T.brand};color:${T.onBrand};font:600 10.5px ${FONT_UI};cursor:pointer}
.fc-aud-btn.on{background:${T.coral};border-color:${T.coral}}
.fc-aud-wave{position:relative;flex:1 1 auto;min-height:74px;border:1px solid ${T.rule};border-radius:${RADIUS_CONTROL}px;background:${T.well};overflow:hidden}
.fc-aud-wave canvas{position:absolute;inset:0;width:100%;height:100%;cursor:ew-resize}
.fc-aud-ctrls{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;flex:none;align-items:end}
.fc-aud-cell{display:flex;flex-direction:column;gap:2px}
.fc-aud-cell span{font:600 9.5px ${FONT_UI};color:${T.faint};text-transform:uppercase;letter-spacing:.04em}
.fc-aud-clean{height:27px;border:1px solid ${T.borderSoft};border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 11px ${FONT_UI};cursor:pointer}
.fc-aud-clean.on{background:${T.brandSoft};color:${T.brandInk};border-color:${T.brand}}
`;
  document.head.append(s);
}

app.registerExtension({
  name: "FrameCraft.AudioDeck",
  getCustomWidgets() {
    return { [AUDIO_COMPANION]: createAudioCompanion };
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_LoadAudio") return;
    prepareAudioUpload(nodeData.input?.required, app.widgets);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      // The upload handler needs the native element, but the deck owns playback.
      const audioUI = this.widgets?.find(w => w.name === "audioUI");
      if (audioUI?.element) {
        audioUI.element.preload = "none";
        hideWidget(audioUI);
      }
      for (const n of ["start_seconds", "end_seconds", "max_seconds", "clean_up"]) {
        hideWidget(this.widgets?.find((w) => w.name === n));
      }
      const getW = (n) => this.widgets?.find((w) => w.name === n);
      const setW = (n, v) => { const w = getW(n); if (w) { w.value = v; w.callback?.(v); } };

      const root = document.createElement("div");
      root.className = "fc-audio";

      const hdr = document.createElement("div");
      hdr.className = "fc-aud-hdr";
      const meta = document.createElement("span");
      meta.className = "fc-aud-meta";
      meta.textContent = "Select audio above";
      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "fc-aud-btn";
      playBtn.textContent = "Play Trim";
      hdr.append(meta, playBtn);

      const waveBox = document.createElement("div");
      waveBox.className = "fc-aud-wave";
      const canvas = document.createElement("canvas");
      waveBox.append(canvas);

      const ctrls = document.createElement("div");
      ctrls.className = "fc-aud-ctrls";

      let peaks = [];
      let totalDur = 0;
      let disposed = false;
      let peaksRequest;

      // Respect duration caps in existing workflows without changing their trim values.
      const trimEnd = (start, duration) => {
        const end = Number(getW("end_seconds")?.value);
        const cap = Number(getW("max_seconds")?.value);
        return Math.min(duration, end > 0 ? end : Infinity, cap > 0 ? start + cap : Infinity);
      };

      const wrapCol = (lblTxt, el) => {
        const d = document.createElement("div");
        d.className = "fc-aud-cell";
        const s = document.createElement("span");
        s.textContent = lblTxt;
        d.append(s, el);
        return d;
      };

      const startScrub = makeScrubInput({
        value: Number(getW("start_seconds")?.value || 0),
        min: 0, max: 86400, step: 0.05, fineStep: 0.01, decimals: 2, unit: "s",
        onChange: (v) => { setW("start_seconds", v); draw(); },
        onSettle: notifyChange,
      });
      startScrub.root.style.width = "100%";

      const endScrub = makeScrubInput({
        value: Number(getW("end_seconds")?.value || 0),
        min: 0, max: 86400, step: 0.05, fineStep: 0.01, decimals: 2, unit: "s",
        onChange: (v) => { setW("end_seconds", v); draw(); },
        onSettle: notifyChange,
      });
      endScrub.root.style.width = "100%";

      const cleanBtn = document.createElement("button");
      cleanBtn.type = "button";
      cleanBtn.className = "fc-aud-clean";
      cleanBtn.onclick = () => {
        setW("clean_up", !Boolean(getW("clean_up")?.value));
        sync();
        notifyChange();
      };

      ctrls.append(wrapCol("Start", startScrub.root), wrapCol("End (0=full)", endScrub.root), wrapCol("Voice DSP", cleanBtn));

      const draw = () => {
        const w = waveBox.clientWidth || 300;
        const h = waveBox.clientHeight || 76;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);

        const st = Number(getW("start_seconds")?.value || 0);
        const en = trimEnd(st, totalDur || Number(getW("end_seconds")?.value) || st + 1);
        const dur = totalDur || Math.max(en, st + 1);
        const x0 = Math.max(0, Math.min(w, (st / Math.max(0.01, dur)) * w));
        const x1 = Math.max(x0 + 2, Math.min(w, (en / Math.max(0.01, dur)) * w));

        ctx.fillStyle = "rgba(108, 123, 255, 0.16)";
        ctx.fillRect(x0, 0, x1 - x0, h);

        const bars = peaks.length ? peaks : Array.from({ length: 80 }, () => 0.12);
        const bw = w / bars.length;
        for (let i = 0; i < bars.length; i++) {
          const cx = (i + 0.5) * bw;
          const amp = Math.max(0.06, bars[i]) * (h - 16);
          ctx.fillStyle = cx >= x0 && cx <= x1 ? T.brandInk : T.switchOff;
          ctx.fillRect(i * bw + 0.5, (h - amp) / 2, Math.max(1, bw - 1), amp);
        }

        ctx.fillStyle = T.warm;
        ctx.fillRect(x0, 0, 2, h);
        ctx.fillStyle = T.coral;
        ctx.fillRect(x1 - 2, 0, 2, h);
      };

      let dragMode = null;
      canvas.onpointerdown = (e) => {
        if (!totalDur) return;
        const rect = canvas.getBoundingClientRect();
        const t = Math.max(0, Math.min(totalDur, ((e.clientX - rect.left) / rect.width) * totalDur));
        const st = Number(getW("start_seconds")?.value || 0);
        const en = trimEnd(st, totalDur);
        dragMode = Math.abs(t - st) <= Math.abs(t - en) ? "start" : "end";
        canvas.setPointerCapture?.(e.pointerId);
      };
      canvas.onpointermove = (e) => {
        if (!dragMode || !totalDur) return;
        const rect = canvas.getBoundingClientRect();
        const t = Math.round(Math.max(0, Math.min(totalDur, ((e.clientX - rect.left) / rect.width) * totalDur)) * 100) / 100;
        if (dragMode === "start") {
          setW("start_seconds", t);
          startScrub.set(t);
        } else {
          setW("end_seconds", t);
          endScrub.set(t);
        }
        draw();
      };
      canvas.onpointerup = () => {
        if (dragMode) {
          dragMode = null;
          notifyChange();
        }
      };

      let player = null;
      let stopTimer = null;
      const stopAudio = () => {
        if (stopTimer) { clearTimeout(stopTimer); stopTimer = null; }
        if (player) {
          player.onloadedmetadata = player.onended = player.onerror = null;
          player.pause();
          player.removeAttribute("src");
          player.load();
          player = null;
        }
        playBtn.classList.remove("on");
        playBtn.textContent = "Play Trim";
      };
      playBtn.onclick = () => {
        if (player) { stopAudio(); return; }
        const file = getW("audio")?.value;
        if (disposed || !file) return;
        const a = new Audio(api.apiURL(`/view?filename=${encodeURIComponent(file)}&type=input`));
        const st = Number(getW("start_seconds")?.value || 0);
        const failed = () => {
          if (player !== a) return;
          stopAudio();
          meta.textContent = "Playback unavailable";
        };
        a.onerror = failed;
        a.onloadedmetadata = async () => {
          if (player !== a) return;
          const end = trimEnd(st, a.duration);
          if (end <= st) {
            stopAudio();
            meta.textContent = "Check trim range";
            return;
          }
          a.currentTime = st;
          try {
            await a.play();
          } catch {
            failed();
            return;
          }
          if (player === a && end < a.duration) {
            stopTimer = setTimeout(stopAudio, Math.max(0, end - a.currentTime) * 1000);
          }
        };
        a.onended = stopAudio;
        player = a;
        playBtn.classList.add("on");
        playBtn.textContent = "Stop";
      };

      const fetchPeaks = async () => {
        if (disposed) return;
        peaksRequest?.abort();
        peaks = [];
        totalDur = 0;
        draw();
        const file = getW("audio")?.value;
        meta.textContent = file ? "Loading waveform…" : "Select audio above";
        if (!file) return;
        peaksRequest = new AbortController();
        const { signal } = peaksRequest;
        try {
          const resp = await api.fetchApi(`/framecraft/audio/peaks?audio=${encodeURIComponent(file)}&bins=140`, { signal });
          if (!resp.ok) throw new Error();
          const d = await resp.json();
          if (signal.aborted) return;
          peaks = Array.isArray(d.peaks) ? d.peaks : [];
          totalDur = Number(d.duration || 0);
          meta.textContent = `${totalDur.toFixed(2)}s · ${Math.round((d.sample_rate || 44100) / 1000)} kHz`;
          draw();
        } catch {
          if (!signal.aborted) meta.textContent = "Waveform unavailable";
        }
      };

      const sync = () => {
        startScrub.set(Number(getW("start_seconds")?.value || 0));
        endScrub.set(Number(getW("end_seconds")?.value || 0));
        const cl = Boolean(getW("clean_up")?.value);
        cleanBtn.classList.toggle("on", cl);
        cleanBtn.textContent = cl ? "Clean Voice: ON" : "Clean Voice: OFF";
        draw();
      };

      const audW = getW("audio");
      if (audW) {
        const orig = audW.callback;
        audW.callback = function (...args) {
          orig?.apply(this, args);
          stopAudio();
          fetchPeaks();
        };
      }

      root.append(hdr, waveBox, ctrls);
      const dom = this.addDOMWidget("fc_audio_deck", "fc_audio_deck", root, { serialize: false, hideOnZoom: false });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, { minWidth: 330, minHeight: 165, minNodeSize: [330, 165], exactMinWidth: true });
      ensureNodeMinHeight(this);
      const observer = new ResizeObserver(draw);
      observer.observe(waveBox);
      chainCallback(this, "onRemoved", () => {
        disposed = true;
        observer.disconnect();
        peaksRequest?.abort();
        stopAudio();
      });
      chainCallback(this, "onConfigure", () => { stopAudio(); sync(); fetchPeaks(); });
      sync();
      queueMicrotask(() => { if (!peaksRequest) fetchPeaks(); });
    });
  },
});
