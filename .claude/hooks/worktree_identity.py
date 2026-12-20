#!/usr/bin/env python3
"""PostToolUse hook on EnterWorktree (POLY-224 S4): sets a teammate's git
identity in its new worktree from OUTSIDE the shell sandbox, because
`.git/worktrees/<name>/config.worktree` is a protected path a sandboxed
`git config --worktree` cannot write.

Usage: worktree_identity.py <claude-pid>   (hook passes "$PPID")

Role: the hook input's `agent_type`, else the `--agent-type <role>`
argument of process <claude-pid>. Both present and different -> write
nothing. The role must be a file stem in `.claude/agents/`; the lead has
no `--agent-type`, so nothing is written for it.
Worktree: the input `cwd`, only if `git worktree list --porcelain`
registers it, it lies under `<main checkout>/.claude/worktrees/`, and it
is not the main checkout.
Writes user.name=<role>, user.email=<role>@agents.polycarpic.local with
`git -C <wt> config --worktree`. Never raises; refusing is silent -- a
missing identity then fails closed at the pre-push identity check."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

DOMAIN = "@agents.polycarpic.local"


def _git(repo: Path, *args: str):
    try:
        r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=10)
    except (FileNotFoundError, OSError, subprocess.SubprocessError):
        return None
    return r.stdout if r.returncode == 0 else None


def role_from_argv(pid) -> str | None:
    try:
        int(pid)
        r = subprocess.run(["ps", "-o", "args=", "-p", str(pid)], capture_output=True, text=True, timeout=5)
    except (ValueError, FileNotFoundError, OSError, subprocess.SubprocessError):
        return None
    if r.returncode != 0:
        return None
    parts = r.stdout.split()
    for i, tok in enumerate(parts):
        if tok == "--agent-type" and i + 1 < len(parts):
            return parts[i + 1]
        if tok.startswith("--agent-type="):
            return tok.split("=", 1)[1] or None
    return None


def resolve_role(data: dict, pid) -> str | None:
    typ = data.get("agent_type")
    typ = typ if isinstance(typ, str) and typ else None
    argv = role_from_argv(pid) if pid else None
    if typ and argv and typ != argv:
        return None
    return typ or argv


def main_checkout_of(cwd: Path) -> Path | None:
    out = _git(cwd, "rev-parse", "--git-common-dir")
    if not out:
        return None
    common = (cwd / out.strip()).resolve()
    return common.parent


def apply(data: dict, pid, repo_hint: Path | None = None) -> bool:
    cwd = data.get("cwd")
    if not isinstance(cwd, str) or not cwd:
        return False
    wt = Path(cwd).resolve()
    main = main_checkout_of(wt)
    if main is None or wt == main:
        return False
    try:
        wt.relative_to(main / ".claude" / "worktrees")
    except ValueError:
        return False
    listed = _git(main, "worktree", "list", "--porcelain")
    if not listed:
        return False
    registered = {Path(l[len("worktree "):]).resolve() for l in listed.splitlines() if l.startswith("worktree ")}
    if wt not in registered:
        return False
    admin = admin_dir_of(main, wt)
    if admin is None:
        return False
    role = resolve_role(data, pid)
    if not role or "/" in role or not (main / ".claude" / "agents" / f"{role}.md").is_file():
        return False
    cfg = str(admin / "config.worktree")
    ok = _git(main, "config", "--file", cfg, "user.name", role) is not None
    ok = _git(main, "config", "--file", cfg, "user.email", role + DOMAIN) is not None and ok
    return ok


def admin_dir_of(main: Path, wt: Path) -> Path | None:
    """The admin folder `<main>/.git/worktrees/<id>/` whose `gitdir` file
    names `<wt>/.git`, and only if `<wt>/.git` is a regular file whose
    `gitdir:` line points back at that same folder. The worktree's own
    `.git` pointer never picks the target alone."""
    ptr = wt / ".git"
    if ptr.is_symlink() or not ptr.is_file():
        return None
    text = ptr.read_text(encoding="utf-8", errors="replace").strip()
    if not text.startswith("gitdir:"):
        return None
    claimed = Path(text[len("gitdir:"):].strip()).resolve()
    root = (main / ".git" / "worktrees").resolve()
    if claimed.parent != root or not claimed.is_dir():
        return None
    back = claimed / "gitdir"
    if back.is_symlink() or not back.is_file():
        return None
    if Path(back.read_text(encoding="utf-8", errors="replace").strip()).resolve() != ptr.resolve():
        return None
    return claimed


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if isinstance(data, dict) and data.get("tool_name", "EnterWorktree") == "EnterWorktree":
            apply(data, sys.argv[1] if len(sys.argv) > 1 else None)
    except Exception:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
