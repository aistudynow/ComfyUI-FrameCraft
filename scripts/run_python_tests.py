#!/usr/bin/env python3
"""Run Python test files in isolated subprocesses."""

from pathlib import Path
import os
import subprocess
import sys


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    paths = [root / name for name in sys.argv[1:]] or sorted((root / "tests").glob("test_*.py"))
    env = {**os.environ, "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2", "PYTHONDONTWRITEBYTECODE": "1"}
    failed = []
    for path in paths:
        print(f"\n--- {path.name} ---", flush=True)
        res = subprocess.run([sys.executable, str(path)], cwd=root, env=env, timeout=180)
        if res.returncode:
            failed.append(path.name)
    print(f"\n{len(paths) - len(failed)}/{len(paths)} Python test files passed.")
    if failed:
        print("Failed:", ", ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
