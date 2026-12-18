import test from "node:test";
import assert from "node:assert/strict";
import { replaceConnectedNode } from "../js/shared/graph_links.mjs";

function fixture(reject) {
  const nodes = new Map();
  const graph = {
    links: new Map(), getNodeById: id => nodes.get(id), changes: 0,
    beforeChange() { this.changes++; }, afterChange() { this.changes--; },
    add(n) { nodes.set(n.id, n); n.graph = graph; },
    remove(n) {
      for (const [id, link] of graph.links) {
        if (link.target_id === n.id || link.origin_id === n.id) {
          nodes.get(link.target_id).inputs[link.target_slot].link = null;
          graph.links.delete(id);
        }
      }
      nodes.delete(n.id);
      n.graph = null;
    },
  };
  let next = 0;
  function make(id) {
    return { id, inputs: [{name:"value", type:"INT"}], outputs:[{name:"out", type:"INT"}],
      connectSlots(output, target, input, _, options) {
        if (this.id === 5 && reject === target.id) return null;
        if (input.link != null) graph.links.delete(input.link);
        const id = options?.requestedId ?? ++next;
        input.link = id;
        const link = { id, origin_id:this.id, origin_slot:this.outputs.indexOf(output),
          target_id:target.id, target_slot:target.inputs.indexOf(input) };
        graph.links.set(id, link);
        return link;
      }
    };
  }
  const [a,old,b,c,fresh] = [1,2,3,4,5].map(make);
  for (const n of [a,old,b,c]) graph.add(n);
  a.connectSlots(a.outputs[0], old, old.inputs[0]);
  for (const n of [b,c]) old.connectSlots(old.outputs[0], n, n.inputs[0]);
  return { graph, old, fresh, nodes };
}

test("Recreate preserves both endpoints and original IDs after the second output rejects", () => {
  const { graph, old, fresh, nodes } = fixture(4);
  const before = structuredClone(graph.links);
  assert.throws(() => replaceConnectedNode(old, fresh));
  assert.deepEqual(graph.links, before);
  assert.equal(graph.changes, 0);
  assert.equal(nodes.get(2), old);
  assert.ok(!nodes.has(5));
  for (const link of before.values()) assert.equal(nodes.get(link.target_id).inputs[0].link, link.id);
});

test("Recreate skips missing or ambiguous ports without touching the graph", () => {
  for (const outputs of [[], [{name:"out",type:"INT"}, {name:"out",type:"INT"}]]) {
    const { graph, old, fresh, nodes } = fixture();
    fresh.outputs = outputs;
    assert.throws(() => replaceConnectedNode(old, fresh));
    assert.ok(!nodes.has(5));
    assert.equal(graph.links.size, 3);
  }
});

test("Recreate maps by name on a reordered replacement and keeps fan-out", () => {
  const { graph, old, fresh, nodes } = fixture();
  fresh.outputs.unshift({ name:"new", type:"INT" });
  replaceConnectedNode(old, fresh);
  assert.equal(nodes.has(2), false);
  assert.equal(graph.changes, 0);
  assert.deepEqual([...graph.links.values()].map(l => [l.origin_id,l.origin_slot,l.target_id]),
    [[1,0,5],[5,1,3],[5,1,4]]);
});

test("Recreate refuses to orphan references outside the wire table", () => {
  for (const ref of [
    { properties: { fc_switchboard: { switches: [{ nodes: ["2"] }] } } },
    { type: "FRAMECRAFT_Callout", widgets: [{ name: "text", value: "[Jump](#2)" }] },
  ]) {
    const { graph, old, fresh, nodes } = fixture();
    graph._nodes = [...nodes.values(), ref];
    const before = structuredClone(graph.links);
    assert.throws(() => replaceConnectedNode(old, fresh), /referenced/);
    assert.equal(nodes.get(2), old);
    assert.deepEqual(graph.links, before);
  }
});
