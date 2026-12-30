#!/usr/bin/env python3
"""PreToolUse hook on Edit, Write and NotebookEdit (POLY-310): an edit to a path that
skill_paths.json maps to a skill is refused (exit 2, the skill named on stderr) until
that skill has a line in the skill-use log for this session. A file needs every skill
its path maps to. The path is read against the file's own checkout, so an edit inside a
linked worktree of this repository is held to the same map; a file in another repository
is not. Names are matched without regard to case (this Mac's disk ignores it).
Anything unexpected -> exit 0: a broken hook must never stop all edits.

Not caught: a write made from the shell; an edit by a subagent of a session that loaded
the skill; a skill loaded before the context was summarized."""
import json
import re
import sys
from pathlib import Path

import _skill_shared

TOOLS = {"Edit": "file_path", "Write": "file_path", "NotebookEdit": "notebook_path"}
MAP = Path(__file__).resolve().parent / "skill_paths.json"


def glob_re(glob: str) -> "re.Pattern[str]":
    out, i = "", 0
    while i < len(glob):
        if glob.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif glob.startswith("**", i):
            out, i = out + ".*", i + 2
        elif glob[i] == "*":
            out, i = out + "[^/]*", i + 1
        else:
            out, i = out + re.escape(glob[i]), i + 1
    return re.compile(out, re.IGNORECASE | re.DOTALL)


def matches(rel: str, globs) -> bool:
    return any(glob_re(g).fullmatch(rel) for g in globs or [])


def needed(rel: str) -> list:
    skills = json.loads(MAP.read_text(encoding="utf-8"))["skills"]
    return sorted(name for name, e in skills.items() if matches(rel, e.get("paths")) and not matches(rel, e.get("except")))


def checkout_of(path: Path):
    # the nearest folder above the file that holds a .git entry: the main checkout or a linked worktree
    for parent in path.parents:
        if (parent / ".git").exists():
            return parent
    return None


def common_dir(root: Path):
    # the repository a checkout belongs to: .git itself, or for a linked worktree the folder its gitdir line points into
    git = root / ".git"
    if git.is_dir():
        return git.resolve()
    line = git.read_text(encoding="utf-8").strip()
    if not line.startswith("gitdir:"):
        return None
    target = Path(line[len("gitdir:"):].strip())
    target = (target if target.is_absolute() else root / target).resolve()
    return target.parent.parent if target.parent.name == "worktrees" else target


def loaded(session: str) -> set:
    got = set()
    try:
        text = _skill_shared.log_path().read_text(encoding="utf-8")
    except Exception:
        return got
    for raw in text.splitlines():
        try:
            row = json.loads(raw)
        except Exception:
            continue
        if isinstance(row, dict) and row.get("session") == session and isinstance(row.get("skill"), str):
            got.add(row["skill"])
    return got


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if not isinstance(data, dict) or data.get("tool_name") not in TOOLS:
            return 0
        session = data.get("session_id")
        inp = data.get("tool_input")
        target = inp.get(TOOLS[data["tool_name"]]) if isinstance(inp, dict) else None
        if not isinstance(session, str) or not session or not isinstance(target, str) or not target:
            return 0
        path = Path(target)
        if not path.is_absolute():
            cwd = data.get("cwd")
            path = Path(cwd if isinstance(cwd, str) and cwd else _skill_shared.CHECKOUT) / path
        path = path.resolve()
        root = checkout_of(path)
        if root is None or common_dir(root) != common_dir(_skill_shared.CHECKOUT):
            return 0
        rel = path.relative_to(root).as_posix()
        need = needed(rel)
        have = loaded(session) if need else set()
        missing = [s for s in need if s not in have]
    except Exception:
        return 0
    if not missing:
        return 0
    names = ", ".join(missing)
    sys.stderr.write(
        f"Edit blocked: {rel} is mapped to the skill(s) {names} (.claude/hooks/skill_paths.json), not yet loaded in this session. "
        f"Load each with the Skill tool, then make the edit again. A file read of SKILL.md does not count (POLY-310).\n")
    return 2


if __name__ == "__main__":
    sys.exit(main())
