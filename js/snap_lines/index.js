// Two-axis smart alignment snap guides + browser tab queue status badge.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { computeSnapGuides } from "../shared/canvas_fx.mjs";
import { PACK_BRAND, chainCallback } from "../shared/index.mjs";
import { THEME as T } from "../shared/theme.mjs";

const SNAP_SETTING = "FrameCraft.Canvas.SnapGuides";
const SNAP_PX = 8;

const snapState = { enabled: true, guides: [] };

function isNodeItem(item) {
  return Boolean(item && Array.isArray(item.inputs) && item.pos && item.size && !item.flags?.pinned);
}

function getDraggedNodes(canvas) {
  if (!canvas?.isDragging) return [];
  const selected = [];
  for (const item of canvas.selectedItems ?? []) {
    if (isNodeItem(item)) selected.push(item);
  }
  if (!selected.length && isNodeItem(canvas.node_over)) {
    selected.push(canvas.node_over);
  }
  return selected;
}

function nodeRect(node) {
  return {
    x: node.pos[0],
    y: node.pos[1],
    w: node.size[0],
    h: node.size[1],
  };
}

function collectTargetRects(graph, excludeSet) {
  const rects = [];
  for (const node of graph?._nodes ?? []) {
    if (!node || excludeSet.has(node) || !node.pos || !node.size) continue;
    rects.push(nodeRect(node));
  }
  return rects;
}

function drawSnapGuides(canvas, ctx) {
  if (!snapState.guides.length || !canvas.ds) return;
  const unit = 1 / (canvas.ds.scale || 1);
  const cap = 4 * unit;
  ctx.save();
  for (const g of snapState.guides) {
    const color = g.kind === "center" ? T.brandGlow : PACK_BRAND;
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 6 * unit;
    ctx.lineWidth = (g.kind === "center" ? 1.4 : 1.15) * unit;
    ctx.setLineDash([5 * unit, 3 * unit]);
    ctx.beginPath();
    if (g.axis === "x") {
      ctx.moveTo(g.at, g.from);
      ctx.lineTo(g.at, g.to);
    } else {
      ctx.moveTo(g.from, g.at);
      ctx.lineTo(g.to, g.at);
    }
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.beginPath();
    if (g.axis === "x") {
      ctx.moveTo(g.at - cap, g.from);
      ctx.lineTo(g.at + cap, g.from);
      ctx.moveTo(g.at - cap, g.to);
      ctx.lineTo(g.at + cap, g.to);
    } else {
      ctx.moveTo(g.from, g.at - cap);
      ctx.lineTo(g.from, g.at + cap);
      ctx.moveTo(g.to, g.at - cap);
      ctx.lineTo(g.to, g.at + cap);
    }
    ctx.stroke();
  }
  ctx.restore();
}

app.registerExtension({
  name: "FrameCraft.CanvasStudio",
  settings: [
    {
      id: SNAP_SETTING,
      name: "Snap alignment guides while dragging",
      type: "boolean",
      defaultValue: true,
      category: ["◈ FrameCraft", "Canvas", "Snap guides"],
      tooltip: "Show glowing indigo alignment guides (edges & centers on X/Y) while dragging nodes. Hold Shift to skip.",
      onChange(v) { snapState.enabled = v !== false; },
    },
  ],
  setup() {
    snapState.enabled = app.ui?.settings?.getSettingValue?.(SNAP_SETTING) !== false;
    if (app.canvas) {
      chainCallback(app.canvas, "onDrawForeground", function (ctx) {
        drawSnapGuides(this, ctx);
      });
    }

    const clearGuides = () => {
      if (snapState.guides.length) {
        snapState.guides = [];
        app.canvas?.setDirty?.(true, false);
      }
    };
    window.addEventListener("pointerup", clearGuides, true);
    window.addEventListener("pointercancel", clearGuides, true);

    window.addEventListener("pointermove", (event) => {
      if (!snapState.enabled || event.shiftKey || !(event.buttons & 1)) {
        clearGuides();
        return;
      }
      const canvas = app.canvas;
      const dragged = getDraggedNodes(canvas);
      if (!dragged.length || !canvas?.graph) {
        clearGuides();
        return;
      }
      const primary = dragged.includes(canvas.node_over) ? canvas.node_over : dragged[0];
      const reach = SNAP_PX / (canvas.ds?.scale || 1);
      const targets = collectTargetRects(canvas.graph, new Set(dragged));
      const { dx, dy, guides } = computeSnapGuides(nodeRect(primary), targets, reach);
      if (dx || dy) {
        for (const node of dragged) {
          node.pos[0] += dx;
          node.pos[1] += dy;
        }
      }
      snapState.guides = guides;
      if (guides.length) canvas.setDirty?.(true, false);
    });

    api.addEventListener("status", (e) => {
      const n = Number(e?.detail?.exec_info?.queue_remaining || 0);
      const base = document.title.replace(/^\[\d+\]\s*/, "");
      const next = n > 0 ? `[${n}] ${base}` : base;
      if (document.title !== next) document.title = next;
    });
  },
});
