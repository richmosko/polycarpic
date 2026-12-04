"""POLY-184 A4 (the reader), record-format.md and seceng's S12 to S14.

`python3 scripts/cairn/pre_pr_record.py check --command '<the skill's own command string>'`, run with the checkout as cwd, exits 0 (the skill skips the
cairn Python suite) only when ALL hold, and otherwise prints the reason on stdout or stderr and exits 1 (the suite runs as today):
  * `<git rev-parse --absolute-git-dir>/pre-pr-record.json` exists and parses; `schema` is 1;
  * `commit` equals `git rev-parse HEAD` and `tree` equals `HEAD^{tree}`, both compared whole (40-hex);
  * `toplevel` equals this checkout's `git rev-parse --show-toplevel`;
  * `git status --porcelain` is empty (an untracked file counts);
  * the `cairn` suite entry (name "Run cairn Python suite") has status `ran-ok` and its `command` equals the string passed to `--command`.
Any other step may be failed, skipped or not-run. The reader never writes anything.
Runs alone: python3 -m unittest scripts/cairn/tests/test_pre_pr_record.py  (from the repo root, via run_tests.py -p test_pre_pr_record)
"""
from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "pre_pr_record.py"
CMD = "python3 scripts/cairn/run_tests.py --gate finish"


def git(cwd, *args):
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True)
    return r.stdout.strip()


def make_repo(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    git(root, "init", "-q")
    git(root, "config", "user.email", "a@b.c")
    git(root, "config", "user.name", "qa")
    (root / "f.txt").write_text("one\n")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "one")
    return root


def record_for(repo: Path, **over):
    rec = {
        "schema": 1,
        "commit": git(repo, "rev-parse", "HEAD"),
        "tree": git(repo, "rev-parse", "HEAD^{tree}"),
        "toplevel": git(repo, "rev-parse", "--show-toplevel"),
        "written": "2026-12-03T00:00:00Z",
        "steps": [
            {"job": "lint", "name": "Layer map checks (criterion 6)", "command": "x", "status": "failed"},
            {"job": "cairn", "name": "Run cairn Python suite", "command": CMD, "status": "ran-ok"},
        ],
        "image": {"status": "not-run", "reason": "--no-image"},
        "overall": "red",
        "not_run": ["Trivy scans"],
    }
    rec.update(over)
    return rec


def put(repo: Path, rec) -> Path:
    p = Path(git(repo, "rev-parse", "--absolute-git-dir")) / "pre-pr-record.json"
    p.write_text(rec if isinstance(rec, str) else json.dumps(rec))
    return p


def check(repo: Path, command: str = CMD):
    return subprocess.run(["python3", str(SCRIPT), "check", "--command", command], cwd=repo, capture_output=True, text=True)


class ReaderTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.repo = make_repo(Path(self._tmp.name) / "repo")

    def refused(self, r, why=""):
        self.assertEqual(r.returncode, 1, f"{why}: expected exit 1, got {r.returncode}\n{r.stdout}{r.stderr}")
        self.assertTrue((r.stdout + r.stderr).strip(), f"{why}: a refusal prints its reason")
        self.assertNotIn("Traceback", r.stderr, why)

    def test_the_script_exists(self):
        self.assertTrue(SCRIPT.exists(), "scripts/cairn/pre_pr_record.py does not exist")

    def test_honoured_on_a_clean_match_even_when_another_step_failed(self):
        put(self.repo, record_for(self.repo))
        r = check(self.repo)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_no_record_is_refused(self):
        self.refused(check(self.repo), "no record")

    def test_one_commit_after_the_record_is_refused(self):
        put(self.repo, record_for(self.repo))
        (self.repo / "f.txt").write_text("two\n")
        git(self.repo, "commit", "-qam", "two")
        self.refused(check(self.repo), "a later commit")

    def test_a_modified_tracked_file_is_refused(self):
        put(self.repo, record_for(self.repo))
        (self.repo / "f.txt").write_text("changed\n")
        self.refused(check(self.repo), "dirty tracked file")

    def test_an_untracked_file_is_refused(self):
        put(self.repo, record_for(self.repo))
        (self.repo / "new.txt").write_text("x")
        self.refused(check(self.repo), "untracked file")

    def test_same_tree_new_commit_is_refused(self):
        put(self.repo, record_for(self.repo))
        git(self.repo, "commit", "-q", "--allow-empty", "-m", "empty")
        self.refused(check(self.repo), "the commit sha differs while the tree is equal")

    def test_a_record_copied_from_another_worktrees_git_dir_is_refused(self):
        other = Path(self._tmp.name) / "other"
        git(self.repo, "worktree", "add", "-q", "--detach", str(other))
        rec = record_for(self.repo)  # toplevel is the main checkout
        put(other, rec)
        self.refused(check(other), "toplevel of another worktree")

    def test_a_different_command_string_is_refused(self):
        put(self.repo, record_for(self.repo))
        self.refused(check(self.repo, "( cd scripts/cairn && python3 run_tests.py --gate finish )"), "the skill's own string differs")

    def test_schema_2_is_refused(self):
        put(self.repo, record_for(self.repo, schema=2))
        self.refused(check(self.repo), "schema 2")

    def test_a_short_sha_is_refused(self):
        put(self.repo, record_for(self.repo, commit=git(self.repo, "rev-parse", "HEAD")[:12]))
        self.refused(check(self.repo), "12-hex commit")
        put(self.repo, record_for(self.repo, tree=git(self.repo, "rev-parse", "HEAD^{tree}")[:12]))
        self.refused(check(self.repo), "12-hex tree")

    def test_the_suite_entry_must_be_ran_ok(self):
        for status in ("failed", "skipped", "not-run"):
            rec = record_for(self.repo)
            rec["steps"][1]["status"] = status
            put(self.repo, rec)
            self.refused(check(self.repo), f"suite status {status}")

    def test_a_missing_suite_entry_is_refused(self):
        rec = record_for(self.repo)
        rec["steps"] = rec["steps"][:1]
        put(self.repo, rec)
        self.refused(check(self.repo), "no suite entry")

    def test_the_suite_entry_with_another_command_is_refused(self):
        rec = record_for(self.repo)
        rec["steps"][1]["command"] = "python3 scripts/cairn/run_tests.py"
        put(self.repo, rec)
        self.refused(check(self.repo), "record command differs from the skill's")

    def test_malformed_json_and_non_objects_are_refused_without_a_traceback(self):
        for bad in ("{not json", "[]", "null", ""):
            put(self.repo, bad)
            self.refused(check(self.repo), f"bad record {bad!r}")

    def test_the_reader_writes_nothing(self):
        p = put(self.repo, record_for(self.repo))
        before = (p.read_text(), sorted(x.name for x in self.repo.iterdir()))
        check(self.repo)
        self.assertEqual((p.read_text(), sorted(x.name for x in self.repo.iterdir())), before)


if __name__ == "__main__":
    unittest.main()
