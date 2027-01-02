#!/usr/bin/env python3
"""Wait for the pull-request CI run on a pull request's current head, then print each job.

    python3 -I .claude/skills/work-issue/scripts/ci_wait.py <pull request number>

First line: `green`, `red` or `refused`. Exit 0, 1 or 2. Run it in the background right after a push.

It takes the place of a hand-typed `gh pr checks --watch`, which exits at once when started before GitHub lists the checks
(POLY-302 twice) and which watches whatever run it finds, not the one on the pushed head. This script waits for the run whose
head is the pull request's head, waits for that run to end, and refuses if the head moved meanwhile. It merges nothing.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time

FIND_SECONDS = float(os.environ.get("CI_WAIT_FIND_SECONDS", "600"))
RUN_SECONDS = float(os.environ.get("CI_WAIT_RUN_SECONDS", "3600"))
POLL_SECONDS = float(os.environ.get("CI_WAIT_POLL_SECONDS", "20"))


class Refused(Exception):
    pass


def gh(*args: str):
    try:
        done = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise Refused(f"gh {' '.join(args[:2])} did not run: {e}") from e
    if done.returncode != 0:
        raise Refused(f"gh {' '.join(args[:2])} exited {done.returncode}: {done.stderr.strip()[:200]}")
    try:
        return json.loads(done.stdout)
    except ValueError as e:
        raise Refused(f"gh {' '.join(args[:2])} answered no JSON") from e


def head_of(number: str) -> tuple[str, str]:
    pr = gh("pr", "view", number, "--json", "headRefOid,headRefName,state")
    if pr.get("state") != "OPEN":
        raise Refused(f"pull request {number} is {pr.get('state')}, not OPEN")
    return pr["headRefOid"], pr["headRefName"]


def run_on(head: str, branch: str):
    runs = gh("run", "list", "--branch", branch, "--event", "pull_request", "--limit", "30", "--json", "databaseId,headSha")
    ids = [r["databaseId"] for r in runs if r.get("headSha") == head]
    return max(ids) if ids else None


def wait(number: str) -> tuple[str, list[str]]:
    head, branch = head_of(number)
    started = time.monotonic()
    run = run_on(head, branch)
    while run is None:
        if time.monotonic() - started >= FIND_SECONDS:
            raise Refused(f"no pull_request run on head {head[:12]} after {FIND_SECONDS:.0f} s")
        time.sleep(POLL_SECONDS)
        run = run_on(head, branch)
    started = time.monotonic()
    while True:
        view = gh("run", "view", str(run), "--json", "status,conclusion,jobs")
        if view.get("status") == "completed":
            break
        if time.monotonic() - started >= RUN_SECONDS:
            raise Refused(f"run {run} on head {head[:12]} did not end in {RUN_SECONDS:.0f} s")
        time.sleep(POLL_SECONDS)
    now, _ = head_of(number)
    if now != head:
        raise Refused(f"the head moved from {head[:12]} to {now[:12]} while run {run} was watched")
    jobs = [f"{j.get('conclusion') or j.get('status')}\t{j.get('name')}" for j in view.get("jobs", [])]
    lines = [f"run {run} on head {head[:12]}: {view.get('conclusion')}", *sorted(jobs)]
    return ("green" if view.get("conclusion") == "success" else "red"), lines


def main(argv: list[str]) -> int:
    if len(argv) != 1 or not argv[0].isdigit():
        print("refused\nusage: ci_wait.py <pull request number>")
        return 2
    try:
        word, lines = wait(argv[0])
    except Refused as e:
        print(f"refused\n{e}")
        return 2
    except (KeyError, TypeError, AttributeError) as e:
        print(f"refused\ngh answered an unexpected shape: {type(e).__name__} {e}")
        return 2
    print("\n".join([word, *lines]))
    return 0 if word == "green" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
