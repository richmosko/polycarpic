#!/usr/bin/env python3
"""PreToolUse hook on Edit, Write and NotebookEdit (POLY-310): an edit to a path that
skill_paths.json maps to a skill is refused (exit 2, the skill named on stderr) until
that skill has a line in the skill-use log for this session. A file needs every skill
its path maps to. Anything unexpected -> exit 0: a broken hook must never stop all edits.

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
    return re.compile("^" + out + "$")


def matches(rel: str, globs) -> bool:
    return any(glob_re(g).match(rel) for g in globs or [])


def needed(rel: str) -> list:
    skills = json.loads(MAP.read_text(encoding="utf-8"))["skills"]
    return sorted(name for name, e in skills.items() if matches(rel, e.get("paths")) and not matches(rel, e.get("except")))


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
        try:
            rel = path.resolve().relative_to(_skill_shared.CHECKOUT).as_posix()
        except ValueError:
            return 0
        missing = [s for s in needed(rel) if s not in loaded(session)]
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
