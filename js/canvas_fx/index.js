// Pixaroma-inspired pure-ComfyUI visual effects for FrameCraft:
// - Compatible slot glow while dragging wires
// - Particle spark bursts when manually connecting wires
// - Run button gradient shimmer, hover glow, click sparks & completion flash
// - Active executing node glow halo & progress sweep

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback } from "../shared/index.mjs";
import {
  DEFAULT_FX_THEME,
  FX_THEME_NAMES,
  createSparkBurst,
  isSlotTypeCompatible,
  resolveFxTheme,
  resolveSlotColor,
  stepSparkParticles,
} from "../shared/canvas_fx.mjs";

const SETTING_THEME = "FrameCraft.CanvasFX.Theme";
const SETTING_SLOT_GLOW = "FrameCraft.CanvasFX.SlotGlow";
const SETTING_SPARKS = "FrameCraft.CanvasFX.ConnectionSparks";
const SETTING_RUN_FX = "FrameCraft.CanvasFX.RunButtonFx";
const SETTING_NODE_GLOW = "FrameCraft.CanvasFX.NodeRunGlow";

const CSS_ID = "fc-canvas-fx-css";
const RUN_BTN_SELECTOR = '[data-testid="queue-button"], [data-testid="linear-run-button"], #queue-button';

const state = {
  themeName: DEFAULT_FX_THEME,
  slotGlow: true,
  sparks: true,
  runButtonFx: true,
  nodeRunGlow: true,
};

let particles = [];
let animRaf = 0;
let lastFrameTime = 0;
let pendingMoveColor = null;

let isExecuting = false;
let execNodeId = null;
let lastExecNodeId = null;
let execProgress = 0;
let flashNodeId = null;
let flashUntil = 0;
let doneTimer = 0;

function readSetting(id, fallback) {
  const val = app.ui?.settings?.getSettingValue?.(id);
  return val === undefined ? fallback : val;
}

function ensureFxCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
:root.fc-runfx-on :is(${RUN_BTN_SELECTOR}):not([disabled]):not([class*="destructive"]) {
  position: relative;
  overflow: hidden;
  background-image: linear-gradient(135deg, var(--fc-run-a, #5865f2), var(--fc-run-b, #7c5cff)) !important;
  color: var(--fc-run-text, #ffffff) !important;
  box-shadow: 0 0 14px var(--fc-run-glow, rgba(108, 123, 255, 0.45)), inset 0 1px 0 rgba(255, 255, 255, 0.22);
  transition: transform 140ms ease, box-shadow 180ms ease, filter 180ms ease;
}
:root.fc-runfx-on :is(${RUN_BTN_SELECTOR}):not([disabled]):not([class*="destructive"]):hover {
  filter: brightness(1.09);
  box-shadow: 0 0 22px var(--fc-run-glow, rgba(108, 123, 255, 0.72)), inset 0 1px 0 rgba(255, 255, 255, 0.34);
}
:root.fc-runfx-on :is(${RUN_BTN_SELECTOR}):not([disabled]):not([class*="destructive"]):active {
  transform: scale(0.97);
}
:root.fc-runfx-on.fc-runfx-running :is(${RUN_BTN_SELECTOR}):not([disabled]):not([class*="destructive"])::after {
  content: "";
  position: absolute;
  inset: 0;
  width: 55%;
  background: linear-gradient(110deg, transparent 0%, rgba(255, 255, 255, 0.38) 50%, transparent 100%);
  transform: translateX(-140%);
  animation: fc-run-sweep 1.25s ease-in-out infinite;
  pointer-events: none;
}
:root.fc-runfx-on.fc-runfx-done :is(${RUN_BTN_SELECTOR}):not([disabled]) {
  box-shadow: 0 0 24px rgba(52, 211, 153, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.4) !important;
}
.fc-dom-spark {
  position: fixed;
  width: 5px;
  height: 5px;
  border-radius: 999px;
  pointer-events: none;
  z-index: 10060;
  animation: fc-dom-spark-pop 460ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
@keyframes fc-run-sweep {
  0% { transform: translateX(-140%); }
  100% { transform: translateX(260%); }
}
@keyframes fc-dom-spark-pop {
  0% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  100% { opacity: 0; transform: translate(calc(-50% + var(--sx)), calc(-50% + var(--sy))) scale(0.2); }
}
@media (prefers-reduced-motion: reduce) {
  :root.fc-runfx-on.fc-runfx-running :is(${RUN_BTN_SELECTOR})::after {
    animation: none !important;
  }
}
`;
  document.head.append(style);
}

function syncRunButtonCss() {
  if (typeof document === "undefined") return;
  ensureFxCss();
  const root = document.documentElement;
  const theme = resolveFxTheme(state.themeName);
  root.style.setProperty("--fc-run-a", theme.runA);
  root.style.setProperty("--fc-run-b", theme.runB);
  root.style.setProperty("--fc-run-glow", theme.runGlow);
  root.style.setProperty("--fc-run-text", theme.runText);
  root.classList.toggle("fc-runfx-on", Boolean(state.runButtonFx));
  root.classList.toggle("fc-runfx-running", Boolean(state.runButtonFx && isExecuting));
}

function spawnDomSparks(clientX, clientY) {
  if (typeof document === "undefined" || !state.runButtonFx || !state.sparks) return;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
  const theme = resolveFxTheme(state.themeName);
  const colors = [theme.primary, theme.secondary, theme.spark];
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI * 2 * i) / 8 + 0.2;
    const dist = 16 + (i % 2) * 12;
    const dot = document.createElement("span");
    dot.className = "fc-dom-spark";
    dot.style.left = `${Math.round(clientX)}px`;
    dot.style.top = `${Math.round(clientY)}px`;
    dot.style.background = colors[i % colors.length];
    dot.style.boxShadow = `0 0 8px ${colors[i % colors.length]}`;
    dot.style.setProperty("--sx", `${(Math.cos(angle) * dist).toFixed(1)}px`);
    dot.style.setProperty("--sy", `${(Math.sin(angle) * dist).toFixed(1)}px`);
    document.body.append(dot);
    setTimeout(() => dot.remove(), 480);
  }
}

function needsAnimationFrame(now) {
  if (particles.length > 0) return true;
  if (state.slotGlow && app.canvas?.linkConnector?.isConnecting) return true;
  if (state.nodeRunGlow && (execNodeId != null || flashUntil > now)) return true;
  return false;
}

function tickAnimation(now) {
  animRaf = 0;
  const dt = lastFrameTime ? now - lastFrameTime : 16;
  lastFrameTime = now;
  if (particles.length > 0) {
    particles = stepSparkParticles(particles, dt);
  }
  if (flashUntil && now >= flashUntil) {
    flashUntil = 0;
    flashNodeId = null;
  }
  app.canvas?.setDirty?.(true, false);
  if (needsAnimationFrame(now)) {
    animRaf = requestAnimationFrame(tickAnimation);
  } else {
    lastFrameTime = 0;
  }
}

function ensureAnimLoop() {
  if (animRaf || typeof requestAnimationFrame !== "function") return;
  if (!needsAnimationFrame(performance.now())) return;
  lastFrameTime = 0;
  animRaf = requestAnimationFrame(tickAnimation);
}

function spawnCanvasBurst(x, y, color) {
  if (!state.sparks || !Number.isFinite(x) || !Number.isFinite(y)) return;
  particles.push(...createSparkBurst(x, y, color, 12));
  ensureAnimLoop();
}

function findNodeById(graph, id) {
  if (!graph || id == null) return null;
  return graph.getNodeById?.(id) ?? graph.getNodeById?.(Number(id)) ?? graph.getNodeById?.(String(id)) ?? null;
}

function getSlotPos(node, isInput, slotIndex) {
  if (typeof node?.getConnectionPos !== "function" || slotIndex == null || slotIndex < 0) return null;
  try {
    const pos = node.getConnectionPos(isInput, slotIndex, [0, 0]);
    return Array.isArray(pos) && Number.isFinite(pos[0]) && Number.isFinite(pos[1]) ? pos : null;
  } catch {
    return null;
  }
}

function drawCompatibleSlotGlow(canvas, ctx, now) {
  const connector = canvas.linkConnector;
  if (!state.slotGlow || !connector?.isConnecting) return;
  const renderLinks = connector.renderLinks;
  if (!Array.isArray(renderLinks) || !renderLinks.length) return;

  const connectingTo = connector.state?.connectingTo;
  if (connectingTo !== "input" && connectingTo !== "output") return;

  const isInputTarget = connectingTo === "input";
  const nodes = canvas.visible_nodes?.length ? canvas.visible_nodes : (canvas.graph?._nodes ?? []);
  const va = canvas.visible_area;
  const theme = resolveFxTheme(state.themeName);
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.0085);
  const hoveredSlot = isInputTarget ? canvas._highlight_input : null;

  ctx.save();
  for (const node of nodes) {
    if (!node || node.flags?.collapsed) continue;
    const slots = isInputTarget ? node.inputs : node.outputs;
    if (!Array.isArray(slots) || !slots.length) continue;

    for (let idx = 0; idx < slots.length; idx += 1) {
      const slot = slots[idx];
      if (!slot) continue;
      const compatible = renderLinks.some((rl) => {
        if (isInputTarget && typeof rl.canConnectToInput === "function") {
          return rl.canConnectToInput(node, slot);
        }
        if (!isInputTarget && typeof rl.canConnectToOutput === "function") {
          return rl.canConnectToOutput(node, slot);
        }
        return rl.node !== node && isSlotTypeCompatible(rl.fromSlot?.type, slot.type);
      });
      if (!compatible) continue;

      const pos = getSlotPos(node, isInputTarget, idx);
      if (!pos) continue;
      if (va && (pos[0] < va[0] - 24 || pos[0] > va[0] + va[2] + 24 || pos[1] < va[1] - 24 || pos[1] > va[1] + va[3] + 24)) {
        continue;
      }

      const color = resolveSlotColor(slot.type, canvas.default_connection_color_byType, theme.primary);
      const isHover = hoveredSlot && hoveredSlot === slot;
      const occupied = isInputTarget && slot.link != null;
      const r = isHover ? 9.5 + pulse * 1.6 : (occupied ? 5.2 + pulse * 1.2 : 6.4 + pulse * 2.0);
      const scaleAlpha = occupied && !isHover ? 0.55 : 1;

      ctx.shadowColor = color;
      ctx.shadowBlur = isHover ? 14 : (occupied ? 5 : 9);
      ctx.strokeStyle = color;
      ctx.globalAlpha = (isHover ? 0.95 : 0.44 + pulse * 0.34) * scaleAlpha;
      ctx.lineWidth = isHover ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(pos[0], pos[1], r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = color;
      ctx.globalAlpha = (isHover ? 0.34 : 0.14 + pulse * 0.12) * scaleAlpha;
      ctx.beginPath();
      ctx.arc(pos[0], pos[1], r * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawSparks(ctx) {
  if (!particles.length) return;
  ctx.save();
  for (const p of particles) {
    const t = Math.min(1, p.age / p.duration);
    const alpha = Math.max(0, 1 - t);
    if (p.kind === "ring") {
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = Math.max(0.7, 2.4 * (1 - t));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - t * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawNodeExecutionAura(canvas, ctx, now) {
  if (!state.nodeRunGlow || !canvas.graph) return;
  const active = execNodeId != null ? findNodeById(canvas.graph, execNodeId) : null;
  const flashed = !active && flashUntil > now && flashNodeId != null ? findNodeById(canvas.graph, flashNodeId) : null;
  const node = active || flashed;
  if (!node) return;

  const rect = node.boundingRect;
  const titleH = globalThis.LiteGraph?.NODE_TITLE_HEIGHT ?? 30;
  const x = rect ? rect[0] : (node.pos?.[0] ?? 0);
  const y = rect ? rect[1] : (node.pos?.[1] ?? 0) - titleH;
  const w = rect ? rect[2] : (node.size?.[0] ?? 140);
  const h = rect ? rect[3] : (node.size?.[1] ?? 60) + titleH;
  if (!(w > 0 && h > 0)) return;

  const theme = resolveFxTheme(state.themeName);
  const isFlash = Boolean(flashed);
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.007);
  const pad = 4;
  const radius = (globalThis.LiteGraph?.ROUND_RADIUS ?? 8) + pad;
  const color = isFlash ? theme.accent : theme.primary;
  const alpha = isFlash
    ? Math.max(0, (flashUntil - now) / 800) * 0.85
    : 0.45 + pulse * 0.4;

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = isFlash ? 22 : 14 + pulse * 8;
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = isFlash ? 2.6 : 2.0;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, radius);
  } else {
    ctx.rect(x - pad, y - pad, w + pad * 2, h + pad * 2);
  }
  ctx.stroke();

  if (!isFlash && execProgress > 0) {
    const barW = Math.max(6, (w - 8) * execProgress);
    ctx.shadowBlur = 10;
    ctx.fillStyle = theme.secondary;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x + 4, y - 2, barW, 3, 1.5);
    } else {
      ctx.rect(x + 4, y - 2, barW, 3);
    }
    ctx.fill();
  }
  ctx.restore();
}

function bindLinkConnectorSparks(canvas) {
  const connector = canvas?.linkConnector;
  const events = connector?.events;
  if (!events?.addEventListener || events.__fcFxBound) return;
  events.__fcFxBound = true;

  events.addEventListener("link-created", (e) => {
    const link = e?.detail;
    if (!link || !state.sparks || !canvas.graph) return;
    const theme = resolveFxTheme(state.themeName);
    const color = resolveSlotColor(link.type, canvas.default_connection_color_byType, theme.spark);
    const draggingToOutput = connector.state?.connectingTo === "output";
    const endNode = findNodeById(canvas.graph, draggingToOutput ? link.origin_id : link.target_id);
    const endPos = getSlotPos(endNode, !draggingToOutput, draggingToOutput ? link.origin_slot : link.target_slot);
    if (endPos) spawnCanvasBurst(endPos[0], endPos[1], color);
  });

  const markMoved = (e) => {
    if (!state.sparks) return;
    const theme = resolveFxTheme(state.themeName);
    pendingMoveColor = resolveSlotColor(e?.detail?.fromSlot?.type, canvas.default_connection_color_byType, theme.spark);
  };
  events.addEventListener("input-moved", markMoved);
  events.addEventListener("output-moved", markMoved);

  events.addEventListener("after-drop-links", (e) => {
    if (!pendingMoveColor) return;
    const color = pendingMoveColor;
    pendingMoveColor = null;
    const ev = e?.detail?.event;
    const pos = canvas._highlight_pos ?? (Number.isFinite(ev?.canvasX) ? [ev.canvasX, ev.canvasY] : null);
    if (pos) spawnCanvasBurst(pos[0], pos[1], color);
  });
}

app.registerExtension({
  name: "FrameCraft.CanvasFX",
  settings: [
    {
      id: SETTING_THEME,
      name: "Canvas & Run FX palette",
      type: "combo",
      defaultValue: DEFAULT_FX_THEME,
      options: FX_THEME_NAMES,
      category: ["◈ FrameCraft", "Canvas FX", "Palette"],
      tooltip: "Color style for slot glow, connection sparks, Run button, and active node halo.",
      onChange(v) {
        state.themeName = FX_THEME_NAMES.includes(v) ? v : DEFAULT_FX_THEME;
        syncRunButtonCss();
        app.canvas?.setDirty?.(true, false);
      },
    },
    {
      id: SETTING_SLOT_GLOW,
      name: "Glow compatible slots while wiring",
      type: "boolean",
      defaultValue: true,
      category: ["◈ FrameCraft", "Canvas FX", "Slot glow"],
      tooltip: "Pulses compatible input or output slots in their type color while dragging a wire.",
      onChange(v) { state.slotGlow = v !== false; },
    },
    {
      id: SETTING_SPARKS,
      name: "Spark burst on wire connect",
      type: "boolean",
      defaultValue: true,
      category: ["◈ FrameCraft", "Canvas FX", "Connection sparks"],
      tooltip: "Triggers a subtle radial spark burst when manually connecting a wire.",
      onChange(v) { state.sparks = v !== false; },
    },
    {
      id: SETTING_RUN_FX,
      name: "Run button studio glow & shimmer",
      type: "boolean",
      defaultValue: true,
      category: ["◈ FrameCraft", "Canvas FX", "Run button FX"],
      tooltip: "Styles the Run button with a studio gradient, running shimmer, and completion flash.",
      onChange(v) {
        state.runButtonFx = v !== false;
        syncRunButtonCss();
      },
    },
    {
      id: SETTING_NODE_GLOW,
      name: "Glow halo on executing node",
      type: "boolean",
      defaultValue: true,
      category: ["◈ FrameCraft", "Canvas FX", "Executing node glow"],
      tooltip: "Draws an animated halo and progress bar around the node currently executing.",
      onChange(v) {
        state.nodeRunGlow = v !== false;
        app.canvas?.setDirty?.(true, false);
      },
    },
  ],
  setup() {
    state.themeName = readSetting(SETTING_THEME, DEFAULT_FX_THEME);
    state.slotGlow = readSetting(SETTING_SLOT_GLOW, true) !== false;
    state.sparks = readSetting(SETTING_SPARKS, true) !== false;
    state.runButtonFx = readSetting(SETTING_RUN_FX, true) !== false;
    state.nodeRunGlow = readSetting(SETTING_NODE_GLOW, true) !== false;
    syncRunButtonCss();

    if (typeof document !== "undefined") {
      document.addEventListener("pointerdown", (e) => {
        const target = e.target instanceof Element ? e.target.closest(RUN_BTN_SELECTOR) : null;
        if (target && !target.disabled) spawnDomSparks(e.clientX, e.clientY);
      }, { capture: true, passive: true });
    }

    if (app.canvas) {
      bindLinkConnectorSparks(app.canvas);
      chainCallback(app.canvas, "onDrawForeground", function (ctx) {
        bindLinkConnectorSparks(this);
        const now = performance.now();
        drawNodeExecutionAura(this, ctx, now);
        drawCompatibleSlotGlow(this, ctx, now);
        drawSparks(ctx);
        if (needsAnimationFrame(now)) ensureAnimLoop();
      });
    }

    api.addEventListener("execution_start", () => {
      isExecuting = true;
      execNodeId = null;
      lastExecNodeId = null;
      execProgress = 0;
      flashUntil = 0;
      syncRunButtonCss();
    });

    api.addEventListener("executing", (e) => {
      const id = e?.detail ?? null;
      if (id != null) {
        lastExecNodeId = id;
        execProgress = 0;
      }
      execNodeId = id;
      if (id != null) ensureAnimLoop();
      app.canvas?.setDirty?.(true, false);
    });

    api.addEventListener("progress", (e) => {
      const d = e?.detail;
      if (!d || !(d.max > 0)) return;
      if (d.node == null || execNodeId == null || String(d.node) === String(execNodeId)) {
        execProgress = Math.max(0, Math.min(1, d.value / d.max));
        app.canvas?.setDirty?.(true, false);
      }
    });

    const finishRun = (succeeded) => {
      isExecuting = false;
      if (succeeded && lastExecNodeId != null && state.nodeRunGlow) {
        flashNodeId = lastExecNodeId;
        flashUntil = performance.now() + 800;
        ensureAnimLoop();
      }
      execNodeId = null;
      lastExecNodeId = null;
      execProgress = 0;
      syncRunButtonCss();
      if (succeeded && state.runButtonFx && typeof document !== "undefined") {
        if (doneTimer) clearTimeout(doneTimer);
        document.documentElement.classList.add("fc-runfx-done");
        doneTimer = setTimeout(() => {
          document.documentElement.classList.remove("fc-runfx-done");
          doneTimer = 0;
        }, 900);
      }
      app.canvas?.setDirty?.(true, false);
    };

    api.addEventListener("execution_success", () => finishRun(true));
    api.addEventListener("execution_error", () => finishRun(false));
    api.addEventListener("execution_interrupted", () => finishRun(false));
    api.addEventListener("status", (e) => {
      const rem = Number(e?.detail?.exec_info?.queue_remaining ?? 0);
      if (rem === 0 && isExecuting && execNodeId == null) {
        isExecuting = false;
        syncRunButtonCss();
      }
    });
  },
});
