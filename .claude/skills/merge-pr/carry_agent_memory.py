#!/usr/bin/env python3
"""Carry a worktree's agent memories to the main checkout (/merge-pr step 7.2).

usage: carry_agent_memory.py <worktree-root> <main-root>

Copies each regular file under <worktree>/.claude/agent-memory/<role>/ except
MEMORY.md to the main checkout's folder, and appends an index line to the main
MEMORY.md only when it does not already link the file. Never overwrites a
differing main file, never follows a symlink, never replaces the main index.
Exits non-zero before writing anything when a clash or symlink is found.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

INDEX = "MEMORY.md"


def frontmatter(text: str, key: str) -> str:
    m = re.search(rf"^{key}:[ \t]*(.+?)[ \t]*$", text.split("\n---", 1)[0], re.M)
    return m.group(1) if m else ""


def index_line(wt_index: str, name: str, body: str) -> str:
    for line in wt_index.splitlines():
        if f"({name})" in line:
            return line
    title = frontmatter(body, "name") or name
    return f"- [{title}](" + name + f") — {frontmatter(body, 'description')}"


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    wt, main_root = Path(argv[1]), Path(argv[2])
    src_root = wt / ".claude" / "agent-memory"
    if not src_root.is_dir():
        return 0
    plans, problems = [], []
    for role_dir in sorted(p for p in src_root.iterdir() if p.is_dir() and not p.is_symlink()):
        dest_dir = main_root / ".claude" / "agent-memory" / role_dir.name
        for f in sorted(role_dir.iterdir()):
            if f.name == INDEX:
                continue
            if f.is_symlink():
                problems.append(f"symlink refused: {f}")
                continue
            if not f.is_file():
                continue
            data = f.read_bytes()
            dest = dest_dir / f.name
            if dest.is_symlink():
                problems.append(f"main file is a symlink: {dest}")
            elif dest.exists() and dest.read_bytes() != data:
                problems.append(f"clash, main file differs, merge by hand: {dest}")
            else:
                plans.append((role_dir, dest_dir, f, data, dest.exists()))
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    for role_dir, dest_dir, f, data, exists in plans:
        dest_dir.mkdir(parents=True, exist_ok=True)
        if not exists:
            (dest_dir / f.name).write_bytes(data)
        main_index = dest_dir / INDEX
        current = main_index.read_text(encoding="utf-8") if main_index.exists() else ""
        if f"({f.name})" in current:
            continue
        wt_index = role_dir / INDEX
        line = index_line(wt_index.read_text(encoding="utf-8") if wt_index.is_file() else "", f.name,
                          data.decode("utf-8", "replace"))
        sep = "" if not current or current.endswith("\n") else "\n"
        main_index.write_text(current + sep + line + "\n", encoding="utf-8")
        print(f"carried {role_dir.name}/{f.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
