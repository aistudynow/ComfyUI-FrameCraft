// Run Timer ◈ — titleless matte-black digital stopwatch matching AusBoss.
// Classic canvas paints crisp scalable digits with cached blur glow layer;
// Nodes 2.0 (Vue) mounts a responsive DOM readout.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto } from "../shared/index.mjs";
import { holdNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs";
import { observeRun } from "../shared/run_events.mjs";
import { FONT_MONO } from "../shared/theme.mjs";
import {
  cachedGlowLayer,
  createRunTimer,
  formatTimerElapsed,
  splitTimerDigits,
  startRunTimer,
  stopRunTimer,
  tickRunTimer,
  timerLayerScale,
} from "../shared/seed_timer_math.mjs";

const NODE_CLASS = "FRAMECRAFT_RunTimer";
const CSS_ID = "fc-run-timer-css";
const WIDGET_NAME = "fc_run_timer_panel";
const PROPERTY_HIST = "fc_history";
const BASE_WIDTH = 176;
const BASE_HEIGHT = 56;
const MIN_WIDTH = 110;
const TICK_MS = 100;
const NO_TITLE = globalThis.LiteGraph?.NO_TITLE ?? 1;

const READOUT_COLOR = "#07090a";
const TEAL = "#2ee8dc";
const AMBER = "#ffd166";
const RED = "#ff5c4d";
const DIM = "#3d5a58";

function savedHistory(node) {
  const arr = node?.properties?.[PROPERTY_HIST];
  return Array.isArray(arr) ? arr : [];
}

function saveHistory(node, history) {
  node.properties ??= {};
  node.properties[PROPERTY_HIST] = history;
}

function readout(state) {
  const { timer } = state;
  const hasRun = timer.running || timer.outcome !== null || timer.history.length > 0;
  const shown = timer.running || timer.outcome ? timer.elapsed : timer.history[0];
  const parts = splitTimerDigits(hasRun ? shown : 0);
  let led = "idle";
  if (timer.running) led = "running";
  else if (timer.outcome) led = timer.outcome;
  else if (hasRun) led = "done";
  const failed = timer.outcome === "error" || timer.outcome === "interrupted";
  return { ...parts, led, color: failed ? "#ff8a7d" : hasRun ? TEAL : DIM, hasRun };
}

function stopTicking(state) {
  if (state.interval) clearInterval(state.interval);
  state.interval = null;
}

function finish(state, outcome) {
  if (!state.timer.running) return;
  stopTicking(state);
  state.timer = stopRunTimer(state.timer, performance.now(), outcome);
  if (outcome === "done") saveHistory(state.node, state.timer.history);
  state.render();
}

function begin(state) {
  stopTicking(state);
  state.timer = startRunTimer(state.timer, performance.now());
  state.render();
  state.interval = setInterval(() => {
    state.timer = tickRunTimer(state.timer, performance.now());
    state.render();
  }, TICK_MS);
}

function listen(state) {
  observeRun(api, state.node, state.abort.signal, label => {
    state.notice = "";
    if (label === "Running") return begin(state);
    if (label === "Finished") return finish(state, "done");
    state.notice = label;
    if (state.timer.running) finish(state, label === "Failed" ? "error" : "interrupted");
    else state.render();
  });
}

function suppressBadges(node) {
  try {
    Object.defineProperty(node, "badges", {
      configurable: true,
      get: () => [],
      set: () => {},
    });
  } catch {
    node.badges = [];
  }
}

function paintBlack(node) {
  node.color = READOUT_COLOR;
  node.bgcolor = READOUT_COLOR;
}

function usesVueNodes() {
  try {
    return app.ui?.settings?.getSettingValue?.("Comfy.VueNodes.Enabled") === true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Classic Canvas Readout (scales smoothly with node size via cached blur glow)
// ---------------------------------------------------------------------------

function ledColor(status) {
  if (status === "running") return AMBER;
  if (status === "done") return TEAL;
  if (status === "error" || status === "interrupted") return RED;
  return "#2b3336";
}

function glowText(ctx, text, x, y, color, radius) {
  if (radius <= 0 || !("filter" in ctx)) return;
  ctx.save();
  ctx.filter = `blur(${radius}px)`;
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function paintGlow(ctx, view, layout, led, pulse) {
  const { s, ledX, ledY, x0, baseline, mainW, fontBig, fontSmall, glow } = layout;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if (view.led !== "idle") {
    ctx.save();
    ctx.filter = `blur(${4 * s}px)`;
    ctx.globalAlpha = 0.9 * pulse;
    ctx.fillStyle = led;
    ctx.beginPath();
    ctx.arc(ledX, ledY, 4.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.font = fontBig;
  glowText(ctx, view.main, x0, baseline, view.color, glow);
  if (view.tenths) {
    ctx.font = fontSmall;
    glowText(ctx, view.tenths, x0 + mainW, baseline, view.color, glow * 0.8);
  }
}

function drawGlow(ctx, state, view, layout, led, pulse) {
  if (view.led === "idle" && !layout.glow) return;
  const [w, h] = layout.size;
  const m = ctx.getTransform?.();
  const scale = timerLayerScale(m ? Math.hypot(m.a, m.b) : 1, w);
  const pad = Math.ceil(15 * layout.s);
  const key = [view.main, view.tenths, view.unit, view.color, view.led, pulse, w, h, scale].join("|");
  const layer = cachedGlowLayer(
    state.glow,
    key,
    w * scale + 2 * pad,
    h * scale + 2 * pad,
    (g) => {
      g.setTransform(scale, 0, 0, scale, pad, pad);
      paintGlow(g, view, layout, led, pulse);
    },
    () => document.createElement("canvas"),
  );
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(layer, -pad / scale, -pad / scale, layer.width / scale, layer.height / scale);
}

function drawReadout(node, ctx, state) {
  const [w, h] = node.size;
  const s = h / BASE_HEIGHT;
  const view = readout(state);
  const big = Math.max(10, Math.round(28 * s));
  const small = Math.max(7, Math.round(15 * s));
  const tiny = Math.max(6, Math.round(10 * s));

  ctx.save();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const fontBig = `700 ${big}px ${FONT_MONO}`;
  const fontSmall = `600 ${small}px ${FONT_MONO}`;
  const fontTiny = `500 ${tiny}px ${FONT_MONO}`;
  ctx.font = fontBig;
  const mainW = ctx.measureText(view.main).width;
  ctx.font = fontSmall;
  const tenthsW = view.tenths ? ctx.measureText(view.tenths).width : 0;
  ctx.font = fontTiny;
  const unitW = view.unit ? ctx.measureText(view.unit).width + 3 * s : 0;
  const total = mainW + tenthsW + unitW;
  const left = 22 * s;
  const x0 = left + Math.max(0, (w - left - 8 * s - total) / 2);
  const baseline = h / 2 + big * 0.36;
  const glow = view.hasRun ? 5 * s : 0;

  const led = ledColor(view.led);
  const pulse = view.led === "running"
    ? Math.round((0.55 + 0.45 * Math.sin(performance.now() / 160)) * 20) / 20
    : 1;
  const ledX = 12 * s;
  const ledY = h / 2;
  const layout = { size: [w, h], s, ledX, ledY, x0, baseline, mainW, fontBig, fontSmall, glow };
  drawGlow(ctx, state, view, layout, led, pulse);

  ctx.globalAlpha = pulse;
  ctx.fillStyle = led;
  ctx.beginPath();
  ctx.arc(ledX, ledY, 3.2 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.font = fontBig;
  ctx.fillStyle = view.color;
  ctx.fillText(view.main, x0, baseline);
  let x = x0 + mainW;
  if (view.tenths) {
    ctx.font = fontSmall;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = view.color;
    ctx.fillText(view.tenths, x, baseline);
    ctx.globalAlpha = 1;
    x += tenthsW;
  }
  if (view.unit) {
    ctx.font = fontTiny;
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = view.color;
    ctx.fillText(view.unit, x + 3 * s, baseline);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function keepAspect(node) {
  const width = Math.max(MIN_WIDTH, Math.round(node.size?.[0] ?? BASE_WIDTH));
  const height = Math.round((width * BASE_HEIGHT) / BASE_WIDTH);
  if (node.size[0] === width && node.size[1] === height) return false;
  if (typeof node.setSize === "function") node.setSize([width, height]);
  else node.size = [width, height];
  return true;
}

function installCanvasReadout(node) {
  if (node.__fcRunTimer) return node.__fcRunTimer;
  node.flags ??= {};
  node.flags.no_title = true;
  suppressBadges(node);
  paintBlack(node);

  const state = (node.__fcRunTimer = {
    node,
    abort: new AbortController(),
    interval: null,
    mode: "canvas",
    timer: createRunTimer(savedHistory(node)),
    glow: {},
    render: () => node.setDirtyCanvas?.(true, false),
  });
  node.resizable = true;
  node.computeSize = () => [MIN_WIDTH, Math.round((MIN_WIDTH * BASE_HEIGHT) / BASE_WIDTH)];
  node.size = [BASE_WIDTH, BASE_HEIGHT];

  chainCallback(node, "onResize", function () { keepAspect(this); });
  chainCallback(node, "onDrawForeground", function (ctx) {
    if (this.flags?.collapsed) return;
    if (keepAspect(this)) this.setDirtyCanvas?.(true, false);
    if (state.notice) {
      ctx.save();
      ctx.font = `600 ${Math.max(10, Math.min(16, this.size[0] / 13))}px ${FONT_MONO}`;
      ctx.textAlign = "center";
      ctx.fillStyle = AMBER;
      ctx.fillText(state.notice, this.size[0] / 2, this.size[1] * 0.6, this.size[0] - 10);
      ctx.restore();
    } else drawReadout(this, ctx, state);
  });
  listen(state);
  return state;
}

// ---------------------------------------------------------------------------
// Nodes 2.0 (Vue) Fallback Readout
// ---------------------------------------------------------------------------

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.fc-timer{box-sizing:border-box;width:100%;height:100%;pointer-events:none;overflow:hidden}
.fc-timer-box{box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:100%;padding:0 12px;overflow:hidden;border-radius:9px;background:${READOUT_COLOR}}
.fc-timer-led{flex:none;width:7px;height:7px;border-radius:50%;background:#2b3336}
.fc-timer-led.running{background:${AMBER};box-shadow:0 0 8px rgba(255,209,102,.9);animation:fc-timer-pulse 1s ease-in-out infinite}
.fc-timer-led.done{background:${TEAL};box-shadow:0 0 8px rgba(46,232,220,.8)}
.fc-timer-led.error,.fc-timer-led.interrupted{background:${RED};box-shadow:0 0 8px rgba(255,92,77,.8)}
@keyframes fc-timer-pulse{0%,100%{opacity:1}50%{opacity:.35}}
.fc-timer-digits{display:flex;align-items:baseline;color:${TEAL};font:700 28px/1 ${FONT_MONO};font-variant-numeric:tabular-nums;letter-spacing:.02em;text-shadow:0 0 12px rgba(46,232,220,.35);white-space:nowrap}
.fc-timer-digits.idle{color:${DIM};text-shadow:none}
.fc-timer-digits.error{color:#ff8a7d;text-shadow:0 0 12px rgba(255,92,77,.35)}
.fc-timer-digits .tenths{font-size:15px;margin-left:2px;opacity:.78}
.fc-timer-digits .unit{font-size:10px;margin-left:5px;letter-spacing:.12em;opacity:.55}
.lg-node:has(.fc-timer){min-width:0!important}
.lg-node:has(.fc-timer) .bg-component-node-background>div:last-child{display:none}
`;
  document.head.append(style);
}

function installDomReadout(node) {
  if (node.__fcRunTimer) return node.__fcRunTimer;
  ensureCss();
  node.flags ??= {};
  node.flags.no_title = true;
  suppressBadges(node);
  paintBlack(node);

  const root = document.createElement("div");
  root.className = "fc-timer";
  const box = document.createElement("div");
  box.className = "fc-timer-box";
  const led = document.createElement("span");
  led.className = "fc-timer-led";
  const digits = document.createElement("span");
  digits.className = "fc-timer-digits idle";
  const main = document.createElement("span");
  const tenths = document.createElement("span");
  tenths.className = "tenths";
  const unit = document.createElement("span");
  unit.className = "unit";
  digits.append(main, tenths, unit);
  const notice = document.createElement("span");
  notice.style.cssText = `color:${AMBER};font:600 11px ${FONT_MONO};text-align:center`;
  box.append(led, digits, notice);
  root.append(box);

  const dom = node.addDOMWidget(WIDGET_NAME, "fc_run_timer", root, {
    serialize: false,
    hideOnZoom: false,
    margin: 0,
    getMinHeight: () => BASE_HEIGHT,
  });
  keepDomWidgetWidthAuto(dom);
  dom.serialize = false;
  dom.computeSize = (width) => [Math.max(MIN_WIDTH, Number(width || node.size?.[0] || BASE_WIDTH)), BASE_HEIGHT];
  pinVuePanelHeight(dom);
  dom.options.minNodeSize = [MIN_WIDTH, BASE_HEIGHT];
  holdNodeMinWidth(dom, MIN_WIDTH);

  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => {
        const scale = Math.max(0.7, Math.min(2.2, (box.clientWidth || BASE_WIDTH) / BASE_WIDTH));
        digits.style.fontSize = `${Math.round(28 * scale)}px`;
        tenths.style.fontSize = `${Math.round(15 * scale)}px`;
        unit.style.fontSize = `${Math.round(10 * scale)}px`;
      })
    : null;
  observer?.observe(box);

  const abort = new AbortController();
  abort.signal.addEventListener("abort", () => observer?.disconnect());

  const state = (node.__fcRunTimer = {
    node,
    abort,
    interval: null,
    mode: "dom",
    timer: createRunTimer(savedHistory(node)),
    render: () => {
      const view = readout(state);
      notice.textContent = state.notice || "";
      notice.hidden = !state.notice;
      digits.style.display = state.notice ? "none" : "";
      led.hidden = Boolean(state.notice);
      main.textContent = view.main;
      tenths.textContent = view.tenths;
      unit.textContent = view.unit;
      led.className = `fc-timer-led ${view.led === "idle" ? "" : view.led}`;
      digits.className = "fc-timer-digits";
      if (!view.hasRun) digits.classList.add("idle");
      if (view.led === "error" || view.led === "interrupted") digits.classList.add("error");
    },
  });
  state.render();
  listen(state);
  return state;
}

function install(node) {
  return usesVueNodes() ? installDomReadout(node) : installCanvasReadout(node);
}

app.registerExtension({
  name: "FrameCraft.RunTimer",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    nodeType.title_mode = NO_TITLE;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      install(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      queueMicrotask(() => {
        if (!this.__fcRunTimer) return;
        const state = install(this);
        if (!state) return;
        if (!state.timer.running) state.timer = createRunTimer(savedHistory(this));
        this.flags ??= {};
        this.flags.no_title = true;
        paintBlack(this);
        if (state.mode === "canvas") keepAspect(this);
        state.render();
      });
    });
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (_canvas, options) {
      const state = this.__fcRunTimer;
      if (!state || !Array.isArray(options)) return;
      const previous = state.timer.history.slice(0, 5).map(formatTimerElapsed).join(" \u00B7 ");
      options.unshift(
        { content: previous ? `Runs: ${previous}` : "No completed runs yet", disabled: true },
        {
          content: "Reset Run Timer history",
          callback: () => {
            stopTicking(state);
            state.notice = "";
            state.timer = createRunTimer([]);
            saveHistory(this, []);
            state.render();
          },
        },
        null,
      );
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      const state = this.__fcRunTimer;
      if (!state) return;
      stopTicking(state);
      state.abort.abort();
      this.__fcRunTimer = null;
    });
  },
});
