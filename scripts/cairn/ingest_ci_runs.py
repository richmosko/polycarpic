#!/usr/bin/env python3
"""ingest_ci_runs.py -- POLY-79 ruling addendum 1.

Ingests the branch's CI test-run artifacts (`ci-test-runs-*`, uploaded by the
CI jobs in the `test-runs.jsonl` schema, `who: "ci"`, `runner: "ci:<job>"`)
into `<metrics-dir>/test-runs.jsonl`, so `cairn loop-stats` can compare a CI
full run with CI full runs. Run by `work-issue`'s `metrics_sync.sh` before its metrics commit.

    ingest_ci_runs.py [--branch B] [--metrics-dir D] [--gh PATH]

Exit codes: 0 ingested or nothing to do; 1 when `gh` fails (the file is left
byte-identical; the skill treats it as a warning); 2 refused (GITHUB_ACTIONS).
CI never writes the repo (POLY-96 ruling section 3, SECURITY S96-14): the
script refuses to run when GITHUB_ACTIONS=true.

Dedupe key: (session, runner, ts). A line is accepted only when who == "ci" and
runner starts with "ci:"; keys outside the schema are dropped.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCHEMA_KEYS = ("ts", "who", "gate", "full", "runner", "sha", "branch", "seconds", "jobs",
               "files", "tests", "skipped", "ok", "failures", "errors", "session")


def _current_branch() -> Optional[str]:
    r = subprocess.run(["git", "branch", "--show-current"], capture_output=True, text=True)
    return r.stdout.strip() or None if r.returncode == 0 else None


def _default_metrics_dir() -> Path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from worktree_root import main_checkout_root  # noqa: E402
    return main_checkout_root(Path.cwd()) / "process" / "cairn" / "metrics"


def _key(rec: Dict[str, Any]) -> Tuple[Any, Any, Any]:
    return (rec.get("session"), rec.get("runner"), rec.get("ts"))


def _existing_keys(path: Path) -> Set[Tuple[Any, Any, Any]]:
    keys: Set[Tuple[Any, Any, Any]] = set()
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                rec = json.loads(line)
            except Exception:
                continue
            if isinstance(rec, dict):
                keys.add(_key(rec))
    return keys


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--branch", default=None)
    ap.add_argument("--metrics-dir", default=None)
    ap.add_argument("--gh", default="gh")
    args = ap.parse_args(argv)

    if os.environ.get("GITHUB_ACTIONS") == "true":
        print("ingest_ci_runs: refusing to run with GITHUB_ACTIONS=true -- CI never writes the repo", file=sys.stderr)
        return 2

    branch = args.branch or _current_branch()
    if not branch:
        print("ingest_ci_runs: no --branch given and no current branch", file=sys.stderr)
        return 1
    metrics_dir = Path(args.metrics_dir) if args.metrics_dir else _default_metrics_dir()
    ledger = metrics_dir / "test-runs.jsonl"

    listing = subprocess.run(
        [args.gh, "run", "list", "--branch", branch, "--workflow", "ci.yml",
         "--json", "databaseId,status", "--limit", "100"],
        capture_output=True, text=True,
    )
    if listing.returncode != 0:
        print(f"ingest_ci_runs: gh run list failed: {listing.stderr.strip()}", file=sys.stderr)
        return 1
    try:
        runs = json.loads(listing.stdout or "[]")
    except json.JSONDecodeError as e:
        print(f"ingest_ci_runs: gh run list returned unreadable JSON: {e}", file=sys.stderr)
        return 1

    seen = _existing_keys(ledger)
    new_lines: List[str] = []
    for run in runs:
        if run.get("status") != "completed":
            continue
        run_id = str(run.get("databaseId"))
        with tempfile.TemporaryDirectory(prefix="ingest-ci-") as tmp:
            dl = subprocess.run(
                [args.gh, "run", "download", run_id, "--pattern", "ci-test-runs-*", "--dir", tmp],
                capture_output=True, text=True,
            )
            if dl.returncode != 0:
                if "no valid artifacts" in dl.stderr.lower():
                    continue  # a run that uploaded nothing (cancelled early) is normal
                print(f"ingest_ci_runs: gh run download {run_id} failed: {dl.stderr.strip()}", file=sys.stderr)
                return 1
            for f in sorted(Path(tmp).rglob("ci-test-runs.jsonl")):
                for line in f.read_text(encoding="utf-8").splitlines():
                    if not line.strip():
                        continue
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        print(f"ingest_ci_runs: run {run_id}: unreadable line skipped", file=sys.stderr)
                        continue
                    if not isinstance(rec, dict) or rec.get("who") != "ci" or not str(rec.get("runner", "")).startswith("ci:"):
                        print(f"ingest_ci_runs: run {run_id}: rejected line (who={rec.get('who')!r}, "
                              f"runner={rec.get('runner')!r}); only who=ci with a ci: runner is ingested", file=sys.stderr)
                        continue
                    kept = {k: rec[k] for k in SCHEMA_KEYS if k in rec}
                    if _key(kept) in seen:
                        continue
                    seen.add(_key(kept))
                    new_lines.append(json.dumps(kept))

    if new_lines:
        metrics_dir.mkdir(parents=True, exist_ok=True)
        lead = ""
        if ledger.exists() and ledger.stat().st_size and not ledger.read_bytes().endswith(b"\n"):
            lead = "\n"  # never glue a new line onto an unterminated last line
        with open(ledger, "a", encoding="utf-8") as f:
            f.write(lead + "\n".join(new_lines) + "\n")
    print(f"ingest_ci_runs: appended {len(new_lines)} line(s) to {ledger}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
