// Detects stale browser-cached JS after a pack update and refreshes modules.

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";

const PACK_URL = new URL("../", import.meta.url).href;
let notifiedVersion = null;

async function checkCache() {
  try {
    const resp = await api.fetchApi("/framecraft/pack_version");
    if (!resp.ok) return;
    const serverVersion = (await resp.json())?.version;
    const { FRAMECRAFT_JS_VERSION } = await import("../shared/index.mjs");
    if (!serverVersion || serverVersion === FRAMECRAFT_JS_VERSION || serverVersion === notifiedVersion) return;
    notifiedVersion = serverVersion;
    const modResp = await api.fetchApi("/framecraft/pack_modules");
    const modules = (await modResp.json())?.modules ?? [];
    await Promise.all(modules.slice(0, 24).map((p) => fetch(PACK_URL + p, { cache: "reload" }).catch(() => {})));
    app.extensionManager?.toast?.add?.({
      severity: "info",
      summary: "FrameCraft updated",
      detail: `FrameCraft v${serverVersion} is installed. Refresh the tab (Ctrl+Shift+R) to load the newest node faces.`,
    });
  } catch {
    // Offline or older backend: silent.
  }
}

app.registerExtension({
  name: "FrameCraft.CacheGuard",
  async setup() {
    await checkCache();
    api.addEventListener("reconnected", checkCache);
  },
});
