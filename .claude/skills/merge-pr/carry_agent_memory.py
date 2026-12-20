#!/usr/bin/env python3
"""Carry a worktree's agent memories to the main checkout (/merge-pr step 7.2).

usage: carry_agent_memory.py <worktree-root> <main-root> <role> [--apply]

Without --apply nothing is written: the script lists every file it would copy
and every index line it would add, for the lead to read first.

Carries only <worktree>/.claude/agent-memory/<role>/ (any other role folder is
refused). Each carried file must be a regular, non-dot `*.md` of at most 16 KB
with `name:` and `description:` frontmatter. A file is copied to the main
folder and given one index line in the main MEMORY.md unless that index
already links it. Never overwrites a differing main file, never follows a
symlink (any component of the path), never replaces the main index, never
accepts a name equal to the index name or to an existing main file apart from
case. All checks run before the first write; a failure exits non-zero and
writes nothing. Every carried path and appended line is printed for the lead
to read.
"""
from __future__ import annotations

import re
import sys
import unicodedata
from pathlib import Path

INDEX = "MEMORY.md"
MAX_BYTES = 16384
# Allowlists. A file name is ASCII; index text is printable ASCII plus a few
# typographic marks, so no line break, control or lookalike character passes.
NAME_OK = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*\.md")
TEXT = "\x20-\x7e\u2013\u2014\u2018\u2019\u201c\u201d\u2026"
TITLE = "\x20-\x5a\x5c\x5e-\x7e\u2013\u2014\u2018\u2019\u201c\u201d\u2026"  # TEXT without [ and ]
LINE_OK = r"^- \[[" + TITLE + r"]{1,80}\]\(%s\) \u2014 [" + TEXT + r"]{1,200}$"


def key(name: str) -> str:
    return unicodedata.normalize("NFC", name).casefold()


def fm(text: str, key: str) -> str:
    head = text.split("\n---", 1)[0] if text.startswith("---") else ""
    m = re.search(rf"^{key}:[ \t]*(\S[^\n]*?)[ \t]*$", head, re.M)
    return m.group(1) if m else ""


def line_for(name: str, body: str, wt_index: str) -> str | None:
    ok = re.compile(LINE_OK % re.escape(name))
    for line in wt_index.splitlines():
        if ok.match(line):
            return line
    line = f"- [{fm(body, 'name')}]({name}) — {fm(body, 'description')}"
    return line if ok.match(line) else None


def check_path(root: Path, parts: tuple[str, ...]) -> str | None:
    cur = root
    for part in parts:
        cur = cur / part
        if cur.is_symlink():
            return f"symlink refused: {cur}"
    return None


def main(argv: list[str]) -> int:
    write = "--apply" in argv
    argv = [a for a in argv if a != "--apply"]
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    wt, main_root, role = Path(argv[1]), Path(argv[2]), argv[3]
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", role):
        print(f"bad role: {role!r}", file=sys.stderr)
        return 2
    parts = (".claude", "agent-memory")
    problems: list[str] = []
    bad = check_path(wt, parts)
    if bad:
        print(bad, file=sys.stderr)
        return 1
    root = wt.joinpath(*parts)
    if not root.is_dir():
        return 0
    for other in sorted(root.iterdir()):
        if other.name != role:
            problems.append(f"another role's folder, refused: {other}")
    src = root / role
    if src.is_symlink():
        problems.append(f"symlink refused: {src}")
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    if not src.is_dir():
        return 0
    dest_dir = main_root.joinpath(*parts) / role
    for part_dir in (main_root / ".claude", main_root.joinpath(*parts), dest_dir):
        if part_dir.is_symlink():
            problems.append(f"main path is a symlink: {part_dir}")
    main_names = {key(p.name): p.name for p in dest_dir.iterdir()} if dest_dir.is_dir() and not problems else {}
    plans = []
    for f in sorted(src.iterdir()):
        if f.name == INDEX:
            continue
        if f.is_symlink():
            problems.append(f"symlink refused: {f}")
            continue
        if key(f.name) == key(INDEX):
            problems.append(f"name collides with the index, refused: {f}")
            continue
        if not f.is_file() or not NAME_OK.fullmatch(f.name):
            problems.append(f"not a memory file (name must match [A-Za-z0-9][A-Za-z0-9._-]*.md), refused: {f}")
            continue
        if f.stat().st_size > MAX_BYTES:
            problems.append(f"over {MAX_BYTES} bytes, refused: {f}")
            continue
        data = f.read_bytes()
        try:
            body = data.decode("utf-8")
        except UnicodeDecodeError:
            problems.append(f"not UTF-8, refused: {f}")
            continue
        wt_index = src / INDEX
        line = line_for(f.name, body, wt_index.read_text(encoding="utf-8", errors="replace") if wt_index.is_file() else "")
        if not fm(body, "name") or not fm(body, "description") or line is None:
            problems.append(f"needs name and description frontmatter within limits, refused: {f}")
            continue
        existing = main_names.get(key(f.name))
        if existing and existing != f.name:
            problems.append(f"name differs from main file {existing} only in case or Unicode form, refused: {f}")
        elif existing and (dest_dir / existing).read_bytes() != data:
            problems.append(f"clash, main file differs, merge by hand: {dest_dir / existing}")
        else:
            plans.append((f, data, line, existing is not None))
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    if not plans:
        return 0
    main_index = dest_dir / INDEX
    current = main_index.read_text(encoding="utf-8") if main_index.exists() else ""
    add = []
    verb = "copied" if write else "would copy"
    if write:
        dest_dir.mkdir(parents=True, exist_ok=True)
    for f, data, line, exists in plans:
        if not exists:
            print(f"{verb} {f} -> {dest_dir / f.name}")
            if write:
                try:
                    with open(dest_dir / f.name, "xb") as out:
                        out.write(data)
                except FileExistsError:
                    print(f"appeared in main after the listing, not replaced: {dest_dir / f.name}", file=sys.stderr)
                    return 1
        if not re.search(r"\]\(" + re.escape(f.name) + r"\)", current):
            add.append(line)
            print(f"{'index line' if write else 'would add index line'}: {line}")
    if add and write:
        sep = "" if not current or current.endswith("\n") else "\n"
        main_index.write_text(current + sep + "\n".join(add) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
