#!/usr/bin/env python3
"""PostToolUse hook on Skill (POLY-310): append one line per skill use -- time (UTC),
session, skill -- to the skill-use log. skill_guard.py reads it to decide whether an
edit's domain skill was loaded in this session. Anything unexpected -> exit 0 and no
line: a broken hook must never fail a skill call."""
import json
import re
import sys
import time

import _skill_shared

# plugin skills are named plugin:skill, directory-scoped ones apps/web:deploy
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9:_./-]{0,120}")


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if not isinstance(data, dict) or data.get("tool_name") != "Skill":
            return 0
        session = data.get("session_id")
        inp = data.get("tool_input")
        skill = inp.get("skill") if isinstance(inp, dict) else None
        if not isinstance(session, str) or not session or not isinstance(skill, str) or not NAME.fullmatch(skill):
            return 0
        line = json.dumps({"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "session": session, "skill": skill})
        path = _skill_shared.log_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
