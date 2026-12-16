// Friendly color themes, adaptive title ink, and help card trigger for FrameCraft nodes.

import { app } from "../../../scripts/app.js";
import {
  CUSTOM_SCHEME,
  DEFAULT_SCHEME,
  NODE_COLOR_SCHEMES,
  SCHEME_NAMES,
  collectGraphNodes,
  normalizeHexColor,
  schemeColors,
  shouldRecolor,
  titleInk,
} from "../shared/appearance.mjs";
import { chainCallback, chainHandler, isFrameCraftNode } from "../shared/index.mjs";
import { FONT_UI, RADIUS_CARD, THEME as T } from "../shared/theme.mjs";

const SETTING_ID = "FrameCraft.Appearance.NodeColor";
const CUSTOM_SETTING_ID = "FrameCraft.Appearance.CustomColor";
const COLOR_OVERRIDE = "fcColorOverride";
const DEFAULT_CUSTOM = "6c7bff";

const SCHEME_TITLES = new Set(NODE_COLOR_SCHEMES.flatMap((s) => (s.colors ? [s.colors.title.toLowerCase()] : [])));

let activeScheme = DEFAULT_SCHEME;
let activeCustom = DEFAULT_CUSTOM;
let activeCustomTitle = normalizeHexColor(DEFAULT_CUSTOM);

function applyScheme(node, colors) {
  node.color = colors ? colors.title : undefined;
  node.bgcolor = colors ? colors.body : undefined;
}

function isTitleless(node) {
  return (node?.title_mode ?? node?.constructor?.title_mode) === (globalThis.LiteGraph?.NO_TITLE ?? 1);
}

function repaintAll(next, previous) {
  for (const node of collectGraphNodes(app.graph)) {
    if (!isFrameCraftNode(node) || isTitleless(node)) continue;
    if (Object.hasOwn(node.properties ?? {}, COLOR_OVERRIDE)) continue;
    if (!shouldRecolor(node, previous)) continue;
    applyScheme(node, next);
  }
  app.graph?.setDirtyCanvas?.(true, true);
}

function installTitleInk() {
  const proto = globalThis.LiteGraph?.LGraphNode?.prototype;
  if (typeof proto?.drawTitleText !== "function" || proto.drawTitleText.__fcTitleInk) return;
  const original = proto.drawTitleText;
  function drawWithInk(ctx, options, ...rest) {
    const color = typeof this?.color === "string" ? this.color.trim().toLowerCase() : "";
    if (options && isFrameCraftNode(this) && (SCHEME_TITLES.has(color) || (activeCustomTitle && color === activeCustomTitle))) {
      options = { ...options, default_title_color: titleInk(color) };
    }
    return original.call(this, ctx, options, ...rest);
  }
  drawWithInk.__fcTitleInk = true;
  proto.drawTitleText = drawWithInk;
}

function openAboutCard(node) {
  document.getElementById("fc-about-modal")?.remove();
  const nodeData = node.constructor?.nodeData;
  const overlay = document.createElement("div");
  overlay.id = "fc-about-modal";
  overlay.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(10,12,20,0.6);display:flex;align-items:center;justify-content:center;";
  const card = document.createElement("div");
  card.style.cssText = `width:min(460px,90vw);max-height:75vh;overflow:auto;padding:16px 18px;border-radius:${RADIUS_CARD}px;background:${T.card};border:1px solid ${T.rule};border-top:3px solid ${T.brand};color:${T.inkSoft};font:13px/1.5 ${FONT_UI};box-shadow:0 16px 48px rgba(0,0,0,0.55);`;
  const h = document.createElement("h3");
  h.style.cssText = `margin:0 0 8px;color:${T.ink};font-size:15px;`;
  h.textContent = node.title || nodeData?.display_name || "About Node";
  const desc = document.createElement("p");
  desc.style.cssText = `margin:0 0 12px;color:${T.label};`;
  desc.textContent = nodeData?.description || "FrameCraft node.";
  const close = document.createElement("button");
  close.textContent = "Got it";
  close.style.cssText = `padding:6px 14px;border:none;border-radius:7px;background:${T.brand};color:${T.onBrand};font-weight:600;cursor:pointer;`;
  close.onclick = () => overlay.remove();
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  card.append(h, desc, close);
  overlay.append(card);
  document.body.append(overlay);
}

app.registerExtension({
  name: "FrameCraft.Appearance",
  settings: [
    {
      id: SETTING_ID,
      name: "FrameCraft node color theme",
      type: "combo",
      defaultValue: DEFAULT_SCHEME,
      options: SCHEME_NAMES,
      category: ["◈ FrameCraft", "Appearance", "Node theme"],
      tooltip: "Friendly color scheme applied across all FrameCraft nodes.",
      onChange(value) {
        const prev = activeScheme;
        activeScheme = value ?? DEFAULT_SCHEME;
        if (prev === activeScheme) return;
        const colors = schemeColors(activeScheme, activeCustom);
        if (activeScheme === CUSTOM_SCHEME && !colors) return;
        repaintAll(colors, schemeColors(prev, activeCustom));
      },
    },
    {
      id: CUSTOM_SETTING_ID,
      name: "FrameCraft custom title color",
      type: "color",
      defaultValue: DEFAULT_CUSTOM,
      category: ["◈ FrameCraft", "Appearance", "Custom color"],
      tooltip: "Title color when theme is set to Custom.",
      onChange(value) {
        const prev = activeCustom;
        if (normalizeHexColor(value)) {
          activeCustom = value;
          activeCustomTitle = normalizeHexColor(value);
        }
        if (activeScheme !== CUSTOM_SCHEME) return;
        const next = schemeColors(CUSTOM_SCHEME, activeCustom);
        const before = schemeColors(CUSTOM_SCHEME, prev);
        if (next && next.title !== before?.title) repaintAll(next, before);
      },
    },
  ],
  async setup() {
    const stored = app.ui?.settings?.getSettingValue?.(SETTING_ID);
    if (SCHEME_NAMES.includes(stored)) activeScheme = stored;
    const custom = app.ui?.settings?.getSettingValue?.(CUSTOM_SETTING_ID);
    if (normalizeHexColor(custom)) {
      activeCustom = custom;
      activeCustomTitle = normalizeHexColor(custom);
    }
    installTitleInk();
  },
  getNodeMenuItems(node) {
    if (!isFrameCraftNode(node)) return [];
    return [
      { content: "About this node ◈", callback: () => openAboutCard(node) },
      {
        content: "FrameCraft theme ◈",
        has_submenu: true,
        submenu: {
          options: SCHEME_NAMES.map((name) => ({
            content: name,
            callback: () => {
              const colors = schemeColors(name, activeCustom);
              if (name === CUSTOM_SCHEME && !colors) return;
              node.properties ??= {};
              node.properties[COLOR_OVERRIDE] = colors ? { ...colors } : null;
              applyScheme(node, colors);
              app.graph?.setDirtyCanvas?.(true, true);
            },
          })),
        },
      },
    ];
  },
  nodeCreated(node) {
    if (!isFrameCraftNode(node)) return;
    if (!isTitleless(node) && !Object.hasOwn(node.properties ?? {}, COLOR_OVERRIDE) && !node.color && !node.bgcolor) {
      applyScheme(node, schemeColors(activeScheme, activeCustom));
    }
    chainCallback(node, "onConfigure", function (saved) {
      if (isTitleless(this)) return;
      if (Object.hasOwn(this.properties ?? {}, COLOR_OVERRIDE)) {
        if (!saved?.color && !saved?.bgcolor) applyScheme(this, this.properties[COLOR_OVERRIDE]);
        return;
      }
      if (!this.color && !this.bgcolor) applyScheme(this, schemeColors(activeScheme, activeCustom));
    });
    chainCallback(node, "onDrawForeground", function (ctx) {
      if (isTitleless(this)) return;
      const w = this.size?.[0] ?? 0;
      if (w < 110 || this.flags?.collapsed) return;
      const x = w - 14;
      const y = -15;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(174,184,255,0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "rgba(174,184,255,0.85)";
      ctx.font = "bold 9px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("?", x, y + 0.5);
      ctx.restore();
    });
    chainHandler(node, "onMouseDown", function (event, pos) {
      if (isTitleless(this)) return false;
      const w = this.size?.[0] ?? 0;
      if (!pos || w < 110 || this.flags?.collapsed) return false;
      const dx = pos[0] - (w - 14);
      const dy = pos[1] + 15;
      if (dx * dx + dy * dy <= 64) {
        openAboutCard(this);
        return true;
      }
      return false;
    });
  },
});
