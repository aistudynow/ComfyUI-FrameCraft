"""Ensure only one installed copy of FrameCraft activates in ComfyUI."""

from __future__ import annotations

import os
from ._pyproject import read_project

PACK_NAME = "framecraft-nodes"
_GUARD_FILE = os.path.join("nodes", "_single_copy.py")
NOTICE_ROUTE = "/framecraft/second_copy"


def _read_pack(folder: str) -> dict | None:
    project = read_project(os.path.join(folder, "pyproject.toml"))
    if project.get("name") != PACK_NAME:
        return None
    if not os.path.isfile(os.path.join(folder, "__init__.py")):
        return None
    version = project.get("version")
    return {
        "folder": folder,
        "version": version if isinstance(version, str) else "0.0.0",
        "guarded": os.path.isfile(os.path.join(folder, _GUARD_FILE)),
    }


def _version_key(version: str) -> tuple[int, ...]:
    parts: list[int] = []
    for part in str(version).split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        parts.append(int(digits) if digits else -1)
    return tuple(parts)


def find_copies(own_folder: str, roots: list[str]) -> list[dict]:
    own = os.path.realpath(own_folder)
    seen = {own}
    copies = [_read_pack(own) or {"folder": own, "version": "0.0.0", "guarded": True}]
    for root in roots:
        try:
            names = sorted(os.listdir(root))
        except OSError:
            continue
        for name in names:
            if name.endswith(".disabled") or name.startswith("."):
                continue
            folder = os.path.realpath(os.path.join(root, name))
            if folder in seen or not os.path.isdir(folder):
                continue
            seen.add(folder)
            pack = _read_pack(folder)
            if pack:
                copies.append(pack)
    return copies


def pick_copy(copies: list[dict]) -> dict:
    unguarded = [c for c in copies if not c["guarded"]]
    pool = unguarded or copies
    return max(pool, key=lambda c: (_version_key(c["version"]), c["folder"]))


def other_copy_that_loads(own_folder: str, roots: list[str] | None = None) -> dict | None:
    if roots is None:
        try:
            import folder_paths
            roots = list(folder_paths.get_folder_paths("custom_nodes"))
        except Exception:
            return None
    roots = list(dict.fromkeys(os.path.realpath(r) for r in roots))
    copies = find_copies(own_folder, roots)
    if len(copies) < 2:
        return None
    chosen = pick_copy(copies)
    return None if chosen["folder"] == os.path.realpath(own_folder) else chosen


def second_copy_notice(own_folder: str, own_version: str, other: dict) -> dict:
    own = os.path.basename(os.path.realpath(own_folder))
    used = os.path.basename(other["folder"])
    older = _version_key(other["version"]) < _version_key(own_version)
    if older:
        summary = "FrameCraft: an older copy is loading"
        detail = (
            f"ComfyUI loaded FrameCraft v{other['version']} from custom_nodes/{used} "
            f"instead of v{own_version} in custom_nodes/{own}. Delete custom_nodes/{used} "
            "and restart ComfyUI."
        )
    else:
        summary = "FrameCraft is installed twice"
        detail = (
            f"FrameCraft is present in custom_nodes/{used} (v{other['version']}) and "
            f"custom_nodes/{own} (v{own_version}). Remove custom_nodes/{own} and restart."
        )
    return {"summary": summary, "detail": detail, "older": older}


def register_second_copy_notice(notice: dict, prompt_server=None) -> bool:
    if prompt_server is None:
        try:
            from server import PromptServer
            prompt_server = PromptServer.instance
        except Exception:
            return False
    notices = getattr(prompt_server, "_framecraft_second_copy_notices", None)
    if notices is not None:
        notices.append(notice)
        return True
    notices = [notice]
    prompt_server._framecraft_second_copy_notices = notices
    from aiohttp import web

    @prompt_server.routes.get(NOTICE_ROUTE)
    async def _second_copy_notices(_request):
        return web.json_response(notices)

    return True
