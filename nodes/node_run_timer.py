"""Run Timer ◈ — live stopwatch and recent benchmark strip on canvas."""

from __future__ import annotations


class FrameCraftRunTimer:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Canvas stopwatch that times queued runs live, stores recent elapsed benchmarks with the workflow, "
        "and works without wires."
    )
    SEARCH_ALIASES = ["run timer", "stopwatch", "benchmark", "elapsed time", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"

    def noop(self):
        return ()


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_RunTimer": FrameCraftRunTimer}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_RunTimer": "Run Timer ◈"}
