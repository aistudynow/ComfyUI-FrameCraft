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

const CLOSE_BTN_SELECTOR = [
  '[data-testid="close-workflow-button"]',
  ".close-button",
  'button[aria-label*="Close" i]',
  'button[title*="Close" i]',
  '[data-testid*="close"]',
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
  const raw = mgr?.openWorkflows ?? mgr?.workflows ?? [];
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
  if (scope === "keep_active") return others;

  // Close background tabs first so closing the active tab happens once at the end.
  const active = unique.filter((wf) => sameWorkflow(wf, activeWorkflow));
  return [...others, ...active];
}

function prepareForceDiscard(wf, mgr, forceDiscard, doc) {
  if (!forceDiscard) return;
  try {
    if (wf && "isModified" in wf) wf.isModified = false;
  } catch {
    // Ignore read-only workflow objects.
  }
  try {
    mgr?.removeDraft?.(wf);
  } catch {
    // Ignore if manager has no draft helper.
  }
  if (typeof wf?.path === "string") {
    try {
      resolvePiniaStore(doc, "workflowDraft")?.removeDraft?.(wf.path);
    } catch {
      // Ignore if Pinia draft store is unavailable.
    }
  }
  try {
    wf?.removeDraft?.();
  } catch {
    // Ignore.
  }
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

function isDomTabActive(el) {
  if (!el) return false;
  if (el.getAttribute?.("aria-selected") === "true") return true;
  if (el.getAttribute?.("aria-pressed") === "true") return true;
  if (el.getAttribute?.("data-p-active") === "true") return true;
  if (el.dataset?.active === "true" || el.dataset?.state === "active") return true;
  const cls = el.classList;
  if (cls?.contains?.("p-togglebutton-checked") || cls?.contains?.("active")) return true;
  return false;
}

function closeViaDomTabs({ doc, win, scope, forceDiscard }) {
  const tabs = queryDomTabs(doc);
  if (!tabs.length) return 0;
  const targets = [];
  const activeTabs = [];
  for (const tab of tabs) {
    if (isDomTabActive(tab)) activeTabs.push(tab);
    else targets.push(tab);
  }
  if (scope === "all_tabs") targets.push(...activeTabs);

  let closed = 0;
  const dispatchShift = (type) => {
    if (!forceDiscard || !win?.KeyboardEvent) return;
    try {
      win.dispatchEvent(new win.KeyboardEvent(type, { key: "Shift", code: "ShiftLeft", shiftKey: true, bubbles: true }));
    } catch {
      // Ignore synthetic key failures.
    }
  };

  dispatchShift("keydown");
  try {
    for (const tab of targets) {
      const btn = tab.querySelector?.(CLOSE_BTN_SELECTOR);
      if (!btn) continue;
      if (win?.MouseEvent) {
        btn.dispatchEvent?.(new win.MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: forceDiscard }));
      } else {
        btn.click?.();
      }
      closed += 1;
    }
  } finally {
    dispatchShift("keyup");
  }
  return closed;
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

export async function forceCloseComfyTabs({
  appObj,
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  scope = "all_tabs",
  forceDiscard = true,
} = {}) {
  const opts = normalizeTabOptions({ scope, forceDiscard });
  let closedCount = 0;
  let remainingCount = 0;
  let blanked = false;
  let usedMode = "none";

  const managers = resolveWorkflowManagers({ appObj, doc });
  for (const mgr of managers) {
    if (typeof mgr?.closeWorkflow !== "function") continue;
    const before = readOpenWorkflows(mgr);
    if (!before.length) continue;

    usedMode = "store";
    const active = mgr?.activeWorkflow ?? mgr?.active ?? null;
    const targets = selectTabsToClose(before, active, opts.scope);
    const closedSet = [];

    for (const wf of targets) {
      prepareForceDiscard(wf, mgr, opts.forceDiscard, doc);
      try {
        await mgr.closeWorkflow(wf, { warnIfUnsaved: !opts.forceDiscard });
        closedSet.push(wf);
      } catch {
        // Continue closing remaining tabs even if one handler rejects.
      }
    }

    let after = readOpenWorkflows(mgr);
    const survivors = closedSet.filter((wf) => after.some((open) => sameWorkflow(open, wf)));
    closedCount = Math.max(0, targets.length - survivors.length);

    // When all_tabs removes every workflow (leaving openWorkflows empty) or when the active
    // final tab could not be closed directly, reset cleanly onto one blank workflow canvas.
    const needsBlank =
      opts.scope === "all_tabs" &&
      opts.forceDiscard &&
      (after.length === 0 || (after.length <= 1 && survivors.length > 0 && sameWorkflow(after[0], active)));
    if (needsBlank) {
      try {
        if (typeof appObj?.extensionManager?.command?.execute === "function") {
          await appObj.extensionManager.command.execute("Comfy.NewBlankWorkflow");
          blanked = true;
        } else if (typeof appObj?.graph?.clear === "function") {
          appObj.graph.clear();
          appObj?.canvas?.setDirty?.(true, true);
          blanked = true;
        }
      } catch {
        if (typeof appObj?.graph?.clear === "function") {
          appObj.graph.clear();
          appObj?.canvas?.setDirty?.(true, true);
          blanked = true;
        }
      }
      after = readOpenWorkflows(mgr);
    }

    remainingCount = after.length;
    if (closedCount > 0 || blanked || opts.scope === "keep_active" && targets.length === 0) {
      return { closedCount, remainingCount, blanked, mode: usedMode };
    }
  }

  // DOM tab-strip fallback when store API is missing closeWorkflow or yielded no closures.
  const domClosed = closeViaDomTabs({ doc, win, scope: opts.scope, forceDiscard: opts.forceDiscard });
  if (domClosed > 0) {
    return {
      closedCount: domClosed,
      remainingCount: Math.max(0, queryDomTabs(doc).length),
      blanked: false,
      mode: "dom",
    };
  }

  if (opts.scope === "all_tabs" && opts.forceDiscard && typeof appObj?.graph?.clear === "function") {
    appObj.graph.clear();
    appObj?.canvas?.setDirty?.(true, true);
    blanked = true;
    usedMode = "clear";
  }

  return { closedCount, remainingCount, blanked, mode: usedMode };
}
