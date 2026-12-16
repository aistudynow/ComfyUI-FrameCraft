// Universal name-keyed widget serialization for every FrameCraft node.

import { app } from "../../../scripts/app.js";
import { chainCallback, isFrameCraftNode } from "../shared/index.mjs";
import { captureWidgetDefaults, planWidgetRestore, widgetsToDict } from "../shared/kv_store.mjs";

app.registerExtension({
  name: "FrameCraft.KVStore",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (!String(nodeData?.name || "").startsWith("FRAMECRAFT_")) return;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      this.__fcDefaults ??= captureWidgetDefaults(this.widgets);
    });

    chainCallback(nodeType.prototype, "onSerialize", function (info) {
      if (!info || !isFrameCraftNode(this) || !Array.isArray(this.widgets)) return;
      try {
        info.widgets_values = widgetsToDict(this.widgets);
      } catch {
        // Keep positional array on fallback.
      }
    });

    chainCallback(nodeType.prototype, "onConfigure", function (info) {
      if (!isFrameCraftNode(this)) return;
      try {
        const plan = planWidgetRestore(this.widgets, info?.widgets_values, this.__fcDefaults);
        for (const { name, value } of plan.assignments) {
          const w = this.widgets?.find((item) => item.name === name);
          if (w) w.value = value;
        }
      } catch (err) {
        console.warn("[FrameCraft] Widget restore fallback:", err);
      }
    });
  },
});
