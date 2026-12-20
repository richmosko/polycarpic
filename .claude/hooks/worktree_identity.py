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
import os
import re
import stat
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
    role = resolve_role(data, pid)
    if not role or "/" in role or not (main / ".claude" / "agents" / f"{role}.md").is_file():
        return False
    fd = admin_fd_of(main, wt)
    if fd is None:
        return False
    try:
        return write_identity(fd, role)
    finally:
        os.close(fd)


def admin_fd_of(main: Path, wt: Path):
    """Directory descriptor of `<main>/.git/worktrees/<id>/`, walked with
    O_NOFOLLOW below `.git`, for the admin folder whose `gitdir` file
    names `<wt>/.git` -- and only if `<wt>/.git` is a regular file whose
    `gitdir:` line points back at that same folder. The worktree's own
    `.git` pointer never picks the target alone. None on any refusal;
    the caller closes the descriptor."""
    ptr = wt / ".git"
    if ptr.is_symlink() or not ptr.is_file():
        return None
    text = ptr.read_text(encoding="utf-8", errors="replace").strip()
    if not text.startswith("gitdir:"):
        return None
    claimed = Path(text[len("gitdir:"):].strip())
    if claimed.parent.name != "worktrees" or claimed.parent.parent.resolve() != (main / ".git").resolve():
        return None
    if not re.fullmatch(r"[A-Za-z0-9._-]+", claimed.name) or claimed.name in (".", ".."):
        return None
    opened = []
    try:
        g = os.open(str(main / ".git"), os.O_RDONLY | os.O_DIRECTORY)
        opened.append(g)
        w = os.open("worktrees", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=g)
        opened.append(w)
        fd = os.open(claimed.name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=w)
        opened.append(fd)
        up = os.open("..", os.O_RDONLY | os.O_DIRECTORY, dir_fd=fd)
        try:
            a, b = os.fstat(up), os.fstat(w)
        finally:
            os.close(up)
        if (a.st_dev, a.st_ino) != (b.st_dev, b.st_ino):
            raise OSError("admin folder is not a child of worktrees/")
        bfd = os.open("gitdir", os.O_RDONLY | os.O_NOFOLLOW, dir_fd=fd)
        with os.fdopen(bfd, "r", encoding="utf-8", errors="replace") as f:
            back = f.read().strip()
        if Path(back).resolve() != ptr.resolve():
            raise OSError("gitdir backlink differs")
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
