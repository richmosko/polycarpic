"""POLY-79 ruling Q2 (79f): `cairn guard-push` -- merge commits are judged, the
report splits net-diff strays from reverted-in-history ones, the assignee's own
and siblings' issue files are allowed (not the parent's or an archived one),
and `--head <sha>` judges a pushed sha instead of HEAD.

Refusal tests assert exit code 1 AND the path (or phrase) in stderr; each has
a positive case beside it. Reuses the real-git scaffolding of test_guard_push.
"""
from __future__ import annotations

import subprocess
import unittest

import helpers  # noqa: F401

from test_guard_push import (
    GuardPushTestBase,
    commit_as,
    git,
    guard_push,
    write_file,
    write_issue,
)


def merge_main_into_feature(root, author, extra_files=None, message="merge main"):
    """Advance main by one commit, then merge it into the checked-out feature
    branch with --no-ff; `extra_files` ({rel: content}) are added INSIDE the
    merge commit (an evil merge). Returns nothing; the merge is committed."""
    feature = git(root, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    git(root, "checkout", "-q", "main")
    write_file(root, "main_side.txt", "from main\n")
    commit_as(root, "seed", "main moves")
    git(root, "checkout", "-q", feature)
    git(root, "merge", "-q", "--no-ff", "--no-commit", "main")
    for rel, content in (extra_files or {}).items():
        write_file(root, rel, content)
    commit_as(root, author, message)


class MergeCommitsAreJudgedTests(GuardPushTestBase):
    def test_evil_merge_adding_an_out_of_scope_file_fails_and_names_it(self):
        self.seed_issue_and_branch()
        write_file(self.root, "src/auth/login.py")
        commit_as(self.root, "backend-lead", "login")
        merge_main_into_feature(self.root, "backend-lead", {"lib/evil.py": "x\n"})
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("lib/evil.py", r.stdout + r.stderr)

    def test_evil_merge_adding_a_non_tracker_file_under_process_is_a_leaked_handoff(self):
        self.seed_issue_and_branch(paths=("process/cairn/**",))
        merge_main_into_feature(self.root, "backend-lead", {"process/cairn/scratch-notes.md": "x\n"})
        r = guard_push(self.root, self.data_dir, "PT-1")
        out = r.stdout + r.stderr
        self.assertEqual(r.returncode, 1, out)
        self.assertIn("process/cairn/scratch-notes.md", out)
        self.assertIn("temp/", out)

    def test_a_merge_of_main_with_no_changes_of_its_own_passes(self):
        self.seed_issue_and_branch()
        write_file(self.root, "src/auth/login.py")
        commit_as(self.root, "backend-lead", "login")
        merge_main_into_feature(self.root, "backend-lead")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("main_side.txt", r.stdout + r.stderr)

    def test_a_conflicted_merge_of_main_resolved_verbatim_passes(self):
        self.seed_issue_and_branch(paths=("shared/**",), extra_main_files={"shared/conf.txt": "base\n"})
        write_file(self.root, "shared/conf.txt", "feature side\n")
        commit_as(self.root, "backend-lead", "edit conf")
        git(self.root, "checkout", "-q", "main")
        write_file(self.root, "shared/conf.txt", "main side\n")
        commit_as(self.root, "seed", "main edits conf")
        git(self.root, "checkout", "-q", "feature")
        merged = git(self.root, "merge", "--no-ff", "--no-commit", "main", check=False)
        self.assertNotEqual(merged.returncode, 0, "setup: the merge must conflict")
        git(self.root, "checkout", "--theirs", "shared/conf.txt")
        commit_as(self.root, "backend-lead", "merge main, take theirs")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


class RevertedInHistoryTests(GuardPushTestBase):
    def test_add_then_revert_still_fails_and_is_listed_as_still_in_history(self):
        self.seed_issue_and_branch()
        write_file(self.root, "lib/tmp.py")
        commit_as(self.root, "backend-lead", "oops")
        git(self.root, "rm", "-q", "lib/tmp.py")
        commit_as(self.root, "backend-lead", "revert oops", add=False)
        r = guard_push(self.root, self.data_dir, "PT-1")
        err = r.stderr
        self.assertEqual(r.returncode, 1, r.stdout + err)
        self.assertIn("lib/tmp.py", err)
        self.assertIn("still in history", err)

    def test_report_separates_net_diff_strays_from_reverted_ones(self):
        self.seed_issue_and_branch()
        write_file(self.root, "lib/tmp.py")
        write_file(self.root, "lib/kept.py")
        commit_as(self.root, "backend-lead", "two strays")
        git(self.root, "rm", "-q", "lib/tmp.py")
        commit_as(self.root, "backend-lead", "revert one", add=False)
        err = guard_push(self.root, self.data_dir, "PT-1").stderr
        self.assertIn("in the net diff", err)
        self.assertIn("still in history", err)
        net, hist = err.index("in the net diff"), err.index("still in history")
        self.assertLess(net, err.index("lib/kept.py"))
        self.assertLess(err.index("lib/kept.py"), hist, "the surviving stray is listed under the net-diff heading")
        self.assertLess(hist, err.index("lib/tmp.py"), "the reverted file is listed under the history heading")


class OwnIssueFileAllowanceTests(GuardPushTestBase):
    def seed_family(self):
        write_issue(self.data_dir, "PT-0", "architect", paths=("docs/**",))
        write_issue(self.data_dir, "PT-1", "backend-lead", paths=("src/auth/**",), parent="PT-0")
        write_issue(self.data_dir, "PT-2", "backend-lead", paths=("src/billing/**",), parent="PT-0")
        write_issue(self.data_dir, "PT-3", "frontend-lead", paths=("web/**",), parent="PT-0")
        commit_as(self.root, "seed", "seed family")
        git(self.root, "checkout", "-q", "-b", "feature")

    def touch_issue(self, issue_id):
        path = self.data_dir / "issues" / f"{issue_id}.md"
        path.write_text(path.read_text(encoding="utf-8") + "\nmore\n", encoding="utf-8")

    def test_the_assignees_own_issue_file_is_allowed(self):
        self.seed_family()
        self.touch_issue("PT-1")
        commit_as(self.root, "backend-lead", "update own issue")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_a_same_assignee_siblings_issue_file_is_allowed(self):
        self.seed_family()
        self.touch_issue("PT-2")
        commit_as(self.root, "backend-lead", "update sibling issue")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_the_parents_issue_file_is_still_refused(self):
        self.seed_family()
        self.touch_issue("PT-0")
        commit_as(self.root, "backend-lead", "touch the parent")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("process/cairn/issues/PT-0.md", r.stderr)

    def test_a_different_assignees_sibling_file_is_still_refused(self):
        self.seed_family()
        self.touch_issue("PT-3")
        commit_as(self.root, "backend-lead", "touch someone else's issue")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("process/cairn/issues/PT-3.md", r.stderr)

    def test_an_archived_issue_file_is_still_refused(self):
        self.seed_family()
        write_file(self.root, "process/cairn/archive/issues/PT-1.md", "---\nid: PT-1\n---\n")
        commit_as(self.root, "backend-lead", "archive own issue by hand")
        r = guard_push(self.root, self.data_dir, "PT-1")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("process/cairn/archive/issues/PT-1.md", r.stderr)


class HeadFlagTests(GuardPushTestBase):
    def guard_head(self, sha):
        return subprocess.run(
            [str(helpers.CAIRN_BIN), "guard-push", "PT-1", "--head", sha, "--data-dir", str(self.data_dir)],
            capture_output=True, text=True, cwd=self.root,
        )

    def test_head_names_a_sha_carrying_a_stray_while_HEAD_is_clean(self):
        self.seed_issue_and_branch()
        write_file(self.root, "lib/stray.py")
        commit_as(self.root, "backend-lead", "stray")
        stray_sha = git(self.root, "rev-parse", "HEAD").stdout.strip()
        git(self.root, "checkout", "-q", "-b", "clean", "main")
        r = self.guard_head(stray_sha)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("lib/stray.py", r.stderr)
        self.assertEqual(guard_push(self.root, self.data_dir, "PT-1").returncode, 0, "HEAD alone is clean")

    def test_head_names_a_clean_sha_while_HEAD_carries_a_stray(self):
        self.seed_issue_and_branch()
        write_file(self.root, "src/auth/ok.py")
        commit_as(self.root, "backend-lead", "ok")
        clean_sha = git(self.root, "rev-parse", "HEAD").stdout.strip()
        write_file(self.root, "lib/stray.py")
        commit_as(self.root, "backend-lead", "stray")
        self.assertEqual(guard_push(self.root, self.data_dir, "PT-1").returncode, 1)
        r = self.guard_head(clean_sha)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("lib/stray.py", r.stderr)


if __name__ == "__main__":
    unittest.main()
