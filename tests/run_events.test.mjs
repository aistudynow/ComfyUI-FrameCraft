import assert from "node:assert/strict";
import test from "node:test";
import { observeRun } from "../js/shared/run_events.mjs";

function harness() {
  const api = new EventTarget();
  const node = { id: "7", graph: { id: "ours", getNodeById: () => node } };
  const controller = new AbortController();
  const states = [], previews = [];
  const current = observeRun(api, node, controller.signal, s => states.push(s), b => previews.push(b));
  const send = (type, detail) => api.dispatchEvent(new CustomEvent(type, { detail }));
  return { states, previews, node, controller, current, send };
}
const ours = { prompt_id:"A", workflow_id:"ours" };

test("job identity, stale frames, duplicate starts and terminal outcomes", () => {
  const { states, previews, send, current, node } = harness();
  send("execution_start", { prompt_id:"A" });
  assert.equal(current(), null);
  send("execution_start", ours);
  send("execution_start", ours);
  send("execution_start", { prompt_id:"B", workflow_id:"theirs" });
  send("execution_success", { prompt_id:"B" });
  send("execution_error", { prompt_id:"A", workflow_id:"theirs" });
  send("b_preview_with_metadata", { jobId:"B", blob:1 });
  send("b_preview_with_metadata", { jobId:"A", workflowId:"theirs", blob:2 });
  send("b_preview_with_metadata", { jobId:"A", workflowId:"ours", blob:3 });
  assert.deepEqual(previews, [3]);
  assert.deepEqual(states, ["Run unavailable", "Running"]);
  assert.equal(current(), "A");
  send("execution_interrupted", ours);
  assert.equal(current(), null);
  assert.equal(states.at(-1), "Interrupted");
  send("execution_start", ours);
  node.graph.id = "other";
  assert.equal(current(), null);
});

test("cache hits and reconnects cannot finish the timer as successful runs", () => {
  const { states, send, current, controller } = harness();
  send("execution_start", ours);
  send("execution_cached", { ...ours, nodes:["1"] });
  send("executed", { ...ours, node:"1" });
  send("execution_success", ours);
  send("execution_start", { ...ours, prompt_id:"B" });
  send("reconnecting");
  send("reconnected");
  send("execution_success", { prompt_id:"B" });
  controller.abort();
  send("execution_start", ours);
  assert.deepEqual(states, ["Running", "Cached", "Running", "Reconnecting", "Run unavailable"]);
  assert.equal(current(), null);
});

test("partially cached graph with fresh work finishes normally", () => {
  const { states, send } = harness();
  send("execution_start", ours);
  send("execution_cached", { ...ours, nodes:["1"] });
  send("executed", { ...ours, node:"2" });
  send("execution_success", ours);
  assert.equal(states.at(-1), "Finished");
});
