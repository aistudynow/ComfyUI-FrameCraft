// Node.js tests for FrameCraft UI core math, theme/appearance, KV store, and scrub controls.

import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_SCHEME,
  NODE_COLOR_SCHEMES,
  customColors,
  deriveBody,
  normalizeHexColor,
  schemeColors,
  shouldRecolor,
  titleInk,
} from "../js/shared/appearance.mjs";
import { captureWidgetDefaults, planWidgetRestore, widgetsToDict } from "../js/shared/kv_store.mjs";
import {
  cardHeight,
  rowHeight,
  rowKind,
  rowTops,
  scrubSteps,
  segmentFits,
  socketWidgetY,
  visibleRows,
} from "../js/shared/card_math.mjs";
import {
  formatScrubValue,
  isScrubGesture,
  quantizeScrubValue,
  scrubbedValue,
  steppedValue,
  sumValue,
} from "../js/shared/scrub_input.mjs";
import { nodeHeightAfterCardChange, scheduleVueSlotSync, slotPosMismatch } from "../js/shared/panel_layout.mjs";
import { forceCloseComfyTabs, getOpenTabInfo, selectTabsToClose } from "../js/shared/tab_closer.mjs";
import {
  FX_THEME_NAMES,
  computeSnapGuides,
  createSparkBurst,
  isSlotTypeCompatible,
  resolveFxTheme,
  resolveSlotColor,
  stepSparkParticles,
} from "../js/shared/canvas_fx.mjs";
import {
  cleanSwitchConfig,
  collectCanvasSelection,
  findSwitchMembers,
  hasMatchingSwitch,
  removeSwitchById,
  sortGroupsForCanvas,
  summarizeSwitchState,
} from "../js/shared/switchboard_math.mjs";
import {
  ASPECT_RATIOS,
  RESOLUTION_PRESET_GROUPS,
  applyRatioAtBudget,
  chipMatch,
  dragResize,
  fitRectInBox,
  fitStage,
  megapixels,
  offGrid,
  orientRatio,
  quickSizes,
  ratioLabel,
  ratioPresetSizes,
  resolveActiveRatio,
  ringLevelsForStage,
  sizeForMegapixels,
  sizeFromRatioAndMp,
  snapDim,
} from "../js/shared/canvas_size_math.mjs";
import {
  changeText,
  cropSideAt,
  keptPart,
  mediaViewQuery,
  placeText,
  planLoadSize,
  shapeText,
  sizeText,
  stepFile,
  thumbSizes,
} from "../js/shared/load_size.mjs";
import { hideInputsInDef, hideWidget, showWidget } from "../js/shared/widget_visibility.mjs";
import { browseMediaRows, filterMedia, mediaFolderOf, mediaLabel, moveHighlight, visibleMediaRange } from "../js/shared/media_list.mjs";
import { isAppShortcut } from "../js/shared/canvas_passthrough.mjs";
import { THEME } from "../js/shared/theme.mjs";
import {
  advanceSeedAfterQueue,
  cachedGlowLayer,
  createRunTimer,
  formatSeedValue,
  formatTimerElapsed,
  isRandomSeedMode,
  nextSeedModeChip,
  parseSeedInput,
  pushSeedHistory,
  resolveSeedModeValue,
  seedControlChip,
  seedFromExecuted,
  seedLook,
  setSeedLook,
  splitTimerDigits,
  startRunTimer,
  stepSeedOnModeSwitch,
  stopRunTimer,
  tickRunTimer,
  timerLayerScale,
} from "../js/shared/seed_timer_math.mjs";
import { computeModelFrames, connectedLengthHook, findLengthHookTargets } from "../js/shared/video_frames_math.mjs";
import { limitsLabel, wiredLimits } from "../js/shared/wired_limits.mjs";
import {
  calloutToggleSmall,
  fitCalloutFontSize,
  isCalloutCardText,
  parseCalloutBlocks,
  parseCalloutCard,
  parseNoteDocument,
  parseNoteInline,
  parseNoteMarkdown,
  safeNoteUrl,
  serializeNoteDocument,
  tileLinkFields,
  tileLinkText,
  toggleLinePrefix,
  tokenizeDirectorScript,
  wrapNoteSelection,
} from "../js/shared/workflow_note_md.mjs";

test("FrameCraft Indigo theme uses warm indigo accent and dark slate surfaces", () => {
  assert.equal(DEFAULT_SCHEME, "FrameCraft Indigo");
  assert.equal(THEME.brand, "#6c7bff");
  const scheme = schemeColors(DEFAULT_SCHEME);
  assert.ok(scheme.title && scheme.body);
  assert.equal(titleInk(scheme.title), "#f8fafc");
  assert.equal(titleInk("#f0f4ff"), "#14161f");
  assert.equal(normalizeHexColor("6C7BFF"), "#6c7bff");
  assert.ok(deriveBody("#6c7bff").startsWith("#"));
  assert.ok(customColors("#ff7a6b").body);
  assert.equal(shouldRecolor({ color: scheme.title, bgcolor: scheme.body }, scheme), true);
  assert.equal(shouldRecolor({ color: "#123456", bgcolor: "#111111" }, scheme), false);
  assert.ok(NODE_COLOR_SCHEMES.length >= 5);
});

test("universal KV store serializes and restores across added/reordered widgets", () => {
  const widgets = [
    { name: "width", type: "number", value: 1280 },
    { name: "mode", type: "combo", value: "fit", options: { values: ["fit", "pad"] } },
    { name: "ui_panel", type: "dom", serialize: false, value: "" },
  ];
  const defaults = captureWidgetDefaults(widgets);
  assert.deepEqual(defaults, { width: 1280, mode: "fit" });
  const saved = widgetsToDict(widgets);
  assert.deepEqual(saved, { width: 1280, mode: "fit" });

  // Simulate adding a new widget at index 1 in a future release:
  const upgraded = [
    { name: "width", type: "number", value: 512 },
    { name: "new_flag", type: "toggle", value: true },
    { name: "mode", type: "combo", value: "pad", options: { values: ["fit", "pad"] } },
  ];
  const plan = planWidgetRestore(upgraded, saved, { width: 512, new_flag: true, mode: "pad" });
  assert.equal(plan.mode, "dict");
  assert.deepEqual(plan.assignments, [
    { name: "width", value: 1280 },
    { name: "new_flag", value: true },
    { name: "mode", value: "fit" },
  ]);
});

test("scrub input math handles expressions, snapping, Shift fine steps, and formatting", () => {
  assert.equal(sumValue("1024*1.5"), 1536);
  assert.equal(sumValue("(1920 - 64) / 2"), 928);
  assert.equal(sumValue("not_math()"), null);
  assert.equal(isScrubGesture(5, 1), true);
  assert.equal(isScrubGesture(2, 1), false);
  assert.equal(quantizeScrubValue(0.1 + 0.2, { decimals: 2 }), 0.3);
  assert.equal(steppedValue(1, 1, 8, true), 8);
  assert.equal(steppedValue(9, -1, 8, true), 8);
  assert.equal(scrubbedValue(10, 20, false, { step: 1, min: 0, max: 100, decimals: 0 }), 14);
  assert.equal(formatScrubValue(1.5, { decimals: 3, minDecimals: 2 }), "1.50");
});

test("card math calculates visible rows, heights, sockets, and segment pill fit", () => {
  const rows = [
    { widget: "mode", label: "Mode" },
    { widget: "color", label: "Color", when: (v) => v.mode === "pad" },
    { group: "more", label: "More" },
    { widget: "extra", label: "Extra", inGroup: "more" },
  ];
  const vis = visibleRows(rows, { mode: "fit" }, { more: false });
  assert.equal(vis.length, 2);
  assert.ok(cardHeight(vis) > 40);
  assert.equal(rowTops(vis).length, 2);
  assert.equal(rowHeight({ section: "Hi" }), 18);
  assert.ok(socketWidgetY(100, 10, 8, 27) > 90);
  assert.equal(segmentFits(["fit", "pad", "crop"]), true);
  assert.equal(segmentFits(["a", "b", "c", "d", "e"]), false);
  assert.equal(rowKind({}, { type: "toggle" }), "switch");
  assert.equal(scrubSteps({ min: 0, max: 1, step: 0.01 }, true).step, 0.05);
  assert.equal(nodeHeightAfterCardChange({ floor: 200, current: 250, change: 30, byHand: true }), 280);
});

test("tab closer orders active tab last, honors warnIfUnsaved=false, and handles DOM fallback", async () => {
  const wf1 = { key: "a.json", filename: "a.json" };
  const wf2 = { key: "b.json", filename: "b.json" };
  const wf3 = { key: "c.json", filename: "c.json" };
  assert.deepEqual(selectTabsToClose([wf1, wf2, wf3], wf2, "all_tabs"), [wf1, wf3, wf2]);
  assert.deepEqual(selectTabsToClose([wf1, wf2, wf3], wf2, "keep_active"), [wf1, wf3]);

  const closedCalls = [];
  const draftsRemoved = [];
  const mgr = {
    openWorkflows: [wf1, wf2, wf3],
    activeWorkflow: wf2,
    removeDraft(wf) { draftsRemoved.push(wf.key); },
    async closeWorkflow(wf, opts) {
      closedCalls.push([wf.key, opts]);
      this.openWorkflows = this.openWorkflows.filter((item) => item !== wf);
    },
  };
  const info = getOpenTabInfo({ appObj: { extensionManager: { workflow: mgr } } });
  assert.equal(info.count, 3);

  const resOther = await forceCloseComfyTabs({
    appObj: { extensionManager: { workflow: mgr } },
    doc: null,
    win: null,
    scope: "keep_active",
    forceDiscard: true,
  });
  assert.equal(resOther.closedCount, 2);
  assert.equal(resOther.remainingCount, 1);
  assert.deepEqual(mgr.openWorkflows, [wf2]);
  assert.deepEqual(closedCalls, [["a.json", { warnIfUnsaved: false }], ["c.json", { warnIfUnsaved: false }]]);
  assert.deepEqual(draftsRemoved, ["a.json", "c.json"]);

  // Now force-close all tabs on a store that refuses to drop the final active tab -> blanks cleanly.
  let cleared = false;
  const stubbornMgr = {
    openWorkflows: [wf2],
    activeWorkflow: wf2,
    async closeWorkflow() { /* refuses to close last workflow */ },
  };
  const resAll = await forceCloseComfyTabs({
    appObj: {
      extensionManager: { workflow: stubbornMgr },
      graph: { clear() { cleared = true; } },
    },
    doc: null,
    win: null,
    scope: "all_tabs",
    forceDiscard: true,
  });
  assert.equal(resAll.blanked, true);
  assert.equal(cleared, true);

  // Verify DOM tab strip fallback clicks only close buttons inside workflow tabs.
  let domClicks = 0;
  const fakeDoc = {
    querySelectorAll(sel) {
      if (sel.includes(".workflow-tabs")) {
        return [{
          querySelectorAll() {
            return [
              { getAttribute: () => "false", querySelector: () => ({ click() { domClicks += 1; } }) },
              { getAttribute: () => "true", querySelector: () => ({ click() { domClicks += 1; } }) },
            ];
          },
        }];
      }
      return [];
    },
  };
  const domRes = await forceCloseComfyTabs({ appObj: {}, doc: fakeDoc, win: null, scope: "all_tabs", forceDiscard: true });
  assert.equal(domRes.mode, "dom");
  assert.equal(domRes.closedCount, 2);
  assert.equal(domClicks, 2);

  // Empty openWorkflows after closing all tabs triggers Comfy.NewBlankWorkflow + Pinia draft removal.
  const wf159a = { key: "1", path: "workflows/one.json", isModified: true };
  const wf159b = { key: "2", path: "workflows/two.json", isModified: true };
  const draftPaths = [];
  let blankCmdRan = 0;
  const store159 = {
    openWorkflows: [wf159a, wf159b],
    activeWorkflow: wf159b,
    async closeWorkflow(wf) {
      this.openWorkflows = this.openWorkflows.filter((w) => w !== wf);
      if (this.activeWorkflow === wf) this.activeWorkflow = null;
    },
  };
  const fakeVueDoc = {
    querySelector(sel) {
      if (sel.includes("#vue-app")) {
        return {
          __vue_app__: {
            config: {
              globalProperties: {
                $pinia: { _s: new Map([["workflowDraft", { removeDraft(p) { draftPaths.push(p); } }]]) },
              },
            },
          },
        };
      }
      return null;
    },
    querySelectorAll: () => [],
  };
  const res159 = await forceCloseComfyTabs({
    appObj: {
      extensionManager: {
        workflow: store159,
        command: { async execute(id) { if (id === "Comfy.NewBlankWorkflow") blankCmdRan += 1; } },
      },
    },
    doc: fakeVueDoc,
    win: null,
    scope: "all_tabs",
    forceDiscard: true,
  });
  assert.equal(res159.closedCount, 2);
  assert.equal(res159.blanked, true);
  assert.equal(blankCmdRan, 1);
  assert.deepEqual(draftPaths, ["workflows/one.json", "workflows/two.json"]);
  assert.equal(wf159a.isModified, false);
});

test("canvas FX resolves palettes, slot compatibility, spark decay, and 2-axis snap guides", () => {
  assert.ok(FX_THEME_NAMES.includes("FrameCraft Indigo"));
  assert.ok(FX_THEME_NAMES.includes("Pixaroma Ember"));
  assert.equal(resolveFxTheme("Unknown").primary, resolveFxTheme("FrameCraft Indigo").primary);
  assert.equal(resolveFxTheme("Pixaroma Ember").primary, "#f59e0b");

  assert.equal(isSlotTypeCompatible("IMAGE", "IMAGE"), true);
  assert.equal(isSlotTypeCompatible("IMAGE", "*"), true);
  assert.equal(isSlotTypeCompatible("IMAGE,MASK", "mask"), true);
  assert.equal(isSlotTypeCompatible("IMAGE", "LATENT"), false);
  assert.equal(resolveSlotColor("IMAGE", { IMAGE: "#64B5F6" }), "#64B5F6");
  assert.equal(resolveSlotColor("MASK", { IMAGE: "#64B5F6" }, "#6c7bff"), "#6c7bff");

  const burst = createSparkBurst(100, 200, "#6c7bff", 10);
  assert.equal(burst.length, 11);
  assert.equal(burst[0].kind, "ring");
  const mid = stepSparkParticles(burst, 50);
  assert.equal(mid.length, 11);
  assert.ok(mid[0].radius > burst[0].radius);
  let done = mid;
  for (let i = 0; i < 10; i += 1) done = stepSparkParticles(done, 60);
  assert.equal(done.length, 0);

  const snap = computeSnapGuides(
    { x: 103, y: 196, w: 200, h: 100 },
    [{ x: 100, y: 200, w: 200, h: 100 }],
    8,
  );
  assert.equal(snap.dx, -3);
  assert.equal(snap.dy, 4);
  assert.equal(snap.guides.length, 2);
  assert.equal(snap.guides[0].axis, "x");
  assert.equal(snap.guides[1].axis, "y");

  const centerSnap = computeSnapGuides(
    { x: 147, y: 400, w: 100, h: 80 },
    [{ x: 100, y: 100, w: 200, h: 80 }],
    8,
  );
  assert.equal(centerSnap.dx, 3);
  assert.equal(centerSnap.guides[0].kind, "center");
});

test("switchboard math resolves group members, Float32Array bounds, Nodes 2.0 selection, deduplication, and mixed state", () => {
  const gA = { id: 4, title: "04 KJNodes — BYPASS SWITCH", _bounding: new Float32Array([1425, 15, 400, 525]) };
  const gB = {
    id: 5,
    title: "05 Zironic — BYPASS SWITCH",
    pos: new Float32Array([1825, 15]),
    size: new Float32Array([400, 525]),
  };
  const gSetup = {
    id: 7,
    title: "07 ATTENTION + SWITCH SETUP",
    boundingRect: new Float32Array([2690, 15, 570, 525]),
  };
  const n508 = { id: 508, pos: new Float32Array([1450, 80]), size: new Float32Array([345, 160]), mode: 4 };
  const n509 = { id: 509, pos: new Float32Array([1450, 290]), size: new Float32Array([345, 145]), mode: 4 };
  const n510 = { id: 510, pos: new Float32Array([1850, 80]), size: new Float32Array([355, 355]), mode: 0 };
  const n279 = { id: 279, pos: new Float32Array([2700, 80]), size: new Float32Array([535, 125]), mode: 0 };
  const swSelf = { id: 518, pos: new Float32Array([470, 80]), size: new Float32Array([365, 240]), mode: 0 };
  // Modern Nodes 2.0 uses graph.groups + graph.nodes (not just _groups / _nodes)
  const graph = { groups: [gSetup, gB, gA], nodes: [n508, n509, n510, n279, swSelf] };

  const sorted = sortGroupsForCanvas(graph.groups);
  assert.equal(sorted[0].id, 4);
  assert.equal(sorted[1].id, 5);
  assert.equal(sorted[2].id, 7);

  const membersA = findSwitchMembers(graph, { kind: "group", groupId: 4, groupTitle: gA.title }, 518);
  assert.deepEqual(membersA.map((n) => n.id), [508, 509]);
  assert.equal(summarizeSwitchState(membersA), "off");

  const membersSetup = findSwitchMembers(graph, { kind: "group", groupId: 7, groupTitle: gSetup.title }, 518);
  assert.deepEqual(membersSetup.map((n) => n.id), [279]);
  assert.equal(summarizeSwitchState(membersSetup), "on");

  const membersByTitle = findSwitchMembers(graph, { kind: "group", groupId: null, groupTitle: "05 Zironic — BYPASS SWITCH" }, 518);
  assert.deepEqual(membersByTitle.map((n) => n.id), [510]);
  assert.equal(summarizeSwitchState(membersByTitle), "on");

  const pickedGroup = collectCanvasSelection({ selectedItems: new Set([gA]) }, graph, 518);
  assert.equal(pickedGroup?.kind, "group");
  assert.equal(pickedGroup?.groupId, 4);

  const cfg = cleanSwitchConfig({ offMode: "bypass", exclusive: true, switches: [pickedGroup] });
  assert.equal(cfg.exclusive, true);
  assert.equal(hasMatchingSwitch(cfg.switches, { kind: "group", groupId: 4, groupTitle: gA.title }), true);
  assert.equal(hasMatchingSwitch(cfg.switches, { kind: "group", groupId: 5, groupTitle: gB.title }), false);

  const dupA = cleanSwitchConfig({ switches: [{ kind: "group", groupId: 4, groupTitle: gA.title }, { kind: "group", groupId: 5, groupTitle: gB.title }] });
  const dupB = cleanSwitchConfig(dupA);
  assert.deepEqual(dupA.switches.map((s) => s.id), dupB.switches.map((s) => s.id));
  const afterRemove = removeSwitchById(dupB, dupA.switches[0].id);
  assert.equal(afterRemove.switches.length, 1);
  assert.equal(afterRemove.switches[0].groupId, 5);
});

test("canvas size math snaps ratios, budgets, orientation, stage fit, quick ladder, and handle drags cleanly", () => {
  assert.equal(snapDim(770, 32), 768);
  assert.equal(snapDim(1340, 32), 1344);
  assert.equal(offGrid(768, 1344, 32), false);
  assert.equal(offGrid(770, 1344, 32), true);
  assert.equal(ratioLabel(768, 1344), "4:7");

  const r74 = ASPECT_RATIOS.find((r) => r.label === "7:4");
  const p74 = orientRatio(r74, true);
  assert.deepEqual({ x: p74.x, y: p74.y, label: p74.label }, { x: 4, y: 7, label: "4:7" });
  assert.equal(chipMatch(768, 1344, p74)?.state, "exact");

  const atBudget = applyRatioAtBudget(1024, 1024, r74, 32, true);
  assert.equal(atBudget.width, 768);
  assert.equal(atBudget.height, 1344);

  const mpScaled = sizeForMegapixels(1280, 720, 2.0, 16);
  assert.equal(mpScaled.width % 16, 0);
  assert.equal(mpScaled.height % 16, 0);
  assert.ok(megapixels(mpScaled.width, mpScaled.height) > 1.7 && megapixels(mpScaled.width, mpScaled.height) < 2.3);

  const ladder = quickSizes(768, 1344, 32);
  assert.ok(ladder.length >= 5);
  assert.ok(ladder.some((s) => s.width === 768 && s.height === 1344));

  const stageFit = fitStage(768, 1344, 300, 160);
  assert.ok(stageFit.scale > 0);
  const glyphFit = fitRectInBox(4, 7, 13, 13);
  assert.ok(glyphFit.h <= 13 && glyphFit.w < glyphFit.h);

  const dragged = dragResize({
    handle: "se",
    startWidth: 768,
    startHeight: 1344,
    dx: 20,
    dy: 35,
    scale: 0.25,
    snap: 32,
    snapOn: true,
    lockRatio: true,
  });
  assert.equal(dragged.width % 32, 0);
  assert.equal(dragged.height % 32, 0);
  assert.equal(ratioLabel(dragged.width, dragged.height), "4:7");

  // ComfyUI native ResolutionSelector binary-MP parity + MiniMax H3 presets
  assert.equal(megapixels(1024, 1024), 1);
  assert.deepEqual(sizeFromRatioAndMp({ x: 1, y: 1 }, 4, 32), { width: 2048, height: 2048 });
  assert.deepEqual(sizeFromRatioAndMp({ x: 1, y: 1 }, 6, 32), { width: 2496, height: 2496 });
  assert.deepEqual(sizeFromRatioAndMp({ x: 1, y: 1 }, 6, 8), { width: 2512, height: 2512 });
  const locked169 = resolveActiveRatio(1344, 768, { x: 16, y: 9 }, false);
  assert.deepEqual({ x: locked169.x, y: locked169.y }, { x: 16, y: 9 });
  assert.deepEqual(sizeFromRatioAndMp(locked169, 4, 32), { width: 2720, height: 1536 });

  const h3v = RESOLUTION_PRESET_GROUPS.h3_video.items;
  assert.ok(h3v.some((p) => p.width === 1344 && p.height === 768));
  assert.ok(h3v.some((p) => p.width === 768 && p.height === 1344));
  assert.ok(h3v.every((p) => p.width % 32 === 0 && p.height % 32 === 0));
  const h3i = RESOLUTION_PRESET_GROUPS.h3_image.items;
  assert.ok(h3i.some((p) => p.width === 2048 && p.height === 2048));
  assert.ok(h3i.some((p) => p.width === 2912 && p.height === 2912));
  assert.ok(h3i.every((p) => p.width % 32 === 0 && p.height % 32 === 0));

  assert.ok(ratioPresetSizes({ x: 16, y: 9 }, 32).length >= 5);
  assert.ok(ringLevelsForStage(300, 160, 0.08).includes(4));
});

test("Smart Load Image load_size math plans modes, crops, anchors, file stepping, and widget visibility cleanly", () => {
  const mp = planLoadSize(1200, 1600, { size: "megapixels", megapixels: 1.0, multiple: 16 });
  assert.equal(mp.width % 16, 0);
  assert.equal(mp.height % 16, 0);
  assert.ok(mp.width < 1200 && mp.height < 1600);

  const longSide = planLoadSize(1600, 800, { size: "longest side", longest_side: 1024, multiple: 8 });
  assert.deepEqual([longSide.width, longSide.height], [1024, 512]);

  const cropFill = planLoadSize(1200, 1600, {
    size: "crop to fill",
    width: 1024,
    height: 1024,
    multiple: 8,
    keep: "top left",
  });
  assert.equal(cropFill.width, 1024);
  assert.equal(cropFill.height, 1024);
  assert.equal(cropFill.cropX, 0);
  assert.equal(cropFill.cropY, 0);
  assert.ok(keptPart(cropFill).height < 1);
  assert.equal(cropSideAt(0.1, 0.1), "top left");
  assert.equal(cropSideAt(0.9, 0.9), "bottom right");
  assert.equal(shapeText(1200, 1600), "3:4");
  assert.ok(sizeText(1200, 1600, cropFill).includes("→ 1024 × 1024"));
  assert.ok(changeText(1200, 1600, cropFill).includes("cuts"));
  assert.ok(thumbSizes(1200, 1600, cropFill, 80, 66).input[1] <= 66);

  assert.equal(stepFile(["a.png", "b.png", "c.png"], "c.png", 1), "a.png");
  assert.equal(stepFile(["a.png", "b.png", "c.png"], "a.png", -1), "c.png");
  assert.equal(placeText(["a.png", "b.png", "c.png"], "b.png"), "2 / 3");
  assert.equal(mediaViewQuery("sub/img.png [output]"), "filename=img.png&type=output&subfolder=sub");

  const nodeData = { input: { required: { size: [["off", "crop"], { default: "off" }] } } };
  assert.equal(hideInputsInDef(nodeData, ["size"]), 1);
  assert.equal(nodeData.input.required.size[1].hidden, true);

  const w = { name: "size", type: "combo", value: "off", options: {} };
  hideWidget(w);
  assert.equal(w.hidden, true);
  assert.equal(w.options.hidden, true);
  assert.deepEqual(w.computeLayoutSize(), { minWidth: 0, minHeight: 0 });
  w.options = { rebuilt: true };
  assert.equal(w.options.hidden, true);
  showWidget(w);
  assert.equal(w.hidden, undefined);
  assert.equal(w.options.hidden, undefined);

  const files = ["hero.png", "sub/shot_01.png", "sub/deep/shot_02.png", "out.mp4 [output]"];
  assert.deepEqual(filterMedia(files, "sub shot"), ["sub/shot_01.png", "sub/deep/shot_02.png"]);
  assert.deepEqual(mediaLabel("sub/shot_01.png"), { folder: "sub/", name: "shot_01.png" });
  assert.deepEqual(mediaFolderOf("sub/deep/shot_02.png"), ["sub", "deep"]);
  const topRows = browseMediaRows(files, "", []);
  assert.equal(topRows.some((r) => r.kind === "folder" && r.label === "sub"), true);
  const subRows = browseMediaRows(files, "", ["sub"]);
  assert.equal(subRows[0].kind, "back");
  assert.equal(moveHighlight(-1, 1, 5), 0);
  assert.deepEqual(visibleMediaRange(100, 130, 260, 26, 2), { first: 3, last: 17 });
  assert.equal(isAppShortcut({ ctrlKey: true, key: "Enter" }), true);
  assert.equal(isAppShortcut({ ctrlKey: true, key: "a" }), false);
});

test("workflow note Markdown, lighting tones, Callout, and Director Script tokenization work safely", () => {
  assert.equal(safeNoteUrl("https://example.com/model.safetensors"), "https://example.com/model.safetensors");
  assert.equal(safeNoteUrl("javascript:alert(1)"), "");

  const plainMd = "## Six-lesson test guide\n**A:** Native OFF\n1. Start with `768x1344`\n2. Source: https://github.com/test/repo\n\n> [glow]Lit tip[/glow] and [teal]cyan[/teal]";
  const docMd = parseNoteDocument(plainMd);
  assert.equal(docMd.isJson, false);
  assert.equal(serializeNoteDocument(docMd, `${docMd.body}\nDone`), `${plainMd}\nDone`);

  const docJson = parseNoteDocument(JSON.stringify({
    title: "Guide",
    body: "[amber]Warn[/amber]",
    links: [{ label: "Repo", url: "https://example.com" }, { label: "Bad", url: "javascript:evil()" }],
  }));
  assert.equal(docJson.isJson, true);
  assert.equal(docJson.links[0].url, "https://example.com");
  assert.equal(docJson.links[1].url, "");
  assert.ok(JSON.parse(serializeNoteDocument(docJson, "Updated")).body === "Updated");

  const blocks = parseNoteMarkdown(plainMd);
  assert.equal(blocks[0].type, "heading");
  assert.equal(blocks[0].level, 2);
  assert.equal(blocks[1].type, "paragraph");
  assert.equal(blocks[1].spans[0].type, "strong");
  assert.equal(blocks[2].type, "list");
  assert.equal(blocks[2].ordered, true);
  assert.equal(blocks[2].items.length, 2);
  assert.equal(blocks[3].type, "blockquote");
  assert.equal(blocks[3].spans[0].type, "tone");
  assert.equal(blocks[3].spans[0].tone, "glow");

  const unsafeLink = parseNoteInline("[click](javascript:alert(1))");
  assert.equal(unsafeLink[0].type, "text");

  const wrapped = wrapNoteSelection("hello world", 6, 11, "[glow]", "[/glow]");
  assert.equal(wrapped.insert, "[glow]world[/glow]");
  const h2Toggled = toggleLinePrefix("Title", 0, 0, "## ");
  assert.equal(h2Toggled.insert, "## Title");
  assert.equal(toggleLinePrefix("## Title", 0, 0, "## ").insert, "Title");

  const callout = parseCalloutBlocks("**Lit** ->#12\n###### small note");
  assert.equal(callout.length, 1);
  assert.equal(callout[0][0][0].bold, true);
  assert.equal(callout[0][0][2].arrow, "right");
  assert.equal(callout[0][0][2].link, "12");
  assert.equal(callout[0][1].small, true);

  assert.equal(isCalloutCardText("Title\n**Speed | 24 fps**"), true);
  const card = parseCalloutCard("Title\n**Speed | 24 fps**");
  assert.equal(card[0][1].kind, "row");
  assert.equal(card[0][1].highlight, true);
  assert.equal(fitCalloutFontSize((px) => px <= 19, 12, 30), 19);
  assert.equal(calloutToggleSmall("Line", 0, 0).insert, "###### Line");
  assert.deepEqual(tileLinkFields("[Docs](https://example.com)"), { label: "Docs", url: "https://example.com" });
  assert.throws(() => tileLinkText("Bad", "javascript:alert(1)"));

  const rows = tokenizeDirectorScript("0s: @1 walks and @2 says \"Hi\"\n\n1s: zoom\nsound: wind", (n) => n === 1);
  assert.equal(rows[0].kind, "line");
  assert.deepEqual(rows[0].tokens.map((t) => t.kind), ["time", "plain", "at", "plain", "at-unknown", "plain", "say"]);
  assert.equal(rows[1].kind, "cut");
  assert.equal(rows[3].tokens[0].kind, "key");
});

test("Seed controller history, mode transitions, digit formatting, and Run Timer stopwatch work accurately", () => {
  assert.equal(parseSeedInput("767,425_881 343200"), 767425881343200);
  assert.equal(parseSeedInput("-5"), null);
  assert.equal(parseSeedInput("abc"), null);
  assert.equal(formatSeedValue(42), "42");
  assert.equal(formatSeedValue(null), "\u2014");

  assert.equal(seedFromExecuted({ seed: [999] }), 999);
  assert.equal(seedFromExecuted({ seed: "12345" }), 12345);
  assert.equal(seedFromExecuted({}), null);

  let hist = pushSeedHistory([], 100);
  hist = pushSeedHistory(hist, 200);
  hist = pushSeedHistory(hist, 100);
  assert.deepEqual(hist, [100, 200]);

  const fakeNode = {};
  assert.equal(seedLook(fakeNode), "full");
  setSeedLook(fakeNode, "compact");
  assert.equal(seedLook(fakeNode), "compact");
  setSeedLook(fakeNode, "full");
  assert.equal(seedLook(fakeNode), "full");

  assert.equal(isRandomSeedMode("random"), true);
  assert.equal(isRandomSeedMode("randomize"), true);
  assert.equal(resolveSeedModeValue("random", ["random", "fixed"]), "random");
  assert.equal(resolveSeedModeValue("random", ["randomize", "fixed"]), "randomize");
  assert.equal(nextSeedModeChip("random", ["random", "fixed", "increment", "decrement"]), "fixed");
  assert.equal(seedControlChip("increment").text, "+1");

  const swRand = stepSeedOnModeSwitch("fixed", "random", 10, { roll: () => 555 });
  assert.deepEqual(swRand, { changed: true, seed: 555 });
  assert.deepEqual(stepSeedOnModeSwitch("fixed", "increment", 10), { changed: true, seed: 11 });
  assert.deepEqual(stepSeedOnModeSwitch("fixed", "increment", 10, { linked: true }), { changed: false, seed: 10 });
  assert.deepEqual(advanceSeedAfterQueue("increment", 10), { changed: true, seed: 11 });
  assert.deepEqual(advanceSeedAfterQueue("decrement", 0), { changed: true, seed: 0 });
  assert.deepEqual(advanceSeedAfterQueue("random", 10, { bypassed: true, roll: () => 9 }), { changed: false, seed: 10 });

  let t = createRunTimer([4.2]);
  t = startRunTimer(t, 1000);
  t = tickRunTimer(t, 13450);
  assert.equal(t.running, true);
  assert.ok(Math.abs(t.elapsed - 12.45) < 1e-6);
  t = stopRunTimer(t, 13450, "done");
  assert.equal(t.running, false);
  assert.equal(t.history[0], 12.45);
  assert.equal(t.history[1], 4.2);

  // Error / interrupted runs show elapsed outcome without polluting completed benchmark history.
  let tErr = startRunTimer(t, 20000);
  tErr = stopRunTimer(tErr, 22500, "error");
  assert.equal(tErr.outcome, "error");
  assert.equal(tErr.history.length, 2);

  assert.equal(formatTimerElapsed(12.34), "12.3 s");
  assert.equal(formatTimerElapsed(65.34), "1:05.3");
  assert.equal(formatTimerElapsed(3665), "1:01:05");
  assert.deepEqual(splitTimerDigits(12.34), { main: "12", tenths: ".3", unit: "s" });
  assert.deepEqual(splitTimerDigits(65.34), { main: "1:05", tenths: ".3", unit: "" });
  assert.equal(timerLayerScale(1.1, 176), 1.189207115002721);

  const cache = {};
  let paints = 0;
  const mk = () => ({ width: 0, height: 0, getContext: () => ({}) });
  cachedGlowLayer(cache, "k1", 100, 40, () => { paints += 1; }, mk);
  cachedGlowLayer(cache, "k1", 100, 40, () => { paints += 1; }, mk);
  cachedGlowLayer(cache, "k2", 100, 40, () => { paints += 1; }, mk);
  assert.equal(paints, 2);
});

test("Model Frames duration formulas and Float/Int wired limit resolution work accurately", () => {
  const h3_5 = computeModelFrames("MiniMax H3 / Hailuo (24 fps · 17n+5)", 5.0);
  assert.equal(h3_5.frames, 124);
  assert.equal(h3_5.fps, 24);
  assert.equal(computeModelFrames("MiniMax H3 / Hailuo (24 fps · 17n+5)", 10.0).frames, 243);
  assert.equal(computeModelFrames("MiniMax H3 / Hailuo (24 fps · 17n+5)", 15.0).frames, 362);
  assert.equal(computeModelFrames("MiniMax H3 / Hailuo (24 fps · 17n+5)", 25.0).frames, 362);
  assert.equal(computeModelFrames("Wan 2.1 / 2.2 (16 fps · 4n+1)", 5.0).frames, 81);
  assert.equal(computeModelFrames("LTX-Video / LTX-2 (24 fps · 8n+1)", 5.0).frames, 121);
  assert.equal(computeModelFrames("MiniMax Hailuo 02 (25 fps)", 6.0).frames, 150);
  assert.equal(computeModelFrames("Custom Formula", 4.0, "ceil", { fps: 30, step: 4, offset: 1, maxSeconds: 10 }).frames, 121);

  const reroute = { id: 2, type: "Reroute", outputs: [{ links: [2] }] };
  const target = {
    id: 3,
    type: "Sampler",
    inputs: [{ widget: { name: "denoise" } }],
    widgets: [{ name: "denoise", type: "number", value: 0.8, options: { min: 0, max: 1, step2: 0.05 } }],
  };
  const graph = {
    getLink: (id) => (id === 1 ? { target_id: 2, target_slot: 0 } : id === 2 ? { target_id: 3, target_slot: 0 } : null),
    getNodeById: (id) => (id === 2 ? reroute : id === 3 ? target : null),
  };
  const srcNode = { graph, outputs: [{ links: [1] }] };
  const lim = wiredLimits(srcNode, 0);
  assert.ok(lim);
  assert.equal(lim.min, 0);
  assert.equal(lim.max, 1);
  assert.equal(lim.step, 0.05);
  assert.equal(limitsLabel(lim), "0\u20131 \u00B7 denoise");

  const vfNode = { id: 10, outputs: [{ links: [55] }] };
  const h3Node = {
    id: 11,
    comfyClass: "MiniMaxH3ReferenceToVideo",
    title: "MiniMax H3 Reference to Video",
    inputs: [{ name: "prompt" }, { name: "length", type: "INT", widget: { name: "length" }, link: 55 }],
  };
  const wanNode = { id: 12, comfyClass: "WanImageToVideo", widgets: [{ name: "length", value: 81 }] };
  const hooks = findLengthHookTargets([wanNode, h3Node, vfNode], 10);
  assert.equal(hooks[0].node.id, 11);
  assert.equal(hooks[0].slotIndex, 1);
  assert.equal(hooks[1].needsConvert, true);
  const gHook = {
    getLink: (id) => (id === 55 ? { origin_id: 10, origin_slot: 0, target_id: 11, target_slot: 1 } : null),
    getNodeById: (id) => (id === 11 ? h3Node : id === 10 ? vfNode : null),
  };
  const activeHook = connectedLengthHook(vfNode, gHook);
  assert.equal(activeHook.slotName, "length");
  assert.equal(activeHook.targetTitle, "MiniMax H3 Reference to Video");
});

test("Vue Nodes 2.0 slot drift detector nudges width cleanly and stops once synced", () => {
  let slotDomTop = 240;
  let storedOut0 = [430, 114]; // stale top-right Y=14 relative to nodeY=100
  const dot = {
    dataset: { slotKey: "281-out-0" },
    getBoundingClientRect: () => ({ left: 426, top: 100 + 30 + slotDomTop - 4, width: 8, height: 8 }),
  };
  const host = {
    isConnected: true,
    dataset: {},
    offsetWidth: 340,
    style: { width: "", minWidth: "330px" },
    getBoundingClientRect: () => ({ left: 100, top: 100, width: 340, height: 320 }),
    querySelectorAll: () => [dot],
    querySelector: () => null,
  };
  const panel = { closest: () => host };
  const node = {
    pos: [100, 100],
    size: [340, 226],
    setSize(s) { this.size = [...s]; },
    getSlotPosition: () => storedOut0,
    graph: { setDirtyCanvas() {} },
  };
  assert.equal(slotPosMismatch(node, host), true);

  const prevRaf = globalThis.requestAnimationFrame;
  const widthLog = [];
  const queue = [];
  globalThis.requestAnimationFrame = (fn) => { queue.push(fn); return queue.length; };
  try {
    scheduleVueSlotSync(node, panel, { reset: true });
    assert.equal(queue.length, 1);
    queue.shift()();
    widthLog.push(host.style.width);
    while (queue.length) {
      const fn = queue.shift();
      fn();
      widthLog.push(host.style.width);
      if (host.style.width === "") storedOut0 = [430, 100 + slotDomTop];
    }
    assert.equal(widthLog[0], "341px");
    assert.equal(host.style.width, "");
    assert.deepEqual(node.size, [340, 226]);
    assert.equal(slotPosMismatch(node, host), false);
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});
