"""Sanitize errors returned by HTTP routes or surfaced in workflow history."""

from __future__ import annotations

import re

_SERVER_PATH = re.compile(r"""(?:^|[^\w.])(?:[A-Za-z]:[\\/]|~[\\/]|[\\/])[^\s'"]""")


def safe_route_error(exc: Exception, fallback: str = "The request failed.") -> str:
    """Return ``exc`` text unless it contains a server filesystem path."""
    text = str(exc).strip()
    if not text or _SERVER_PATH.search(text):
        return fallback
    return text


def error_detail(exc: BaseException) -> str:
    """Return exception class and sanitized detail string."""
    kind = type(exc).__name__
    text = " ".join(str(exc).split())
    if not text or _SERVER_PATH.search(text):
        return kind
    return f"{kind}: {text}"
