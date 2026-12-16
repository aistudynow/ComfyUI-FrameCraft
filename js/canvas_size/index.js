// Visual Canvas Size ◈ panel — AusBoss-inspired SHAPE × BUDGET studio picker
// rendered natively in FrameCraft Indigo & Warm Amber with zero extra dependencies.

import { app } from "../../../scripts/app.js";
import { chainCallback, keepDomWidgetWidthAuto, notifyChange } from "../shared/index.mjs";
import { commitWidgetValue, liftSlot } from "../shared/card_math.mjs";
import { ensureNodeMinHeight, fillNodeHeight, holdVueNodeMinWidth, scheduleVueSlotSync } from "../shared/panel_layout.mjs";
import { makeScrubInput } from "../shared/scrub_input.mjs";
import { FONT_MONO, FONT_UI, RADIUS_CARD, RADIUS_CONTROL, RADIUS_XS, THEME as T } from "../shared/theme.mjs";
import { hideWidget } from "../shared/widget_visibility.mjs";
import {
  ASPECT_RATIOS,
  DIM_MAX,
  DIM_MIN,
  MP_PRESETS,
  PIXEL_PER_MP,
  RESOLUTION_PRESET_GROUPS,
  SNAP_STEPS,
  applyRatioAtBudget,
  chipMatch,
  clampDim,
  cleanSnapStep,
  dragResize,
  fitRectInBox,
  fitStage,
  megapixels,
  offGrid,
  orientRatio,
  ratioLabel,
  ratioPresetSizes,
  reduceRatio,
  resolveActiveRatio,
  ringLevelsForStage,
  sizeForMegapixels,
  sizeFromRatioAndMp,
} from "../shared/canvas_size_math.mjs";

const CSS_ID = "fc-canvas-size-css";
const DEFAULT_WIDTH = 358;
const MIN_WIDTH = 336;
const REFIT_MS = 160;
const PANEL_MIN_H = 442;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
.fc-cs,.fc-cs *{box-sizing:border-box}
.fc-cs{display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:6px;overflow:hidden;border:1px solid transparent;border-radius:${RADIUS_CARD}px;background:transparent;font:500 11px ${FONT_UI};color:${T.inkSoft}}
.fc-cs-sec{flex:none;background:${T.surface};border:1px solid transparent;border-radius:8px;padding:6px 8px 7px}
.fc-cs-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px}
.fc-cs-lbl{font:700 9.5px ${FONT_UI};letter-spacing:.08em;text-transform:uppercase;color:${T.brandInk};white-space:nowrap;flex:none}
.fc-cs-hint{font:500 10px ${FONT_MONO};color:${T.faint};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fc-cs-hint.click{cursor:pointer}
.fc-cs-hint.click:hover{color:${T.brandInk}}
.fc-cs-shaperow{display:flex;gap:6px;align-items:stretch}
.fc-cs-sub{background:${T.well};border:1px solid transparent;border-radius:6px;padding:4px}
.fc-cs-flipbox{flex:none;display:grid;place-items:center}
.fc-cs-flip{width:34px;height:100%;min-height:53px;display:grid;place-items:center;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.inkSoft};cursor:pointer;padding:0;transition:border-color .12s,color .12s,background .12s}
.fc-cs-flip:hover{color:${T.brandInk};background:${T.fillHover}}
.fc-cs-flip.on{border-color:${T.brand};background:${T.brandSoft};color:${T.brandInk}}
.fc-cs-flip .glyph{display:block;border:1.5px solid currentColor;border-radius:2px}
.fc-cs-chipbox{flex:1 1 auto;min-width:0}
.fc-cs-chipgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
.fc-cs-chip{display:flex;align-items:center;justify-content:center;gap:5px;height:24px;padding:0 4px;border-radius:${RADIUS_XS}px;border:1px solid transparent;background:${T.fill};color:${T.label};font:600 10.5px ${FONT_MONO};cursor:pointer;white-space:nowrap;overflow:hidden;transition:border-color .12s,color .12s,background .12s}
.fc-cs-chip:hover{color:${T.inkHover};background:${T.fillHover}}
.fc-cs-chip.near{border:1px dashed ${T.brandInk};color:${T.brandInk}}
.fc-cs-chip.exact{background:${T.brand};color:${T.onBrand}}
.fc-cs-chip .glyph{display:inline-block;border:1.4px solid currentColor;border-radius:1.5px;opacity:.82;flex:none}
.fc-cs-stage{position:relative;flex:1 1 auto;min-height:118px;background:${T.well};border:1px solid ${T.rule};border-radius:8px;overflow:hidden;outline:none;user-select:none}
.fc-cs-stage:focus-visible{border-color:${T.brand}}
.fc-cs-dots{position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(${T.rule} 1px,transparent 1px);background-size:20px 20px;background-position:center;opacity:.65}
.fc-cs-rings{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.fc-cs-ringlabel{font:500 8.5px ${FONT_MONO};fill:${T.faint};opacity:.8}
.fc-cs-readout{position:absolute;top:6px;left:9px;right:9px;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;pointer-events:none;white-space:nowrap;text-shadow:0 1px 2px rgba(0,0,0,.75)}
.fc-cs-dims{font:700 13px ${FONT_MONO};color:${T.ink};letter-spacing:-.01em}
.fc-cs-meta{display:flex;align-items:center;gap:5px;font:500 10.5px ${FONT_MONO};color:${T.faint}}
.fc-cs-meta b{font-weight:700;color:${T.inkSoft}}
.fc-cs-offgrid{width:6px;height:6px;border-radius:50%;background:${T.warm};box-shadow:0 0 6px ${T.warm}}
.fc-cs-rect{position:absolute;inset:var(--fc-cs-inset,0) 0 0;margin:auto;border:1.5px solid ${T.brand};background:linear-gradient(155deg,rgba(108,123,255,.22),rgba(108,123,255,.07));border-radius:3px;box-shadow:0 4px 16px rgba(0,0,0,.35)}
.fc-cs-rect.easing{transition:width ${REFIT_MS}ms ease,height ${REFIT_MS}ms ease}
.fc-cs-ghost{position:absolute;inset:var(--fc-cs-inset,0) 0 0;margin:auto;border:1px dashed ${T.brandInk};background:rgba(108,123,255,.05);border-radius:3px;pointer-events:none;display:none}
.fc-cs-handle{position:absolute;width:18px;height:18px;display:grid;place-items:center;border:none;background:transparent;padding:0;touch-action:none}
.fc-cs-handle::after{content:"";width:8px;height:8px;border-radius:2px;background:${T.brandGlow};box-shadow:0 0 4px rgba(0,0,0,.5)}
.fc-cs-handle.e{right:-9px;top:50%;margin-top:-9px;cursor:ew-resize}
.fc-cs-handle.s{bottom:-9px;left:50%;margin-left:-9px;cursor:ns-resize}
.fc-cs-handle.se{right:-9px;bottom:-9px;cursor:nwse-resize}
.fc-cs-handle.se::after{width:10px;height:10px;background:${T.warm}}
.fc-cs-handle.linked{opacity:.28;pointer-events:none}
.fc-cs-controls{display:flex;align-items:center;gap:5px;flex-wrap:nowrap}
.fc-cs-field{display:flex;align-items:center;gap:3px;flex:1 1 70px;min-width:0}
.fc-cs-field .fc-scrub{width:auto;flex:1 1 auto;min-width:0;height:27px;background:${T.fill}}
.fc-cs-field.linked{opacity:.48;pointer-events:none}
.fc-cs-axis{flex:none;font:600 9.5px ${FONT_MONO};color:${T.faint}}
.fc-cs-btn{width:27px;height:27px;flex:none;display:grid;place-items:center;background:${T.fill};border:1px solid transparent;border-radius:${RADIUS_CONTROL}px;color:${T.label};cursor:pointer;font-size:12px;padding:0}
.fc-cs-btn:hover{color:${T.brandInk};background:${T.fillHover}}
.fc-cs-btn.on{background:${T.brand};color:${T.onBrand}}
.fc-cs-mprow{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:3px;margin-top:5px}
.fc-cs-mpbtn{height:21px;padding:0 2px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 9.5px ${FONT_MONO};cursor:pointer;white-space:nowrap;overflow:hidden;transition:border-color .12s,color .12s,background .12s}
.fc-cs-mpbtn:hover{color:${T.inkHover};background:${T.fillHover}}
.fc-cs-mpbtn.on{background:${T.brand};color:${T.onBrand}}
.fc-cs-drawer{display:none;flex-direction:column;gap:5px;margin-top:6px;padding-top:6px;border-top:1px solid ${T.rule}}
.fc-cs-drawer.open{display:flex}
.fc-cs-drow{display:flex;align-items:center;gap:5px}
.fc-cs-dlbl{flex:none;width:44px;color:${T.label};font:600 10px ${FONT_UI}}
.fc-cs-pills{flex:1 1 auto;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px}
.fc-cs-pills button{height:22px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 10px ${FONT_UI};cursor:pointer;padding:0 4px}
.fc-cs-pills button.on{background:${T.brand};color:${T.onBrand}}
.fc-cs-drow .fc-scrub{width:68px;height:22px}
.fc-cs-tabs{display:flex;align-items:center;gap:3px;min-width:0}
.fc-cs-tab,.fc-cs-mselect{height:20px;padding:0 6px;border:1px solid transparent;border-radius:${RADIUS_XS}px;background:${T.fill};color:${T.label};font:600 9.5px ${FONT_UI};cursor:pointer;white-space:nowrap}
.fc-cs-tab:hover,.fc-cs-mselect:hover{color:${T.inkHover};background:${T.fillHover}}
.fc-cs-tab.on,.fc-cs-mselect.on{background:${T.brand};color:${T.onBrand}}
.fc-cs-mselect{max-width:86px;min-width:0;outline:none}
.fc-cs-mselect option{background:${T.surface};color:${T.ink}}
.fc-cs-quick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;height:76px;overflow-y:auto;align-content:start;scrollbar-width:thin;scrollbar-color:${T.borderSoft} transparent}
.fc-cs-quick.model{grid-template-columns:repeat(2,minmax(0,1fr))}
.fc-cs-quick .fc-cs-chip{height:22px;font-size:9.5px;padding:0 4px}
.fc-cs-quick.model .fc-cs-chip{justify-content:space-between;gap:4px;padding:0 6px}
.fc-cs-pratio{font:600 9px ${FONT_MONO};color:${T.faint};flex:none}
.fc-cs-pdim{font:700 10px ${FONT_MONO};color:inherit;flex:1 1 auto;text-align:center;min-width:0;overflow:hidden;text-overflow:ellipsis}
.fc-cs-ptag{font:600 8.5px ${FONT_UI};padding:1px 4px;border-radius:3px;background:rgba(255,255,255,.07);color:${T.brandInk};flex:none}
.fc-cs-quick .fc-cs-chip.exact .fc-cs-pratio{color:rgba(255,255,255,.82)}
.fc-cs-quick .fc-cs-chip.exact .fc-cs-ptag{background:rgba(0,0,0,.22);color:${T.onBrand}}
.fc-cs-noquick{grid-column:1/-1;color:${T.faint};font:500 10px ${FONT_MONO};padding:4px 0}
.fc-cs button:disabled{opacity:.42;cursor:default}
`;
  document.head.append(s);
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const svgEl = (tag) => document.createElementNS("http://www.w3.org/2000/svg", tag);

app.registerExtension({
  name: "FrameCraft.CanvasSize",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== "FRAMECRAFT_CanvasSize") return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      ensureCss();
      const getW = (name) => this.widgets?.find((w) => w.name === name) ?? null;
      const wW = getW("width");
      const hW = getW("height");
      const latW = getW("latent_family");
      const batchW = getW("batch_size");
      const snapW = getW("snap_step");
      if (!wW || !hW) return;

      for (const w of [wW, hW, latW, batchW, snapW]) {
        if (w) hideWidget(w);
      }

      const liftAll = () => {
        for (const inp of this.inputs ?? []) {
          if (["width", "height", "latent_family", "batch_size", "snap_step"].includes(inp?.widget?.name)) {
            liftSlot(inp);
          }
        }
      };
      liftAll();

      const axisLinked = (name) => {
        const slot = this.inputs?.find((i) => i?.name === name || i?.widget?.name === name);
        return Boolean(slot && slot.link !== null && slot.link !== undefined);
      };

      const curSnap = () => cleanSnapStep(snapW?.value);
      const getSize = () => ({ width: clampDim(wW.value), height: clampDim(hW.value) });

      this.properties ??= {};
      const isPortrait = () => {
        if (typeof this.properties.fcPortrait !== "boolean") {
          const { width, height } = getSize();
          this.properties.fcPortrait = height > width;
        }
        return this.properties.fcPortrait;
      };
      const getPresetGroup = () => {
        const g = this.properties.fcPresetGroup;
        if (g === "ratio" || Boolean(RESOLUTION_PRESET_GROUPS[g])) return g;
        return "h3_video";
      };

      let disposed = false;
      let dragging = false;
      let frozenFrame = null;
      let activeFrame = { scale: 0.1, shift: 0 };
      let quickKey = null;
      let quickBtns = [];
      let easeTimer = null;
      let drawerOpen = false;
      let dragAbort = null;
      let preferredRatio = null;
      let activeMpTarget = null;

      const root = el("div", "fc-cs");
      root.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button,input,select,.fc-scrub,.fc-cs-handle")) e.stopPropagation();
      });

      // (1) SHAPE: Orientation glyph flip + 3-column ratio chip grid
      const shapeSec = el("div", "fc-cs-sec");
      const shapeHead = el("div", "fc-cs-head");
      const orientHint = el("span", "fc-cs-hint", "");
      shapeHead.append(el("span", "fc-cs-lbl", "Shape"), orientHint);

      const shapeRow = el("div", "fc-cs-shaperow");
      const flipBox = el("div", "fc-cs-sub fc-cs-flipbox");
      const flipBtn = el("button", "fc-cs-flip");
      flipBtn.type = "button";
      const flipGlyph = el("span", "glyph");
      flipBtn.append(flipGlyph);
      flipBox.append(flipBtn);

      const chipBox = el("div", "fc-cs-sub fc-cs-chipbox");
      const chipGrid = el("div", "fc-cs-chipgrid");
      const chipButtons = [];
      for (const ratio of ASPECT_RATIOS) {
        const btn = el("button", "fc-cs-chip");
        btn.type = "button";
        const glyph = el("span", "glyph");
        const lbl = el("span");
        btn.append(glyph, lbl);
        chipGrid.append(btn);
        chipButtons.push({ button: btn, ratio, glyph, lbl });
      }
      chipBox.append(chipGrid);
      shapeRow.append(flipBox, chipBox);
      shapeSec.append(shapeHead, shapeRow);

      // (2) STAGE: Dot grid + adaptive MP iso curves + ghost + resizable centered rect + handles
      const stage = el("div", "fc-cs-stage");
      stage.tabIndex = 0;
      const dots = el("div", "fc-cs-dots");
      const rings = svgEl("svg");
      rings.classList.add("fc-cs-rings");
      const ghost = el("div", "fc-cs-ghost");
      const rect = el("div", "fc-cs-rect");

      const readout = el("div", "fc-cs-readout");
      const dimLabel = el("span", "fc-cs-dims", "1024 × 1024");
      const meta = el("span", "fc-cs-meta");
      const subMp = el("b", "", "1.00 MP");
      const subRatio = el("span", "", "1:1");
      const offGridDot = el("span", "fc-cs-offgrid");
      offGridDot.title = "Off snap grid — drags snap cleanly; typed values stay exact.";
      meta.append(subMp, el("span", "", "·"), subRatio, offGridDot);
      readout.append(dimLabel, meta);

      const handles = {};
      for (const hName of ["e", "s", "se"]) {
        const h = el("button", `fc-cs-handle ${hName}`);
        h.type = "button";
        h.title =
          hName === "se"
            ? "Drag corner (locked ratio · Shift frees ratio · Alt = 1 px · Esc cancels)"
            : hName === "e"
              ? "Drag width (Alt = 1 px · Esc cancels)"
              : "Drag height (Alt = 1 px · Esc cancels)";
        rect.append(h);
        handles[hName] = h;
      }
      stage.append(dots, rings, ghost, rect, readout);
      const showGhost = (w, h) => {
        ghost.style.width = `${Math.max(4, w * activeFrame.scale)}px`;
        ghost.style.height = `${Math.max(4, h * activeFrame.scale)}px`;
        ghost.style.display = "block";
      };
      const hideGhost = () => { ghost.style.display = "none"; };

      // (3) SIZE & MEGAPIXELS: W/H/MP scrubbers + quick MP presets + collapsible gear drawer
      const sizeSec = el("div", "fc-cs-sec");
      const sizeHead = el("div", "fc-cs-head");
      const sizeHint = el("span", "fc-cs-hint click", "");
      sizeHint.title = "Click to toggle Latent, Grid step (/8, /16, /32, /64), and Batch settings";
      sizeHead.append(el("span", "fc-cs-lbl", "Size & MP"), sizeHint);

      const controls = el("div", "fc-cs-controls");
      const commitSize = (w, h, { gesture = false } = {}) => {
        if (!axisLinked("width")) commitWidgetValue(this, wW, clampDim(w), app.canvas);
        if (!axisLinked("height")) commitWidgetValue(this, hW, clampDim(h), app.canvas);
        repaint();
        this.graph?.setDirtyCanvas?.(true, true);
        if (!gesture) notifyChange();
      };
      const easeRefit = () => {
        frozenFrame = null;
        rect.classList.add("easing");
        repaint();
        clearTimeout(easeTimer);
        easeTimer = setTimeout(() => rect.classList.remove("easing"), REFIT_MS + 30);
      };
      const activeRatioNow = () => {
        const { width, height } = getSize();
        return resolveActiveRatio(width, height, preferredRatio, isPortrait());
      };

      const wField = el("div", "fc-cs-field");
      const wControl = makeScrubInput({
        value: getSize().width,
        min: DIM_MIN,
        max: DIM_MAX,
        step: curSnap(),
        fineStep: 8,
        decimals: 0,
        snap: true,
        title: "Width in pixels (drag to scrub, click to type)",
        onChange: (val) => {
          dragging = true;
          preferredRatio = null;
          activeMpTarget = null;
          commitSize(val, getSize().height, { gesture: true });
        },
        onSettle: () => { dragging = false; easeRefit(); notifyChange(); },
      });
      wField.append(wControl.root, el("span", "fc-cs-axis", "W"));

      const swapBtn = el("button", "fc-cs-btn", "⇄");
      swapBtn.type = "button";
      swapBtn.title = "Swap width and height";

      const hField = el("div", "fc-cs-field");
      const hControl = makeScrubInput({
        value: getSize().height,
        min: DIM_MIN,
        max: DIM_MAX,
        step: curSnap(),
        fineStep: 8,
        decimals: 0,
        snap: true,
        title: "Height in pixels (drag to scrub, click to type)",
        onChange: (val) => {
          dragging = true;
          preferredRatio = null;
          activeMpTarget = null;
          commitSize(getSize().width, val, { gesture: true });
        },
        onSettle: () => { dragging = false; easeRefit(); notifyChange(); },
      });
      hField.append(hControl.root, el("span", "fc-cs-axis", "H"));

      const mpField = el("div", "fc-cs-field");
      const mpControl = makeScrubInput({
        value: megapixels(getSize().width, getSize().height),
        min: 0.05,
        max: 64,
        step: 0.1,
        fineStep: 0.01,
        decimals: 2,
        title: "Megapixel budget (1.00 MP = 1024×1024) — scales active ratio to grid",
        onChange: (mp) => {
          dragging = true;
          activeMpTarget = mp;
          const next = sizeFromRatioAndMp(activeRatioNow(), mp, curSnap());
          commitSize(next.width, next.height, { gesture: true });
        },
        onSettle: () => { dragging = false; easeRefit(); notifyChange(); },
      });
      mpField.append(mpControl.root, el("span", "fc-cs-axis", "MP"));

      const gearBtn = el("button", "fc-cs-btn", "⚙");
      gearBtn.type = "button";
      gearBtn.title = "Latent family, batch size, and snap grid step";

      controls.append(wField, swapBtn, hField, mpField, gearBtn);

      const mpRow = el("div", "fc-cs-mprow");
      const mpBtns = [];
      for (const mp of MP_PRESETS) {
        const b = el("button", "fc-cs-mpbtn", `${mp}M`);
        b.type = "button";
        b.addEventListener("click", () => {
          if (axisLinked("width") || axisLinked("height")) return;
          activeMpTarget = mp;
          const next = sizeFromRatioAndMp(activeRatioNow(), mp, curSnap());
          commitSize(next.width, next.height);
          easeRefit();
        });
        b.addEventListener("pointerenter", () => {
          const next = sizeFromRatioAndMp(activeRatioNow(), mp, curSnap());
          showGhost(next.width, next.height);
        });
        b.addEventListener("pointerleave", hideGhost);
        mpRow.append(b);
        mpBtns.push({ mp, button: b });
      }

      // Settings drawer inside Size & MP section
      const drawer = el("div", "fc-cs-drawer");
      const latRow = el("div", "fc-cs-drow");
      const latPills = el("div", "fc-cs-pills");
      const latBtns = new Map();
      const latOpts = Array.isArray(latW?.options?.values) ? latW.options.values : ["16ch", "4ch", "128ch"];
      for (const fam of latOpts) {
        const b = el("button", "", fam);
        b.type = "button";
        b.onclick = () => {
          if (latW) commitWidgetValue(this, latW, fam, app.canvas);
          notifyChange();
          repaint();
        };
        latPills.append(b);
        latBtns.set(fam, b);
      }
      latRow.append(el("span", "fc-cs-dlbl", "Latent"), latPills);

      const gridRow = el("div", "fc-cs-drow");
      const gridPills = el("div", "fc-cs-pills");
      const gridBtns = new Map();
      for (const sv of SNAP_STEPS) {
        const b = el("button", "", `${sv}px`);
        b.type = "button";
        b.onclick = () => {
          if (snapW) commitWidgetValue(this, snapW, sv, app.canvas);
          if (activeMpTarget) {
            const next = sizeFromRatioAndMp(activeRatioNow(), activeMpTarget, sv);
            commitSize(next.width, next.height);
          } else {
            notifyChange();
            quickKey = null;
            repaint();
          }
        };
        gridPills.append(b);
        gridBtns.set(sv, b);
      }
      gridRow.append(el("span", "fc-cs-dlbl", "Grid"), gridPills);

      const batchRow = el("div", "fc-cs-drow");
      const batchControl = makeScrubInput({
        value: Number(batchW?.value ?? 1) || 1,
        min: 1,
        max: 64,
        step: 1,
        fineStep: 1,
        decimals: 0,
        title: "Empty latent batch size",
        onChange: (v) => {
          if (batchW) commitWidgetValue(this, batchW, Math.max(1, Math.min(64, Math.round(v))), app.canvas);
        },
        onSettle: () => { notifyChange(); repaint(); },
      });
      batchRow.append(el("span", "fc-cs-dlbl", "Batch"), batchControl.root);
      drawer.append(latRow, gridRow, batchRow);
      sizeSec.append(sizeHead, controls, mpRow, drawer);

      // (4) PRESETS: Ratio ladder + MiniMax H3 Video/Image & Model supported resolution lists
      const quickSec = el("div", "fc-cs-sec");
      const quickHead = el("div", "fc-cs-head");
      const quickTabs = el("div", "fc-cs-tabs");
      const presetTabBtns = new Map();
      for (const [id, lbl, title] of [
        ["ratio", "Ratio", "Auto grid sizes for current aspect ratio (0.5M – 16M)"],
        ["h3_video", "H3 Video", RESOLUTION_PRESET_GROUPS.h3_video.title],
        ["h3_image", "H3 Image", RESOLUTION_PRESET_GROUPS.h3_image.title],
      ]) {
        const b = el("button", "fc-cs-tab", lbl);
        b.type = "button";
        b.title = title;
        b.addEventListener("click", () => {
          this.properties.fcPresetGroup = id;
          quickKey = null;
          repaint();
        });
        quickTabs.append(b);
        presetTabBtns.set(id, b);
      }
      const moreSelect = el("select", "fc-cs-mselect");
      moreSelect.title = "More model resolution preset lists";
      const placeholderOpt = el("option", "", "Models ▾");
      placeholderOpt.value = "";
      moreSelect.append(placeholderOpt);
      for (const gid of ["flux_qwen", "sdxl", "wan_video"]) {
        const grp = RESOLUTION_PRESET_GROUPS[gid];
        const opt = el("option", "", grp.label);
        opt.value = gid;
        moreSelect.append(opt);
      }
      moreSelect.addEventListener("change", () => {
        const val = moreSelect.value;
        if (!val) return;
        this.properties.fcPresetGroup = val;
        quickKey = null;
        repaint();
      });
      quickTabs.append(moreSelect);
      quickHead.append(el("span", "fc-cs-lbl", "Presets"), quickTabs);
      const quickWrap = el("div", "fc-cs-quick");
      quickSec.append(quickHead, quickWrap);

      root.append(shapeSec, stage, sizeSec, quickSec);

      function paintRings(boxW, boxH, scale, shift) {
        rings.replaceChildren();
        rings.setAttribute("viewBox", `0 0 ${boxW} ${boxH}`);
        const cx = boxW / 2;
        const cy = boxH / 2 + shift;
        for (const mp of ringLevelsForStage(boxW, boxH, scale)) {
          const pts = [];
          for (let i = 0; i <= 48; i += 1) {
            const cw = 128 * Math.pow(16384 / 128, i / 48);
            const x = (cw * scale) / 2;
            const y = ((mp * PIXEL_PER_MP) / cw) * (scale / 2);
            if (x < cx * 1.35 && y < cy * 1.55) pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
          }
          if (pts.length < 2) continue;
          const labelX = boxW - 8;
          const labelW = ((labelX - cx) * 2) / scale;
          const labelY = cy - ((mp * PIXEL_PER_MP) / labelW) * (scale / 2);
          if (labelW > 0 && labelY > 24 && labelY < boxH - 6) {
            const lbl = svgEl("text");
            lbl.setAttribute("x", String(labelX));
            lbl.setAttribute("y", String(labelY - 3));
            lbl.setAttribute("text-anchor", "end");
            lbl.setAttribute("class", "fc-cs-ringlabel");
            lbl.textContent = `${mp} MP`;
            rings.append(lbl);
          }
          for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            const poly = svgEl("polyline");
            poly.setAttribute("points", pts.join(" "));
            poly.setAttribute("fill", "none");
            poly.setAttribute("stroke", T.rule);
            poly.setAttribute("stroke-width", "1");
            poly.setAttribute("transform", `translate(${cx} ${cy}) scale(${sx} ${sy})`);
            rings.append(poly);
          }
        }
      }

      const applyPresetItem = (sz, strictMultiple = null) => {
        if (axisLinked("width") || axisLinked("height")) return;
        preferredRatio = null;
        activeMpTarget = null;
        if (sz.height !== sz.width) {
          this.properties.fcPortrait = sz.height > sz.width;
        }
        const curS = curSnap();
        if (snapW && strictMultiple && (sz.width % curS !== 0 || sz.height % curS !== 0 || (strictMultiple === 32 && curS !== 32))) {
          commitWidgetValue(this, snapW, strictMultiple, app.canvas);
          quickKey = null;
        }
        commitSize(sz.width, sz.height);
        easeRefit();
      };

      function rebuildQuick(groupKey, activeR, step) {
        quickWrap.replaceChildren();
        quickBtns = [];
        const modelGroup = RESOLUTION_PRESET_GROUPS[groupKey];
        quickWrap.classList.toggle("model", Boolean(modelGroup));

        if (!modelGroup) {
          const list = ratioPresetSizes(activeR, step);
          if (!list.length) {
            quickWrap.append(el("span", "fc-cs-noquick", "No grid sizes available at this step."));
            return;
          }
          for (const sz of list) {
            const chip = el("button", "fc-cs-chip", `${sz.width}×${sz.height}`);
            chip.type = "button";
            chip.title = `${sz.tag} · ${sz.width} × ${sz.height} (${megapixels(sz.width, sz.height).toFixed(2)} MP)`;
            chip.addEventListener("click", () => applyPresetItem(sz, null));
            chip.addEventListener("pointerenter", () => showGhost(sz.width, sz.height));
            chip.addEventListener("pointerleave", hideGhost);
            quickWrap.append(chip);
            quickBtns.push({ button: chip, size: sz });
          }
          return;
        }

        for (const item of modelGroup.items) {
          const chip = el("button", "fc-cs-chip");
          chip.type = "button";
          const mp = megapixels(item.width, item.height).toFixed(2);
          chip.title = `${modelGroup.label} · ${item.ratio} · ${item.width} × ${item.height} (${mp} MP · ${item.tag})`;
          chip.append(
            el("span", "fc-cs-pratio", item.ratio),
            el("span", "fc-cs-pdim", `${item.width}×${item.height}`),
            el("span", "fc-cs-ptag", item.tag),
          );
          chip.addEventListener("click", () => applyPresetItem(item, modelGroup.strictMultiple));
          chip.addEventListener("pointerenter", () => showGhost(item.width, item.height));
          chip.addEventListener("pointerleave", hideGhost);
          quickWrap.append(chip);
          quickBtns.push({ button: chip, size: item });
        }
      }

      function repaint() {
        if (disposed) return;
        const { width, height } = getSize();
        const step = curSnap();
        const portrait = isPortrait();
        const activeR = resolveActiveRatio(width, height, preferredRatio, portrait);

        dimLabel.textContent = `${width} × ${height}`;
        subMp.textContent = `${megapixels(width, height).toFixed(2)} MP`;
        subRatio.textContent = ratioLabel(width, height);
        offGridDot.style.display = offGrid(width, height, step) ? "" : "none";

        const boxW = Math.max(60, stage.clientWidth || 300);
        const boxH = Math.max(60, stage.clientHeight || 140);
        const sideRoom = 14 + Math.max(dimLabel.offsetWidth || 84, subMp.parentElement?.offsetWidth || 96);
        activeFrame = frozenFrame ?? fitStage(width, height, boxW, boxH, sideRoom);
        stage.style.setProperty("--fc-cs-inset", `${2 * activeFrame.shift}px`);
        rect.style.width = `${Math.max(8, width * activeFrame.scale)}px`;
        rect.style.height = `${Math.max(8, height * activeFrame.scale)}px`;
        paintRings(boxW, boxH, activeFrame.scale, activeFrame.shift);

        orientHint.textContent = width === height
          ? `square · chips ${portrait ? "portrait" : "landscape"}`
          : portrait ? "portrait" : "landscape";
        const flipFit = portrait ? { w: 11, h: 15 } : { w: 15, h: 11 };
        flipGlyph.style.width = `${flipFit.w}px`;
        flipGlyph.style.height = `${flipFit.h}px`;
        flipBtn.classList.toggle("on", portrait);
        flipBtn.title = width === height
          ? `Square canvas — flip ratio chips to ${portrait ? "landscape" : "portrait"}`
          : `Flip canvas to ${portrait ? "landscape" : "portrait"}`;

        const wLinked = axisLinked("width");
        const hLinked = axisLinked("height");
        const anyLinked = wLinked || hLinked;

        for (const item of chipButtons) {
          const oriented = orientRatio(item.ratio, portrait);
          const fit = fitRectInBox(oriented.x, oriented.y, 13, 13);
          item.glyph.style.width = `${fit.w.toFixed(1)}px`;
          item.glyph.style.height = `${fit.h.toFixed(1)}px`;
          item.lbl.textContent = oriented.label;
          item.button.disabled = anyLinked;
          const m = chipMatch(width, height, oriented);
          const exact = m && !m.flipped && m.state === "exact";
          const near = m && !m.flipped && m.state === "near";
          item.button.classList.toggle("exact", Boolean(exact));
          item.button.classList.toggle("near", Boolean(near));
        }

        flipBtn.disabled = anyLinked;
        swapBtn.disabled = anyLinked;
        wField.classList.toggle("linked", wLinked);
        hField.classList.toggle("linked", hLinked);
        mpField.classList.toggle("linked", anyLinked);
        handles.e.classList.toggle("linked", wLinked);
        handles.s.classList.toggle("linked", hLinked);
        handles.se.classList.toggle("linked", anyLinked);

        wControl.setRange({ step, fineStep: 8 });
        hControl.setRange({ step, fineStep: 8 });
        wControl.set(width);
        hControl.set(height);
        mpControl.set(megapixels(width, height));

        for (const item of mpBtns) {
          item.button.disabled = anyLinked;
          const targetSz = sizeFromRatioAndMp(activeR, item.mp, step);
          item.button.title = `${item.mp} MP at ${activeR.label || `${activeR.x}:${activeR.y}`} (/${step}) → ${targetSz.width} × ${targetSz.height}`;
          const matched = activeMpTarget === item.mp || (targetSz.width === width && targetSz.height === height);
          item.button.classList.toggle("on", Boolean(matched));
        }

        const fam = String(latW?.value ?? "16ch");
        const batch = Number(batchW?.value ?? 1) || 1;
        sizeHint.textContent = `${fam} · ×${batch} · /${step}`;
        gearBtn.classList.toggle("on", drawerOpen);
        drawer.classList.toggle("open", drawerOpen);
        for (const [f, b] of latBtns) b.classList.toggle("on", fam === f);
        for (const [sv, b] of gridBtns) b.classList.toggle("on", step === sv);
        batchControl.set(batch);

        const groupKey = getPresetGroup();
        for (const [id, b] of presetTabBtns) b.classList.toggle("on", groupKey === id);
        const isDropdown = Boolean(RESOLUTION_PRESET_GROUPS[groupKey] && !presetTabBtns.has(groupKey));
        moreSelect.classList.toggle("on", isDropdown);
        moreSelect.value = isDropdown ? groupKey : "";

        if (!dragging) {
          const key = groupKey === "ratio" ? `ratio/${activeR.x}:${activeR.y}/${step}` : `model/${groupKey}`;
          if (quickKey !== key) {
            quickKey = key;
            rebuildQuick(groupKey, activeR, step);
          }
        }
        for (const qb of quickBtns) {
          qb.button.disabled = anyLinked;
          qb.button.classList.toggle("exact", qb.size.width === width && qb.size.height === height);
        }
      }

      // Button interactions
      flipBtn.addEventListener("click", () => {
        if (axisLinked("width") || axisLinked("height")) return;
        const nextPortrait = !isPortrait();
        this.properties.fcPortrait = nextPortrait;
        const { width, height } = getSize();
        commitSize(
          nextPortrait ? Math.min(width, height) : Math.max(width, height),
          nextPortrait ? Math.max(width, height) : Math.min(width, height),
        );
        easeRefit();
      });

      swapBtn.addEventListener("click", () => {
        const { width, height } = getSize();
        this.properties.fcPortrait = width > height;
        preferredRatio = null;
        commitSize(height, width);
        easeRefit();
      });

      const toggleDrawer = () => {
        drawerOpen = !drawerOpen;
        ensureNodeMinHeight(this);
        repaint();
        scheduleVueSlotSync(this, root, { reset: true });
      };
      sizeHint.addEventListener("click", toggleDrawer);
      gearBtn.addEventListener("click", toggleDrawer);

      for (const item of chipButtons) {
        const targetFor = () => {
          const { width, height } = getSize();
          return applyRatioAtBudget(width, height, item.ratio, curSnap(), isPortrait(), activeMpTarget);
        };
        item.button.addEventListener("click", () => {
          preferredRatio = orientRatio(item.ratio, isPortrait());
          const next = targetFor();
          commitSize(next.width, next.height);
          easeRefit();
        });
        item.button.addEventListener("pointerenter", () => {
          const next = targetFor();
          showGhost(next.width, next.height);
        });
        item.button.addEventListener("pointerleave", hideGhost);
      }

      // Stage handle drag & keyboard nudging
      for (const [hName, grip] of Object.entries(handles)) {
        grip.addEventListener("pointerdown", (downEvt) => {
          if (downEvt.button !== 0 || disposed) return;
          if ((hName !== "s" && axisLinked("width")) || (hName !== "e" && axisLinked("height"))) return;
          downEvt.preventDefault();
          downEvt.stopPropagation();
          const start = getSize();
          frozenFrame = activeFrame;
          dragging = true;
          preferredRatio = null;
          activeMpTarget = null;
          const origin = { x: downEvt.clientX, y: downEvt.clientY };
          dragAbort?.abort();
          const abort = (dragAbort = new AbortController());
          const zoom = (stage.getBoundingClientRect().width / (stage.offsetWidth || 1)) || 1;

          const move = (moveEvt) => {
            const next = dragResize({
              handle: hName,
              startWidth: start.width,
              startHeight: start.height,
              dx: (moveEvt.clientX - origin.x) / zoom,
              dy: (moveEvt.clientY - origin.y) / zoom,
              scale: frozenFrame.scale,
              snap: curSnap(),
              snapOn: !moveEvt.altKey,
              lockRatio: hName === "se" ? !moveEvt.shiftKey : false,
            });
            commitSize(next.width, next.height, { gesture: true });
          };

          const finish = (commit) => {
            abort.abort();
            dragging = false;
            if (!commit) commitSize(start.width, start.height, { gesture: true });
            easeRefit();
            if (commit) notifyChange();
          };

          window.addEventListener("pointermove", move, { capture: true, signal: abort.signal });
          window.addEventListener("pointerup", () => finish(true), { capture: true, signal: abort.signal });
          window.addEventListener("pointercancel", () => finish(false), { capture: true, signal: abort.signal });
          window.addEventListener(
            "keydown",
            (keyEvt) => {
              if (keyEvt.key === "Escape") {
                keyEvt.preventDefault();
                keyEvt.stopPropagation();
                finish(false);
              }
            },
            { capture: true, signal: abort.signal },
          );
        });
      }

      stage.addEventListener("keydown", (event) => {
        const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
        const dir = map[event.key];
        if (!dir) return;
        event.preventDefault();
        event.stopPropagation();
        preferredRatio = null;
        activeMpTarget = null;
        const step = event.shiftKey ? 8 : curSnap();
        const { width, height } = getSize();
        commitSize(clampDim(width + dir[0] * step), clampDim(height + dir[1] * step));
        easeRefit();
      });

      const dom = this.addDOMWidget("fc_canvas_size", "fc_canvas_size", root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => PANEL_MIN_H,
      });
      keepDomWidgetWidthAuto(dom);
      dom.serialize = false;
      fillNodeHeight(dom, {
        minWidth: MIN_WIDTH,
        minHeight: () => (drawerOpen ? PANEL_MIN_H + 84 : PANEL_MIN_H),
        minNodeSize: [MIN_WIDTH, 476],
        exactMinWidth: true,
      });

      const ro = typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            holdVueNodeMinWidth(root, MIN_WIDTH);
            if (!frozenFrame) repaint();
          })
        : null;
      ro?.observe(stage);

      for (const w of [wW, hW, latW, batchW, snapW]) {
        if (w) chainCallback(w, "callback", () => repaint());
      }

      const initW = Math.max(MIN_WIDTH, this.size?.[0] || DEFAULT_WIDTH);
      const initH = Math.max(504, this.size?.[1] || 504);
      this.setSize?.([initW, initH]);

      repaint();
      chainCallback(this, "onConfigure", () => {
        preferredRatio = null;
        activeMpTarget = null;
        quickKey = null;
        liftAll();
        repaint();
        scheduleVueSlotSync(this, root, { reset: true });
      });
      chainCallback(this, "onConnectionsChange", () => {
        repaint();
        scheduleVueSlotSync(this, root, { reset: true });
      });
      chainCallback(this, "onRemoved", () => {
        disposed = true;
        dragAbort?.abort();
        ro?.disconnect();
        clearTimeout(easeTimer);
      });
    });
  },
});
