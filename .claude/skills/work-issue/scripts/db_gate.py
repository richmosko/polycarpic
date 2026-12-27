#!/usr/bin/env python3
"""Have the database jobs passed on this branch's pushed head?

    python3 -I .claude/skills/work-issue/scripts/db_gate.py [--dispatch] [--base <ref>]

Run before the review. For a change under `packages/` or `tests/db/` the first line is `pass` only when a CI run on
the pushed head has every `db` job green, or CI's own change filter skipped them. `--dispatch` starts that run when
none exists (`ci.yml` on the branch, with the merge base, so CI selects what a pull request would) and waits for it.

First line: `pass` or `not-needed` (exit 0), `refused` (exit 1). Exit 2 is an error and counts as a refusal.
The reason follows on the next lines.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time

FOLDERS = ("packages/", "tests/db/")
WORKFLOW = "ci.yml"
POLLS = 12  # times the run list is read after a dispatch before giving up


class GateError(Exception):
    pass


def needed(paths: list[str]) -> bool:
    return any(p.startswith(FOLDERS) for p in paths)


def verdict(jobs: list[dict]) -> tuple[bool, str]:
    """Whether one run's jobs show the database suite green."""
    db = [j for j in jobs if j.get("name") == "db" or str(j.get("name", "")).startswith("db (")]
    if not db:
        return False, "the run has no db job"
    running = [j["name"] for j in db if j.get("status") != "completed"]
    if running:
        return False, "still running: " + ", ".join(running)
    if all(j.get("conclusion") == "success" for j in db):
        return True, f"{len(db)} db job(s) green"
    if all(j.get("conclusion") == "skipped" for j in db):
        filt = [j for j in jobs if j.get("name") == "changes"]
        if len(filt) == 1 and filt[0].get("status") == "completed" and filt[0].get("conclusion") == "success":
            return True, "db skipped by CI's change filter for this range; a pull request's run would skip it too"
        return False, "db was skipped and the change filter job is not green"
    return False, "not green: " + ", ".join(f"{j['name']} {j.get('conclusion') or 'no conclusion'}" for j in db if j.get("conclusion") != "success")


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
    out = run(["gh", "run", "list", "--workflow", WORKFLOW, "--commit", sha, "--limit", "20", "--json", "databaseId,status,headSha,createdAt"])
    runs = [r for r in json.loads(out or "[]") if r.get("headSha") == sha]
    return sorted(runs, key=lambda r: r.get("createdAt", ""), reverse=True)


def jobs_of(run_id: int) -> list[dict]:
    return json.loads(run(["gh", "run", "view", str(run_id), "--json", "jobs"]) or "{}").get("jobs", [])


def decide(dispatch: bool, base_ref: str) -> tuple[str, str]:
    git("rev-parse", "--show-toplevel")
    head = git("rev-parse", "HEAD")
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    base = git("merge-base", base_ref, "HEAD")
    if not needed(git("diff", "--name-only", f"{base}..HEAD").splitlines()):
        return "not-needed", f"no path under {' or '.join(FOLDERS)} changed since {base[:9]}"
    if git("status", "--porcelain", "--untracked-files=no"):
        return "refused", "tracked files have uncommitted changes: CI reads commits. Commit, push, run again"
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
        run(["gh", "workflow", "run", WORKFLOW, "--ref", branch, "-f", f"base={base}"])
        wait = float(os.environ.get("DB_GATE_POLL_SECONDS", "10"))
        for _ in range(POLLS):
            runs = runs_for(head)
            if runs:
                break
            time.sleep(wait)
        if not runs:
            return "refused", f"the dispatched run for {head[:9]} never appeared"
    newest = runs[0]
    if newest.get("status") != "completed":
        if not dispatch:
            return "refused", f"run {newest['databaseId']} on {head[:9]} is still running: wait, or run again with --dispatch"
        subprocess.run(["gh", "run", "watch", str(newest["databaseId"]), "--interval", "30"], capture_output=True, text=True)
    ok, why = verdict(jobs_of(newest["databaseId"]))
    return ("pass" if ok else "refused"), f"run {newest['databaseId']} on {head[:9]}: {why}"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dispatch", action="store_true", help="start the CI run when none exists for the head, and wait for it")
    ap.add_argument("--base", default="origin/main", help="what the branch is measured from (default origin/main)")
    args = ap.parse_args()
    try:
        answer, why = decide(args.dispatch, args.base)
    except (GateError, ValueError, KeyError) as e:
        print(f"error\n{e}")
        return 2
    print(f"{answer}\n{why}")
    return 0 if answer in ("pass", "not-needed") else 1


if __name__ == "__main__":
    sys.exit(main())
