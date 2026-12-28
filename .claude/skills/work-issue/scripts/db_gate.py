#!/usr/bin/env python3
"""Have the database jobs passed on this branch's pushed head?

    python3 -I .claude/skills/work-issue/scripts/db_gate.py [--dispatch]

Run before the review. For a change under `packages/` or `tests/db/`, measured from `origin/main`, the first line is
`pass` only when the newest CI run on the pushed head has every `db` shard green. Whether the change selects any
database test is asked of CI's own filter (`infra/ci/changes.mjs`), run here on the same path list CI builds. A run
counts only when its filter base is known: a pull request's run, or a dispatched run whose name shows this branch's
merge base or a full run (`ci.yml` writes the base into `run-name`). A run that skipped `db` never passes.
`--dispatch` starts a run when none exists, or when the newest skipped `db` or came from another base (`ci.yml` on
the branch, with the merge base, so CI selects what a pull request would), and waits for it: start it in the
background, CI takes longer than a shell call may.

First line: `pass` or `not-needed` (exit 0), `refused` (exit 1). Exit 2 is an error and counts as a refusal.
The reason follows on the next lines.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time

FOLDERS = ("packages/", "tests/db/")
WORKFLOW = "ci.yml"
BASE = "origin/main"  # fixed: a base the caller could choose could be HEAD, which finds no change
POLLS = 12  # times the run list is read after a dispatch before giving up


class GateError(Exception):
    pass


def needed(paths: list[str]) -> bool:
    return any(p.startswith(FOLDERS) for p in paths)


SKIPPED = "db was skipped: the run's filter selected no database test, though this branch's paths select one"
FULL = "full"  # what ci.yml writes for a dispatched run with no base: every job runs


def run_title(base: str) -> str:
    """The name ci.yml's `run-name` gives a dispatched run."""
    return f"ci (base {base})"


def base_problem(run_: dict, base: str) -> str:
    """Why this run's filter base does not count, or "". A dispatched run with a late base can select one database
    area and still show every shard green, so the base is read from the run's name. Anything not known is refused."""
    event = run_.get("event")
    if event == "pull_request":
        return ""  # GitHub fixes the base: main's tip, which selects no fewer files than the merge base
    if event != "workflow_dispatch":
        return "it is neither a pull request's run nor a dispatched one"
    title = run_.get("displayTitle")
    if title in (run_title(base), run_title(FULL)):
        return ""
    m = re.fullmatch(r"ci \(base ([0-9a-f]{40})\)", title) if isinstance(title, str) else None
    if m:
        return f"it was filtered from base {m.group(1)[:9]}, not this branch's merge base {base[:9]}"
    return "its name does not show its base"


def verdict(jobs: list[dict], shards: list[str]) -> tuple[bool, str]:
    """Whether one run's jobs show every database shard green. `shards` are the job names the workflow defines."""
    db = [j for j in jobs if j.get("name") == "db" or str(j.get("name", "")).startswith("db (")]
    if not db:
        return False, "the run has no db job"
    running = [j["name"] for j in db if j.get("status") != "completed"]
    if running:
        return False, "still running: " + ", ".join(running)
    if all(j.get("conclusion") == "skipped" for j in db):
        return False, SKIPPED
    bad = [f"{j['name']} {j.get('conclusion') or 'no conclusion'}" for j in db if j.get("conclusion") != "success"]
    if bad:
        return False, "not green: " + ", ".join(bad) + ". Fix and push; for a cancelled or flaky run, `gh run rerun <id> --failed`"
    names = sorted(j["name"] for j in db)
    if names != sorted(shards):
        return False, f"the run has {', '.join(names)}; the workflow defines {', '.join(sorted(shards))}"
    return True, f"{len(db)} db shards green"


def shards_in(workflow: str) -> list[str]:
    """The db matrix's job names, read from the workflow text. No match is an error: the gate cannot count shards it cannot read."""
    m = re.search(r"\n  db:\n(.*?)(?=\n  [A-Za-z0-9_-]+:\n|\Z)", workflow, re.S)
    s = re.search(r"\n\s+shard:\s*\[([0-9,\s]+)\]", m.group(1)) if m else None
    nums = [n.strip() for n in s.group(1).split(",") if n.strip()] if s else []
    if not nums:
        raise GateError("cannot read the db shard list from .github/workflows/ci.yml")
    return [f"db ({n})" for n in nums]


def ci_selects_db(paths: list[str], top: str) -> bool:
    """CI's own answer for this path list: the `db=` line of infra/ci/changes.mjs, fed as CI feeds it."""
    try:
        r = subprocess.run(["node", os.path.join(top, "infra", "ci", "changes.mjs")], input="".join(p + "\0" for p in paths), capture_output=True, text=True)
    except OSError as e:
        raise GateError(f"node: {e}") from e
    answer = [l for l in r.stdout.splitlines() if l.startswith("db=")]
    if r.returncode != 0 or answer not in (["db=true"], ["db=false"]):
        raise GateError(f"infra/ci/changes.mjs gave no db answer ({r.returncode}): {r.stderr.strip()[:300]}")
    return answer == ["db=true"]


def run(cmd: list[str]) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True)
    except OSError as e:
        raise GateError(f"{cmd[0]}: {e}") from e
    if r.returncode != 0:
        raise GateError(f"{' '.join(cmd[:3])} failed ({r.returncode}): {r.stderr.strip()[:300]}")
    return r.stdout


def git(*args: str) -> str:
    return run(["git", *args]).strip()


def runs_for(sha: str) -> list[dict]:
    """CI runs whose head is exactly this sha, newest first. The answer is filtered here too: never trust the query alone."""
    out = run(["gh", "run", "list", "--workflow", WORKFLOW, "--commit", sha, "--limit", "20", "--json", "databaseId,status,headSha,createdAt,event,displayTitle"])
    runs = [r for r in json.loads(out or "[]") if r.get("headSha") == sha]
    return sorted(runs, key=lambda r: r.get("createdAt", ""), reverse=True)


def jobs_of(run_id: int) -> list[dict]:
    return json.loads(run(["gh", "run", "view", str(run_id), "--json", "jobs"]) or "{}").get("jobs", [])


def dispatched_run(head: str, branch: str, base: str, known: set) -> list[dict]:
    """Start a CI run on the branch and return the runs for the head once one that was not there before shows."""
    run(["gh", "workflow", "run", WORKFLOW, "--ref", branch, "-f", f"base={base}"])
    wait = float(os.environ.get("DB_GATE_POLL_SECONDS", "10"))
    for _ in range(POLLS):
        runs = runs_for(head)
        if runs and runs[0]["databaseId"] not in known:
            return runs
        time.sleep(wait)
    return []


def decide(dispatch: bool) -> tuple[str, str]:
    top = git("rev-parse", "--show-toplevel")
    head = git("rev-parse", "HEAD")
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    base = git("merge-base", BASE, "HEAD")
    # first of all: the filter and the workflow are read from the working tree, and CI reads commits
    if git("status", "--porcelain", "--untracked-files=no"):
        return "refused", "tracked files have uncommitted changes: CI reads commits. Commit, push, run again"
    # the list CI builds: no rename detection, so a file moved out of a folder still names it
    paths = [p for p in run(["git", "diff", "--no-renames", "-z", "--name-only", f"{base}..HEAD"]).split("\0") if p]
    if not needed(paths):
        return "not-needed", f"no path under {' or '.join(FOLDERS)} changed since {base[:9]} (other paths are left to the pull request's own run)"
    if not ci_selects_db(paths, top):
        return "not-needed", f"CI's change filter selects no database test for the paths changed since {base[:9]}"
    with open(os.path.join(top, ".github", "workflows", WORKFLOW), encoding="utf-8") as f:
        shards = shards_in(f.read())
    try:
        pushed = git("rev-parse", f"refs/remotes/origin/{branch}")
    except GateError:
        pushed = ""
    if pushed != head:
        return "refused", f"the head {head[:9]} is not what origin holds for {branch}: push first"
    runs = runs_for(head)
    if not runs:
        if not dispatch:
            return "refused", f"no CI run for {head[:9]}: run again with --dispatch"
        runs = dispatched_run(head, branch, base, set())
        if not runs:
            return "refused", f"the dispatched run for {head[:9]} never appeared"
    for attempt in (1, 2):
        newest = runs[0]
        wrong = base_problem(newest, base)
        if wrong:
            ok, why = False, wrong  # not waited for and not read: its shards prove nothing about this branch
        else:
            if newest.get("status") != "completed":
                if not dispatch:
                    return "refused", f"run {newest['databaseId']} on {head[:9]} is still running: wait, or run again with --dispatch"
                subprocess.run(["gh", "run", "watch", str(newest["databaseId"]), "--interval", "30"], capture_output=True, text=True)
            ok, why = verdict(jobs_of(newest["databaseId"]), shards)
        if ok or not (wrong or why == SKIPPED) or not dispatch or attempt == 2:
            return ("pass" if ok else "refused"), f"run {newest['databaseId']} on {head[:9]}: {why}"
        # the newest run skipped db or came from another base: start one from this branch's own base, once
        runs = dispatched_run(head, branch, base, {r["databaseId"] for r in runs})
        if not runs:
            return "refused", f"run {newest['databaseId']} did not count ({why}), and the run dispatched in its place never appeared"
    raise GateError("unreachable")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dispatch", action="store_true", help="start the CI run when none exists for the head, and wait for it")
    args = ap.parse_args()
    try:
        answer, why = decide(args.dispatch)
    except (GateError, OSError, ValueError, KeyError) as e:
        print(f"error\n{e}")
        return 2
    print(f"{answer}\n{why}")
    return 0 if answer in ("pass", "not-needed") else 1


if __name__ == "__main__":
    sys.exit(main())
