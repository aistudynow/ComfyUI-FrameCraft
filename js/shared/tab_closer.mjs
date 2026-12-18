// Pure workflow-tab discovery and force-close logic for FrameCraft.
// Zero ComfyUI or DOM globals imported directly so Node tests can pass mocks cleanly.

const TAB_CONTAINER_SELECTOR = [
  ".workflow-tabs",
  '[class*="WorkflowTabs"]',
  '[class*="workflow-tabs"]',
  '[data-testid="workflow-tabs"]',
].join(",");

const TAB_ITEM_SELECTOR = [
  '[role="tab"]',
  ".p-togglebutton",
  '[class*="workflow-tab"]',
  "[data-workflow-id]",
  "[data-workflow]",
].join(",");

export function normalizeTabOptions({ scope = "all_tabs", forceDiscard = true } = {}) {
  return {
    scope: scope === "keep_active" ? "keep_active" : "all_tabs",
    forceDiscard: forceDiscard !== false,
  };
}

function sameWorkflow(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.key && b.key && a.key === b.key) return true;
  if (a.path && b.path && a.path === b.path) return true;
  return false;
}

function resolvePiniaStore(doc, name) {
  try {
    const mount = doc?.querySelector?.("#vue-app, #app");
    const pinia = mount?.__vue_app__?.config?.globalProperties?.$pinia;
    return pinia?._s?.get?.(name) ?? null;
  } catch {
    return null;
  }
}

export function resolveWorkflowManagers({
  appObj,
  doc = typeof document !== "undefined" ? document : null,
} = {}) {
  const candidates = [];
  const seen = new Set();
  const push = (m) => {
    if (m && typeof m === "object" && !seen.has(m)) {
      seen.add(m);
      candidates.push(m);
    }
  };

  push(appObj?.extensionManager?.workflow);
  push(appObj?.workflowManager);
  push(resolvePiniaStore(doc, "workflow"));

  return candidates;
}

export function readOpenWorkflows(mgr) {
  const raw = mgr?.openWorkflows ?? [];
  return Array.isArray(raw) ? [...raw] : [...raw];
}

export function selectTabsToClose(workflows, activeWorkflow, scope = "all_tabs") {
  const list = Array.isArray(workflows) ? workflows : [...(workflows ?? [])];
  const unique = [];
  const seen = new Set();
  for (const wf of list) {
    if (!wf || seen.has(wf)) continue;
    seen.add(wf);
    unique.push(wf);
  }

  const others = unique.filter((wf) => !sameWorkflow(wf, activeWorkflow));
  if (scope === "keep_active") return activeWorkflow ? others : [];

  // Close background tabs first so closing the active tab happens once at the end.
  const active = unique.filter((wf) => sameWorkflow(wf, activeWorkflow));
  return [...others, ...active];
}

function queryDomTabs(doc) {
  if (!doc?.querySelectorAll) return [];
  const containers = [...doc.querySelectorAll(TAB_CONTAINER_SELECTOR)];
  const tabs = [];
  const seen = new Set();
  for (const box of containers) {
    const items = [...box.querySelectorAll(TAB_ITEM_SELECTOR)];
    for (const item of items) {
      if (!seen.has(item)) {
        seen.add(item);
        tabs.push(item);
      }
    }
  }
  return tabs;
}

export function getOpenTabInfo({
  appObj,
  doc = typeof document !== "undefined" ? document : null,
} = {}) {
  for (const mgr of resolveWorkflowManagers({ appObj, doc })) {
    try {
      const list = readOpenWorkflows(mgr);
      if (list.length > 0 || mgr?.activeWorkflow) {
        const active = mgr?.activeWorkflow ?? mgr?.active ?? null;
        return {
          count: Math.max(list.length, active ? 1 : 0),
          activeTitle: active?.filename ?? active?.path ?? active?.name ?? "",
          source: "store",
        };
      }
    } catch {
      // Try next manager.
    }
  }
  const domTabs = queryDomTabs(doc);
  return { count: domTabs.length, activeTitle: "", source: domTabs.length ? "dom" : "none" };
}

const closing = new WeakSet();

export async function forceCloseComfyTabs({
  appObj, doc, win = globalThis.window, scope = "all_tabs", forceDiscard = true,
  isCurrent = () => true,
} = {}) {
  const opts = normalizeTabOptions({ scope, forceDiscard });
  let closedCount = 0, targetCount = 0, remainingCount = 0;
  let locked = null;
  const result = (reason = "") => ({
    closedCount, skippedCount: targetCount - closedCount, remainingCount,
    mode: locked ? "store" : "none", reason,
  });
  const unavailable = "Use the workflow tab’s Close button.";
  const changed = "Workflow changed. Check tabs and retry.";
  try {
    const mgr = resolveWorkflowManagers({ appObj, doc }).find(m => m.openWorkflows != null);
    if (!mgr) return result(unavailable);
    const read = () => readOpenWorkflows(mgr);
    const current = () => mgr.activeWorkflow ?? mgr.active;
    const active = current();
    let expected = read();
    remainingCount = expected.length;
    const targets = selectTabsToClose(expected, active, opts.scope);
    targetCount = targets.length;
    if (!active || !expected.includes(active) || closing.has(mgr)) return result(unavailable);
    // Pin both reference and path. A rename can mutate the same object in place.
    const keys = new Map(expected.map(w => [w, [w.key, w.path]]));
    const matches = (tabs, list) => tabs.length === list.length && list.every(w =>
      tabs.includes(w) && keys.get(w)?.[0] === w.key && keys.get(w)?.[1] === w.path);
    const stable = () => isCurrent() && current() === active && matches(read(), expected);
    if (keys.size !== expected.length ||
        expected.some(w => expected.some(other => other !== w && sameWorkflow(w, other)))) {
      return result(unavailable);
    }
    closing.add(mgr);
    locked = mgr;
    const command = appObj?.extensionManager?.command;
    for (const wf of targets) {
      if (!stable()) return result(changed);
      if (wf === active && !opts.forceDiscard) {
        // Only the native command goes through the host's save/discard/cancel service.
        if (!command?.execute) return result(unavailable);
        await command.execute("Workspace.CloseWorkflow");
      } else {
        if (!mgr.closeWorkflow) return result(unavailable);
        if (wf === active) {
          // The store alone can unload the visible graph. First open a verified replacement.
          if (!command?.execute) return result(unavailable);
          await command.execute("Comfy.NewBlankWorkflow");
          const replacement = current();
          const open = read();
          if (!replacement || keys.has(replacement) || !open.includes(replacement) ||
              !matches(open.filter(w => w !== replacement), expected)) return result(changed);
        } else if (!opts.forceDiscard) {
          // Workspace.CloseWorkflow can only target the active tab. Require an
          // explicit native browser decision for each background tab instead.
          if (typeof win?.confirm !== "function") return result(unavailable);
          const name = wf.filename || wf.name || "this background workflow";
          if (win.confirm(`Close ${name} and discard unsaved changes? Cancel to stop and save first.`) !== true) {
            return result("Cancelled.");
          }
          if (!stable()) return result(changed);
        }
        if (await mgr.closeWorkflow(wf) === false) return result(unavailable);
      }
      const after = read();
      remainingCount = after.length;
      if (after.some(open => sameWorkflow(open, wf))) return result("Close cancelled or unavailable.");
      closedCount++;
      expected = expected.filter(open => open !== wf);
    }
    return result();
  } catch {
    return result(unavailable);
  } finally {
    if (locked) closing.delete(locked);
  }
}
