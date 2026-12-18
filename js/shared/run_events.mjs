// Only route events stamped for this graph. A bare Blob or a queue notification
// without a prompt ID is insufficient evidence for a targeted action.
export function observeRun(api, node, signal, onState, onPreview) {
  const listen = (type, fn) => api.addEventListener(type, e => fn(e.detail), { signal });
  let run = null;
  let reconnecting = false;
  const workflow = () => (node.graph?.rootGraph ?? node.graph)?.id;
  const current = () => !signal.aborted && run && workflow() === run.workflow &&
    node.graph?.getNodeById?.(node.id) === node ? run.id : null;
  const matches = d => current() && d?.prompt_id === run.id &&
    (!d.workflow_id || d.workflow_id === run.workflow);
  const end = status => {
    run = null;
    onState(status);
  };
  listen("execution_start", d => {
    if (!d?.prompt_id || !d.workflow_id || !workflow()) {
      if (!run) end("Run unavailable");
      return;
    }
    if (d.workflow_id !== workflow() || d.prompt_id === current()) return;
    if (node.graph?.getNodeById?.(node.id) !== node) return;
    reconnecting = false;
    run = { id: d.prompt_id, workflow: d.workflow_id, cached: false, executed: false };
    onState("Running");
  });
  listen("execution_cached", d => {
    if (matches(d) && d.nodes?.length) run.cached = new Set(d.nodes.map(String));
  });
  for (const event of ["executed", "progress"]) {
    listen(event, d => {
      if (matches(d) && d.node != null && !(run.cached && run.cached.has(String(d.node)))) {
        run.executed = true;
      }
    });
  }
  for (const [event, label] of [["execution_success", "Finished"], ["execution_error", "Failed"],
    ["execution_interrupted", "Interrupted"]]) {
    listen(event, d => {
      if (matches(d)) end(label === "Finished" && run.cached && !run.executed ? "Cached" : label);
    });
  }
  listen("reconnecting", () => {
    if (!run) return;
    reconnecting = true;
    end("Reconnecting");
  });
  listen("reconnected", () => {
    if (reconnecting) end("Run unavailable");
    reconnecting = false;
  });
  if (onPreview) listen("b_preview_with_metadata", d => {
    if (current() && d?.jobId === run.id && (!d.workflowId || d.workflowId === run.workflow)) {
      run.executed = true;
      onPreview(d.blob);
    }
  });
  return current;
}
