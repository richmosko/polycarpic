#!/usr/bin/env python3
"""May this pull request merge now? Answers from facts read live, never from what was true earlier in the session.

    python3 -I .claude/skills/work-issue/scripts/merge_gate.py <pull request number>

Run it in the pull request's own checkout. The first line printed is the answer:

    merge    exit 0   every fact holds and the risk script answers low, or reviewed with its read recorded
    ask      exit 3   every fact holds and the risk script answers high: the Principal's word, then the merge
    refused  exit 1   a fact does not hold; each one follows on its own line
    refused  exit 2   a fact could not be read (gh or git failed, or answered what was not asked)

Any other exit, or no first line, is a refusal. The script never merges and takes no flag that turns `ask` into
`merge`: the Principal's word stays outside it.

The facts:
  - the pull request is open, into `main`, and its merge state is CLEAN;
  - this checkout is on the pull request's branch, at its head, with nothing uncommitted, and origin holds that head;
  - every check on the pull request is green or skipped, and at least one is green;
  - the branch names an issue (`feature/<id>-...`), whose file on origin reads `status: done` and names this pull request;
  - `process/STATE.md` changed only inside its Active Feature block, which reads closed for this issue and pull request;
  - `risk.py` ran on that head and exited 0;
  - unless it answered low: `process/cairn/reviews/<ID>/review.md` holds one `## Reviewed shas` block, with one line
    per reviewer and no blocking finding open, and each sha is the head or everything since it is low. The security
    line is required when the risk answer is high and names a security surface or a path under `docs/SECURITY/`.
    A read made before `main` was merged into the branch is older than what that merge brought in, so it counts only
    when all of that is low: otherwise that reviewer reads again.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys

RISK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "risk.py")
LEVELS = ("low", "reviewed", "high")
SECURITY_SURFACES = ("auth", "tenancy", "ledger", "migrations", "secrets", "imports")
GREEN, SKIPPED = "pass", "skipping"
HEADING = "## Reviewed shas"
READ = re.compile(r"- (general|security): `?([0-9a-f]{9,40})`?")
NO_BLOCKING = "- blocking open: none"
STATE = "process/STATE.md"
STATE_HEADING = "## Active Feature"
STATE_FREE = ("_None. ", "- **Next:** ")  # the two lines a closing commit writes
PR_KEYS = ("state", "mergeStateStatus", "headRefOid", "headRefName", "baseRefName", "url")


class Refused(Exception):
    """A fact does not hold."""


class GateError(Exception):
    """A fact could not be read."""


def run(cmd: list[str], cwd: str | None = None, ok: tuple[int, ...] = (0,)) -> subprocess.CompletedProcess:
    try:
        r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    except OSError as e:
        raise GateError(f"{cmd[0]}: {e}") from e
    if r.returncode not in ok:
        raise GateError(f"{' '.join(cmd[:3])} failed ({r.returncode}): {r.stderr.strip()[:300]}")
    return r


def git(top: str | None, *args: str) -> str:
    return run(["git", *args], cwd=top).stdout.strip()


def shown(top: str, rev: str, path: str) -> str | None:
    """The file at that commit, or None when it is not there."""
    r = run(["git", "show", f"{rev}:{path}"], cwd=top, ok=(0, 128))
    return r.stdout if r.returncode == 0 else None


def pr_facts(number: str) -> dict:
    out = run(["gh", "pr", "view", number, "--json", ",".join(PR_KEYS)]).stdout
    try:
        facts = json.loads(out)
    except ValueError as e:
        raise GateError(f"gh pr view answered no JSON: {e}") from e
    if not isinstance(facts, dict) or any(not isinstance(facts.get(k), str) for k in PR_KEYS):
        raise GateError("gh pr view left out a field that was asked for")
    return facts


def check_rows(number: str) -> list[dict]:
    # gh exits non-zero for a red or a running check and still prints the rows: the rows decide
    out = run(["gh", "pr", "checks", number, "--json", "name,bucket"], ok=(0, 1, 8)).stdout
    try:
        rows = json.loads(out)
    except ValueError as e:
        raise GateError(f"gh pr checks answered no JSON: {e}") from e
    if not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
        raise GateError("gh pr checks answered no list of checks")
    return rows


def checks_problem(rows: list[dict]) -> str | None:
    bad = [f"{r.get('name')} ({r.get('bucket') or 'no result'})" for r in rows if r.get("bucket") not in (GREEN, SKIPPED)]
    if bad:
        return "not green: " + ", ".join(bad)
    if not any(r.get("bucket") == GREEN for r in rows):
        return "no check on the pull request is green"
    return None


def issue_of(branch: str) -> str:
    m = re.fullmatch(r"feature/([a-z]+-[0-9]+)-.+", branch)
    if not m:
        raise Refused(f"the branch {branch} names no issue: a pull request outside /work-issue is merged by its own skill")
    return m.group(1).upper()


def issue_problem(text: str | None, issue: str, number: str, url: str) -> str | None:
    if text is None:
        return f"origin holds no file for the issue {issue}"
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    front = m.group(1).splitlines() if m else []
    if "status: done" not in front:
        return f"the origin copy of {issue} does not read `status: done`: the closing commit is missing"
    pr = [l.split(":", 1)[1].strip().strip("'\"") for l in front if l.startswith("pr:")]
    if len(pr) != 1 or pr[0] != url or not url.endswith(f"/pull/{number}"):
        return f"the origin copy of {issue} does not name this pull request (pull/{number})"
    return None


def state_parts(text: str) -> tuple[list[str], list[str]]:
    """(the lines outside the Active Feature block, the lines inside it)."""
    lines = text.splitlines()
    at = [i for i, l in enumerate(lines) if l == STATE_HEADING]
    if len(at) != 1:
        raise Refused(f"{STATE} does not hold exactly one `{STATE_HEADING}` heading")
    end = next((i for i in range(at[0] + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    return lines[: at[0] + 1] + lines[end:], lines[at[0] + 1 : end]


def state_problem(old: str | None, new: str | None, issue: str, number: str) -> str | None:
    if new is None:
        return f"{STATE} is missing at the head"
    new_out, new_in = state_parts(new)
    old_out, old_in = state_parts(old) if old is not None else (new_out, [])
    if old_out != new_out:
        return f"{STATE} changed outside the Active Feature block: that file is printed into every session at its start"
    fixed = lambda block: [l for l in block if l.strip() and not l.startswith(STATE_FREE)]  # noqa: E731
    closed = [l for l in new_in if l.startswith(f"_None. {issue} (") and f"/pull/{number})" in l]
    if len(closed) != 1 or len([l for l in new_in if l.startswith(STATE_FREE[0])]) != 1 or len([l for l in new_in if l.startswith(STATE_FREE[1])]) > 1:
        return f"the Active Feature block of {STATE} does not read `_None. {issue} (…) merged … pull/{number}` once, with at most one Next line"
    open_lines = ("- **Feature:**", "- **Issue:**", "- **Milestone:**", "- **Branch:**", "- **Started:**", "- **Goal:**", "- **Status:**")
    if fixed(new_in) != [l for l in fixed(old_in) if not l.startswith(open_lines)]:
        return f"the Active Feature block of {STATE} holds a line that is neither the closing line, the Next line, nor its standing text"
    return None


def risk(top: str, head: str, base: str | None, runner=subprocess.run) -> tuple[str, list[str]]:
    """(level, the lines after it) from risk.py, run on the expected head. Anything but exit 0 with a known level is refused."""
    cmd = [sys.executable, "-I", RISK, "--expect-head", head] + (["--base", base] if base else [])
    r = runner(cmd, cwd=top, capture_output=True, text=True)
    lines = (r.stdout or "").splitlines()
    if r.returncode != 0 or not lines or lines[0] not in LEVELS:
        why = (lines[1] if len(lines) > 1 else (r.stderr or "").strip()[:200]) or "no answer"
        raise Refused(f"risk.py did not read the change (exit {r.returncode}): {why}")
    return lines[0], lines[1:]


def needs_security(lines: list[str]) -> bool:
    for line in lines:
        parts = line.split("\t", 2)  # a path may hold a tab: everything after the second is the path
        if len(parts) != 3:
            return True  # a line that cannot be read is not read as harmless
        if parts[0] == "high" and (parts[1] in SECURITY_SURFACES or parts[2].lower().startswith("docs/security/")):
            return True
    return False


def reviewed_shas(text: str) -> dict[str, str]:
    """One sha per reviewer, from the one `## Reviewed shas` block. Any other line in the block is refused."""
    lines = text.splitlines()
    at = [i for i, l in enumerate(lines) if l == HEADING]
    if len(at) != 1:
        raise Refused(f"review.md does not hold exactly one `{HEADING}` block")
    end = next((i for i in range(at[0] + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    reads: dict[str, str] = {}
    blocking = False
    for line in (l for l in lines[at[0] + 1 : end] if l.strip()):
        m = READ.fullmatch(line)
        if line == NO_BLOCKING:
            blocking = True
        elif not m:
            raise Refused(f"the `{HEADING}` block holds a line that is none of its fixed lines: {line[:80]}")
        elif m.group(1) in reads:
            raise Refused(f"the `{HEADING}` block names the {m.group(1)} reviewer twice")
        else:
            reads[m.group(1)] = m.group(2)
    if not blocking:
        raise Refused(f"the `{HEADING}` block does not say `{NO_BLOCKING}`")
    return reads


def read_note(top: str, head: str, who: str, sha: str) -> str:
    """One line for a read that counts; Refused for one that does not."""
    r = run(["git", "rev-parse", "--verify", "--quiet", sha + "^{commit}"], cwd=top, ok=(0, 1, 128))
    full = r.stdout.strip()
    if r.returncode != 0 or not full:
        raise Refused(f"the {who} read {sha[:9]} is no commit in this checkout")
    if run(["git", "merge-base", "--is-ancestor", full, head], cwd=top, ok=(0, 1)).returncode != 0:
        raise Refused(f"the {who} read {sha[:9]} is not a commit of this branch")
    if full == head:
        return f"{who} {full[:9]}: the head"
    level, _ = risk(top, head, full)
    if level != "low":
        raise Refused(f"the {who} read {full[:9]} is older than the head, and the change since is {level}: that reviewer reads again")
    return f"{who} {full[:9]}: everything since is low"


def decide(number: str) -> tuple[str, list[str]]:
    pr = pr_facts(number)
    head, branch = pr["headRefOid"], pr["headRefName"]
    notes = [f"pull request {number}, head {head}"]
    problems: list[str] = []
    if pr["state"] != "OPEN":
        return "refused", notes + [f"the pull request is not open ({pr['state'] or 'no state'})"]
    if pr["baseRefName"] != "main":
        problems.append(f"the pull request is into {pr['baseRefName']}, not main")
    if pr["mergeStateStatus"] != "CLEAN":
        hint = ": merge main into the branch and wait for one more run" if pr["mergeStateStatus"] == "BEHIND" else ""
        problems.append(f"the merge state is {pr['mergeStateStatus'] or 'unknown'}, not CLEAN{hint}")
    top = git(None, "rev-parse", "--show-toplevel")
    here, on = git(top, "rev-parse", "HEAD"), git(top, "rev-parse", "--abbrev-ref", "HEAD")
    if on != branch:
        return "refused", notes + problems + [f"this checkout is on {on}, not on the pull request's branch {branch}"]
    if here != head:
        return "refused", notes + problems + [f"this checkout is at {here[:9]}, not at the pull request's head {head[:9]}"]
    if git(top, "status", "--porcelain"):
        problems.append("this checkout has uncommitted or untracked changes: the answer is for commits")
    run(["git", "fetch", "-q", "origin"], cwd=top)
    origin = run(["git", "rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}"], cwd=top, ok=(0, 1)).stdout.strip()
    if origin != head:
        return "refused", notes + problems + [f"origin holds {origin[:9] or 'nothing'} for {branch}, not the head {head[:9]}"]
    why = checks_problem(check_rows(number))
    if why:
        problems.append(why)
    try:
        issue = issue_of(branch)
    except Refused as e:
        return "refused", notes + problems + [str(e)]
    why = issue_problem(shown(top, f"refs/remotes/origin/{branch}", f"process/cairn/issues/{issue}.md"), issue, number, pr["url"])
    if why:
        problems.append(why)
    base = git(top, "merge-base", "refs/remotes/origin/main", head)
    try:
        why = state_problem(shown(top, base, STATE), shown(top, head, STATE), issue, number)
    except Refused as e:
        why = str(e)
    if why:
        problems.append(why)
    try:
        level, lines = risk(top, head, None)
        notes[0] += f", risk {level}"
        if level != "low":
            text = shown(top, head, f"process/cairn/reviews/{issue}/review.md")
            if text is None:
                raise Refused(f"a {level} change has no process/cairn/reviews/{issue}/review.md")
            reads = reviewed_shas(text)
            wanted = ["general"] + (["security"] if level == "high" and needs_security(lines) else [])
            for who in wanted:
                if who not in reads:
                    problems.append(f"the `{HEADING}` block has no line for the {who} reviewer")
            for who, sha in reads.items():
                try:
                    notes.append(read_note(top, head, who, sha))
                except Refused as e:
                    problems.append(str(e))
    except Refused as e:
        level = "high"
        problems.append(str(e))
    if problems:
        return "refused", notes + problems
    return ("ask" if level == "high" else "merge"), notes


def number_arg(text: str) -> str:
    if not re.fullmatch(r"[1-9][0-9]{0,6}", text):
        raise argparse.ArgumentTypeError("a pull request number")
    return text


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("number", type=number_arg, help="the pull request's number")
    args = ap.parse_args()
    try:
        answer, lines = decide(args.number)
    except (GateError, OSError, ValueError, KeyError) as e:
        print(f"refused\ncould not be read: {e}")
        return 2
    print("\n".join([answer] + lines))
    return {"merge": 0, "ask": 3}.get(answer, 1)


if __name__ == "__main__":
    for name in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
        os.environ.pop(name, None)
    sys.exit(main())
