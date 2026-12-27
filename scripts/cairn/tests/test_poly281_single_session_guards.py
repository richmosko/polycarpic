"""POLY-281: the tracker's guards with one writer.

A single-session loop is one author in the main checkout, on a feature branch
whose issue has no sub-issue and no `paths:`. These tests run that shape through
the real push shim, the real commit shim and `cairn comment`, and hold that each
lets it through. They pin behaviour that already held: none was red first.
"""
from __future__ import annotations

import shutil
import subprocess
import sys

import helpers

from test_guard_push import write_issue
from test_hook_pre_push import PushRepo, author_env, git

SOLO = "feature/pt-80-solo"
WRITER = "richmosko"


class OneWriter(PushRepo):
    def seed_extra(self):
        write_issue(self.data_dir, "PT-80", "team-lead", title="A loop with one writer")

    def setUp(self):
        super().setUp()
        shutil.copy(helpers.CAIRN_DIR.parent.parent / ".githooks" / "pre-commit", self.root / ".githooks" / "pre-commit")
        (self.root / ".githooks" / "pre-commit").chmod(0o755)
        git(self.root, "checkout", "-q", "main")
        git(self.root, "checkout", "-q", "-b", SOLO)

    def cairn(self, *args):
        return subprocess.run([sys.executable, str(self.root / "scripts" / "cairn" / "cairn.py"), *args],
                              cwd=self.root, capture_output=True, text=True, env=author_env(WRITER))

    def commit_through_the_hook(self, message):
        git(self.root, "add", "-A")
        return git(self.root, "commit", "-q", "-m", message, check=False, env=author_env(WRITER))

    def test_the_first_push_of_the_branch_passes_with_a_warning(self):
        self.commit(self.root, WRITER, "src/anything.py")
        r = self.push(self.root, f"HEAD:{SOLO}")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("no remote-tracking ref", r.stderr)

    def test_later_pushes_pass_for_any_path_with_no_sub_issue_and_no_paths(self):
        self.commit(self.root, WRITER, "src/anything.py")
        self.assertEqual(self.push(self.root, f"HEAD:{SOLO}", "-u").returncode, 0)
        for rel in ("tests/t.py", "docs/ARCH/index.html", "process/cairn/reviews/PT-80/review.md", ".claude/skills/x/SKILL.md"):
            self.commit(self.root, WRITER, rel)
        r = self.push(self.root, f"HEAD:{SOLO}")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("refus", r.stderr)

    def test_the_writers_own_comment_and_the_done_flip_commit_through_the_hook(self):
        r = self.cairn("comment", "PT-80", "--author", "team-lead", "--body", "Plan.")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.commit_through_the_hook("chore(PT-80): plan").returncode, 0)
        self.assertEqual(self.cairn("set", "PT-80", "status=done").returncode, 0)
        r = self.cairn("comment", "PT-80", "--author", "team-lead", "--body", "PR opened.")
        self.assertEqual(r.returncode, 0, r.stderr)
        r = self.commit_through_the_hook("chore(PT-80): tracker → done")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_second_comment_by_the_same_author_is_not_held_up_by_the_first(self):
        self.assertEqual(self.cairn("comment", "PT-80", "--author", "team-lead", "--body", "One.").returncode, 0)
        r = self.cairn("comment", "PT-80", "--author", "team-lead", "--body", "Two.")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_an_agent_identity_with_no_issue_is_still_refused_on_the_same_branch(self):
        # the guard is not switched off: a roster agent's commit on this branch is judged as before
        self.commit(self.root, WRITER, "src/anything.py")
        self.assertEqual(self.push(self.root, f"HEAD:{SOLO}", "-u").returncode, 0)
        self.commit(self.root, "backend-lead", "src/x.py")
        self.assertRefused(self.push(self.root, f"HEAD:{SOLO}"), "backend-lead", "you hold no issue")


if __name__ == "__main__":
    import unittest
    unittest.main()
