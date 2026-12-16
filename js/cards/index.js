// Declarative friendly widget cards for FrameCraft nodes.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { chainCallback } from "../shared/index.mjs";
import { hideInputsInDef } from "../shared/widget_visibility.mjs";
import { mountNodeCard } from "../shared/card_engine.mjs";
import { loadImagePreview, loadImageStrip } from "../shared/load_image_strip.mjs";
import { mediaViewQuery } from "../shared/load_size.mjs";
import { SOCKETLESS_CHOICE, SOCKETLESS_TEXT, markSocketless } from "../shared/card_math.mjs";

const viewUrl = (value) => api.apiURL(`/view?${mediaViewQuery(value)}`);

const isMode = (name, ...modes) => (vals) => modes.includes(vals[name]);
const formatUsesCrf = (v) => /h264|h265|vp9|webp/i.test(String(v?.format || ""));
const formatUsesMeta = (v) => String(v?.format || "") !== "gif";

const CARDS = {
  FRAMECRAFT_ImageResize: {
    minWidth: 310,
    rows: [
      { widget: "target_mode", label: "Target", kind: "select" },
      { pair: ["width", "height"], label: "Size", prefixes: ["W", "H"], sep: "×", top: true, pixels: true, when: isMode("target_mode", "width+height") },
      { widget: "edge_length", label: "Edge", suffix: "px", when: isMode("target_mode", "longest_edge", "shortest_edge") },
      { widget: "megapixels", label: "Budget", suffix: "MP", when: isMode("target_mode", "megapixels") },
      { widget: "scale_factor", label: "Scale", suffix: "×", when: isMode("target_mode", "scale_factor") },
      { widget: "keep_proportion", label: "Fit", kind: "segment", labels: { cover_crop: "cover" }, when: isMode("target_mode", "width+height") },
      { widget: "fill_color", label: "Fill", kind: "color", when: (v) => v.target_mode === "width+height" && v.keep_proportion === "pad" },
      { widget: "divisible_by", label: "Multiple" },
      { widget: "interpolation", label: "Filter", kind: "select" },
    ],
  },
  FRAMECRAFT_AlignImage: {
    minWidth: 300,
    rows: [
      { widget: "mode", label: "Mode", kind: "segment" },
      { widget: "multiple", label: "Multiple", snap: true, step: 8 },
      { widget: "anchor", label: "Anchor", kind: "select", when: isMode("mode", "crop", "pad") },
      { widget: "pad_fill", label: "Fill", kind: "segment", when: isMode("mode", "pad") },
      { widget: "pad_color", label: "Color", kind: "color", when: (v) => v.mode === "pad" && v.pad_fill === "color" },
    ],
  },
  FRAMECRAFT_LoadImage: {
    minWidth: 320,
    first: true,
    hide: ["upload"],
    rows: [
      { widget: "image", label: "Image", kind: "select", preview: { kind: "image", url: viewUrl }, button: { text: "Upload", title: "Upload an image into ComfyUI's input folder", onClick: (n) => n.widgets?.find((w) => w.name === "upload")?.callback?.() } },
      { panel: loadImageStrip, height: 26 },
      { panel: loadImagePreview, height: 156, grow: true },
      { widget: "size", label: "Sizing", kind: "select" },
      { widget: "megapixels", label: "Budget", suffix: "MP", when: isMode("size", "megapixels") },
      { widget: "longest_side", label: "Longest", suffix: "px", when: isMode("size", "longest side") },
      { widget: "scale", label: "Scale", suffix: "×", when: isMode("size", "scale") },
      { pair: ["width", "height"], label: "Box", prefixes: ["W", "H"], sep: "×", pixels: true, when: isMode("size", "fit inside", "crop to fill", "crop") },
      { widget: "keep", label: "Keep", kind: "select", when: isMode("size", "crop to fill", "crop") },
      { widget: "multiple", label: "Round", snap: true, step: 8, when: (v) => v.size !== "off" },
      { group: "more", label: "Resampling" },
      { widget: "method", label: "Filter", kind: "select", group: "more" },
    ],
  },
  FRAMECRAFT_LoadExtendImage: {
    minWidth: 330,
    first: true,
    hide: ["upload"],
    rows: [
      { widget: "image", label: "Image", kind: "select", preview: { kind: "image", url: viewUrl }, linkedBy: ["source_image"], button: { text: "Upload", onClick: (n) => n.widgets?.find((w) => w.name === "upload")?.callback?.() } },
      { widget: "mode", label: "Fill", kind: "select" },
      { widget: "fill_color", label: "Color", kind: "color", when: isMode("mode", "color") },
      { widget: "backdrop_blur", label: "Blur", suffix: "px", when: isMode("mode", "pillarbox blur") },
      { pair: ["pad_left", "pad_right"], label: "Pad L/R", prefixes: ["L", "R"], sep: "·", top: true, pixels: true },
      { pair: ["pad_top", "pad_bottom"], label: "Pad T/B", prefixes: ["T", "B"], sep: "·", top: true, pixels: true },
      { group: "more", label: "Feather & size" },
      { widget: "feather", label: "Feather", suffix: "px", group: "more" },
      { widget: "canvas_multiple", label: "Multiple", snap: true, step: 8, group: "more" },
      { widget: "target_megapixels", label: "Budget", suffix: "MP", group: "more" },
    ],
  },
  FRAMECRAFT_InpaintCrop: {
    minWidth: 320,
    rows: [
      { widget: "context_factor", label: "Context", suffix: "×" },
      { widget: "keep_inside", label: "Stay inside" },
      { widget: "blend_pixels", label: "Blend", suffix: "px" },
      { widget: "output_multiple", label: "Multiple", snap: true, step: 8 },
      { widget: "mask_grow", label: "Grow", suffix: "px" },
      { widget: "mask_blur", label: "Blur", suffix: "px" },
      { widget: "invert_mask", label: "Invert mask" },
      { group: "more", label: "Target size & extra context" },
      { widget: "context_pixels", label: "Extra pad", suffix: "px", group: "more" },
      { pair: ["target_width", "target_height"], label: "Target", prefixes: ["W", "H"], sep: "×", top: true, group: "more" },
      { widget: "target_megapixels", label: "Budget", suffix: "MP", group: "more" },
      { widget: "rescale_algorithm", label: "Filter", kind: "select", group: "more" },
    ],
  },
  FRAMECRAFT_InpaintStitch: {
    minWidth: 290,
    rows: [
      { widget: "color_match", label: "Tone match" },
      { widget: "seam", label: "Seam", kind: "segment" },
    ],
  },
  FRAMECRAFT_EditGuard: {
    minWidth: 300,
    rows: [
      { widget: "lock", label: "Guard", kind: "segment" },
      { widget: "tolerance", label: "Tolerance", suffix: "×", decimals: 2 },
    ],
  },
  FRAMECRAFT_EditRestore: {
    minWidth: 290,
    rows: [
      { widget: "feather", label: "Feather", suffix: "px" },
      { widget: "remove_tint", label: "Fix tint" },
    ],
  },
  FRAMECRAFT_TileSplit: {
    minWidth: 300,
    rows: [
      { widget: "megapixels", label: "Target", suffix: "MP", step: 0.5, decimals: 1 },
      { group: "more", label: "Tile settings" },
      { widget: "tile_megapixels", label: "Tile size", suffix: "MP", step: 0.25, decimals: 2, group: "more" },
      { widget: "overlap", label: "Overlap", suffix: "px", group: "more" },
      { widget: "multiple", label: "Multiple", snap: true, step: 8, group: "more" },
      { widget: "max_growth", label: "Max growth", suffix: "×", decimals: 1, group: "more" },
    ],
  },
  FRAMECRAFT_TileMerge: {
    minWidth: 280,
    rows: [{ widget: "keep_colors", label: "Keep colors" }],
  },
  FRAMECRAFT_ColorTransfer: {
    minWidth: 310,
    first: true,
    rows: [
      { widget: "strength", label: "Strength" },
      { widget: "method", label: "Method", kind: "select" },
      { widget: "reference_mode", label: "Source", kind: "segment", labels: { first_frame: "first frame" } },
      { widget: "invert_mask", label: "Invert mask" },
    ],
  },
  FRAMECRAFT_FilmGrain: {
    minWidth: 310,
    first: true,
    rows: [
      { widget: "amount", label: "Amount" },
      { widget: "size", label: "Grain size", suffix: "px", decimals: 1 },
      { widget: "roughness", label: "Roughness" },
      { widget: "color", label: "Color" },
      { widget: "moving", label: "Video grain", onText: "moving", offText: "still" },
      { group: "more", label: "Seed" },
      { widget: "seed", label: "Seed", group: "more" },
    ],
  },
  FRAMECRAFT_DetailRestore: {
    minWidth: 300,
    first: true,
    rows: [
      { widget: "detail_size", label: "Radius", suffix: "px" },
      { widget: "strength", label: "Strength" },
      { widget: "color_detail", label: "Mode", onText: "color + light", offText: "light only" },
    ],
  },
  FRAMECRAFT_AlphaCutout: {
    minWidth: 300,
    first: true,
    rows: [
      { widget: "keep", label: "Keep", kind: "segment", labels: { white: "white area", black: "black area" } },
      { widget: "grow", label: "Grow", suffix: "px" },
      { widget: "feather", label: "Feather", suffix: "px" },
      { widget: "clean_edges", label: "Dehalo" },
    ],
  },
  FRAMECRAFT_MaskRefine: {
    minWidth: 310,
    first: true,
    rows: [
      { widget: "expand", label: "Expand", suffix: "px" },
      { widget: "blur", label: "Blur", suffix: "px", decimals: 1 },
      { group: "more", label: "Levels & holes" },
      { widget: "fill_holes", label: "Fill holes", group: "more" },
      { widget: "max_hole_size", label: "Max hole", suffix: "%", group: "more", mute: (v) => !v.fill_holes },
      { widget: "smooth", label: "Smooth", suffix: "px", group: "more" },
      { widget: "black_point", label: "Black pt", group: "more" },
      { widget: "white_point", label: "White pt", group: "more" },
      { widget: "edge_refine", label: "Edge", kind: "segment", labels: { "guided filter": "guided" }, group: "more" },
    ],
  },
  FRAMECRAFT_PromptMask: {
    minWidth: 310,
    first: true,
    rows: [
      { widget: "prompt", label: "Find", placeholder: "e.g. the red jacket" },
      { widget: "several", label: "Matches", kind: "segment" },
      { widget: "if_nothing", label: "If empty", kind: "segment" },
      { group: "more", label: "Precision & VRAM" },
      { widget: "threshold", label: "Confidence", group: "more" },
      { widget: "fill_holes", label: "Fill holes", group: "more" },
      { widget: "free_vram", label: "Free VRAM", group: "more" },
    ],
  },
  FRAMECRAFT_SaveImage: {
    minWidth: 320,
    first: true,
    rows: [
      { widget: "filename_prefix", label: "Prefix", placeholder: "framecraft" },
      { widget: "format", label: "Format", kind: "segment", labels: { "webp lossless": "webp", "jxl lossless": "jxl" } },
      { widget: "save_metadata", label: "Workflow", onText: "embed", offText: "strip" },
      { group: "more", label: "Subfolder, naming & caption" },
      { widget: "output_dir", label: "Subfolder", placeholder: "output root", group: "more" },
      { widget: "exact_name", label: "Exact name", group: "more" },
      { widget: "counter", label: "Counter", group: "more" },
      { widget: "on_existing", label: "If exists", kind: "segment", group: "more" },
      { widget: "caption", label: "Caption", kind: "textarea", height: 52, group: "more" },
    ],
  },
  FRAMECRAFT_LoadVideo: {
    minWidth: 320,
    first: true,
    hide: ["upload"],
    rows: [
      { widget: "video", label: "Video", kind: "select", preview: { kind: "video", url: viewUrl }, button: { text: "Upload", onClick: (n) => n.widgets?.find((w) => w.name === "upload")?.callback?.() } },
      { pair: ["start_seconds", "end_seconds"], label: "Trim (s)", prefixes: ["In", "Out"], sep: "–", top: true },
      { pair: ["custom_width", "custom_height"], label: "Resize", prefixes: ["W", "H"], sep: "×", top: true, pixels: true },
      { widget: "every_nth", label: "Every Nth" },
      { widget: "max_frames", label: "Max frames" },
      { widget: "single_frame", label: "Single frame" },
    ],
  },
  FRAMECRAFT_SaveVideo: {
    minWidth: 320,
    first: true,
    rows: [
      { widget: "filename_prefix", label: "Prefix", placeholder: "framecraft_video" },
      { widget: "format", label: "Format", kind: "select" },
      { pair: ["fps", "crf"], label: "FPS · CRF", sep: "·", top: true, when: formatUsesCrf },
      { widget: "fps", label: "FPS", top: true, when: (v) => !formatUsesCrf(v) },
      { widget: "pingpong", label: "Ping-pong" },
      { widget: "save_metadata", label: "Workflow", onText: "embed", offText: "strip", when: formatUsesMeta },
    ],
  },
  FRAMECRAFT_MathExpression: {
    minWidth: 330,
    rows: [
      { section: "f(a, b, c)  ·  + - * / // % ** · min max round floor ceil abs sqrt clamp" },
      { widget: "expression", kind: "textarea", height: 84, grow: true, mono: true, placeholder: "e.g. max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17" },
    ],
  },
  FRAMECRAFT_ImageToolbox: {
    minWidth: 310,
    rows: [
      { widget: "job", label: "Job", kind: "segment", labels: { "split sheet at gaps": "Split Sheet", "cut a piece": "Cut Piece" } },
      { widget: "pieces", label: "Panels", when: isMode("job", "split sheet at gaps") },
      { pair: ["width", "height"], label: "Piece", prefixes: ["W", "H"], sep: "×", top: true, pixels: true, when: isMode("job", "cut a piece") },
      { widget: "position", label: "Anchor", kind: "select", when: isMode("job", "cut a piece") },
      { pair: ["move_right", "move_down"], label: "Offset", prefixes: ["X", "Y"], sep: "·", top: true, pixels: true, when: isMode("job", "cut a piece") },
    ],
  },
  FRAMECRAFT_RealignSource: {
    minWidth: 310,
    rows: [
      { widget: "fit", label: "Fit", kind: "segment" },
      { widget: "empty_fill", label: "Edge fill", kind: "segment" },
      { widget: "max_zoom", label: "Max zoom", suffix: "%", decimals: 1 },
    ],
  },
  FRAMECRAFT_FrameInterpolate: {
    minWidth: 320,
    rows: [
      { pair: ["source_fps", "target_fps"], label: "FPS", prefixes: ["In", "Out"], sep: "→", top: true, decimals: 2 },
      { widget: "method", label: "Engine", kind: "select" },
      { widget: "scene_cut_threshold", label: "Cut gate", decimals: 2 },
      { widget: "batch_size", label: "Batch" },
    ],
  },
  FRAMECRAFT_FlashVSR: {
    minWidth: 310,
    rows: [
      { widget: "model", label: "Weights", kind: "select" },
      { widget: "scale", label: "Scale", suffix: "×", decimals: 2 },
      { widget: "color_match", label: "Color match" },
    ],
  },
  FRAMECRAFT_LaMaInpaint: {
    minWidth: 300,
    rows: [
      { widget: "model", label: "Weights", kind: "select" },
      { widget: "preview", label: "Node preview" },
    ],
  },
  FRAMECRAFT_EveryNthFrame: {
    minWidth: 280,
    rows: [
      { widget: "nth", label: "Every Nth" },
      { widget: "offset", label: "Skip" },
    ],
  },
  FRAMECRAFT_SplitBatch: {
    minWidth: 260,
    rows: [{ widget: "index", label: "Split after" }],
  },
  FRAMECRAFT_MergeBatches: {
    minWidth: 290,
    rows: [{ widget: "on_mismatch", label: "Mismatch", kind: "segment" }],
  },
  FRAMECRAFT_PickFrame: {
    minWidth: 280,
    first: true,
    hide: ["preview"],
    rows: [
      { widget: "frame_number", label: "Frame #" },
    ],
  },
  FRAMECRAFT_Krea2Encode: {
    minWidth: 330,
    rows: [
      { widget: "prompt", label: "Positive", kind: "textarea", height: 88, grow: true },
      { widget: "negative_prompt", label: "Negative", kind: "textarea", height: 42 },
      { widget: "vlm_reference", label: "VLM view" },
    ],
  },
  FRAMECRAFT_Krea2OutpaintPatch: {
    minWidth: 310,
    rows: [
      { widget: "placement", label: "Place", kind: "segment" },
      { widget: "kv_cache", label: "KV cache" },
    ],
  },
};

function cardNames(cfg) {
  return [...cfg.rows.flatMap((r) => r.pair ?? (r.widget ? [r.widget] : [])), ...(cfg.hide ?? [])];
}

app.registerExtension({
  name: "FrameCraft.WidgetCards",
  async refreshComboInNodes() {
    const root = app.rootGraph ?? app.graph;
    for (const graph of [root, ...(root?.subgraphs?.values?.() ?? [])]) {
      for (const node of graph?._nodes ?? []) node.__fcCard?.refresh?.();
    }
  },
  getCustomWidgets() {
    return {
      [SOCKETLESS_CHOICE](node, name, data) {
        const spec = data?.[1] ?? {};
        const values = Array.isArray(spec.options) ? spec.options : Array.isArray(data?.[0]) ? data[0] : [];
        const widget = node.addWidget("combo", name, spec.default ?? values[0], () => {}, { values });
        widget.options.socketless = true;
        return { widget };
      },
      [SOCKETLESS_TEXT](node, name, data) {
        const spec = data?.[1] ?? {};
        const widget = node.addWidget("text", name, spec.default ?? "", () => {}, {});
        widget.options.socketless = true;
        return { widget };
      },
    };
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    const cfg = CARDS[nodeData?.name];
    if (!cfg) return;
    hideInputsInDef(nodeData, cardNames(cfg));
    if (cfg.socketless?.length) markSocketless(nodeData, cfg.socketless);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      if (this.__fcCard) return;
      mountNodeCard(this, cfg);
      const w = Math.max(this.size?.[0] || 0, cfg.minWidth ?? 310);
      this.setSize?.([w, Math.max(this.computeSize?.()[1] || 0, this.size?.[1] || 0)]);
    });
  },
});
