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
SHARDS = ["db (1)", "db (2)", "db (3)"]
CI_YML = """name: ci
jobs:
  changes:
    runs-on: x
  db:
    name: db
    strategy:
      matrix:
        shard: [1, 2, 3]
    steps: []
  image:
    strategy:
      matrix:
        shard: [1, 2, 3, 4, 5]
"""


class Needed(unittest.TestCase):
    def test_a_change_under_packages_or_tests_db_needs_the_database_jobs(self) -> None:
        g = load()
        for path in ("packages/auth/src/routing-pool.ts", "packages/db/migrations/0068_x.sql", "tests/db/a.test.ts"):
            self.assertTrue(g.needed([path, "docs/ARCH/index.html"]), path)

    def test_other_paths_do_not(self) -> None:
        g = load()
        self.assertFalse(g.needed(["docs/ARCH/index.html", "README.md", "apps/web/src/app.css", "tests/dbx/a.ts", "xpackages/a.ts"]))
        self.assertFalse(g.needed([]))


class Verdict(unittest.TestCase):
    def test_every_db_job_green_passes(self) -> None:
        ok, why = load().verdict(GREEN, SHARDS)
        self.assertTrue(ok, why)

    def test_one_red_shard_refuses_and_names_it(self) -> None:
        ok, why = load().verdict([job("changes"), job("db (1)"), job("db (2)", "failure"), job("db (3)")], SHARDS)
        self.assertFalse(ok)
        self.assertIn("db (2)", why)

    def test_a_cancelled_or_timed_out_shard_refuses(self) -> None:
        for bad in ("cancelled", "timed_out", "neutral", "", None):
            ok, _ = load().verdict([job("changes"), job("db (1)"), job("db (2)", bad), job("db (3)")], SHARDS)
            self.assertFalse(ok, bad)

    def test_a_shard_still_running_refuses(self) -> None:
        ok, why = load().verdict([job("changes"), job("db (1)"), job("db (2)", "", "in_progress"), job("db (3)")], SHARDS)
        self.assertFalse(ok)
        self.assertIn("running", why)

    def test_a_run_with_no_db_job_refuses(self) -> None:
        ok, _ = load().verdict([job("changes"), job("unit"), job("dbx (1)"), job("db-auth")], SHARDS)
        self.assertFalse(ok)
        ok, _ = load().verdict([], SHARDS)
        self.assertFalse(ok)

    def test_db_skipped_never_passes_whatever_the_filter_job_says(self) -> None:
        # a run that skipped db proves nothing, whatever its filter job says
        g = load()
        for filt in ([job("changes")], [job("changes", "failure")], []):
            ok, why = g.verdict(filt + [job("db", "skipped"), job("unit")], SHARDS)
            self.assertFalse(ok, filt)
            self.assertEqual(why, g.SKIPPED)

    def test_a_missing_or_extra_shard_refuses(self) -> None:
        g = load()
        ok, why = g.verdict([job("db (1)"), job("db (2)")], SHARDS)
        self.assertFalse(ok)
        self.assertIn("db (3)", why)
        ok, _ = g.verdict([job("db (1)"), job("db (2)"), job("db (3)"), job("db (4)")], SHARDS)
        self.assertFalse(ok)

    def test_the_shard_list_is_read_from_the_db_job_of_the_workflow(self) -> None:
        g = load()
        self.assertEqual(g.shards_in(CI_YML), SHARDS)  # not the image job's five
        self.assertEqual(g.shards_in((REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text()), SHARDS)
        for text in ("jobs:\n  unit:\n    x: 1\n", CI_YML.replace("        shard: [1, 2, 3]\n    steps", "    steps"), ""):
            with self.assertRaises(g.GateError):
                g.shards_in(text)

    def test_some_shards_skipped_beside_green_ones_refuses(self) -> None:
        ok, _ = load().verdict([job("changes"), job("db (1)"), job("db (2)", "skipped"), job("db (3)")], SHARDS)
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
        self.write("infra/ci/changes.mjs", (REPO_ROOT / "infra" / "ci" / "changes.mjs").read_text())
        self.write(".github/workflows/ci.yml", CI_YML)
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
            self.git("push", "-q", "-f", "origin", "feature/x")  # forced: a test that starts the branch again pushes over it
        return sha

    def runs(self, sha: str, run_id: int = 7, status: str = "completed", name: str = "runs.json", more: list[dict] | None = None, event: str | None = "pull_request", title: str | None = "a pull request") -> None:
        one = {"databaseId": run_id, "status": status, "headSha": sha, "createdAt": f"2026-12-27T00:00:{run_id:02d}Z"}
        if event is not None:
            one["event"] = event
        if title is not None:
            one["displayTitle"] = title
        (self.fake / name).write_text(json.dumps((more or []) + [one]))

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
        sha = self.change("packages/ledger/x.ts")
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
        self.change("packages/ledger/x.ts")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertNotIn("workflow run", self.calls())

    def test_a_green_run_on_an_earlier_commit_does_not_count(self) -> None:
        old = self.change("packages/ledger/x.ts")
        self.change("packages/ledger/y.ts")
        self.runs(old)  # the fake answers with the old sha whatever is asked; the script must compare
        self.jobs(7, GREEN)
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_a_head_that_is_not_pushed_refuses_before_asking_github(self) -> None:
        self.change("packages/ledger/x.ts")
        sha = self.change("packages/ledger/y.ts", push=False)
        self.runs(sha)
        self.jobs(7, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("push", r.stdout)
        self.assertEqual(self.calls(), "")

    def test_an_uncommitted_change_to_a_tracked_file_refuses(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha)
        self.jobs(7, GREEN)
        self.write("packages/ledger/x.ts", "z")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_dispatch_starts_ci_on_the_branch_from_the_merge_base_and_passes_when_green(self) -> None:
        base = self.git("rev-parse", "main")
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha, run_id=9, status="in_progress", name="runs-after-dispatch.json")  # so the script waits for it
        self.jobs(9, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        line = [l for l in self.calls().splitlines() if l.startswith("workflow run")]
        self.assertEqual(line, [f"workflow run ci.yml --ref feature/x -f base={base}"])
        self.assertIn("run watch 9", self.calls())

    def test_dispatch_refuses_when_the_dispatched_run_is_red(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha, run_id=9, name="runs-after-dispatch.json")
        self.jobs(9, [job("changes"), job("db (1)", "failure"), job("db (2)"), job("db (3)")])
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_dispatch_does_not_start_a_second_run_when_one_exists_for_the_head(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha)
        self.jobs(7, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertNotIn("workflow run", self.calls())

    def test_dispatch_refuses_when_no_run_ever_appears(self) -> None:
        self.change("packages/ledger/x.ts")
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)

    def test_the_newest_run_for_the_head_decides_wherever_it_sits_in_the_list(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        older_green = {"databaseId": 3, "status": "completed", "headSha": sha, "createdAt": "2026-12-27T00:00:03Z"}
        self.runs(sha, run_id=7, more=[older_green])  # the older run is listed first
        self.jobs(3, GREEN)
        self.jobs(7, [job("changes"), job("db (1)", "failure"), job("db (2)"), job("db (3)")])
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("run 7", r.stdout)

    def test_a_run_still_going_refuses_without_dispatch_and_is_not_waited_for(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha, status="in_progress")
        self.jobs(7, GREEN)  # what it would say once done; the script must not read ahead
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("still running", r.stdout)
        self.assertNotIn("run watch", self.calls())

    def test_a_packages_path_ci_selects_no_database_test_for_is_not_needed(self) -> None:
        self.change("packages/ui/x.ts")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (0, "not-needed"), r.stdout + r.stderr)
        self.assertIn("change filter", r.stdout)
        self.assertEqual(self.calls(), "")

    def test_a_file_moved_out_of_a_gated_folder_still_needs_the_jobs(self) -> None:
        self.write("packages/ledger/x.ts", "a long enough body that git would call the move a rename\n" * 5)
        self.commit("seed")
        self.git("push", "-q", "origin", "feature/x")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--ff-only", "feature/x")
        self.git("push", "-q", "origin", "main")
        self.git("checkout", "-q", "feature/x")
        (self.repo / "docs").mkdir(exist_ok=True)
        self.git("mv", "packages/ledger/x.ts", "docs/x.ts")
        self.commit("move out")
        self.git("push", "-q", "origin", "feature/x")
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)  # needed, and no run exists

    def test_a_run_that_skipped_db_refuses_and_dispatch_replaces_it_once(self) -> None:
        base = self.git("rev-parse", "main")
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha)
        self.jobs(7, [job("changes"), job("db", "skipped")])
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertNotIn("workflow run", self.calls())
        old = {"databaseId": 7, "status": "completed", "headSha": sha, "createdAt": "2026-12-27T00:00:07Z"}
        self.runs(sha, run_id=9, name="runs-after-dispatch.json", more=[old])
        self.jobs(9, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertEqual([l for l in self.calls().splitlines() if l.startswith("workflow run")], [f"workflow run ci.yml --ref feature/x -f base={base}"])

    def test_dispatch_gives_up_when_the_replacement_skips_db_too(self) -> None:
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha)
        self.jobs(7, [job("changes"), job("db", "skipped")])
        old = {"databaseId": 7, "status": "completed", "headSha": sha, "createdAt": "2026-12-27T00:00:07Z"}
        self.runs(sha, run_id=9, name="runs-after-dispatch.json", more=[old])
        self.jobs(9, [job("changes"), job("db", "skipped")])
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertEqual(len([l for l in self.calls().splitlines() if l.startswith("workflow run")]), 1)

    # POLY-295: a dispatched run shows its base in its name, and only this branch's merge base (or a full run) counts
    def dispatched(self, title: str | None, event: str | None = "workflow_dispatch") -> tuple[subprocess.CompletedProcess, str, str]:
        base = self.git("rev-parse", "main")
        sha = self.change("packages/ledger/x.ts")
        self.runs(sha, event=event, title=None if title is None else title.replace("BASE", base).replace("HEAD", sha))
        self.jobs(7, GREEN)
        return self.gate(), base, sha

    def test_a_dispatched_run_named_for_this_branchs_merge_base_passes(self) -> None:
        r, _, _ = self.dispatched("ci (base BASE)")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertIn("--json databaseId,status,headSha,createdAt,event,displayTitle", self.calls())  # the two fields are asked for

    def test_a_dispatched_full_run_passes(self) -> None:
        r, _, _ = self.dispatched("ci (base full)")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)

    def test_a_dispatched_run_from_another_base_refuses_and_names_both(self) -> None:
        # the kept limit of POLY-292: base = head selects nothing, or one area, and the shards still read green
        r, base, sha = self.dispatched("ci (base HEAD)")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn(f"it was filtered from base {sha[:9]}", r.stdout)
        self.assertIn(f"merge base {base[:9]}", r.stdout)

    def test_a_dispatched_run_that_does_not_show_its_base_refuses(self) -> None:
        for title in ("ci", "", None, "ci (base )", "ci (base BASE) x", "x ci (base BASE)", "ci (base BASE)\nci (base full)"):
            with self.subTest(title):
                (self.fake / "calls.log").unlink(missing_ok=True)
                self.git("checkout", "-q", "-B", "feature/x", "main")
                r, _, _ = self.dispatched(title)
                self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
                self.assertIn("its name does not show its base", r.stdout)

    def test_a_run_of_another_event_or_of_none_refuses(self) -> None:
        for event in ("push", "schedule", "", None):
            with self.subTest(event):
                self.git("checkout", "-q", "-B", "feature/x", "main")
                r, _, _ = self.dispatched("ci (base BASE)", event=event)
                self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
                self.assertIn("neither a pull request's run nor a dispatched one", r.stdout)

    def test_a_pull_request_run_passes_whatever_its_title(self) -> None:
        r, _, _ = self.dispatched("ci (base HEAD)", event="pull_request")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)

    def test_dispatch_replaces_a_run_from_another_base_once(self) -> None:
        r, base, sha = self.dispatched("ci (base HEAD)")
        self.assertNotIn("workflow run", self.calls())
        old = {"databaseId": 7, "status": "completed", "headSha": sha, "createdAt": "2026-12-27T00:00:07Z", "event": "workflow_dispatch", "displayTitle": f"ci (base {sha})"}
        self.runs(sha, run_id=9, name="runs-after-dispatch.json", more=[old], event="workflow_dispatch", title=f"ci (base {base})")
        self.jobs(9, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (0, "pass"), r.stdout + r.stderr)
        self.assertEqual([l for l in self.calls().splitlines() if l.startswith("workflow run")], [f"workflow run ci.yml --ref feature/x -f base={base}"])
        self.assertNotIn("run view 7", self.calls())  # a run from another base is not read at all

    def test_dispatch_gives_up_when_the_replacement_is_from_another_base_too(self) -> None:
        r, base, sha = self.dispatched("ci (base HEAD)")
        old = {"databaseId": 7, "status": "completed", "headSha": sha, "createdAt": "2026-12-27T00:00:07Z", "event": "workflow_dispatch", "displayTitle": f"ci (base {sha})"}
        self.runs(sha, run_id=9, name="runs-after-dispatch.json", more=[old], event="workflow_dispatch", title=f"ci (base {sha})")
        self.jobs(9, GREEN)
        r = self.gate("--dispatch")
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertEqual(len([l for l in self.calls().splitlines() if l.startswith("workflow run")]), 1)

    def test_ci_names_a_dispatched_run_for_its_base(self) -> None:
        text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn("\nrun-name: ${{ github.event_name == 'workflow_dispatch' && format('ci (base {0})', inputs.base || 'full') || '' }}\n", text)
        self.assertEqual(load().run_title("abc"), "ci (base abc)")

    def test_ci_runs_pull_requests_into_main_only_and_takes_only_a_sha_as_a_dispatched_base(self) -> None:
        # the gate trusts a pull request's run because its base is main, and the name `ci (base full)` because no
        # other input than a 40-hex sha gets past the changes job: both rest on these lines of ci.yml
        text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn("\non:\n  pull_request:\n    branches: [main]\n", text)
        changes = text[text.index("\n  changes:\n"):]
        self.assertIn("""            echo "$DISPATCH_BASE" | grep -Eq '^[0-9a-f]{40}$'\n            BASE="$DISPATCH_BASE"\n""", changes[: changes.index("git diff --no-renames -z --name-only")])

    def test_an_uncommitted_edit_to_the_change_filter_refuses_before_the_filter_is_asked(self) -> None:
        self.change("packages/ledger/x.ts")
        self.write("infra/ci/changes.mjs", "console.log('db=false')\n")  # would answer not-needed if it were run
        r = self.gate()
        self.assertEqual((r.returncode, self.first(r)), (1, "refused"), r.stdout + r.stderr)
        self.assertIn("uncommitted", r.stdout)

    def test_a_base_cannot_be_chosen(self) -> None:
        self.change("packages/ledger/x.ts")
        r = self.gate("--base", "HEAD")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertNotIn(self.first(r), ("pass", "not-needed"))

    def test_a_missing_change_filter_is_an_error(self) -> None:
        self.change("packages/ledger/x.ts")
        self.git("rm", "-q", "infra/ci/changes.mjs")
        self.commit("no filter")
        self.git("push", "-q", "origin", "feature/x")
        r = self.gate()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)

    def test_a_failing_gh_is_an_error_not_a_pass(self) -> None:
        self.change("packages/ledger/x.ts")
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
            "Before the review, push and run `python3 -I .claude/skills/work-issue/scripts/db_gate.py --dispatch` in the background (it "
            "waits for CI): for a change under `packages/` or `tests/db/` it passes only when every `db` shard is green on the pushed "
            "head. A `refused` answer is fixed before step 4; exit 2 is a refusal too.", step3)

    def test_the_two_gotchas_lines_name_the_script_that_enforces_them(self) -> None:
        text = (REPO_ROOT / ".claude" / "skills" / "testing" / "SKILL.md").read_text()
        gotchas = text.split("\n## Gotchas\n", 1)[1]
        lines = [l for l in gotchas.splitlines() if l.startswith("- A new migration:") or l.startswith("- A change that refuses or rewrites a text:")]
        self.assertEqual(len(lines), 2)
        self.assertTrue(lines[0].endswith("(enforced: `db_gate.py`, POLY-292)") or lines[1].endswith("(enforced: `db_gate.py`, POLY-292)"))
        texts = [l for l in lines if l.startswith("- A change that refuses")][0]
        self.assertTrue(texts.endswith("(enforced for database tests only: `db_gate.py`, POLY-292)"), texts)


if __name__ == "__main__":
    unittest.main()
