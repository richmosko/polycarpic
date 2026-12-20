#!/usr/bin/env python3
"""PostToolUse hook on EnterWorktree (POLY-224 S4, R3): sets a teammate's
git identity in its new worktree from OUTSIDE the shell sandbox, because
`.git/worktrees/<name>/config.worktree` is a protected path a sandboxed
`git config --worktree` cannot write.

Usage: worktree_identity.py <claude-pid>   (hook passes "$PPID")

Role: the hook input's `agent_type`, else the `--agent-type <role>`
argument of process <claude-pid>; both present and different -> nothing.
The role must be a file stem in `<main>/.claude/agents/`; the lead has no
`--agent-type`, so nothing is written for it.
Target: the main checkout and the worktree name come from `cwd` alone
(lexically, no link component); the file is
`<main>/.git/worktrees/<name>/config.worktree`, reached by O_NOFOLLOW
descriptors and replaced by temp file and rename. Teammate-writable
files (`<wt>/.git`, the admin `gitdir`) are only compared with fixed
strings. No git command runs. Never raises; refusing is silent -- a
missing identity then fails closed at the pre-push identity check."""
from __future__ import annotations

import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path

DOMAIN = "@agents.polycarpic.local"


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


NAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")


def split_cwd(cwd) -> tuple[Path, str] | None:
    """R3: the main checkout `<X>` and the worktree `<name>` come from
    `cwd` alone, lexically: `cwd` must equal its own realpath (no link
    component) and have the form `<X>/.claude/worktrees/<name>` with a
    strict `<name>`. `CLAUDE_PROJECT_DIR`, when set, must equal `<X>`.
    No git command runs: git would read the worktree's own `.git` file."""
    if not isinstance(cwd, str) or not cwd or os.path.realpath(cwd) != cwd:
        return None
    p = Path(cwd)
    if p.parent.name != "worktrees" or p.parent.parent.name != ".claude":
        return None
    if not NAME_RE.fullmatch(p.name):
        return None
    main = p.parent.parent.parent
    env = os.environ.get("CLAUDE_PROJECT_DIR")
    if env and os.path.realpath(env) != str(main):
        return None
    return main, p.name


def _read_nofollow(path: str, dir_fd=None) -> str | None:
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dir_fd)
    except OSError:
        return None
    with os.fdopen(fd, "r", encoding="utf-8", errors="replace") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            return None
        return f.read()


def apply(data: dict, pid, repo_hint=None) -> bool:
    parts = split_cwd(data.get("cwd"))
    if parts is None:
        return False
    main, name = parts
    role = resolve_role(data, pid)
    if not role or not NAME_RE.fullmatch(role) or not (main / ".claude" / "agents" / f"{role}.md").is_file():
        return False
    fd = admin_fd_of(main, name)
    if fd is None:
        return False
    try:
        return write_identity(fd, role)
    finally:
        os.close(fd)


def admin_fd_of(main: Path, name: str):
    """Directory descriptor of `<main>/.git/worktrees/<name>/`, opened
    with O_NOFOLLOW at every step. The worktree's `.git` file must be
    exactly `gitdir: <main>/.git/worktrees/<name>` and the admin folder's
    `gitdir` file exactly `<main>/.claude/worktrees/<name>/.git`:
    string comparisons only -- they verify the target, never choose it.
    None on any refusal; the caller closes the descriptor."""
    wt = main / ".claude" / "worktrees" / name
    if _read_nofollow(str(wt / ".git")) is None:
        return None
    if _read_nofollow(str(wt / ".git")).strip() != f"gitdir: {main}/.git/worktrees/{name}":
        return None
    opened = []
    try:
        g = os.open(str(main / ".git"), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        opened.append(g)
        w = os.open("worktrees", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=g)
        opened.append(w)
        fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=w)
        opened.append(fd)
        back = _read_nofollow("gitdir", dir_fd=fd)
        if back is None or back.strip() != f"{wt}/.git":
            return None
        opened.pop()  # keep fd
        return fd
    except OSError:
        return None
    finally:
        for d in opened:
            try:
                os.close(d)
            except OSError:
                pass


def write_identity(dfd: int, role: str) -> bool:
    """Write `config.worktree` in the admin folder `dfd` ourselves (git's
    lockfile follows a symlinked config.worktree): refuse unless it is
    absent, or a regular file holding only the [user] name and email
    lines; write a temp file and rename it over, which never follows a
    link."""
    try:
        try:
            cfd = os.open("config.worktree", os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dfd)
        except FileNotFoundError:
            cfd = None
        if cfd is not None:
            with os.fdopen(cfd, "r", encoding="utf-8", errors="replace") as f:
                if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                    return False
                for line in f.read().splitlines():
                    t = line.strip()
                    if t and t != "[user]" and not t.startswith(("name", "email")):
                        return False
                    if t.startswith(("name", "email")) and "=" not in t:
                        return False
        tmp = f".identity-{os.getpid()}.tmp"
        tfd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644, dir_fd=dfd)
        with os.fdopen(tfd, "w", encoding="utf-8") as f:
            f.write(f"[user]\n\tname = {role}\n\temail = {role}{DOMAIN}\n")
        os.rename(tmp, "config.worktree", src_dir_fd=dfd, dst_dir_fd=dfd)
        return True
    except OSError:
        return False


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
