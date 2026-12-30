"""Shared by skill_use_log.py and skill_guard.py (POLY-310): where the skill-use log lives.
The log is one file in the main checkout's metrics worktree, so a session in a linked
worktree reads and writes the same lines. SKILL_USE_LOG overrides it (the tests)."""
import os
import subprocess
from pathlib import Path

CHECKOUT = Path(__file__).resolve().parents[2]


def log_path() -> Path:
    over = os.environ.get("SKILL_USE_LOG")
    if over:
        return Path(over)
    root = CHECKOUT
    try:
        out = subprocess.run(["git", "-C", str(CHECKOUT), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                             capture_output=True, text=True, timeout=5)
        if out.returncode == 0 and out.stdout.strip():
            root = Path(out.stdout.strip()).parent
    except Exception:
        pass
    return root / "process" / "cairn" / "metrics" / "skill-use.jsonl"
