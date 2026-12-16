"""Stdlib pyproject.toml reader."""

from __future__ import annotations

import tomllib
from pathlib import Path


def read_project(pyproject_path: str | Path) -> dict:
    """Return the [project] table from ``pyproject.toml`` or an empty dict."""
    path = Path(pyproject_path)
    if not path.is_file():
        return {}
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    project = data.get("project")
    return project if isinstance(project, dict) else {}
