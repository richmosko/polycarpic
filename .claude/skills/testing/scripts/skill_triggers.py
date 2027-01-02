#!/usr/bin/env python3
"""Show which skills load on a description match (POLY-285).

For each phrase in assets/skill-triggers.json, start one headless session with the Skill
tool and read-only file tools, and read its stream for the skills it loaded. A phrase is
LOADED when its own skill is among them. Exit 0: every skill loaded on at least one
of its phrases. Exit 1: a skill loaded on none. Exit 2: nothing proven (a session
that did not finish, or nothing to run).

Each phrase starts a full session and costs tokens: run it by hand, never in CI.

    python3 -I .claude/skills/testing/scripts/skill_triggers.py [--skill NAME ...]
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHRASES = HERE.parent / "assets" / "skill-triggers.json"
ROOT = HERE.parents[3]
# The phrase is sent as it is, and the session may begin the work with read-only tools: a session told
# not to start loads no skill at all (POLY-285: 18 of 18 read NOT LOADED that way). Two turns, so one
# look at the tree before the skill call still counts.
TOOLS = ["Skill", "Read", "Grep", "Glob"]  # probe() gives a session these and no others


def _lines(text):
    for line in text.splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if isinstance(d, dict):
            yield d


def loaded_skills(text):
    """The skills the session's own Skill tool calls loaded, in order: a call counts once its result came back
    and was not an error."""
    calls, good = [], set()
    for d in _lines(text):
        message = d.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        for c in content if isinstance(content, list) else []:
            if not isinstance(c, dict):
                continue
            if d.get("type") == "assistant" and c.get("type") == "tool_use" and c.get("name") == "Skill":
                inp = c.get("input")
                skill = inp.get("skill") if isinstance(inp, dict) else None
                if isinstance(skill, str):
                    calls.append((c.get("id"), skill))
            elif d.get("type") == "user" and c.get("type") == "tool_result" and not c.get("is_error") and c.get("tool_use_id"):
                good.add(c["tool_use_id"])
    return [skill for call_id, skill in calls if call_id in good]


def finished(text):
    """True when the session ended the way a probe ends: the turn cap (which the CLI marks is_error), or a
    success that is not an error. No result line, or an error end such as an API or sign-in failure, is a
    harness fault and never a verdict."""
    for d in _lines(text):
        if d.get("type") == "result":
            if d.get("subtype") == "error_max_turns" or (d.get("subtype") == "success" and not d.get("is_error")):
                return True
    return False


def check(phrases, run):
    rows, failed, unproven = [], False, not phrases
    for skill, items in phrases.items():
        hit = False
        for phrase in items:
            text = run(phrase)
            if not finished(text):
                rows.append({"skill": skill, "phrase": phrase, "verdict": "NO RESULT", "loaded": []})
                unproven = True
                continue
            got = loaded_skills(text)
            ok = skill in got
            hit = hit or ok
            rows.append({"skill": skill, "phrase": phrase, "verdict": "LOADED" if ok else "NOT LOADED", "loaded": got})
        failed = failed or not hit
    return rows, 2 if unproven else 1 if failed else 0


def probe(phrase, scratch):
    """The command and environment of one probe. --tools is the whole tool set: --allowedTools alone would add
    to the project's allow list, which holds shell commands. The skill-use hook writes to the scratch folder."""
    argv = ["claude", "-p", phrase, "--output-format", "stream-json", "--verbose", "--tools", ",".join(TOOLS),
            "--allowedTools", *TOOLS, "--max-turns", "2", "--no-session-persistence"]
    return argv, dict(os.environ, SKILL_USE_LOG=str(Path(scratch) / "skill-use.jsonl"))


def headless(phrase, binary="claude", timeout=600):
    """The session's stream, or "" when it could not run or did not end in time: no result, never a verdict."""
    with tempfile.TemporaryDirectory() as scratch:
        argv, env = probe(phrase, scratch)
        try:
            r = subprocess.run([binary] + argv[1:], capture_output=True, text=True, cwd=ROOT, timeout=timeout, check=False, env=env)
        except (OSError, subprocess.TimeoutExpired):
            return ""
        return r.stdout


def report(rows):
    out = []
    for r in rows:
        also = ", ".join(r["loaded"]) or "nothing"
        out.append(f"{r['verdict']:<10} {r['skill']:<14} loaded: {also:<28} {r['phrase']}")
    missed = sorted({r["skill"] for r in rows} - {r["skill"] for r in rows if r["verdict"] == "LOADED"})
    out.append(f"{len(rows)} phrases, {len({r['skill'] for r in rows})} skills; loaded on no phrase: {', '.join(missed) or 'none'}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--skill", action="append", help="run only this skill's phrases (repeatable)")
    args = ap.parse_args()
    phrases = json.loads(PHRASES.read_text(encoding="utf-8"))["phrases"]
    if args.skill:
        unknown = [s for s in args.skill if s not in phrases]
        if unknown:
            print(f"no phrases for: {', '.join(unknown)}", file=sys.stderr)
            return 2
        phrases = {s: phrases[s] for s in args.skill}
    rows, code = check(phrases, headless)
    for line in report(rows):
        print(line)
    return code


if __name__ == "__main__":
    sys.exit(main())
