#!/usr/bin/env python3
"""Read staging once, read-only, and say whether a commit is running there.

    python3 -I .claude/skills/verify/scripts/staging_read.py [--sha <commit>]

First line of the answer, and the exit code:
    healthy   0   the commit's build was deployed and reached `healthy`; the status is not RED. A later commit may run
                  now: the answer then names it (a later commit of main holds this one)
    waiting   3   the commit's build is a candidate and has not reached `healthy` yet
    not-seen  3   the log's tail holds no candidate line for the commit
    stopped   1   the commit's build was refused, or the status is RED, or a container is not healthy
    refused   2   no key is loaded, the ssh call failed, or the answer could not be read

With no --sha the first line is `status` (0) or `stopped` (1) from the status line and the containers alone.

The remote command is one fixed string: nothing the caller passes reaches the box. It reads and changes nothing.
The key is the Principal's (`ssh-add`), and so is the go-ahead for every read.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys

HOST = "polyops@staging.polycarpic.com"
LOG = "/var/lib/polycarpic/state/deploy/staging/deploy.log"
REMOTE = (
    "sudo -n polycarpic-ops status; echo '---LOG'; sudo -n tail -n 60 " + LOG + "; "
    "echo '---PS'; sudo -n docker ps --format '{{.Names}} {{.Status}}'"
)
SHA = re.compile(r"[0-9a-f]{7,40}")
LINE = re.compile(r"(\S+Z) (\S+) (.*)")
# An event that ends a candidate's run without `healthy`. Any event this list does not name is treated the same way.
PROGRESS = {"candidate", "verified", "migrated", "up", "healthy"}


def parse(text: str, sha: str | None) -> tuple[str, list[str]]:
    """-> (verdict, lines to print). Raises ValueError when the answer does not have the three parts."""
    if "---LOG" not in text or "---PS" not in text:
        raise ValueError("the answer has no log or container part")
    status, rest = text.split("---LOG", 1)
    log, ps = rest.split("---PS", 1)
    head = next((l for l in status.splitlines() if l.startswith("polycarpic-ops status")), None)
    state = next((l for l in status.splitlines() if l.startswith("STATUS ")), None)
    if head is None or state is None:
        raise ValueError("the answer has no status line")
    out = [head.strip(), state.strip()]
    containers = [l.split(" ", 1) for l in ps.splitlines() if l.strip()]
    staging = [c for c in containers if len(c) == 2 and c[0].startswith("polycarpic-staging-")]
    if not staging:
        raise ValueError("the answer lists no staging container")
    sick = [c[0] for c in staging if "(healthy)" not in c[1]]
    out.append("containers: %d staging, %s" % (len(staging), "all healthy" if not sick else "not healthy: " + ", ".join(sick)))
    red = state.startswith("STATUS RED")
    if sha is None:
        return ("stopped" if red or sick else "status"), out

    events = [m.groups() for m in (LINE.fullmatch(l.strip()) for l in log.splitlines()) if m]
    if not events:  # a log that could not be read is not a commit that has not arrived
        raise ValueError("the answer holds no line of the deploy log")
    digest = when = None
    for at, event, fields in events:  # only the candidate line carries the commit; the last one for this commit counts
        parts = fields.split()
        if event == "candidate" and len(parts) == 2 and parts[1].startswith(sha):
            digest, when = parts[0], at
    if digest is None:
        out.append("no candidate line for %s in the last %d log lines" % (sha, len(events)))
        return ("stopped" if red or sick else "not-seen"), out
    after = [(at, event) for at, event, fields in events if at >= when and digest in fields.split()]
    last_at, last = after[-1]
    out.append("%s: candidate %s, last event `%s` at %s, digest %s" % (sha, when, last, last_at, digest[7:19]))
    later = [fields.split()[1][:9] for at, event, fields in events if event == "candidate" and at > when and len(fields.split()) == 2 and fields.split()[0] != digest]
    if later:
        out.append("a later candidate follows: %s" % later[-1])
    if any(event not in PROGRESS for _, event in after):
        return "stopped", out
    if last != "healthy":
        return ("stopped" if red else "waiting"), out
    return ("stopped" if red or sick else "healthy"), out


CODES = {"healthy": 0, "status": 0, "stopped": 1, "waiting": 3, "not-seen": 3}


SSH = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HOST, REMOTE]


def main(argv: list[str], run=subprocess.run, out=print) -> int:
    """`run` and `out` are parameters so every refusal and exit code is tested without a key or a box."""
    ap = argparse.ArgumentParser()
    ap.add_argument("--sha")
    args = ap.parse_args(argv)
    if args.sha is not None and not SHA.fullmatch(args.sha):
        out("refused\n--sha takes 7 to 40 hex characters")
        return 2
    if run(["ssh-add", "-l"], capture_output=True).returncode != 0:
        out("refused\nno key is loaded: the Principal runs ssh-add and gives the go-ahead")
        return 2
    try:
        r = run(SSH, capture_output=True, text=True, timeout=90)
    except subprocess.TimeoutExpired:
        out("refused\nthe ssh call timed out")
        return 2
    if r.returncode != 0:
        out("refused\nssh exited %d: %s" % (r.returncode, (r.stderr.strip().splitlines() or [""])[-1][:160]))
        return 2
    try:
        verdict, lines = parse(r.stdout, args.sha)
    except ValueError as e:
        out("refused\n%s" % e)
        return 2
    out(verdict)
    out("\n".join(lines))
    return CODES[verdict]


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
