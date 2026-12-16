"""AST-only static registry contract checker (stdlib only)."""

from __future__ import annotations

import ast
from pathlib import Path

MAPPING_NAMES = ("NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS")
_MUTATORS = frozenset({"update", "setdefault", "pop", "popitem", "clear", "__setitem__"})
_LOCAL_DIRS = frozenset({"__pycache__", "_scratch"})


def _parent_map(tree: ast.AST) -> dict[int, ast.AST]:
    parents: dict[int, ast.AST] = {}
    for node in ast.walk(tree):
        for child in ast.iter_child_nodes(node):
            parents[id(child)] = node
    return parents


def mapping_problems(source: str, label: str) -> list[str]:
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        return [f"{label}: syntax error: {exc}"]
    problems: list[str] = []
    literals: dict[str, ast.Dict] = {}
    parents = _parent_map(tree)

    for name in MAPPING_NAMES:
        direct = [
            n for n in tree.body
            if isinstance(n, ast.Assign)
            and len(n.targets) == 1
            and isinstance(n.targets[0], ast.Name)
            and n.targets[0].id == name
        ]
        if len(direct) != 1:
            problems.append(f"{label}: {name} must be assigned exactly once at module level (found {len(direct)})")
            continue
        val = direct[0].value
        if not isinstance(val, ast.Dict) or not val.keys:
            problems.append(f"{label}: {name} must be a non-empty dictionary literal")
            continue
        literals[name] = val
        seen: set[str] = set()
        for k in val.keys:
            if not (isinstance(k, ast.Constant) and isinstance(k.value, str)):
                problems.append(f"{label}: {name} key must be a string literal")
                continue
            if k.value in seen:
                problems.append(f"{label}: {name} duplicates key {k.value!r}")
            seen.add(k.value)

        assigned = id(direct[0].targets[0])
        for node in ast.walk(tree):
            if isinstance(node, ast.Name) and node.id == name and id(node) != assigned:
                parent = parents.get(id(node))
                if isinstance(parent, ast.Attribute) and parent.attr in _MUTATORS:
                    problems.append(f"{label}:{node.lineno}: {name}.{parent.attr}() mutates mapping after assignment")
                else:
                    problems.append(f"{label}:{node.lineno}: {name} referenced after assignment")

    if len(literals) == 2:
        keys = {
            n: {k.value for k in lit.keys if isinstance(k, ast.Constant) and isinstance(k.value, str)}
            for n, lit in literals.items()
        }
        c_keys, d_keys = keys["NODE_CLASS_MAPPINGS"], keys["NODE_DISPLAY_NAME_MAPPINGS"]
        for m in sorted(c_keys - d_keys):
            problems.append(f"{label}: {m} missing from NODE_DISPLAY_NAME_MAPPINGS")
        for m in sorted(d_keys - c_keys):
            problems.append(f"{label}: {m} missing from NODE_CLASS_MAPPINGS")
    return problems


def class_mapping_keys(source: str) -> set[str]:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return set()
    for node in tree.body:
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id == "NODE_CLASS_MAPPINGS"
            and isinstance(node.value, ast.Dict)
        ):
            return {k.value for k in node.value.keys if isinstance(k, ast.Constant) and isinstance(k.value, str)}
    return set()


def module_list(source: str, name: str = "NODE_MODULES") -> set[str] | None:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return None
    for node in tree.body:
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id == name
        ):
            val = ast.literal_eval(node.value)
            if isinstance(val, (list, tuple, set)) and all(isinstance(x, str) for x in val):
                return set(val)
    return None


def scanned_python_files(root: Path) -> list[Path]:
    root = Path(root).resolve()
    return sorted(
        p for p in root.rglob("*.py")
        if not any(part.startswith(".") or part in _LOCAL_DIRS for part in p.relative_to(root).parts)
    )
