import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";

app.registerExtension({
  name: "FrameCraft.SecondCopyNotice",
  async setup() {
    try {
      const resp = await api.fetchApi("/framecraft/second_copy");
      if (!resp.ok) return;
      const notices = await resp.json();
      for (const item of notices || []) {
        app.extensionManager?.toast?.add?.({
          severity: "warn",
          summary: item.summary || "FrameCraft duplicate install",
          detail: item.detail || "",
          life: 12000,
        });
      }
    } catch {
      // Best-effort warning only.
    }
  },
});
