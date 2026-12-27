"""POLY-292: `.claude/skills/work-issue/scripts/db_gate.py`.

Both red CI runs of the POLY-280 pilot were database tests in files the author had not run. The rule "run the whole
database suite before the pull request" was prose and was missed twice, so it is a script: for a change under
`packages/` or `tests/db/` it passes only when a CI run on the pushed head has green `db` jobs.

The command-line cases run in a fixture repository with a fake `gh` first on PATH; nothing here reaches the network
or the real tracker.
"""
from __future__ import annotations

import importlib.util
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SCRIPT = REPO_ROOT / ".claude" / "skills" / "work-issue" / "scripts" / "db_gate.py"


def load():
    spec = importlib.util.spec_from_file_location("db_gate", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def job(name: str, conclusion: str = "success", status: str = "completed") -> dict:
    return {"name": name, "status": status, "conclusion": conclusion}


GREEN = [job("changes"), job("db (1)"), job("db (2)"), job("db (3)"), job("unit")]


class Needed(unittest.TestCase):
    def test_a_change_under_packages_or_tests_db_needs_the_database_jobs(self) -> None:
        g = load()
        for path in ("packages/auth/src/routing-pool.ts", "packages/db/migrations/0068_x.sql", "tests/db/a.test.ts"):
            self.assertTrue(g.needed([path, "docs/ARCH/index.html"]), path)

    def test_other_paths_do_not(self) -> None:
        g = load()
        self.assertFalse(g.needed(["docs/ARCH/index.html", "process/STATE.md", "apps/web/src/app.css", "tests/dbx/a.ts", "xpackages/a.ts"]))
        self.assertFalse(g.needed([]))


class Verdict(unittest.TestCase):
    def test_every_db_job_green_passes(self) -> None:
        ok, why = load().verdict(GREEN)
        self.assertTrue(ok, why)

    def test_one_red_shard_refuses_and_names_it(self) -> None:
        ok, why = load().verdict([job("changes"), job("db (1)"), job("db (2)", "failure"), job("db (3)")])
        self.assertFalse(ok)
        self.assertIn("db (2)", why)

    def test_a_cancelled_or_timed_out_shard_refuses(self) -> None:
        for bad in ("cancelled", "timed_out", "neutral", "", None):
            ok, _ = load().verdict([job("changes"), job("db (1)"), job("db (2)", bad), job("db (3)")])
            self.assertFalse(ok, bad)

    def test_a_shard_still_running_refuses(self) -> None:
        ok, why = load().verdict([job("changes"), job("db (1)"), job("db (2)", "", "in_progress"), job("db (3)")])
        self.assertFalse(ok)
        self.assertIn("running", why)

    def test_a_run_with_no_db_job_refuses(self) -> None:
        ok, _ = load().verdict([job("changes"), job("unit"), job("dbx (1)"), job("db-auth")])
        self.assertFalse(ok)
        ok, _ = load().verdict([])
        self.assertFalse(ok)

    def test_db_skipped_by_the_change_filter_passes_only_when_the_filter_job_is_green(self) -> None:
        g = load()
        ok, why = g.verdict([job("changes"), job("db", "skipped"), job("unit")])
        self.assertTrue(ok, why)
        self.assertIn("skipped", why)
        for filt in ([job("changes", "failure")], [job("changes", "", "in_progress")], []):
            ok, _ = g.verdict(filt + [job("db", "skipped")])
            self.assertFalse(ok, filt)

    def test_some_shards_skipped_beside_green_ones_refuses(self) -> None:
        ok, _ = load().verdict([job("changes"), job("db (1)"), job("db (2)", "skipped"), job("db (3)")])
        self.assertFalse(ok)


FAKE_GH = r'''#!/usr/bin/env python3
import json, os, sys
d = os.environ["FAKE_GH_DIR"]
a = sys.argv[1:]
open(os.path.join(d, "calls.log"), "a").write(" ".join(a) + "\n")
def out(name, default):
    p = os.path.join(d, name)
    sys.stdout.write(open(p).read() if os.path.exists(p) else default)
if a[:2] == ["run", "list"]:
    after = os.path.join(d, "runs-after-dispatch.json")
    if os.path.exists(os.path.join(d, "dispatched")) and os.path.exists(after):
        sys.stdout.write(open(after).read())
    else:
        out("runs.json", "[]")
elif a[:2] == ["run", "view"]:
    out("jobs-%s.json" % a[2], '{"jobs": []}')
elif a[:2] == ["workflow", "run"]:
    open(os.path.join(d, "dispatched"), "w").write("1")
elif a[:2] == ["run", "watch"]:
    pass
else:
    sys.exit(9)
'''


class CommandLine(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.repo, self.fake = root / "repo", root / "fake"
        self.fake.mkdir()
        gh = self.fake / "gh"
        gh.write_text(FAKE_GH)
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        self.git("init", "-q", "--bare", str(root / "origin.git"), cwd=root)
        self.git("init", "-q", "-b", "main", str(self.repo), cwd=root)
        self.git("remote", "add", "origin", str(root / "origin.git"))
        self.write("README.md", "x")
        self.commit("first")
        self.git("push", "-q", "origin", "main")
        self.git("checkout", "-q", "-b", "feature/x")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def git(self, *args: str, cwd: Path | None = None) -> str:
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid")
        return subprocess.run(["git", *args], cwd=cwd or self.repo, env=env, check=True, capture_output=True, text=True).stdout.strip()

    def write(self, rel: str, text: str) -> None:
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self, msg: str) -> str:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)
        return self.git("rev-parse", "HEAD")

    def change(self, rel: str, push: bool = True) -> str:
        self.write(rel, "y")
        sha = self.commit("change")
        if push:
            self.git("push", "-q", "origin", "feature/x")
        return sha

    def runs(self, sha: str, run_id: int = 7, status: str = "completed", name: str = "runs.json") -> None:
        (self.fake / name).write_text(json.dumps([{"databaseId": run_id, "status": status, "headSha": sha, "createdAt": "2026-12-27T00:00:00Z"}]))

    def jobs(self, run_id: int, jobs: list[dict]) -> None:
        (self.fake / f"jobs-{run_id}.json").write_text(json.dumps({"jobs": jobs}))

    def gate(self, *args: str) -> subprocess.CompletedProcess:
        env = dict(os.environ, PATH=f"{self.fake}{os.pathsep}{os.environ['PATH']}", FAKE_GH_DIR=str(self.fake), DB_GATE_POLL_SECONDS="0")
        return subprocess.run([sys.executable, "-I", str(SCRIPT), *args], cwd=self.repo, env=env, capture_output=True, text=True)

    def calls(self) -> str:
        p = self.fake / "calls.log"
        return p.read_text() if p.exists() else ""

    def first(self, r: subprocess.CompletedProcess) -> str:
        return (r.stdout.splitlines() or [""])[0]

    def test_a_docs_only_change_is_not_needed_and_asks_github_nothing(self) -> None:
        self.change("docs/a.md")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (0, "not-needed"), r.stdout + r.stderr)
        self.assertEqual(self.calls(), "")

    def test_green_db_jobs_on_the_pushed_head_pass(self) -> None:
        sha = self.change("packages/a/x.ts")
        self.runs(sha)
        self.jobs(7, GREEN)
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertIn(sha, self.calls())

    def test_a_red_shard_refuses(self) -> None:
        sha = self.change("tests/db/a.test.ts")
        self.runs(sha)
        self.jobs(7, [job("changes"), job("db (1)"), job("db (2)", "failure"), job("db (3)")])
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("db (2)", r.stdout)

    def test_no_run_for_the_head_refuses(self) -> None:
        self.change("packages/a/x.ts")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertNotIn("workflow run", self.calls())

    def test_a_green_run_on_an_earlier_commit_does_not_count(self) -> None:
        old = self.change("packages/a/x.ts")
        self.change("packages/a/y.ts")
        self.runs(old)  # the fake answers with the old sha whatever is asked; the script must compare
        self.jobs(7, GREEN)
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_a_head_that_is_not_pushed_refuses_before_asking_github(self) -> None:
        self.change("packages/a/x.ts")
        sha = self.change("packages/a/y.ts", push=False)
        self.runs(sha)
        self.jobs(7, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("push", r.stdout)
        self.assertEqual(self.calls(), "")

    def test_an_uncommitted_change_to_a_tracked_file_refuses(self) -> None:
        sha = self.change("packages/a/x.ts")
        self.runs(sha)
        self.jobs(7, GREEN)
        self.write("packages/a/x.ts", "z")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_dispatch_starts_ci_on_the_branch_from_the_merge_base_and_passes_when_green(self) -> None:
        base = self.git("rev-parse", "main")
        sha = self.change("packages/a/x.ts")
        self.runs(sha, run_id=9, status="in_progress", name="runs-after-dispatch.json")  # so the script waits for it
        self.jobs(9, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        line = [l for l in self.calls().splitlines() if l.startswith("workflow run")]
        self.assertEqual(line, [f"workflow run ci.yml --ref feature/x -f base={base}"])
        self.assertIn("run watch 9", self.calls())

    def test_dispatch_refuses_when_the_dispatched_run_is_red(self) -> None:
        sha = self.change("packages/a/x.ts")
        self.runs(sha, run_id=9, name="runs-after-dispatch.json")
        self.jobs(9, [job("changes"), job("db (1)", "failure"), job("db (2)"), job("db (3)")])
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_dispatch_does_not_start_a_second_run_when_one_exists_for_the_head(self) -> None:
        sha = self.change("packages/a/x.ts")
        self.runs(sha)
        self.jobs(7, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertNotIn("workflow run", self.calls())

    def test_dispatch_refuses_when_no_run_ever_appears(self) -> None:
        self.change("packages/a/x.ts")
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_a_failing_gh_is_an_error_not_a_pass(self) -> None:
        self.change("packages/a/x.ts")
        (self.fake / "gh").write_text("#!/bin/sh\nexit 4\n")
        r = self.gate()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertNotIn(self.first(r), ("pass", "not-needed"))

    def test_outside_a_repository_is_an_error(self) -> None:
        env = dict(os.environ, PATH=f"{self.fake}{os.pathsep}{os.environ['PATH']}", FAKE_GH_DIR=str(self.fake))
        r = subprocess.run([sys.executable, "-I", str(SCRIPT)], cwd=self.tmp.name, env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)


class SkillText(unittest.TestCase):
    def test_work_issue_runs_the_script_before_the_review(self) -> None:
        text = (REPO_ROOT / ".claude" / "skills" / "work-issue" / "SKILL.md").read_text()
        step3 = text.split("\n## 3. Red, green, proof\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn(
            "Before the review, push and run `python3 -I .claude/skills/work-issue/scripts/db_gate.py --dispatch`: for a change under "
            "`packages/` or `tests/db/` it passes only when CI's `db` jobs are green on the pushed head. A `refused` answer is fixed "
            "before step 4; exit 2 is a refusal too.", step3)

    def test_the_two_gotchas_lines_name_the_script_that_enforces_them(self) -> None:
        text = (REPO_ROOT / ".claude" / "skills" / "testing" / "SKILL.md").read_text()
        gotchas = text.split("\n## Gotchas\n", 1)[1]
        lines = [l for l in gotchas.splitlines() if l.startswith("- A new migration:") or l.startswith("- A change that refuses or rewrites a text:")]
        self.assertEqual(len(lines), 2)
        for l in lines:
            self.assertIn("(enforced: `db_gate.py`, POLY-292)", l)


if __name__ == "__main__":
    unittest.main()
