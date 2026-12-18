import test from "node:test";
import assert from "node:assert/strict";
import * as frames from "../js/shared/video_frames_math.mjs";
import { linkSlots } from "../js/shared/graph_links.mjs";
import { holdNodeMinWidth, scheduleVueSlotSync } from "../js/shared/panel_layout.mjs";
import { planWidgetRestore, widgetsToDict } from "../js/shared/kv_store.mjs";

const h3 = "MiniMax H3 / Hailuo (24 fps · 17n+5)";

test("a typed duration survives display, save and two restores without moving to a different frame", () => {
  for (const [seconds, expected] of [[5.52, 124], [5.521, 141], [5, 124], [15, 362]]) {
    let value = seconds;
    for (let pass = 0; pass < 3; pass++) {
      const info = frames.computeModelFrames(h3, value);
      assert.equal(info.frames, expected);
      assert.equal(info.seconds, seconds);
      const widgets = [{ name: "seconds", type: "number", value: info.seconds }];
      const json = JSON.parse(JSON.stringify(widgetsToDict(widgets)));
      value = planWidgetRestore(widgets, json).assignments[0].value;
    }
  }
});

test("all H3 snap modes preserve millisecond input across the slider range", () => {
  for (const mode of ["nearest", "ceil", "floor"]) {
    for (let ms = 500; ms <= 15000; ms++) {
      const info = frames.computeModelFrames(h3, ms / 1000, mode);
      assert.equal(info.seconds, ms / 1000);
      assert.equal(frames.computeModelFrames(h3, info.seconds, mode).frames, info.frames);
    }
  }
});

function fixture() {
  const links = new Map();
  const nodes = new Map();
  const graph = { nodes: [], links, getNodeById: id => nodes.get(String(id)) };
  const source = { graph, id: "526", outputs: [{ name: "frames", type: "INT", links: [120, 121] }] };
  nodes.set(source.id, source);
  const targets = [280, 543].map((id, i) => {
    const target = {
      id: String(id), graph, title: "Same title",
      inputs: [{ name: "length", type: "INT", widget: { name: "length" }, link: 120 + i }],
      widgets: [{ name: "length", type: "number", value: i ? 362 : 124, options: { min: 5, max: 3600 } }],
    };
    nodes.set(target.id, target);
    links.set(120 + i, { id: 120 + i, origin_id: 526, origin_slot: 0, target_id: id, target_slot: 0 });
    return target;
  });
  return { graph, links, source, targets };
}

test("enumerate both length links, ignore duplicates, stale links and other slots, never overwrite on read", () => {
  const { source, targets, links } = fixture();
  source.outputs[0].links.push(121, 122);
  const read = () => frames.connectedLengthHooks(source).map(h => [h.target.id, h.widget.value]);
  assert.deepEqual(read(), [["280", 124], ["543", 362]]);
  source.outputs[0].links.reverse();
  assert.deepEqual(read(), [["543", 362], ["280", 124]]);
  links.get(120).origin_slot = 1;
  assert.deepEqual(read(), [["543", 362]]);
  targets[1].inputs[0].link = 800;
  assert.deepEqual(read(), []);
});

test("target discovery requires a compatible count, never an IMAGE frames input or a shadowed widget", () => {
  const bad = ["IMAGE", "FLOAT", "STRING"].map((type, id) => ({
    id, inputs: [{ name: "frames", type }], widgets: [{ name: "frames", value: 40 }],
  }));
  const valid = { id: 4, inputs: [{ name: "frames", type: "IMAGE" }, { name: "frame_count", type: "INT" }] };
  const other = { id: 5, widgets: [{ name: "length", type: "text", value: "81" }] };
  assert.deepEqual(frames.findLengthHookTargets([...bad, valid, other]).map(t => t.slotIndex), [1]);
});

test("native link discovery handles multiple inputs on one target, missing links and shared IDs across graphs", () => {
  const { source, targets: [target], links } = fixture();
  source.getOutputNodes = () => [target, target];
  const second = { name: "num_frames", type: "INT" };
  target.inputs.push(second, { name: "other", type: "INT" });
  target.getInputLink = index => links.get(120 + index);
  Object.defineProperty(second, "link", { get: () => assert.fail("deprecated slot link read") });
  Object.assign(links.get(121), { target_id: 280, target_slot: 1 });
  const slots = () => frames.connectedLengthHooks(source).map(h => h.slotName);
  assert.deepEqual(slots(), ["length", "num_frames"]);
  links.delete(121);
  assert.deepEqual(slots(), ["length"]);
  target.graph = {};
  assert.deepEqual(slots(), []);
});

test("onlyIfFree preserves occupied inputs, honors host veto, and never falls back to manual link writes", () => {
  const { source, targets: [target], links } = fixture();
  const wire = () => linkSlots(source, 0, target, 0, { onlyIfFree: true });
  target.disconnectInput = () => assert.fail("must never disconnect");
  source.connectSlots = () => assert.fail("must never replace");
  assert.equal(wire(), null);
  target.inputs[0].link = null;
  target.isInputConnected = () => true;
  assert.equal(wire(), null);
  target.isInputConnected = () => false;
  source.connectSlots = () => null;
  assert.equal(wire(), null);
  source.connectSlots = (out, node, input) => {
    assert.equal(out, source.outputs[0]);
    assert.equal(node, target);
    assert.equal(input, target.inputs[0]);
    input.link = 120;
    return links.get(120);
  };
  assert.equal(wire(), links.get(120));
  target.graph = {};
  target.inputs[0].link = null;
  assert.equal(wire(), null);
});

test("removal cancels panel timers and observers and reverses a pending slot width adjustment", (t) => {
  const pending = new Map();
  const observers = new Set();
  const fake = (key, value) => {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
    globalThis[key] = value;
  };
  let id = 0;
  for (const key of ["requestAnimationFrame", "setTimeout"]) {
    fake(key, fn => { pending.set(id, fn); return id++; });
  }
  for (const key of ["cancelAnimationFrame", "clearTimeout"]) fake(key, k => pending.delete(k));
  fake("ResizeObserver", class {
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  });
  const rect = () => ({ width: 330, height: 20, left: 0, top: 0 });
  const host = {
    isConnected: true, style: { width: "330px" }, offsetWidth: 330, getBoundingClientRect: rect,
    querySelector: () => ({}),
    querySelectorAll: () => [{ dataset: { slotKey: "526-out-0" }, getBoundingClientRect: rect }],
  };
  const panel = { closest: () => host };
  const node = { pos: [0, 0], size: [330, 200], getSlotPosition: () => [0, 0] };
  const controller = new AbortController();
  holdNodeMinWidth({ node, element: panel }, 330, { signal: controller.signal });
  const firstFrame = pending.get(0);
  pending.delete(0);
  firstFrame();
  assert.equal(host.style.width, "331px");
  assert.equal(observers.size, 2);
  node.onRemoved();
  controller.abort();
  scheduleVueSlotSync(node, panel);
  assert.equal(host.style.width, "330px");
  assert.equal(observers.size, 0);
  assert.equal(pending.size, 0);
});
