"""POLY-79 ruling Q3, Q4 (79f): `cairn guard-commit` and merges, the done-flip in
a linked worktree, and the pre-commit shim resolving cairn.py per worktree.

Real repos, the REAL .githooks/pre-commit -> `cairn guard-commit`, and a bare
`origin` so refs/remotes/origin/* exist. Comments are written straight into the
issue file (never through `cairn comment`, which has its own guard).

Mutation notes (qa runs these against the builder's fix, see red-run.md):
the forged-MERGE_HEAD and octopus tests pass on today's code (it ignores
MERGE_HEAD entirely); they exist to fail if a parent is accepted without the
reachable-from-a-remote-tracking-ref check.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import unittest
from pathlib import Path

import helpers  # noqa: F401

HOOKS_DIR = helpers.CAIRN_DIR.parent.parent / ".githooks"
ISSUE_REL = "process/cairn/issues/PT-1.md"
BASE = (
    "---\nid: PT-1\ntitle: Thing\nstatus: todo\nmilestone: null\nparent: null\n"
    "assignee: null\nlabels: []\npriority: null\npr: null\ncreated: 2026-09-01\nupdated: 2026-09-01\n---\n\nBody.\n"
)


def git(cwd, *args, check=True):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=check)


def comment(author, text="text"):
    return f"\n### @{author} — 2026-12-02\n\n{text}\n"


class MergeBase(unittest.TestCase):
    def setUp(self):
        tmp = helpers.make_empty_tmp_dir(self)
        self.bare = tmp / "origin.git"
        git(tmp, "init", "-q", "--bare", "-b", "main", str(self.bare))
        self.root = tmp / "main-checkout"
        git(tmp, "clone", "-q", str(self.bare), str(self.root))
        git(self.root, "checkout", "-q", "-b", "main")
        git(self.root, "config", "user.email", "t@example.com")
        git(self.root, "config", "user.name", "t")
        (self.root / "process/cairn/issues").mkdir(parents=True)
        self.issue = self.root / ISSUE_REL
        self.issue.write_text(BASE, encoding="utf-8")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed")
        git(self.root, "push", "-q", "-u", "origin", "main")
        git(self.root, "branch", "feature")
        git(self.root, "config", "core.hooksPath", str(HOOKS_DIR))
        self.tmp = tmp

    def advance_main(self, *authors):
        """Commit one comment per author onto main, push it (so it is reachable
        from refs/remotes/origin/main), and return to the previous branch."""
        here = git(self.root, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
        git(self.root, "checkout", "-q", "main")
        with self.issue.open("a", encoding="utf-8") as f:
            for a in authors:
                f.write(comment(a))
        git(self.root, "commit", "-q", "-m", "main comments", "--no-verify", "-a")
        git(self.root, "push", "-q", "origin", "main")
        git(self.root, "checkout", "-q", here)

    def conflicted_merge(self, where):
        """feature adds @B; main added @C and @D; merge main into feature in
        `where` (a checkout of feature) -> conflict in the issue file."""
        self.advance_main("C", "D")
        issue = where / ISSUE_REL
        with issue.open("a", encoding="utf-8") as f:
            f.write(comment("B"))
        git(where, "commit", "-q", "-m", "feature comment", "--no-verify", "-a")
        merged = git(where, "merge", "--no-ff", "--no-commit", "main", check=False)
        self.assertNotEqual(merged.returncode, 0, "setup: the merge must conflict")
        return issue

    def resolve(self, issue, *extra_authors):
        issue.write_text(BASE + comment("B") + comment("C") + comment("D") + "".join(comment(a) for a in extra_authors), encoding="utf-8")
        git(issue.parents[3], "add", "-A")

    def commit(self, where):
        return git(where, "commit", "--no-edit", check=False)


class ConflictedMergeOfMainTests(MergeBase):
    def test_conflicted_merge_of_main_passes_in_the_main_checkout(self):
        git(self.root, "checkout", "-q", "feature")
        issue = self.conflicted_merge(self.root)
        self.resolve(issue)
        r = self.commit(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_conflicted_merge_of_main_passes_in_a_linked_worktree(self):
        wt = self.tmp / "linked"
        git(self.root, "worktree", "add", "-q", str(wt), "feature")
        issue = self.conflicted_merge(wt)
        self.resolve(issue)
        r = self.commit(wt)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_foreign_headers_in_neither_parent_are_refused_and_name_their_authors(self):
        git(self.root, "checkout", "-q", "feature")
        issue = self.conflicted_merge(self.root)
        self.resolve(issue, "E", "F")
        r = self.commit(self.root)
        self.assertNotEqual(r.returncode, 0, "typed-in foreign comments must not ride a merge")
        self.assertIn(ISSUE_REL, r.stderr)
        self.assertIn("@E", r.stderr)
        self.assertIn("@F", r.stderr)
        self.assertNotIn("@C", r.stderr, "main's own authors are in the baseline, not accused")


class MergesBringingRenamesAndDoneFlipsTests(MergeBase):
    """Architect review of 694b12b4, F3 and F4: both are real merges of `main`
    that were falsely refused."""

    ARCHIVE_REL = "process/cairn/archive/issues/PT-1.md"

    def main_commit(self, message, edit):
        git(self.root, "checkout", "-q", "main")
        edit()
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", message, "--no-verify")
        git(self.root, "push", "-q", "origin", "main")

    def feature_commit_elsewhere(self, where):
        git(where, "checkout", "-q", "feature") if where == self.root else None
        (where / "other.txt").write_text("feature work\n", encoding="utf-8")
        git(where, "add", "-A")
        git(where, "commit", "-q", "-m", "feature work", "--no-verify")

    def test_f3_a_merge_bringing_an_archived_issue_with_two_authors_comments_passes(self):
        def archive_with_comments():
            (self.root / "process/cairn/archive/issues").mkdir(parents=True)
            git(self.root, "mv", ISSUE_REL, self.ARCHIVE_REL)
            with (self.root / self.ARCHIVE_REL).open("a", encoding="utf-8") as f:
                f.write(comment("C") + comment("D"))
        self.main_commit("main archives PT-1 with two authors' comments", archive_with_comments)
        git(self.root, "checkout", "-q", "feature")
        self.feature_commit_elsewhere(self.root)
        merged = git(self.root, "merge", "--no-ff", "--no-commit", "main", check=False)
        self.assertEqual(merged.returncode, 0, "setup: the merge must be clean\n" + merged.stdout + merged.stderr)
        r = self.commit(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_f3_foreign_headers_typed_into_the_same_merge_are_still_refused(self):
        def archive_with_comments():
            (self.root / "process/cairn/archive/issues").mkdir(parents=True)
            git(self.root, "mv", ISSUE_REL, self.ARCHIVE_REL)
            with (self.root / self.ARCHIVE_REL).open("a", encoding="utf-8") as f:
                f.write(comment("C"))
        self.main_commit("main archives PT-1", archive_with_comments)
        git(self.root, "checkout", "-q", "feature")
        self.feature_commit_elsewhere(self.root)
        git(self.root, "merge", "--no-ff", "--no-commit", "main")
        with (self.root / self.ARCHIVE_REL).open("a", encoding="utf-8") as f:
            f.write(comment("E") + comment("F"))
        git(self.root, "add", "-A")
        r = self.commit(self.root)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("@E", r.stderr)
        self.assertIn("@F", r.stderr)
        self.assertNotIn("@C", r.stderr)

    def merge_main_with_a_done_flip_in_a_linked_worktree(self):
        def flip_and_add_second_issue():
            issue = self.root / ISSUE_REL
            issue.write_text(issue.read_text(encoding="utf-8").replace("status: todo", "status: done"), encoding="utf-8")
            (self.root / "process/cairn/issues/PT-2.md").write_text(BASE.replace("PT-1", "PT-2"), encoding="utf-8")
        self.main_commit("main flips PT-1 to done and adds PT-2", flip_and_add_second_issue)
        wt = self.tmp / "linked"
        git(self.root, "worktree", "add", "-q", str(wt), "feature")
        self.feature_commit_elsewhere(wt)
        merged = git(wt, "merge", "--no-ff", "--no-commit", "main", check=False)
        self.assertEqual(merged.returncode, 0, "setup: the merge must be clean\n" + merged.stdout + merged.stderr)
        return wt

    def test_f4_a_merge_of_main_carrying_a_done_flip_passes_in_a_linked_worktree(self):
        wt = self.merge_main_with_a_done_flip_in_a_linked_worktree()
        r = self.commit(wt)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_f4_a_done_flip_typed_into_that_merge_for_an_issue_not_done_in_any_parent_is_refused(self):
        wt = self.merge_main_with_a_done_flip_in_a_linked_worktree()
        second = wt / "process/cairn/issues/PT-2.md"
        second.write_text(second.read_text(encoding="utf-8").replace("status: todo", "status: done"), encoding="utf-8")
        git(wt, "add", "-A")
        r = self.commit(wt)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("process/cairn/issues/PT-2.md", r.stderr)
        self.assertIn("main checkout", r.stderr)
        self.assertNotIn("process/cairn/issues/PT-1.md", r.stderr)


class ForeignHeaderInALinkedWorktreeTests(MergeBase):
    """seceng's 79f review: in a linked worktree a teammate may add only its OWN
    comment headers (author == the committer's git name); one foreign author is
    enough to refuse there. The main checkout keeps the more-than-one rule, and
    headers already in an accepted merge parent never count."""

    def teammate_worktree(self, name="teammate"):
        git(self.root, "config", "extensions.worktreeConfig", "true")
        wt = self.tmp / "linked"
        git(self.root, "worktree", "add", "-q", str(wt), "feature")
        git(wt, "config", "--worktree", "user.name", name)
        git(wt, "config", "--worktree", "user.email", f"{name}@agents.polycarpic.local")
        return wt

    def add_comment_and_commit(self, where, author):
        with (where / ISSUE_REL).open("a", encoding="utf-8") as f:
            f.write(comment(author))
        git(where, "add", "-A")
        return git(where, "commit", "-q", "-m", f"comment by {author}", check=False)

    def test_a_teammate_adding_its_own_comment_in_its_worktree_passes(self):
        wt = self.teammate_worktree()
        r = self.add_comment_and_commit(wt, "teammate")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_one_foreign_author_is_refused_in_a_linked_worktree_and_named(self):
        wt = self.teammate_worktree()
        r = self.add_comment_and_commit(wt, "architect")
        self.assertNotEqual(r.returncode, 0, "a foreign header riding a teammate's commit must be refused")
        self.assertIn("@architect", r.stderr)
        self.assertIn(ISSUE_REL, r.stderr)

    def commit_with_env(self, where, message, **env):
        full = dict(os.environ)
        full.update(env)
        return subprocess.run(["git", "commit", "-q", "-m", message], cwd=where, capture_output=True, text=True, env=full)

    def test_the_author_is_read_from_the_commit_identity_not_from_config(self):
        """`user.name` says architect, but the environment makes the commit's
        author seceng: the architect comment is foreign to the commit that would
        be recorded, so it must be refused."""
        wt = self.teammate_worktree("architect")
        with (wt / ISSUE_REL).open("a", encoding="utf-8") as f:
            f.write(comment("architect"))
        git(wt, "add", "-A")
        r = self.commit_with_env(wt, "env author differs", GIT_AUTHOR_NAME="seceng", GIT_AUTHOR_EMAIL="seceng@agents.polycarpic.local")
        self.assertNotEqual(r.returncode, 0, "the commit would be recorded as seceng")
        self.assertIn("@architect", r.stderr)

    def test_config_and_environment_agreeing_on_the_comments_author_passes(self):
        wt = self.teammate_worktree("architect")
        with (wt / ISSUE_REL).open("a", encoding="utf-8") as f:
            f.write(comment("architect"))
        git(wt, "add", "-A")
        r = self.commit_with_env(wt, "env author agrees", GIT_AUTHOR_NAME="architect", GIT_AUTHOR_EMAIL="architect@agents.polycarpic.local")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_the_main_checkout_keeps_the_more_than_one_author_rule(self):
        git(self.root, "checkout", "-q", "feature")
        r = self.add_comment_and_commit(self.root, "architect")
        self.assertEqual(r.returncode, 0, "one foreign author alone is still allowed in the main checkout: " + r.stderr)

    def test_a_header_already_in_an_accepted_merge_parent_does_not_count(self):
        self.advance_main("C")
        wt = self.teammate_worktree()
        merged = git(wt, "merge", "--no-ff", "--no-commit", "main", check=False)
        self.assertEqual(merged.returncode, 0, "setup: the merge must be clean\n" + merged.stdout + merged.stderr)
        r = self.commit(wt)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_foreign_header_typed_into_a_merge_is_refused_in_a_worktree(self):
        self.advance_main("C")
        wt = self.teammate_worktree()
        git(wt, "merge", "--no-ff", "--no-commit", "main")
        with (wt / ISSUE_REL).open("a", encoding="utf-8") as f:
            f.write(comment("architect"))
        git(wt, "add", "-A")
        r = self.commit(wt)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("@architect", r.stderr)
        self.assertNotIn("@C", r.stderr)


class ForgedOrUnreachableParentTests(MergeBase):
    def local_only_commit(self, *authors):
        """A commit carrying `authors`' comments that no remote-tracking ref contains."""
        git(self.root, "checkout", "-q", "-b", "local-only", "main")
        with self.issue.open("a", encoding="utf-8") as f:
            for a in authors:
                f.write(comment(a))
        git(self.root, "commit", "-q", "-m", "local only", "--no-verify", "-a")
        sha = git(self.root, "rev-parse", "HEAD").stdout.strip()
        git(self.root, "checkout", "-q", "feature")
        return sha

    def forge_merge_head(self, *shas):
        path = Path(git(self.root, "rev-parse", "--git-path", "MERGE_HEAD").stdout.strip())
        if not path.is_absolute():
            path = self.root / path
        path.write_text("".join(s + "\n" for s in shas), encoding="utf-8")

    def test_merge_head_forged_to_an_unreachable_sha_is_refused(self):
        sha = self.local_only_commit("X", "Y")
        self.forge_merge_head(sha)
        self.issue.write_text(BASE + comment("X") + comment("Y"), encoding="utf-8")
        git(self.root, "add", "-A")
        r = git(self.root, "commit", "-q", "-m", "forged merge", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("@X", r.stderr)
        self.assertIn("@Y", r.stderr)

    def test_octopus_with_one_unreachable_parent_is_refused(self):
        self.advance_main("C")
        reachable = git(self.root, "rev-parse", "origin/main").stdout.strip()
        local = self.local_only_commit("X", "Y")
        self.forge_merge_head(reachable, local)
        self.issue.write_text(BASE + comment("C") + comment("X") + comment("Y"), encoding="utf-8")
        git(self.root, "add", "-A")
        r = git(self.root, "commit", "-q", "-m", "octopus", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("@X", r.stderr)
        self.assertIn("@Y", r.stderr)
        self.assertNotIn("@C", r.stderr)

    def test_octopus_with_every_parent_reachable_passes(self):
        self.advance_main("C", "D")
        reachable = git(self.root, "rev-parse", "origin/main").stdout.strip()
        git(self.root, "checkout", "-q", "feature")
        self.forge_merge_head(reachable)
        self.issue.write_text(BASE + comment("C") + comment("D"), encoding="utf-8")
        git(self.root, "add", "-A")
        r = git(self.root, "commit", "-q", "-m", "merge of a reachable parent", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)


class DoneFlipInLinkedWorktreeTests(MergeBase):
    def flip(self, where, status):
        issue = where / ISSUE_REL
        issue.write_text(issue.read_text(encoding="utf-8").replace("status: todo", f"status: {status}"), encoding="utf-8")
        git(where, "add", "-A")
        return git(where, "commit", "-q", "-m", f"status {status}", check=False)

    def test_done_flip_committed_in_a_linked_worktree_is_refused(self):
        wt = self.tmp / "linked"
        git(self.root, "worktree", "add", "-q", str(wt), "feature")
        r = self.flip(wt, "done")
        self.assertNotEqual(r.returncode, 0, "a done-flip in a linked worktree takes the teammate's identity")
        self.assertIn(ISSUE_REL, r.stderr)
        self.assertIn("done", r.stderr)
        self.assertIn("main checkout", r.stderr)

    def test_done_flip_in_the_main_checkout_passes(self):
        git(self.root, "checkout", "-q", "feature")
        r = self.flip(self.root, "done")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_non_done_status_change_in_a_linked_worktree_passes(self):
        wt = self.tmp / "linked"
        git(self.root, "worktree", "add", "-q", str(wt), "feature")
        r = self.flip(wt, "in-progress")
        self.assertEqual(r.returncode, 0, r.stderr)


class PreCommitShimPerWorktreeTests(unittest.TestCase):
    """Under an ABSOLUTE core.hooksPath every worktree runs the main checkout's
    shim; the shim must still run cairn.py from the worktree where the hook runs."""

    def test_linked_worktree_hook_runs_that_worktrees_cairn(self):
        tmp = helpers.make_empty_tmp_dir(self)
        main = tmp / "main"
        main.mkdir()
        git(main, "init", "-q", "-b", "main")
        git(main, "config", "user.email", "t@example.com")
        git(main, "config", "user.name", "t")
        (main / ".githooks").mkdir()
        shutil.copy(HOOKS_DIR / "pre-commit", main / ".githooks" / "pre-commit")
        (main / ".githooks" / "pre-commit").chmod(0o755)
        cairn = main / "scripts" / "cairn"
        cairn.mkdir(parents=True)
        (cairn / "cairn.py").write_text('import sys\nsys.stderr.write("FROM-MAIN-CAIRN\\n")\nsys.exit(1)\n', encoding="utf-8")
        git(main, "add", "-A")
        git(main, "commit", "-q", "-m", "seed")
        wt = tmp / "linked"
        git(main, "worktree", "add", "-q", "-b", "feature", str(wt))
        (wt / "scripts" / "cairn" / "cairn.py").write_text('import sys\nsys.stderr.write("FROM-WORKTREE-CAIRN\\n")\nsys.exit(1)\n', encoding="utf-8")
        git(main, "config", "core.hooksPath", str(main / ".githooks"))
        git(wt, "add", "-A")
        r = git(wt, "commit", "-q", "-m", "in the worktree", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("FROM-WORKTREE-CAIRN", r.stderr)
        self.assertNotIn("FROM-MAIN-CAIRN", r.stderr)

    def test_main_checkout_without_cairn_py_still_exits_zero(self):
        tmp = helpers.make_empty_tmp_dir(self)
        git(tmp, "init", "-q", "-b", "main")
        git(tmp, "config", "user.email", "t@example.com")
        git(tmp, "config", "user.name", "t")
        (tmp / ".githooks").mkdir()
        shutil.copy(HOOKS_DIR / "pre-commit", tmp / ".githooks" / "pre-commit")
        (tmp / ".githooks" / "pre-commit").chmod(0o755)
        git(tmp, "config", "core.hooksPath", str(tmp / ".githooks"))
        (tmp / "a.txt").write_text("a\n", encoding="utf-8")
        git(tmp, "add", "-A")
        r = git(tmp, "commit", "-q", "-m", "no cairn here", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)


if __name__ == "__main__":
    unittest.main()
