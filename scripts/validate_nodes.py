#!/usr/bin/env python
"""Offline node contract validator for ComfyUI-FrameCraft."""

from __future__ import annotations

import ast
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from registry_contract import class_mapping_keys, mapping_problems, module_list, scanned_python_files

PUBLIC_NODE_IDS = {
    "FRAMECRAFT_AlignImage",
    "FRAMECRAFT_AlphaCutout",
    "FRAMECRAFT_Callout",
    "FRAMECRAFT_CanvasSize",
    "FRAMECRAFT_CloseTabs",
    "FRAMECRAFT_ColorTransfer",
    "FRAMECRAFT_CompareStudio",
    "FRAMECRAFT_DetailRestore",
    "FRAMECRAFT_DirectorPrompt",
    "FRAMECRAFT_EditGuard",
    "FRAMECRAFT_EditRestore",
    "FRAMECRAFT_EveryNthFrame",
    "FRAMECRAFT_FilmGrain",
    "FRAMECRAFT_FlashVSR",
    "FRAMECRAFT_FloatConstant",
    "FRAMECRAFT_FrameInterpolate",
    "FRAMECRAFT_FreeMemory",
    "FRAMECRAFT_ImageFolder",
    "FRAMECRAFT_ImageResize",
    "FRAMECRAFT_ImageSize",
    "FRAMECRAFT_ImageToolbox",
    "FRAMECRAFT_ImageTransform",
    "FRAMECRAFT_InpaintCrop",
    "FRAMECRAFT_InpaintStitch",
    "FRAMECRAFT_IntConstant",
    "FRAMECRAFT_Krea2Encode",
    "FRAMECRAFT_Krea2OutpaintPatch",
    "FRAMECRAFT_LaMaInpaint",
    "FRAMECRAFT_LayoutCanvas",
    "FRAMECRAFT_LinkTile",
    "FRAMECRAFT_LoadAudio",
    "FRAMECRAFT_LoadExtendImage",
    "FRAMECRAFT_LoadImage",
    "FRAMECRAFT_LoadVideo",
    "FRAMECRAFT_LoraStack",
    "FRAMECRAFT_MaskRefine",
    "FRAMECRAFT_MathExpression",
    "FRAMECRAFT_MergeBatches",
    "FRAMECRAFT_NoteTile",
    "FRAMECRAFT_PauseShot",
    "FRAMECRAFT_PhotoCamera",
    "FRAMECRAFT_PickFrame",
    "FRAMECRAFT_PromptLines",
    "FRAMECRAFT_PromptMask",
    "FRAMECRAFT_PromptMatrix",
    "FRAMECRAFT_RealignSource",
    "FRAMECRAFT_RunTimer",
    "FRAMECRAFT_SaveImage",
    "FRAMECRAFT_SaveVideo",
    "FRAMECRAFT_Seed",
    "FRAMECRAFT_ShowText",
    "FRAMECRAFT_SplitBatch",
    "FRAMECRAFT_StepPreview",
    "FRAMECRAFT_StrengthCurve",
    "FRAMECRAFT_Switchboard",
    "FRAMECRAFT_TextConstant",
    "FRAMECRAFT_TileMerge",
    "FRAMECRAFT_TileSplit",
    "FRAMECRAFT_TouchMask",
    "FRAMECRAFT_VideoFrames",
    "FRAMECRAFT_VideoTransformClip",
    "FRAMECRAFT_VideoTransformFrame",
    "FRAMECRAFT_WorkflowNote",
}

PACK_SUFFIX = " \u25c8"


def display_names(source: str) -> dict[str, str | None]:
    tree = ast.parse(source)
    for node in tree.body:
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id == "NODE_DISPLAY_NAME_MAPPINGS"
            and isinstance(node.value, ast.Dict)
        ):
            return {
                k.value: v.value if isinstance(v, ast.Constant) else None
                for k, v in zip(node.value.keys, node.value.values)
                if isinstance(k, ast.Constant) and isinstance(k.value, str)
            }
    return {}


def main() -> int:
    errors: list[str] = []
    for path in scanned_python_files(ROOT):
        label = path.relative_to(ROOT).as_posix()
        try:
            compile(path.read_bytes(), label, "exec", dont_inherit=True)
        except Exception as exc:
            errors.append(f"compile error in {label}: {exc}")

    node_files = sorted((ROOT / "nodes").glob("node_*.py"))
    keys_by_mod: dict[str, set[str]] = {}
    display_by_key: dict[str, str | None] = {}
    for path in node_files:
        src = path.read_text(encoding="utf-8")
        errors.extend(mapping_problems(src, path.name))
        keys = class_mapping_keys(src)
        for k in keys:
            for prev_mod, prev_keys in keys_by_mod.items():
                if k in prev_keys:
                    errors.append(f"duplicate key {k} in {prev_mod} and {path.name}")
        keys_by_mod[path.name] = keys
        display_by_key.update(display_names(src))

    listed = module_list((ROOT / "__init__.py").read_text(encoding="utf-8"))
    on_disk = {p.stem for p in node_files}
    if listed is None:
        errors.append("__init__.py: NODE_MODULES must be a list literal")
    else:
        for missing in sorted(listed - on_disk):
            errors.append(f"__init__.py lists missing module {missing}")
        for orphan in sorted(on_disk - listed):
            errors.append(f"nodes/{orphan}.py is missing from NODE_MODULES in __init__.py")

    found_keys = set().union(*keys_by_mod.values()) if keys_by_mod else set()
    for missing in sorted(PUBLIC_NODE_IDS - found_keys):
        errors.append(f"missing public node ID: {missing}")
    for extra in sorted(found_keys - PUBLIC_NODE_IDS):
        errors.append(f"unlisted mapping key: {extra}")

    for key in sorted(PUBLIC_NODE_IDS & display_by_key.keys()):
        name = display_by_key[key]
        if not (isinstance(name, str) and name.endswith(PACK_SUFFIX)):
            errors.append(f"{key}: display name {ascii(name)} must end with {ascii(PACK_SUFFIX)}")

    for key in sorted(PUBLIC_NODE_IDS):
        if not (ROOT / "js" / "docs" / f"{key}.md").is_file():
            errors.append(f"{key}: missing help file js/docs/{key}.md")

    for err in errors:
        print(f"ERROR: {err}")
    if errors:
        return 1
    print(f"OK - {len(node_files)} node modules ({len(found_keys)} nodes) validated cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
