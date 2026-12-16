"""Math Expression ◈ — safe AST-parsed arithmetic over wired a, b, c inputs."""

from __future__ import annotations

import ast
import math
import operator

_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_UNARY_OPS = {ast.UAdd: operator.pos, ast.USub: operator.neg}
def _safe_sqrt(value: float) -> float:
    if value < 0:
        raise ValueError("Math Expression: sqrt() input cannot be negative.")
    return math.sqrt(value)


_FUNCS = {
    "min": min,
    "max": max,
    "abs": abs,
    "round": round,
    "floor": math.floor,
    "ceil": math.ceil,
    "sqrt": _safe_sqrt,
    "clamp": lambda x, lo, hi: max(lo, min(hi, x)),
}


def safe_eval_math(expression: str, a: float = 0.0, b: float = 0.0, c: float = 0.0) -> float:
    text = " ".join(str(expression or "").replace("\r", "\n").splitlines()).strip()
    if not text:
        raise ValueError("Math Expression: expression cannot be empty.")
    if len(text) > 4096:
        raise ValueError("Math Expression: expression exceeds 4096 characters.")
    tree = ast.parse(text, mode="eval")
    env = {"a": float(a), "b": float(b), "c": float(c), "pi": math.pi}

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        if isinstance(node, ast.Name):
            if node.id in env:
                return env[node.id]
            raise ValueError(f"Unknown variable '{node.id}'. Allowed: a, b, c, pi.")
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
            return _UNARY_OPS[type(node.op)](_eval(node.operand))
        if isinstance(node, ast.BinOp) and type(node.op) in _BIN_OPS:
            left, right = _eval(node.left), _eval(node.right)
            if type(node.op) in (ast.Div, ast.FloorDiv, ast.Mod) and right == 0:
                raise ValueError("Math Expression: division or modulo by zero.")
            if isinstance(node.op, ast.Pow) and abs(right) > 1000:
                raise ValueError("Exponent too large.")
            return float(_BIN_OPS[type(node.op)](left, right))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS and not node.keywords:
            args = [_eval(arg) for arg in node.args]
            if node.func.id == "round" and len(args) == 2:
                return float(round(args[0], int(args[1])))
            return float(_FUNCS[node.func.id](*args))
        raise ValueError(f"Unsupported syntax in expression: {ast.dump(node)}")

    result = _eval(tree)
    if not math.isfinite(result):
        raise ValueError("Math Expression produced a non-finite result.")
    return result


class FrameCraftMathExpression:
    CATEGORY = "◈ FrameCraft/Workflow"
    DESCRIPTION = (
        "Evaluates safe arithmetic expressions over wired inputs a, b, and c "
        "(supports +, -, *, /, //, %, **, min, max, abs, round, floor, ceil, sqrt, clamp). "
        "Outputs both FLOAT and half-away-from-zero rounded INT."
    )
    SEARCH_ALIASES = ["math", "expression", "calculate", "framecraft"]

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "expression": ("STRING", {"default": "a + b", "multiline": True, "tooltip": "Arithmetic expression using a, b, c, pi."}),
            },
            "optional": {
                "a": ("FLOAT,INT", {"forceInput": True, "tooltip": "Variable a (defaults to 0 when unwired)."}),
                "b": ("FLOAT,INT", {"forceInput": True, "tooltip": "Variable b (defaults to 0 when unwired)."}),
                "c": ("FLOAT,INT", {"forceInput": True, "tooltip": "Variable c (defaults to 0 when unwired)."}),
            },
        }

    RETURN_TYPES = ("FLOAT", "INT")
    RETURN_NAMES = ("float", "int")
    OUTPUT_TOOLTIPS = ("Exact floating-point result.", "Rounded integer result.")
    FUNCTION = "evaluate"

    def evaluate(self, expression: str, a: float = 0.0, b: float = 0.0, c: float = 0.0):
        val = safe_eval_math(expression, a, b, c)
        rounded = int(math.floor(val + 0.5)) if val >= 0 else int(math.ceil(val - 0.5))
        return (float(val), rounded)


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_MathExpression": FrameCraftMathExpression}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_MathExpression": "Math Expression ◈"}
