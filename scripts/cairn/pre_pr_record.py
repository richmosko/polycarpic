#!/usr/bin/env python3
"""POLY-184 A4: read the record `pnpm pre-pr` leaves, and say whether a caller may skip the cairn Python suite. No skill calls it since the roster's finish step went (POLY-319).

    python3 scripts/cairn/pre_pr_record.py check --command '<the skill's own command string>'

Run with the checkout as the working directory. Exit 0 (skip) only when ALL hold; otherwise the reason is printed and the exit is 1 (the suite runs):
  * `<git rev-parse --absolute-git-dir>/pre-pr-record.json` exists, parses to an object, and `schema` is 1;
  * `commit` equals `git rev-parse HEAD` and `tree` equals `HEAD^{tree}`, both whole 40-hex strings;
  * `toplevel` equals this checkout's `git rev-parse --show-toplevel`;
  * `git status --porcelain` is empty (an untracked file counts);
  * the suite entry (name "Run cairn Python suite") has status `ran-ok` and its `command` equals the string given.
Any other step may be failed, skipped or not-run. This script never writes anything. Layout: process/cairn/reviews/POLY-184/record-format.md.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

SUITE_STEP = "Run cairn Python suite"
HEX40 = re.compile(r"^[0-9a-f]{40}$")


def git(*args: str) -> str:
    r = subprocess.run(["git", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout


def refuse(why: str) -> int:
    print(f"pre-pr record not honoured: {why}")
    return 1


def check(command: str) -> int:
    try:
        gitdir = git("rev-parse", "--absolute-git-dir").strip()
        head = git("rev-parse", "HEAD").strip()
        tree = git("rev-parse", "HEAD^{tree}").strip()
        top = git("rev-parse", "--show-toplevel").strip()
        status = git("status", "--porcelain")
    except RuntimeError as e:
        return refuse(str(e))
    path = Path(gitdir) / "pre-pr-record.json"
    if not path.is_file():
        return refuse(f"no record at {path}")
    try:
        rec = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return refuse(f"the record does not parse ({e})")
    if not isinstance(rec, dict):
        return refuse("the record is not a JSON object")
    if rec.get("schema") != 1:
        return refuse(f"schema is {rec.get('schema')!r}, not 1")
    for key, want in (("commit", head), ("tree", tree)):
        got = rec.get(key)
        if not isinstance(got, str) or not HEX40.match(got):
            return refuse(f"{key} is not a whole 40-hex string")
        if got != want:
            return refuse(f"{key} differs: the record is for {got[:12]}, this checkout is at {want[:12]}")
    if rec.get("toplevel") != top:
        return refuse("the record was written for another checkout")
    if status.strip():
        return refuse("the working tree is not clean (pre-pr checked the committed HEAD only)")
    steps = rec.get("steps")
    suite = [s for s in steps if isinstance(s, dict) and s.get("name") == SUITE_STEP] if isinstance(steps, list) else []
    if len(suite) != 1:
        return refuse("the record has no single cairn suite entry")
    if suite[0].get("status") != "ran-ok":
        return refuse(f"the cairn suite entry is {suite[0].get('status')!r}, not ran-ok")
    if suite[0].get("command") != command:
        return refuse("the suite was run with another command than this skill's")
    print(f"pre-pr record honoured: cairn suite ran-ok on {head[:12]}")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("--command", required=True)
    a = ap.parse_args(argv)
    return check(a.command)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
