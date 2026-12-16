#!/usr/bin/env python
"""Security and release preflight checker for ComfyUI-FrameCraft."""

from __future__ import annotations

import ast
import pathlib
import re
import sys
import tomllib

ROOT = pathlib.Path(__file__).resolve().parent.parent
NETWORK_IMPORTS = {"requests", "httpx", "socket", "urllib.request", "http.client", "aiohttp.ClientSession"}
FETCH_ALLOWED = {"js/cache_guard/index.js"}


def main() -> int:
    errors: list[str] = []
    raw = (ROOT / "pyproject.toml").read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        errors.append("pyproject.toml must not start with a UTF-8 BOM")
    project = tomllib.loads(raw.decode("utf-8")).get("project", {})
    version = project.get("version")
    desc = project.get("description", "")
    if not isinstance(version, str) or not version.strip():
        errors.append("pyproject.toml missing project.version")
    if len(desc.encode("utf-8")) > 1000:
        errors.append("pyproject.toml description exceeds 1000-byte Registry limit")

    shared = (ROOT / "js" / "shared" / "index.mjs").read_text(encoding="utf-8")
    m = re.search(r'FRAMECRAFT_JS_VERSION\s*=\s*"([^"]+)"', shared)
    if not m or m.group(1) != version:
        errors.append("FRAMECRAFT_JS_VERSION in js/shared/index.mjs does not match pyproject.toml")

    py_files = [ROOT / "__init__.py", *sorted((ROOT / "nodes").rglob("*.py"))]
    for p in py_files:
        txt = p.read_text(encoding="utf-8")
        tree = ast.parse(txt)
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    if any(a.name == n or a.name.startswith(n + ".") for n in NETWORK_IMPORTS):
                        errors.append(f"{p.relative_to(ROOT)} imports forbidden network module {a.name}")
            elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
                for a in node.names:
                    full = f"{node.module}.{a.name}"
                    if any(full == n or full.startswith(n + ".") for n in NETWORK_IMPORTS):
                        errors.append(f"{p.relative_to(ROOT)} imports forbidden network symbol {full}")

    js_files = sorted(p for p in (ROOT / "js").rglob("*") if p.suffix in (".js", ".mjs"))
    for p in js_files:
        rel = p.relative_to(ROOT).as_posix()
        txt = p.read_text(encoding="utf-8")
        if ".connect(" in txt:
            errors.append(f"{rel} contains '.connect(' (use linkSlots instead)")
        if rel not in FETCH_ALLOWED and re.search(r"(?<![\w$])fetch\s*\(", txt):
            errors.append(f"{rel} calls fetch() outside allowlist (use api.fetchApi)")

    for err in errors:
        print(f"ERROR: {err}")
    if errors:
        return 1
    print(f"OK - preflight passed for FrameCraft v{version}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
