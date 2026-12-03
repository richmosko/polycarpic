"""POLY-79 ruling Q2b (79i): the pre-push hook (`.githooks/pre-push` shim ->
`cairn hook-pre-push`).

Every test is a real `git push` to a bare origin, through the real shim and the
real engine copied into a temp repo. Refusals assert a non-zero push AND the
path or name in stderr; each has a positive case. The shim under test is
`.githooks/pre-push`; set PRE_PUSH_SHIM=<file> to run the same tests against a
stand-in (the red run uses a permissive `exit 0` stub, so the failures are the
refusal assertions and not a missing file).

Teammate identity: authors are role names with `<role>@agents.polycarpic.local`
(the worktree protocol); the lead pushes as `richmosko`.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import unittest
from pathlib import Path

import helpers  # noqa: F401

from test_guard_push import write_file, write_issue

REAL_SHIM = helpers.CAIRN_DIR.parent.parent / ".githooks" / "pre-push"
SHIM = Path(os.environ.get("PRE_PUSH_SHIM", REAL_SHIM))
BRANCH = "feature/pt-79-x"
ZERO = "0" * 40


def git(cwd, *args, check=True, env=None):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=check, env=env)


def author_env(name):
    email = f"{name}@agents.polycarpic.local" if name != "richmosko" else "richmosko@example.com"
    env = dict(os.environ)
    env.update(GIT_AUTHOR_NAME=name, GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


class PushRepo(unittest.TestCase):
    def seed_extra(self):
        """Hook for subclasses: more issue files in the seed commit."""

    def setUp(self):
        tmp = helpers.make_empty_tmp_dir(self)
        self.tmp = tmp
        self.bare = tmp / "origin.git"
        git(tmp, "init", "-q", "--bare", "-b", "main", str(self.bare))
        self.root = tmp / "main-checkout"
        git(tmp, "clone", "-q", str(self.bare), str(self.root))
        git(self.root, "checkout", "-q", "-b", "main")
        git(self.root, "config", "extensions.worktreeConfig", "true")
        # engine + data dir + role files + the shim under test
        (self.root / "scripts" / "cairn").mkdir(parents=True)
        helpers.copy_engine(self.root / "scripts" / "cairn", ["cairn.py"])
        (self.root / "process").mkdir()
        self.data_dir = helpers.copy_fixture_data_dir(self.root / "process")
        (self.root / ".claude" / "agents").mkdir(parents=True)
        for role in ("qa-engineer", "devops-engineer", "backend-lead"):
            (self.root / ".claude" / "agents" / f"{role}.md").write_text(f"---\nname: {role}\n---\n", encoding="utf-8")
        (self.root / ".githooks").mkdir()
        shutil.copy(SHIM, self.root / ".githooks" / "pre-push")
        (self.root / ".githooks" / "pre-push").chmod(0o755)
        write_issue(self.data_dir, "PT-79", "team-lead", paths=("process/**",), title="Umbrella")
        write_issue(self.data_dir, "PT-79c", "qa-engineer", paths=("tests/**",), parent="PT-79")
        write_issue(self.data_dir, "PT-79e", "devops-engineer", paths=("src/**",), parent="PT-79")
        self.seed_extra()
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "seed", env=author_env("richmosko"))
        self.hooks_path = ".githooks"
        git(self.root, "push", "-q", "-u", "origin", "main")
        git(self.root, "checkout", "-q", "-b", BRANCH)
        git(self.root, "push", "-q", "-u", "origin", BRANCH)
        git(self.root, "config", "core.hooksPath", str(self.root / ".githooks"))

    # --- helpers -----------------------------------------------------------
    def commit(self, where, as_author, rel, content="x\n", message="work"):
        write_file(where, rel, content)
        git(where, "add", "-A")
        env = author_env(as_author) if as_author else None
        git(where, "commit", "-q", "-m", message, "--no-verify", env=env)
        return git(where, "rev-parse", "HEAD").stdout.strip()

    def push(self, where, refspec=None, *flags):
        refspec = refspec or f"HEAD:{BRANCH}"
        return git(where, "push", *flags, "origin", refspec, check=False)

    def linked(self, name="linked", identity="qa-engineer", branch=BRANCH):
        wt = self.tmp / name
        git(self.root, "worktree", "add", "-q", "-b", f"worktree-{name}", str(wt), branch)
        if identity:
            git(wt, "config", "--worktree", "user.name", identity)
            git(wt, "config", "--worktree", "user.email", f"{identity}@agents.polycarpic.local")
        return wt

    def assertRefused(self, r, *needles):
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        for n in needles:
            self.assertIn(n, r.stderr)


class AuditedPushTests(PushRepo):
    def test_a_clean_push_passes(self):
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_role_authors_stray_file_is_refused_and_named(self):
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        self.commit(self.root, "qa-engineer", "lib/stray.py")
        self.assertRefused(self.push(self.root), "lib/stray.py")

    def test_the_lead_pushing_a_teammates_stray_commit_is_refused(self):
        wt = self.linked()
        self.commit(wt, None, "lib/stray.py")
        git(self.root, "fetch", "-q", str(wt), "HEAD")
        git(self.root, "merge", "-q", "--ff-only", "FETCH_HEAD")
        self.assertRefused(self.push(self.root), "lib/stray.py")

    def test_the_leads_own_commits_select_nothing(self):
        self.commit(self.root, "richmosko", "lib/lead-file.py")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_an_agent_email_author_with_no_family_issue_is_refused(self):
        self.commit(self.root, "backend-lead", "src/x.py")
        self.assertRefused(self.push(self.root), "backend-lead", "you hold no issue")

    def test_a_suffixed_author_touching_a_stray_file_is_refused(self):
        """A teammate whose git name carries a mailbox suffix (`qa-engineer-79`)
        matches no assignee; it must not slip through unchecked."""
        self.commit(self.root, "qa-engineer-79", "lib/stray.py")
        self.assertRefused(self.push(self.root), "qa-engineer-79")

    def test_a_pushed_sha_other_than_head_is_judged(self):
        stray = self.commit(self.root, "qa-engineer", "lib/stray.py")
        git(self.root, "checkout", "-q", "-b", "clean", "origin/" + BRANCH)
        r = self.push(self.root, f"{stray}:refs/heads/{BRANCH}")
        self.assertRefused(r, "lib/stray.py")

    def test_two_assignees_only_the_commits_authors_are_judged(self):
        self.commit(self.root, "devops-engineer", "src/ok.py")
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)


class AuthorHoldingSeveralIssuesTests(PushRepo):
    """Architect's F6, as corrected: devops-engineer holds the parent (PT-79,
    docs/**) and two sub-issues (PT-79e src/**, PT-79h scripts/**). An author
    holding any sub-issue is judged against the union of its OWN sub-issues
    only -- the parent's paths are not unioned in (that would widen every
    sub-issue holder to the whole loop). The parent alone is the scope only
    when it is all the author holds."""

    def seed_extra(self):
        # the family is on origin from the first push
        write_issue(self.data_dir, "PT-79", "devops-engineer", paths=("docs/**",), title="Umbrella")
        write_issue(self.data_dir, "PT-79e", "devops-engineer", paths=("src/**",), parent="PT-79")
        write_issue(self.data_dir, "PT-79h", "devops-engineer", paths=("scripts/**",), parent="PT-79")

    def test_commits_inside_two_sub_issues_pass(self):
        self.commit(self.root, "devops-engineer", "src/a.py")
        self.commit(self.root, "devops-engineer", "scripts/b.sh")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_commit_inside_the_parents_paths_only_is_refused_and_named(self):
        self.commit(self.root, "devops-engineer", "src/a.py")
        self.commit(self.root, "devops-engineer", "docs/x.md")
        r = self.push(self.root)
        self.assertRefused(r, "docs/x.md")
        self.assertNotIn("src/a.py", r.stderr)

    def test_a_commit_outside_every_issue_of_the_author_is_refused_and_named(self):
        self.commit(self.root, "devops-engineer", "src/a.py")
        self.commit(self.root, "devops-engineer", "lib/stray.py")
        r = self.push(self.root)
        self.assertRefused(r, "lib/stray.py")
        self.assertNotIn("src/a.py", r.stderr)

    def test_another_authors_sibling_paths_are_not_in_the_union(self):
        """qa-engineer's PT-79c owns tests/**; devops-engineer touching it is a stray."""
        self.commit(self.root, "devops-engineer", "tests/x.py")
        r = self.push(self.root)
        self.assertRefused(r, "tests/x.py")


class AuthorHoldingOnlyTheParentTests(PushRepo):
    def seed_extra(self):
        write_issue(self.data_dir, "PT-79", "backend-lead", paths=("docs/**",), title="Umbrella")

    def test_the_parent_is_the_scope_when_it_is_all_the_author_holds(self):
        self.commit(self.root, "backend-lead", "docs/x.md")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_stray_is_still_refused_for_a_parent_only_holder(self):
        self.commit(self.root, "backend-lead", "lib/stray.py")
        self.assertRefused(self.push(self.root), "lib/stray.py")


class MalformedPathsInAHeldIssueTests(PushRepo):
    """A second issue held by the pushing author has a malformed `paths:`: the
    push is refused with a clean message naming that issue, no traceback."""

    def seed_extra(self):
        write_issue(self.data_dir, "PT-79h", "devops-engineer", paths=("scripts/**",), parent="PT-79")

    def check_shape(self, line):
        path = self.data_dir / "issues" / "PT-79h.md"
        lines = [line if l.startswith("paths:") else l for l in path.read_text(encoding="utf-8").splitlines(keepends=True)]
        path.write_text("".join(lines), encoding="utf-8")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "break paths", "--no-verify", env=author_env("richmosko"))
        git(self.root, "update-ref", f"refs/remotes/origin/{BRANCH}", "HEAD")  # the broken copy is the published one
        self.commit(self.root, "devops-engineer", "src/new.py")  # inside PT-79e, so only PT-79h can refuse
        r = self.push(self.root)
        self.assertRefused(r, "PT-79h")
        self.assertNotIn("Traceback", r.stderr)

    def test_a_scalar_paths_is_refused_cleanly_and_names_the_issue(self):
        self.check_shape("paths: scripts\n")

    def test_a_non_string_paths_entry_is_refused_cleanly_and_names_the_issue(self):
        self.check_shape("paths: [scripts/**, 5]\n")

    def test_an_invalid_glob_is_refused_cleanly_and_names_the_issue(self):
        self.check_shape("paths: [scripts/a**b]\n")  # `**` fused to other characters in one segment

    def test_a_well_formed_second_issue_passes(self):
        self.commit(self.root, "devops-engineer", "scripts/ok.sh")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)


class FilingANewIssueTests(PushRepo):
    """An issue file absent from origin's copy is a FILING, not staleness, only
    when the push comes from the main checkout, the commit adding the file is in
    the pushed range, and that commit's author is not an agent."""

    def file_issue(self, data_dir, where, as_author):
        write_issue(data_dir, "PT-79d", "qa-engineer", paths=("tests/**",), parent="PT-79")
        git(where, "add", "-A")
        git(where, "commit", "-q", "-m", "file PT-79d", "--no-verify", env=author_env(as_author))

    def test_the_lead_filing_a_sub_issue_from_the_main_checkout_passes(self):
        self.file_issue(self.data_dir, self.root, "richmosko")
        r = self.push(self.root)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_the_same_push_from_a_linked_worktree_is_refused_with_the_fetch_message(self):
        wt = self.linked()
        self.file_issue(wt / "process" / "cairn", wt, "richmosko")
        r = self.push(wt)
        self.assertRefused(r, "PT-79d", "git fetch origin")

    def test_an_agent_authored_commit_adding_an_issue_file_is_refused_from_the_main_checkout(self):
        self.file_issue(self.data_dir, self.root, "qa-engineer")
        r = self.push(self.root)
        self.assertRefused(r, "PT-79d", "git fetch origin")


class ScopeSourceTests(PushRepo):
    def test_paths_widened_in_the_working_tree_only_is_refused(self):
        self.commit(self.root, "qa-engineer", "lib/stray.py")
        write_issue(self.data_dir, "PT-79c", "qa-engineer", paths=("**",), parent="PT-79")  # uncommitted widening
        self.assertRefused(self.push(self.root), "lib/stray.py")

    def test_an_issue_in_the_working_tree_but_absent_from_the_remote_copy_is_refused(self):
        write_issue(self.data_dir, "PT-79d", "qa-engineer", paths=("tests/**",), parent="PT-79")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-q", "-m", "file PT-79d", "--no-verify", env=author_env("richmosko"))
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        r = self.push(self.root)
        self.assertRefused(r, "git fetch origin")

    def test_a_linked_worktree_with_no_remote_tracking_ref_is_refused(self):
        git(self.root, "branch", "feature/pt-79-new", BRANCH)
        wt = self.linked("fresh", branch="feature/pt-79-new")
        self.commit(wt, None, "tests/ok.py")
        r = self.push(wt, "HEAD:feature/pt-79-new")
        self.assertRefused(r, "feature/pt-79-new")

    def test_the_main_checkout_with_no_remote_tracking_ref_falls_back_with_a_warning(self):
        git(self.root, "checkout", "-q", "-b", "feature/pt-79-new")
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        r = self.push(self.root, "HEAD:feature/pt-79-new")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("warning", r.stderr.lower())


class IdentityTests(PushRepo):
    def test_a_suffixed_worktree_name_is_refused(self):
        wt = self.linked(identity="qa-engineer-79")
        self.commit(wt, None, "tests/ok.py")
        self.assertRefused(self.push(wt), "qa-engineer-79")

    def test_a_non_role_worktree_name_is_refused(self):
        wt = self.linked(identity="mallory")
        self.commit(wt, None, "tests/ok.py")
        self.assertRefused(self.push(wt), "mallory")

    def test_a_worktree_with_no_identity_is_refused(self):
        wt = self.linked(identity=None)
        self.commit(wt, "qa-engineer", "tests/ok.py")
        self.assertRefused(self.push(wt), "identity")

    def test_a_local_scope_user_name_is_refused(self):
        git(self.root, "config", "--local", "user.name", "qa-engineer")
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        self.assertRefused(self.push(self.root), "user.name")

    def test_a_role_named_worktree_identity_passes(self):
        wt = self.linked()
        self.commit(wt, None, "tests/ok.py")
        r = self.push(wt)
        self.assertEqual(r.returncode, 0, r.stderr)


class RefusedRefsTests(PushRepo):
    def test_a_worktree_branch_on_origin_is_refused(self):
        self.commit(self.root, "qa-engineer", "tests/ok.py")
        self.assertRefused(self.push(self.root, "HEAD:refs/heads/worktree-linked"), "worktree-linked")

    def test_a_worktree_branch_pushed_through_push_default_current_is_refused(self):
        wt = self.linked()
        git(wt, "config", "push.default", "current")
        self.commit(wt, None, "tests/ok.py")
        r = git(wt, "push", "origin", check=False)
        self.assertRefused(r, "worktree-linked")

    def test_a_non_fast_forward_push_to_a_feature_branch_is_refused(self):
        self.commit(self.root, "qa-engineer", "tests/a.py")
        self.assertEqual(self.push(self.root).returncode, 0)
        git(self.root, "reset", "-q", "--hard", "HEAD~1")
        self.commit(self.root, "qa-engineer", "tests/b.py")
        self.assertRefused(self.push(self.root, None, "--force"), "fast-forward")


class PassThroughTests(PushRepo):
    def test_a_tag_push_passes(self):
        git(self.root, "tag", "v1")
        r = git(self.root, "push", "origin", "v1", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_delete_push_passes(self):
        git(self.root, "push", "-q", "origin", "HEAD:refs/heads/feature/pt-79-tmp")
        r = git(self.root, "push", "origin", "--delete", "feature/pt-79-tmp", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_phase_branch_push_passes(self):
        self.commit(self.root, "qa-engineer", "lib/anything.py")
        r = self.push(self.root, "HEAD:refs/heads/phase/docs-x")
        self.assertEqual(r.returncode, 0, r.stderr)


class FakeEngineTests(unittest.TestCase):
    """The shim with a fake cairn.py: it must run the cairn.py of the worktree
    where the hook runs (under an ABSOLUTE core.hooksPath), refuse a feature
    push from a linked worktree whose engine lacks the subcommand, and let
    non-feature pushes through without calling cairn at all."""

    def make(self, main_cairn, wt_cairn=None):
        tmp = helpers.make_empty_tmp_dir(self)
        self.tmp = tmp
        bare = tmp / "origin.git"
        git(tmp, "init", "-q", "--bare", "-b", "main", str(bare))
        root = tmp / "main"
        git(tmp, "clone", "-q", str(bare), str(root))
        git(root, "checkout", "-q", "-b", "main")
        (root / ".githooks").mkdir()
        shutil.copy(SHIM, root / ".githooks" / "pre-push")
        (root / ".githooks" / "pre-push").chmod(0o755)
        (root / "scripts" / "cairn").mkdir(parents=True)
        if main_cairn is not None:
            (root / "scripts" / "cairn" / "cairn.py").write_text(main_cairn, encoding="utf-8")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "seed", env=author_env("richmosko"))
        git(root, "push", "-q", "-u", "origin", "main")
        git(root, "branch", BRANCH)
        wt = tmp / "linked"
        git(root, "worktree", "add", "-q", "-b", "worktree-linked", str(wt), BRANCH)
        if wt_cairn is not None:
            (wt / "scripts" / "cairn").mkdir(parents=True, exist_ok=True)
            (wt / "scripts" / "cairn" / "cairn.py").write_text(wt_cairn, encoding="utf-8")
            git(wt, "add", "-A")
            git(wt, "commit", "-q", "-m", "wt cairn", env=author_env("richmosko"))
        git(root, "config", "core.hooksPath", str(root / ".githooks"))
        return root, wt

    ENGINE_SAYS = 'import sys\nsys.stderr.write("ENGINE-{}\\n")\nsys.exit(1)\n'
    NO_SUBCOMMAND = 'import sys\nsys.stderr.write("cairn: error: argument command: invalid choice: hook-pre-push\\n")\nsys.exit(2)\n'

    def test_a_linked_worktrees_push_runs_that_worktrees_cairn(self):
        root, wt = self.make(self.ENGINE_SAYS.format("MAIN"), self.ENGINE_SAYS.format("WORKTREE"))
        r = git(wt, "push", "origin", f"HEAD:{BRANCH}", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("ENGINE-WORKTREE", r.stderr)
        self.assertNotIn("ENGINE-MAIN", r.stderr)

    def test_a_feature_push_from_a_linked_worktree_without_the_subcommand_is_refused_with_merge_main(self):
        root, wt = self.make(self.NO_SUBCOMMAND)
        r = git(wt, "push", "origin", f"HEAD:{BRANCH}", check=False)
        self.assertNotEqual(r.returncode, 0, r.stderr)
        self.assertIn("merge main", r.stderr)

    def test_a_feature_push_from_a_linked_worktree_without_cairn_py_is_refused_with_merge_main(self):
        root, wt = self.make(None)
        r = git(wt, "push", "origin", f"HEAD:{BRANCH}", check=False)
        self.assertNotEqual(r.returncode, 0, r.stderr)
        self.assertIn("merge main", r.stderr)

    def test_the_main_checkout_without_cairn_py_exits_zero(self):
        root, wt = self.make(None)
        git(root, "checkout", "-q", BRANCH)
        r = git(root, "push", "origin", f"HEAD:{BRANCH}", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_a_phase_push_from_a_tree_without_the_subcommand_passes(self):
        root, wt = self.make(self.NO_SUBCOMMAND)
        r = git(wt, "push", "origin", "HEAD:refs/heads/phase/docs-x", check=False)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_non_feature_pushes_never_call_cairn(self):
        root, wt = self.make(self.ENGINE_SAYS.format("MAIN"))
        git(root, "tag", "v1")
        for args in (["v1"], ["HEAD:refs/heads/phase/x"], ["HEAD:refs/heads/metrics"]):
            r = git(root, "push", "origin", *args, check=False)
            self.assertEqual(r.returncode, 0, f"{args}: {r.stderr}")


if __name__ == "__main__":
    unittest.main()
