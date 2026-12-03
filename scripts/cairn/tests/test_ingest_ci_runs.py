"""POLY-79 ruling addendum 1 (79h): `scripts/cairn/ingest_ci_runs.py`.

Ingests the branch's CI test-run artifacts (`ci-test-runs-*`) into
`<metrics-dir>/test-runs.jsonl`. `gh` is a stub executable passed with `--gh`
(no PATH patching): for `run list` it prints fixture JSON, for `run download`
it copies fixture files into `--dir`, and it appends its argv to a log.

Every refusal asserts the exit code and what the message names; each has a
positive case. `GITHUB_ACTIONS` is removed from the child environment except
in the test that sets it (CI itself runs with it true).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

import helpers  # noqa: F401

# INGEST_SCRIPT=<file> runs the same tests against a stand-in (the red run uses
# a do-nothing script, so failures are assertions and not a missing file).
SCRIPT = Path(os.environ.get("INGEST_SCRIPT", helpers.CAIRN_DIR / "ingest_ci_runs.py"))

STUB = '''#!/usr/bin/env python3
import json, os, shutil, sys
from pathlib import Path
argv = sys.argv[1:]
with open(os.environ["STUB_LOG"], "a") as f:
    f.write(json.dumps(argv) + "\\n")
if os.environ.get("STUB_FAIL"):
    sys.stderr.write("stub gh: simulated failure\\n")
    sys.exit(1)
if argv[:2] == ["run", "list"]:
    print(Path(os.environ["STUB_RUNS"]).read_text())
    sys.exit(0)
if argv[:2] == ["run", "download"]:
    run_id = argv[2]
    dest = Path(argv[argv.index("--dir") + 1])
    src = Path(os.environ["STUB_ARTIFACTS"]) / run_id
    if src.is_dir():
        shutil.copytree(src, dest, dirs_exist_ok=True)
    sys.exit(0)
sys.stderr.write("stub gh: unhandled " + repr(argv) + "\\n")
sys.exit(1)
'''


def record(ts, runner="ci:unit", who="ci", session="run-1", **extra):
    rec = {
        "ts": ts, "who": who, "gate": "ci", "full": True, "runner": runner, "sha": "abc123",
        "branch": "feature/poly-79-x", "seconds": 12.5, "jobs": 4, "files": 10, "tests": 100,
        "skipped": 1, "ok": True, "failures": 0, "errors": 0, "session": session,
    }
    rec.update(extra)
    return rec


class IngestBase(unittest.TestCase):
    def setUp(self):
        self.tmp = helpers.make_empty_tmp_dir(self)
        self.cwd = self.tmp / "repo"
        self.cwd.mkdir()
        (self.cwd / "keep.txt").write_text("untouched\n", encoding="utf-8")
        self.metrics = self.tmp / "metrics"
        self.metrics.mkdir()
        self.runs_file = self.tmp / "runs.json"
        self.artifacts = self.tmp / "artifacts"
        self.log = self.tmp / "gh.log"
        self.stub = self.tmp / "stub-gh"
        self.stub.write_text(STUB, encoding="utf-8")
        self.stub.chmod(0o755)
        self.set_runs([])

    def set_runs(self, runs):
        self.runs_file.write_text(json.dumps(runs), encoding="utf-8")

    def add_artifact(self, run_id, name, records):
        d = self.artifacts / str(run_id) / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "ci-test-runs.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")

    def ledger(self):
        p = self.metrics / "test-runs.jsonl"
        return [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()] if p.exists() else []

    def ingest(self, extra_env=None, branch="feature/poly-79-x"):
        env = {k: v for k, v in os.environ.items() if k != "GITHUB_ACTIONS"}
        env.update(STUB_LOG=str(self.log), STUB_RUNS=str(self.runs_file), STUB_ARTIFACTS=str(self.artifacts))
        env.update(extra_env or {})
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--branch", branch, "--metrics-dir", str(self.metrics), "--gh", str(self.stub)],
            capture_output=True, text=True, cwd=self.cwd, env=env,
        )

    def gh_calls(self):
        return [json.loads(l) for l in self.log.read_text().splitlines()] if self.log.exists() else []

    def two_runs_two_artifacts(self):
        self.set_runs([{"databaseId": 11, "status": "completed"}, {"databaseId": 12, "status": "completed"}])
        for run_id, base in ((11, "2026-12-02T10:0"), (12, "2026-12-02T11:0")):
            self.add_artifact(run_id, "ci-test-runs-unit", [record(f"{base}1:00Z", "ci:unit", session=f"r{run_id}")])
            self.add_artifact(run_id, "ci-test-runs-db", [record(f"{base}2:00Z", "ci:db", session=f"r{run_id}", foo="drop-me")])


class IngestTests(IngestBase):
    def test_two_runs_times_two_artifacts_append_four_lines_and_drop_extra_keys(self):
        self.two_runs_two_artifacts()
        r = self.ingest()
        self.assertEqual(r.returncode, 0, r.stderr)
        lines = self.ledger()
        self.assertEqual(len(lines), 4)
        self.assertEqual(sorted(l["runner"] for l in lines), ["ci:db", "ci:db", "ci:unit", "ci:unit"])
        self.assertTrue(all("foo" not in l for l in lines), "keys outside the schema are dropped")
        allowed = set("ts who gate full runner sha branch seconds jobs files tests skipped ok failures errors session".split())
        self.assertTrue(all(set(l) <= allowed for l in lines))

    def test_the_stub_is_asked_for_completed_runs_of_this_branch_and_workflow(self):
        self.two_runs_two_artifacts()
        self.ingest()
        calls = self.gh_calls()
        listing = next(c for c in calls if c[:2] == ["run", "list"])
        self.assertIn("feature/poly-79-x", listing)
        self.assertIn("ci.yml", listing)
        downloads = [c for c in calls if c[:2] == ["run", "download"]]
        self.assertEqual(sorted(c[2] for c in downloads), ["11", "12"])
        self.assertTrue(all("ci-test-runs-*" in c for c in downloads))

    def test_running_it_twice_appends_nothing_the_second_time(self):
        self.two_runs_two_artifacts()
        self.ingest()
        first = (self.metrics / "test-runs.jsonl").read_bytes()
        r = self.ingest()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.metrics / "test-runs.jsonl").read_bytes(), first)

    def test_existing_ledger_lines_are_kept_and_the_dedupe_key_is_session_runner_ts(self):
        self.set_runs([{"databaseId": 11, "status": "completed"}])
        rec = record("2026-12-02T10:01:00Z", session="r11")
        self.add_artifact(11, "ci-test-runs-unit", [rec, record("2026-12-02T10:05:00Z", session="r11")])
        (self.metrics / "test-runs.jsonl").write_text(json.dumps(rec) + "\n", encoding="utf-8")
        self.assertEqual(self.ingest().returncode, 0)
        lines = self.ledger()
        self.assertEqual(len(lines), 2, "the already-present line is skipped, the new one appended")
        self.assertEqual(lines[0], rec)

    def test_a_line_that_is_not_who_ci_is_rejected_and_named(self):
        self.set_runs([{"databaseId": 11, "status": "completed"}])
        self.add_artifact(11, "ci-test-runs-unit", [
            record("2026-12-02T10:01:00Z", who="qa-engineer"),
            record("2026-12-02T10:02:00Z"),
        ])
        r = self.ingest()
        self.assertEqual(len(self.ledger()), 1)
        self.assertIn("qa-engineer", r.stderr)

    def test_a_runner_without_the_ci_prefix_is_rejected_and_named(self):
        self.set_runs([{"databaseId": 11, "status": "completed"}])
        self.add_artifact(11, "ci-test-runs-unit", [
            record("2026-12-02T10:01:00Z", runner="run_tests"),
            record("2026-12-02T10:02:00Z"),
        ])
        r = self.ingest()
        self.assertEqual(len(self.ledger()), 1)
        self.assertIn("run_tests", r.stderr)

    def test_an_in_progress_run_is_not_downloaded(self):
        self.set_runs([{"databaseId": 11, "status": "completed"}, {"databaseId": 12, "status": "in_progress"}])
        self.add_artifact(11, "ci-test-runs-unit", [record("2026-12-02T10:01:00Z")])
        self.add_artifact(12, "ci-test-runs-unit", [record("2026-12-02T11:01:00Z", session="r12")])
        self.assertEqual(self.ingest().returncode, 0)
        downloads = [c[2] for c in self.gh_calls() if c[:2] == ["run", "download"]]
        self.assertEqual(downloads, ["11"])
        self.assertEqual(len(self.ledger()), 1)

    def test_nothing_to_do_exits_zero_and_creates_no_rows(self):
        r = self.ingest()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.ledger(), [])

    def test_a_failing_gh_exits_one_and_leaves_the_file_byte_identical(self):
        (self.metrics / "test-runs.jsonl").write_text(json.dumps(record("2026-12-01T00:00:00Z", runner="run_tests", who="qa")) + "\n", encoding="utf-8")
        before = (self.metrics / "test-runs.jsonl").read_bytes()
        self.two_runs_two_artifacts()
        r = self.ingest({"STUB_FAIL": "1"})
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual((self.metrics / "test-runs.jsonl").read_bytes(), before)

    def test_github_actions_true_is_refused_and_writes_nothing(self):
        self.two_runs_two_artifacts()
        r = self.ingest({"GITHUB_ACTIONS": "true"})
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("GITHUB_ACTIONS", r.stderr)
        self.assertEqual(self.ledger(), [])
        self.assertEqual(self.gh_calls(), [], "a refused run must not call gh at all")

    def test_no_file_outside_the_metrics_dir_changes(self):
        self.two_runs_two_artifacts()
        snapshot = {p: p.read_bytes() for p in self.cwd.rglob("*") if p.is_file()}
        self.ingest()
        self.assertEqual({p: p.read_bytes() for p in self.cwd.rglob("*") if p.is_file()}, snapshot)
        self.assertEqual(sorted(p.name for p in self.metrics.iterdir()), ["test-runs.jsonl"])


if __name__ == "__main__":
    unittest.main()
