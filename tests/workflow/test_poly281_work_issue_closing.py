"""POLY-281: the closing steps `/work-issue` took over from the roster's finish and merge skills.

The metrics sync is a script and is run here against a fixture repository. The rest is text the session follows,
so the sentences are held whole, and the commands in the reference file are checked against the tree.
"""
from __future__ import annotations

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SKILL_DIR = REPO_ROOT / ".claude" / "skills" / "work-issue"
SYNC = SKILL_DIR / "scripts" / "metrics_sync.sh"


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, check=True).stdout


def sync(cwd: Path) -> subprocess.CompletedProcess:
    return subprocess.run(["bash", str(SYNC)], cwd=cwd, capture_output=True, text=True)


class MetricsSync(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="poly281-"))
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", str(self.tmp)]))
        self.origin = self.tmp / "origin.git"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(self.origin)], check=True)
        self.repo = self.tmp / "repo"
        subprocess.run(["git", "clone", "-q", str(self.origin), str(self.repo)], check=True, capture_output=True)
        for k, v in (("user.email", "t@example.com"), ("user.name", "t")):
            git(self.repo, "config", k, v)
        (self.repo / "README.md").write_text("x\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "seed")
        git(self.repo, "push", "-q", "origin", "HEAD:main")

    def with_metrics_worktree(self) -> Path:
        git(self.repo, "checkout", "-q", "--orphan", "metrics")
        git(self.repo, "rm", "-q", "-rf", ".")
        (self.repo / ".gitattributes").write_text("*.jsonl merge=union\n")
        for name in ("test-runs.jsonl", "token-usage.jsonl"):
            (self.repo / name).write_text('{"n": 0}\n')
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "metrics seed")
        git(self.repo, "push", "-q", "origin", "metrics")
        git(self.repo, "checkout", "-q", "main")
        m = self.repo / "process" / "cairn" / "metrics"
        m.parent.mkdir(parents=True)
        git(self.repo, "worktree", "add", "-q", str(m), "metrics")
        return m

    def test_new_lines_reach_the_metrics_branch_on_origin(self) -> None:
        m = self.with_metrics_worktree()
        with open(m / "token-usage.jsonl", "a") as f:
            f.write('{"n": 1}\n')
        r = sync(self.repo)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertRegex(r.stdout.splitlines()[0], r"^synced [0-9a-f]{7,}$")
        self.assertIn('{"n": 1}', git(self.origin, "show", "metrics:token-usage.jsonl"))

    def test_lines_pushed_from_elsewhere_are_kept_beside_ours(self) -> None:
        m = self.with_metrics_worktree()
        other = self.tmp / "other"
        subprocess.run(["git", "clone", "-q", "-b", "metrics", str(self.origin), str(other)], check=True, capture_output=True)
        with open(other / "token-usage.jsonl", "a") as f:
            f.write('{"n": "theirs"}\n')
        git(other, "-c", "user.email=o@example.com", "-c", "user.name=o", "commit", "-q", "-am", "theirs")
        git(other, "push", "-q", "origin", "metrics")
        with open(m / "token-usage.jsonl", "a") as f:
            f.write('{"n": "ours"}\n')
        r = sync(self.repo)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        merged = git(self.origin, "show", "metrics:token-usage.jsonl")
        self.assertIn('"theirs"', merged)
        self.assertIn('"ours"', merged)

    def test_a_commit_that_fails_is_refused_not_reported_as_synced(self) -> None:
        m = self.with_metrics_worktree()
        with open(m / "token-usage.jsonl", "a") as f:
            f.write('{"n": 1}\n')
        git_dir = Path(git(m, "rev-parse", "--absolute-git-dir").strip())
        (git_dir / "index.lock").write_text("")   # another writer holds the index
        r = sync(self.repo)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertTrue(r.stdout.startswith("refused: could not commit"), r.stdout)
        self.assertNotIn('{"n": 1}', git(self.origin, "show", "metrics:token-usage.jsonl"))

    def test_with_nothing_new_it_still_syncs(self) -> None:
        self.with_metrics_worktree()
        r = sync(self.repo)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertTrue(r.stdout.startswith("synced "), r.stdout)

    def test_a_folder_that_is_no_worktree_is_refused_and_says_what_to_run(self) -> None:
        (self.repo / "process" / "cairn" / "metrics").mkdir(parents=True)
        r = sync(self.repo)
        self.assertEqual(r.returncode, 1)
        self.assertTrue(r.stdout.startswith("refused: "), r.stdout)
        self.assertIn("ensure_metrics_worktree.py", r.stdout)

    def test_a_push_that_fails_is_refused_not_reported_as_synced(self) -> None:
        m = self.with_metrics_worktree()
        git(m, "remote", "set-url", "--push", "origin", str(self.tmp / "nowhere.git"))
        with open(m / "token-usage.jsonl", "a") as f:
            f.write('{"n": 1}\n')
        r = sync(self.repo)
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertTrue(r.stdout.startswith("refused: "), r.stdout)
        self.assertNotIn("synced", r.stdout)


class SkillText(unittest.TestCase):
    def setUp(self) -> None:
        self.skill = (SKILL_DIR / "SKILL.md").read_text()
        self.closing = (SKILL_DIR / "references" / "closing.md").read_text()

    def after_the_merge(self) -> str:
        return self.skill.split("\n## 7. After the merge\n", 1)[1].split("\n## ", 1)[0]

    def test_the_metrics_sync_is_a_step_after_the_merge(self) -> None:
        self.assertIn(
            "\n4. `bash .claude/skills/work-issue/scripts/metrics_sync.sh <the merged branch>` pushes this machine's timings and "
            "token records to the `metrics` branch. A `refused` answer is fixed now:", self.after_the_merge())

    def test_the_receiver_restart_names_every_engine_file_and_no_other_skill(self) -> None:
        step = [l for l in self.after_the_merge().splitlines() if "receiver's engine" in l]
        self.assertEqual(len(step), 1)
        for path in ("scripts/cairn/otel_receiver.py", "scripts/cairn/backfill_tokens.py", "scripts/cairn/cairn.py",
                     "scripts/cairn/worktree_root.py", "scripts/cairn/cairnlib/"):
            self.assertIn(f"`{path}`", step[0])
            self.assertIn(f"`{path}`", self.closing)
            self.assertTrue((REPO_ROOT / path).exists(), path)
        self.assertNotIn("/merge-pr", self.skill)
        self.assertNotIn("/finish-feature", self.skill)

    def test_the_restart_is_written_out_and_must_end_on_a_current_engine(self) -> None:
        for line in ("python3 scripts/cairn/otel_receiver.py --stop",
                     "python3 scripts/cairn/otel_receiver.py --ensure-running </dev/null",
                     "python3 scripts/cairn/otel_receiver.py --status",
                     "`--status` must print `engine: current`."):
            self.assertIn(line, self.closing)

    def test_the_dashboard_checks_are_named_before_the_push(self) -> None:
        self.assertIn("A change under `scripts/cairn/dashboard/` has three more checks first: `references/closing.md`.", self.skill)
        for cmd in ("node ./node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.app.json",
                    "python3 scripts/cairn/check_dist_freshness.py", 'node --test "scripts/cairn/tests/js/**/*.test.js"'):
            self.assertIn(cmd, self.closing)

    def test_every_script_the_closing_file_runs_exists(self) -> None:
        scripts = set(re.findall(r"python3 (scripts/cairn/[a-z_]+\.py)", self.closing))
        self.assertGreaterEqual(len(scripts), 2)
        for rel in sorted(scripts):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file())

    def test_the_loop_record_goes_on_the_pull_request(self) -> None:
        self.assertIn("`scripts/cairn/cairn loop-stats <ID> | gh pr comment <n> --body-file -`", self.skill)

    def test_a_dropped_pull_request_does_not_leave_a_loop_open(self) -> None:
        self.assertIn("A feature branch that is not merged counts as an open loop for as long as it exists, whatever its "
                      "issue's status:", self.closing)
        self.assertIn("both need their word", self.closing)

    def test_every_path_the_closing_file_names_is_whole(self) -> None:
        for rel in re.findall(r"`((?:scripts|\.claude)/[A-Za-z0-9_./-]+\.(?:sh|py))`", self.closing):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), rel)

    def test_a_release_is_never_tagged_unasked(self) -> None:
        self.assertIn("Ask the Principal first; never tag unasked.", self.closing)

    def test_the_guards_table_names_the_check_that_does_not_run(self) -> None:
        guards = (SKILL_DIR / "references" / "guards.md").read_text()
        self.assertIn("`references/guards.md`", self.skill)
        self.assertIn("Runs only for a judged author, so not for the session. Unchecked here:", guards)
        for path in re.findall(r"`((?:\.githooks|\.claude/hooks|scripts/cairn)/[A-Za-z0-9_./-]+)`", guards):
            with self.subTest(path):
                self.assertTrue((REPO_ROOT / path).exists(), path)


if __name__ == "__main__":
    unittest.main()
