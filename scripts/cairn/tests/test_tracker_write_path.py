"""POLY-79 ruling Q1 and Q4 (79g): the tracker write path.

* Allocation (`cairn new`, sub-issue letters, the board's POST /api/issue)
  refuses when the DATA DIR is in a linked worktree -- tested against the data
  dir, not the process cwd. A main checkout, or no git at all, allocates.
* A cross-branch duplicate stem is a WARNING in `cairn check` and after
  `cairn new`; one stem in both issues/ and archive/issues/ is an ERROR.
* Every path that writes `status: done` refuses in a linked worktree:
  `cairn set`, `cairn close`, the board's issue and record POSTs.
* `cairn new --priority high` is refused at creation.

Refusal tests assert a non-zero exit (or HTTP >= 400), that nothing on disk
changed, and the remedy named in the message; each has a positive case.
"""
from __future__ import annotations

import json
import subprocess
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import helpers  # noqa: F401

import cairn
import test_estimation as te


def git(cwd, *args, check=True):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=check)


def run_cairn(cwd, data_dir, *args):
    return subprocess.run(
        [str(helpers.CAIRN_BIN), *args, "--data-dir", str(data_dir)],
        capture_output=True, text=True, cwd=cwd,
    )


def issue_stems(data_dir):
    return sorted(p.stem for p in (Path(data_dir) / "issues").glob("*.md"))


class WorktreeRepo(unittest.TestCase):
    """main checkout + a linked worktree, both with their own copy of the
    fixture data dir (committed), plus a bare origin for the ref tests."""

    def setUp(self):
        tmp = helpers.make_empty_tmp_dir(self)
        self.tmp = tmp
        self.bare = tmp / "origin.git"
        git(tmp, "init", "-q", "--bare", "-b", "main", str(self.bare))
        self.root = tmp / "main-checkout"
        git(tmp, "clone", "-q", str(self.bare), str(self.root))
        git(self.root, "checkout", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        (self.root / "process").mkdir()
        self.data_dir = helpers.copy_fixture_data_dir(self.root / "process")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        git(self.root, "push", "-q", "-u", "origin", "main")
        self.wt = tmp / "linked"
        git(self.root, "worktree", "add", "-q", "-b", "wt-branch", str(self.wt), "main")
        self.wt_data = self.wt / "process" / "cairn"


class AllocationInALinkedWorktreeTests(WorktreeRepo):
    def assert_refused(self, r, data_dir, before):
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        err = r.stderr.lower()
        self.assertIn("worktree", err)
        self.assertIn("lead", err, "the message must say who files the issue")
        self.assertEqual(issue_stems(data_dir), before, "a refused allocation writes no file")

    def test_new_from_inside_a_linked_worktree_is_refused(self):
        before = issue_stems(self.wt_data)
        r = run_cairn(self.wt, self.wt_data, "new", "Probe")
        self.assert_refused(r, self.wt_data, before)

    def test_a_sub_issue_letter_is_refused_the_same_way(self):
        before = issue_stems(self.wt_data)
        r = run_cairn(self.wt, self.wt_data, "new", "Probe sub", "--parent", "PT-1")
        self.assert_refused(r, self.wt_data, before)

    def test_data_dir_in_a_worktree_is_refused_from_the_main_checkout(self):
        before = issue_stems(self.wt_data)
        r = run_cairn(self.root, self.wt_data, "new", "Probe")
        self.assert_refused(r, self.wt_data, before)

    def test_the_main_checkout_allocates(self):
        r = run_cairn(self.root, self.data_dir, "new", "Probe")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(r.stdout.strip(), issue_stems(self.data_dir))

    def test_outside_git_allocation_is_allowed(self):
        data_dir = helpers.make_tmp_data_dir(self)
        r = run_cairn(data_dir.parent, data_dir, "new", "Probe")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_the_board_create_in_a_linked_worktree_is_refused_with_no_file(self):
        before = issue_stems(self.wt_data)
        server = cairn.make_server(self.wt_data, port=0)
        thread = helpers.serve_in_thread(server)
        self.addCleanup(lambda: (server.shutdown(), server.server_close(), thread.join(5)))
        port = server.server_address[1]
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/issue", data=json.dumps({"title": "Probe"}).encode(),
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req, timeout=5)
        self.assertGreaterEqual(cm.exception.code, 400)
        self.assertIn("worktree", cm.exception.read().decode().lower())
        self.assertEqual(issue_stems(self.wt_data), before)


class PriorityAtCreationTests(WorktreeRepo):
    def test_priority_high_is_refused_and_names_the_valid_values(self):
        before = issue_stems(self.data_dir)
        r = run_cairn(self.root, self.data_dir, "new", "Probe", "--priority", "high")
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("high", r.stderr)
        self.assertIn("P1", r.stderr)
        self.assertEqual(issue_stems(self.data_dir), before)

    def test_a_valid_priority_is_accepted(self):
        r = run_cairn(self.root, self.data_dir, "new", "Probe", "--priority", "P2")
        self.assertEqual(r.returncode, 0, r.stderr)


class DuplicateStemTests(WorktreeRepo):
    def push_branch_with_issue(self, branch, stem, title):
        git(self.root, "checkout", "-q", "-b", branch, "main")
        helpers_write_issue(self.data_dir, stem, title)
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", f"{branch}: {stem}")
        git(self.root, "push", "-q", "origin", branch)
        git(self.root, "checkout", "-q", "main")
        git(self.root, "branch", "-q", "-D", branch)
        # drop the file from the working tree on main (it only exists on the branch)
        (self.data_dir / "issues" / f"{stem}.md").unlink(missing_ok=True)

    def test_two_refs_with_one_stem_and_different_titles_warn_naming_both_refs(self):
        self.push_branch_with_issue("feature/a", "PT-50", "One thing")
        self.push_branch_with_issue("feature/b", "PT-50", "Another thing")
        r = run_cairn(self.root, self.data_dir, "check")
        out = r.stdout + r.stderr
        self.assertEqual(r.returncode, 0, "a duplicate across branches is a warning, never an error: " + out)
        self.assertIn("PT-50", out)
        self.assertIn("origin/feature/a", out)
        self.assertIn("origin/feature/b", out)
        self.assertIn("warning", out.lower())

    def test_two_refs_with_one_stem_and_the_same_title_do_not_warn(self):
        self.push_branch_with_issue("feature/a", "PT-50", "Same thing")
        self.push_branch_with_issue("feature/b", "PT-50", "Same thing")
        r = run_cairn(self.root, self.data_dir, "check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("PT-50", r.stdout + r.stderr)

    def test_a_stem_already_on_origin_main_does_not_warn(self):
        helpers_write_issue(self.data_dir, "PT-50", "Old")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "PT-50 on main")
        git(self.root, "push", "-q", "origin", "main")
        for branch, title in (("feature/a", "Edited one"), ("feature/b", "Edited two")):
            git(self.root, "checkout", "-q", "-b", branch, "main")
            helpers_write_issue(self.data_dir, "PT-50", title)
            git(self.root, "commit", "-q", "-am", branch)
            git(self.root, "push", "-q", "origin", branch)
            git(self.root, "checkout", "-q", "main")
            git(self.root, "branch", "-q", "-D", branch)
        helpers_write_issue(self.data_dir, "PT-50", "Old")
        r = run_cairn(self.root, self.data_dir, "check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("origin/feature/a", r.stdout + r.stderr)

    def test_a_stem_in_both_issues_and_archive_is_an_error_naming_it(self):
        archived = next((self.data_dir / "archive" / "issues").glob("*.md"))
        (self.data_dir / "issues" / archived.name).write_text(archived.read_text(encoding="utf-8"), encoding="utf-8")
        r = run_cairn(self.root, self.data_dir, "check")
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn(archived.stem, r.stdout + r.stderr)

    def test_cairn_new_warns_when_the_allocated_id_is_held_by_another_branch(self):
        self.push_branch_with_issue("feature/a", "PT-10", "Elsewhere")
        r = run_cairn(self.root, self.data_dir, "new", "Mine")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "PT-10")
        self.assertIn("PT-10", r.stderr)
        self.assertIn("origin/feature/a", r.stderr)
        self.assertIn("warning", r.stderr.lower())

    def test_the_fixture_alone_passes_check(self):
        r = run_cairn(self.root, self.data_dir, "check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


def helpers_write_issue(data_dir, stem, title):
    (Path(data_dir) / "issues" / f"{stem}.md").write_text(
        f"---\nid: {stem}\ntitle: {title}\nstatus: todo\nmilestone: null\nparent: null\n"
        "blocked_by: []\nassignee: null\nlabels: []\npriority: null\npr: null\n"
        "created: 2026-12-02\nupdated: 2026-12-02\n---\n\nBody.\n",
        encoding="utf-8",
    )


class DoneFlipInALinkedWorktreeTests(WorktreeRepo):
    def bytes_of(self, data_dir, rel="issues/PT-1.md"):
        return (Path(data_dir) / rel).read_bytes()

    def assert_refused_unchanged(self, r, data_dir, rel, before):
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("main checkout", (r.stdout + r.stderr))
        self.assertEqual(self.bytes_of(data_dir, rel), before, "a refused done-flip leaves the file byte-identical")

    def test_set_status_done_in_a_linked_worktree_is_refused(self):
        before = self.bytes_of(self.wt_data)
        r = run_cairn(self.wt, self.wt_data, "set", "PT-1", "status=done")
        self.assert_refused_unchanged(r, self.wt_data, "issues/PT-1.md", before)

    def test_set_status_done_with_the_worktree_data_dir_from_the_main_checkout_is_refused(self):
        before = self.bytes_of(self.wt_data)
        r = run_cairn(self.root, self.wt_data, "set", "PT-1", "status=done")
        self.assert_refused_unchanged(r, self.wt_data, "issues/PT-1.md", before)

    def test_set_status_done_in_the_main_checkout_passes(self):
        r = run_cairn(self.root, self.data_dir, "set", "PT-1", "status=done")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("status: done", self.bytes_of(self.data_dir).decode())

    def test_set_of_another_status_in_a_linked_worktree_passes(self):
        r = run_cairn(self.wt, self.wt_data, "set", "PT-1", "status=in-review")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_milestone_record_done_in_a_linked_worktree_is_refused(self):
        rel = next(p for p in (self.wt_data / "milestones").glob("*.md")).relative_to(self.wt_data).as_posix()
        stem = Path(rel).stem
        before = self.bytes_of(self.wt_data, rel)
        r = run_cairn(self.wt, self.wt_data, "set", stem, "status=done")
        self.assert_refused_unchanged(r, self.wt_data, rel, before)

    def board(self, data_dir):
        server = cairn.make_server(data_dir, port=0)
        thread = helpers.serve_in_thread(server)
        self.addCleanup(lambda: (server.shutdown(), server.server_close(), thread.join(5)))
        return f"http://127.0.0.1:{server.server_address[1]}"

    def post(self, url, payload):
        req = urllib.request.Request(
            url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}, method="POST",
        )
        return urllib.request.urlopen(req, timeout=5)

    def test_the_board_issue_post_done_in_a_linked_worktree_is_refused(self):
        before = self.bytes_of(self.wt_data)
        base = self.board(self.wt_data)
        with self.assertRaises(urllib.error.HTTPError) as cm:
            self.post(f"{base}/api/issue/PT-1", {"seen": None, "patch": {"status": "done"}})
        self.assertGreaterEqual(cm.exception.code, 400)
        self.assertIn("main checkout", cm.exception.read().decode())
        self.assertEqual(self.bytes_of(self.wt_data), before)

    def test_the_board_issue_post_done_in_the_main_checkout_passes(self):
        base = self.board(self.data_dir)
        resp = self.post(f"{base}/api/issue/PT-1", {"seen": None, "patch": {"status": "done"}})
        self.assertEqual(resp.status, 200)

    def test_the_board_record_post_done_in_a_linked_worktree_is_refused(self):
        rel = next(p for p in (self.wt_data / "milestones").glob("*.md")).relative_to(self.wt_data).as_posix()
        stem = Path(rel).stem
        before = self.bytes_of(self.wt_data, rel)
        base = self.board(self.wt_data)
        with self.assertRaises(urllib.error.HTTPError) as cm:
            self.post(f"{base}/api/record/{stem}", {"seen": None, "patch": {"status": "done"}})
        self.assertGreaterEqual(cm.exception.code, 400)
        self.assertEqual(self.bytes_of(self.wt_data, rel), before)


class CloseWithAWorktreeDataDirTests(te.CloseCommandTestBase):
    """`cairn close` already refuses on the process cwd (POLY-48); the ruling
    tests the DATA DIR, so a worktree data dir run from the main checkout must
    refuse too, and write nothing."""

    def test_close_with_the_worktree_data_dir_from_the_main_checkout_is_refused(self):
        self.seed_subissue()
        wt_root = helpers.make_empty_tmp_dir(self) / "wt"
        te.git(self.root, "worktree", "add", "-q", "-b", "teammate-worktree", str(wt_root), "feature")
        wt_data = wt_root / self.data_dir.relative_to(self.root)
        issue = wt_data / "issues" / "PT-9.md"
        before = issue.read_bytes()
        r = te.cairn_cmd(self.root, wt_data, "close", "PT-9", "--no-flush")
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("main checkout", r.stdout + r.stderr)
        self.assertEqual(issue.read_bytes(), before)
        self.assertFalse((wt_data / "metrics" / "calibration.jsonl").exists())


if __name__ == "__main__":
    unittest.main()
