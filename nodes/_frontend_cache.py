"""Cache-busting middleware and version endpoints for FrameCraft frontend modules."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from ._pyproject import read_project

PACK_DIR = Path(__file__).resolve().parent.parent
_registered = False
_MODULE_IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}/[^"'?\s]+\.mjs)\2""")


def list_pack_modules(pack_dir: Path = PACK_DIR) -> list[str]:
    root = Path(pack_dir) / "js"
    if not root.is_dir():
        return []
    return sorted(path.relative_to(root).as_posix() for path in root.rglob("*.mjs"))


def compute_module_token(js_root: Path) -> str:
    root = Path(js_root)
    digest = hashlib.sha1()
    for path in sorted(root.rglob("*")):
        if path.suffix in (".js", ".mjs", ".css") and path.is_file():
            digest.update(path.relative_to(root).as_posix().encode("utf-8") + b"\0")
            digest.update(path.read_bytes() + b"\0")
    return digest.hexdigest()[:10]


def add_module_version(source: str, token: str) -> str:
    return _MODULE_IMPORT.sub(lambda m: f"{m.group(1)}{m.group(2)}{m.group(3)}?v={token}{m.group(2)}", source)


def list_served_scripts(js_root: Path) -> dict[str, Path]:
    root = Path(js_root).resolve()
    scripts: dict[str, Path] = {}
    for path in sorted(root.rglob("*")):
        try:
            if path.suffix not in (".js", ".mjs", ".css") or path.is_symlink() or not path.is_file():
                continue
            if not path.resolve().is_relative_to(root):
                continue
        except OSError:
            continue
        scripts[path.relative_to(root).as_posix()] = path
    return scripts


def make_revalidate_middleware(pack_name: str, js_root: Path | None = None, token: str | None = None):
    from aiohttp import web

    marker = f"/extensions/{pack_name}/"
    scripts = list_served_scripts(js_root) if js_root and token else None
    served: dict[Path, tuple[tuple[int, int], tuple[bytes, str] | None]] = {}

    def versioned(path: Path):
        stat = path.stat()
        stamp = (stat.st_mtime_ns, stat.st_size)
        hit = served.get(path)
        if hit and hit[0] == stamp:
            return hit[1]
        source = path.read_text(encoding="utf-8")
        tagged = add_module_version(source, token) if path.suffix in (".js", ".mjs") else source
        result = None
        if tagged != source:
            body = tagged.encode("utf-8")
            result = (body, '"' + hashlib.sha1(body).hexdigest()[:20] + '"')
        served[path] = (stamp, result)
        return result

    def tagged_response(request):
        if not scripts or request.method not in ("GET", "HEAD"):
            return None
        start = request.path.find(marker)
        if start < 0 or not request.path.endswith((".js", ".mjs")):
            return None
        target = scripts.get(request.path[start + len(marker) :])
        if target is None:
            return None
        try:
            found = versioned(target)
        except (OSError, ValueError, UnicodeDecodeError):
            return None
        if found is None:
            return None
        body, etag = found
        if target.suffix == ".js":
            return web.Response(body=body, content_type="text/javascript", headers={"Cache-Control": "no-store"})
        headers = {"Cache-Control": "no-cache", "ETag": etag}
        if request.headers.get("If-None-Match") == etag:
            return web.Response(status=304, headers=headers)
        return web.Response(body=body, content_type="text/javascript", headers=headers)

    @web.middleware
    async def revalidate_pack_modules(request, handler):
        response = tagged_response(request)
        if response is not None:
            return response
        response = await handler(request)
        if marker in request.path and request.path.endswith((".mjs", ".css")):
            response.headers["Cache-Control"] = "no-cache"
        return response

    return revalidate_pack_modules


def register_frontend_cache_guard() -> None:
    global _registered
    if _registered:
        return
    try:
        from aiohttp import web
        from server import PromptServer
    except ImportError:
        return
    prompt_server = getattr(PromptServer, "instance", None)
    if prompt_server is None:
        return
    _registered = True
    try:
        js_root = PACK_DIR / "js"
        token = compute_module_token(js_root)
        prompt_server.app.middlewares.append(make_revalidate_middleware(PACK_DIR.name, js_root, token))
    except Exception:
        pass

    @prompt_server.routes.get("/framecraft/pack_version")
    async def framecraft_pack_version(_request):
        version = read_project(PACK_DIR / "pyproject.toml").get("version", "unknown")
        return web.json_response({"version": version})

    @prompt_server.routes.get("/framecraft/pack_modules")
    async def framecraft_pack_modules(_request):
        return web.json_response({"modules": list_pack_modules()})
