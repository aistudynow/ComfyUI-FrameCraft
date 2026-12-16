// Policy guard ensuring every DOM panel clips overflow, uses border-box,
// and declares Dual-Renderer sizing cleanly via fillNodeHeight or pinVuePanelHeight.

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const JS_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "js");

function domEntries() {
  const out = [];
  for (const dir of readdirSync(JS_ROOT)) {
    for (const file of ["index.js", join("shared", "card_engine.mjs")]) {
      const p = dir === "shared" ? join(JS_ROOT, "shared", "card_engine.mjs") : join(JS_ROOT, dir, "index.js");
      if (dir === "shared" && file !== join("shared", "card_engine.mjs")) continue;
      try { statSync(p); } catch { continue; }
      const source = readFileSync(p, "utf-8");
      if (source.includes("addDOMWidget")) out.push({ name: dir, source });
      break;
    }
  }
  return out;
}

test("all FrameCraft DOM widget panels obey box-sizing, overflow clip, and dual-renderer sizing", () => {
  const entries = domEntries();
  assert.ok(entries.length >= 6);
  const fixedPanels = new Set(["switchboard", "utilities", "seed", "run_timer", "video_frames"]);
  for (const { name, source } of entries) {
    assert.match(source, /box-sizing:\s*border-box/, `${name}: missing box-sizing: border-box`);
    assert.match(source, /overflow:\s*hidden/, `${name}: missing overflow: hidden`);
    assert.match(source, /keepDomWidgetWidthAuto\(/, `${name}: missing keepDomWidgetWidthAuto`);
    if (!fixedPanels.has(name)) {
      assert.match(source, /fillNodeHeight\(/, `${name}: growing panel must use fillNodeHeight`);
    } else {
      assert.match(source, /pinVuePanelHeight\(/, `${name}: fixed panel must call pinVuePanelHeight`);
      assert.match(source, /holdNodeMinWidth\(/, `${name}: fixed panel must call holdNodeMinWidth`);
    }
  }
});

test("all multiline text box panels fill node height responsively without fixed height locks", () => {
  const utilsSrc = readFileSync(join(JS_ROOT, "utilities", "index.js"), "utf-8");
  assert.match(utilsSrc, /\.fc-txt-const\{[^}]*height:\s*100%/, "TextConstant root must use height: 100%");
  assert.doesNotMatch(utilsSrc, /\.fc-txt-const\{[^}]*height:\s*\d+px/, "TextConstant root must not pin pixel height");
  const txtBlock = utilsSrc.slice(utilsSrc.indexOf('name === "FRAMECRAFT_TextConstant"'), utilsSrc.indexOf('name === "FRAMECRAFT_PromptLines"'));
  assert.match(txtBlock, /fillNodeHeight\(/, "FRAMECRAFT_TextConstant must call fillNodeHeight");
  assert.doesNotMatch(txtBlock, /pinVuePanelHeight\(/, "FRAMECRAFT_TextConstant must not call pinVuePanelHeight");

  const cardsSrc = readFileSync(join(JS_ROOT, "cards", "index.js"), "utf-8");
  const kreaBlock = cardsSrc.slice(cardsSrc.indexOf("FRAMECRAFT_Krea2Encode:"), cardsSrc.indexOf("FRAMECRAFT_Krea2OutpaintPatch:"));
  assert.match(kreaBlock, /widget:\s*"prompt"[^}]*grow:\s*true/, "FRAMECRAFT_Krea2Encode prompt must set grow: true");

  const engineSrc = readFileSync(join(JS_ROOT, "shared", "card_engine.mjs"), "utf-8");
  assert.match(engineSrc, /\.fc-card-area\{[^}]*height:\s*100%[^}]*min-height:\s*0/, "card_engine textarea must flex cleanly");

  const dirSrc = readFileSync(join(JS_ROOT, "director_prompt", "index.js"), "utf-8");
  assert.match(dirSrc, /\.fc-dir-area\{[^}]*height:\s*100%;\s*min-height:\s*0/, "DirectorPrompt textarea must use height: 100%; min-height: 0");

  assert.match(engineSrc, /\.fc-card-select\{[^}]*min-width:\s*0/, "card_engine select must shrink cleanly on narrow widths");
  assert.match(engineSrc, /chainCallback\(target,\s*"callback",\s*\(\)\s*=>\s*refresh\(\)\)/, "card_engine must refresh conditional rows on widget callbacks");

  const visSrc = readFileSync(join(JS_ROOT, "shared", "widget_visibility.mjs"), "utf-8");
  assert.match(visSrc, /options\.hidden\s*=\s*true/, "hideWidget/hideInputsInDef must set options.hidden for Nodes 2.0");

  const loadCardBlock = cardsSrc.slice(cardsSrc.indexOf("FRAMECRAFT_LoadImage:"), cardsSrc.indexOf("FRAMECRAFT_LoadExtendImage:"));
  assert.match(loadCardBlock, /panel:\s*loadImageStrip/, "Smart Load Image card must mount loadImageStrip");
  assert.match(loadCardBlock, /panel:\s*loadImagePreview,\s*height:\s*\d+,\s*grow:\s*true/, "Smart Load Image must mount growable loadImagePreview for all sizing modes");
  assert.match(loadCardBlock, /preview:\s*\{\s*kind:\s*"image"/, "Smart Load Image must use searchable MediaPicker");
  assert.doesNotMatch(loadCardBlock, /top:\s*true/, "Smart Load Image conditional Box must not dangle sockets at top");
  assert.match(engineSrc, /\.fc-card\{[^\n]*border:\s*1px solid transparent[^\n]*background:\s*transparent/, "fc-card must blend seamlessly with node body");

  const loadStripSrc = readFileSync(join(JS_ROOT, "shared", "load_image_strip.mjs"), "utf-8");
  assert.match(loadStripSrc, /\.lg-node:has\(\.fc-load-strip\)\s+\.lg-node-content\{display:none!important\}/, "Smart Load Image must suppress duplicate Vue ImagePreview banner");
  assert.match(loadStripSrc, /fc-load-stage/, "Smart Load Image must render its own responsive full stage");

  const noteSrc = readFileSync(join(JS_ROOT, "workflow_note", "index.js"), "utf-8");
  assert.match(noteSrc, /parseNoteMarkdown/, "WorkflowNote must format Markdown instead of dumping raw text");
  assert.match(noteSrc, /\.fc-tone-glow/, "WorkflowNote must include lighting tone styles");
  assert.doesNotMatch(noteSrc, /\.innerHTML\s*=/, "WorkflowNote must never assign innerHTML");
  assert.match(dirSrc, /tokenizeDirectorScript/, "DirectorPrompt must include safe script lighting tokens");

  const seedSrc = readFileSync(join(JS_ROOT, "seed", "index.js"), "utf-8");
  assert.match(seedSrc, /keepKeyInField/, "Seed input must isolate typing keys");
  assert.match(seedSrc, /fitSeedDigits/, "Seed digits must scale responsively inside compact/narrow cards");
  assert.match(seedSrc, /seedFromExecuted/, "Seed must record last executed run seed");
  assert.doesNotMatch(seedSrc, /\.innerHTML\s*=/, "Seed must never assign innerHTML");

  const timerSrc = readFileSync(join(JS_ROOT, "run_timer", "index.js"), "utf-8");
  assert.match(timerSrc, /title_mode\s*=\s*NO_TITLE/, "RunTimer must be titleless like AusBoss");
  assert.match(timerSrc, /keepAspect/, "RunTimer canvas readout must scale proportionally");
  assert.match(timerSrc, /cachedGlowLayer/, "RunTimer must use cached blur glow canvas layer");
  assert.match(timerSrc, /lg-node:has\(\.fc-timer\)/, "RunTimer Vue fallback must collapse footer chrome");

  const appSrc = readFileSync(join(JS_ROOT, "appearance", "index.js"), "utf-8");
  assert.match(appSrc, /isTitleless/, "Appearance must skip badge/theme painting on titleless RunTimer");

  const mathCard = cardsSrc.slice(cardsSrc.indexOf("FRAMECRAFT_MathExpression:"), cardsSrc.indexOf("FRAMECRAFT_ImageToolbox:"));
  assert.match(mathCard, /kind:\s*"textarea"[^}]*grow:\s*true/, "MathExpression must use a full-width growing textarea");

  const sharedSrc = readFileSync(join(JS_ROOT, "shared", "index.mjs"), "utf-8");
  assert.match(sharedSrc, /hideOutputImages/, "suppressCorePreview must lock Vue hideOutputImages");

  const layoutSrc = readFileSync(join(JS_ROOT, "shared", "panel_layout.mjs"), "utf-8");
  assert.match(layoutSrc, /scheduleVueSlotSync/, "panel_layout must resync drifted Vue Nodes 2.0 slots");

  const saveVidSrc = readFileSync(join(JS_ROOT, "save_video", "index.js"), "utf-8");
  assert.match(saveVidSrc, /fillNodeHeight\(/, "Pro Save Video player must fill node height responsively");
  assert.match(saveVidSrc, /suppressCorePreview\(/, "Pro Save Video must suppress duplicate Vue output previews");
  assert.match(saveVidSrc, /pickVideoMeta\(/, "Pro Save Video must read fc_video preview proxy metadata");
  assert.match(saveVidSrc, /\.lg-node:has\(\.fc-sv\)\s+\.lg-node-content/, "Pro Save Video must suppress Vue NodeContent duplicate preview");

  const livePrevSrc = readFileSync(join(JS_ROOT, "live_preview", "index.js"), "utf-8");
  assert.match(livePrevSrc, /FRAMECRAFT_PickFrame/, "Pick Frame must render in unified LivePreview stage");
  assert.match(livePrevSrc, /suppressCorePreview\(/, "LivePreview PickFrame must suppress duplicate Vue output previews");
  assert.match(livePrevSrc, /\.lg-node:has\(\.fc-preview-panel\)\s+\.lg-node-content/, "LivePreview must suppress Vue NodeContent duplicate preview");

  assert.match(utilsSrc, /makeScrubInput\(/, "Float/Int Constant must use makeScrubInput");
  assert.match(utilsSrc, /wiredLimits\(/, "Float/Int Constant must inherit downstream wired limits");

  const vfSrc = readFileSync(join(JS_ROOT, "video_frames", "index.js"), "utf-8");
  assert.match(vfSrc, /computeModelFrames/, "Model Frames must compute live frame counts from formulas");
  assert.match(vfSrc, /linkSlots\(/, "Model Frames length hook must use safe name/slot linkSlots");
  assert.match(vfSrc, /scheduleVueSlotSync\(/, "Model Frames must resync Vue slot anchors after layout & hooking");

  const csSrc = readFileSync(join(JS_ROOT, "canvas_size", "index.js"), "utf-8");
  assert.match(csSrc, /sizeFromRatioAndMp\(/, "Canvas Size must support ResolutionSelector ratio x MP math");
  assert.match(csSrc, /RESOLUTION_PRESET_GROUPS/, "Canvas Size must expose MiniMax H3 & model preset lists");
  assert.match(csSrc, /scheduleVueSlotSync\(/, "Canvas Size must resync Vue slot anchors after layout & drawer toggles");
});
