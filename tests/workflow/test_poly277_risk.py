"""POLY-277: `.claude/skills/work-issue/scripts/risk.py`.

DECISIONS 2026-12-25 (POLY-276): what second look a change gets, and whether it waits for the Principal, follows from
the paths it touches. That choice is made by this script, never by the session's own reading of the diff, so the script
is tested path by path. A path on no list is never low, and when the change cannot be read the answer is high.

The first review of this file's subject (process/cairn/reviews/POLY-277/review.md) found real auth, test and hook
paths answering low under a list of risky paths with low as the default. The lists are therefore pinned whole below:
a rule cannot leave the script, and a path cannot join the low list, without this file changing in the same pull
request, and this file sits under a high path.
"""
from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SCRIPT = REPO_ROOT / ".claude" / "skills" / "work-issue" / "scripts" / "risk.py"

PINNED_HIGH = [
    ("gate", ".claude/"),
    ("gate", "claude.md"),
    ("gate", "process/workflow.md"),
    ("gate", "process/tracker.md"),
    ("gate", "tests/workflow/"),
    ("gate", "process/decisions.md"),
    ("gate", "docs/security/"),
    ("auth", "packages/auth/"),
    ("auth", "apps/auth/"),
    ("auth", "packages/mail/"),
    ("auth", "apps/web/src/hooks.server*"),
    ("auth", "apps/web/src/lib/auth/"),
    ("auth", "apps/web/src/lib/public-routes*"),
    ("auth", "apps/web/src/lib/safe-next*"),
    ("auth", "apps/web/src/lib/csp*"),
    ("auth", "apps/web/src/lib/second-step*"),
    ("auth", "apps/web/src/routes/sign-in/"),
    ("auth", "apps/web/src/routes/sign-up/"),
    ("auth", "apps/web/src/routes/settings/"),
    ("auth", "apps/web/src/routes/invitation/"),
    ("auth", "apps/web/src/routes/passkey-offer/"),
    ("auth", "apps/worker/src/cli/"),
    ("tenancy", "packages/tenancy/"),
    ("tenancy", "apps/web/src/routes/api/"),
    ("tenancy", "apps/web/src/lib/api/"),
    ("tenancy", "apps/web/src/lib/server/"),
    ("ledger", "packages/ledger/"),
    ("ledger", "packages/posting/"),
    ("secrets", "packages/secrets/"),
    ("secrets", "packages/config/"),
    ("secrets", ".gitleaksignore"),
    ("imports", "apps/parser/"),
    ("imports", "packages/parse/"),
    ("imports", "packages/import/"),
    ("imports", "apps/worker/"),
    ("migrations", "packages/db/"),
    ("migrations", "apps/migrate/"),
    ("box", "infra/"),
    ("box", "scripts/"),
    ("box", "tools/"),
    ("box", "bin/"),
    ("box", ".github/"),
    ("box", ".githooks/"),
    ("box", "apps/web/src/index*"),
    ("box", "apps/web/src/main.ts"),
    ("box", "apps/web/src/startup*"),
    ("box", "apps/web/src/ops/"),
    ("box", "docker-compose.yml"),
    ("box", "pnpm-lock.yaml"),
    ("box", "pnpm-workspace.yaml"),
    ("box", "renovate.json"),
    ("box", "turbo.json"),
    ("box", "layers.json"),
    ("box", "eslint.config.js"),
    ("box", ".gitmodules"),
    ("box", ".gitattributes"),
    ("box", ".mcp.json"),
]
PINNED_HIGH_NAMES = ("package.json", "package-lock.json", ".npmrc", ".pnpmfile.cjs")
PINNED_HIGH_NAME_STARTS = ("dockerfile", "docker-compose", "compose.", ".env")
PINNED_TEST_FOLDERS = ("tests/", "apps/web/tests/")
PINNED_TEST_NAME_PARTS = (".test.", ".spec.")
PINNED_GATE_ANYWHERE = (".claude", "claude.md")
PINNED_LOW = ["docs/", "process/cairn/", "process/STATE.md", "README.md"]
PINNED_LOW_WEB_SUFFIXES = (".css", ".jpeg", ".jpg", ".png", ".webp", ".ico")
# Rules that name nothing in the tree today, each with its reason. Every other rule must match a tracked file.
RULES_WITH_NO_FILE_YET = {
    "docker-compose.yml": "a compose file at the root would publish ports",
    ".gitmodules": "a submodule would bring code no check reads",
    ".mcp.json": "tool servers the session would load",
}

# The paths the first review found answering low, and others of the same kinds. Each must be high.
HIGH_PATHS = {
    "apps/web/src/routes/settings/sessions/+page.server.ts": "auth",
    "apps/web/src/routes/settings/second-step/+page.server.ts": "auth",
    "apps/web/src/routes/sign-in/second-step/+page.server.ts": "auth",
    "apps/web/src/lib/auth/passkey-sign-in.ts": "auth",
    "apps/web/src/lib/auth/reauth-return.ts": "auth",
    "apps/web/src/lib/second-step-actions.ts": "auth",
    "apps/web/src/hooks.server.ts": "auth",
    "apps/web/src/hooks.server.gate.test.ts": "auth",
    "apps/worker/src/cli/user-reset-mfa.ts": "auth",
    "packages/auth/src/route-policy.ts": "auth",
    "apps/web/src/lib/api/respond.ts": "tenancy",
    "apps/web/src/lib/server/session.ts": "tenancy",
    "apps/web/src/routes/api/entities/+server.ts": "tenancy",
    "packages/ledger/src/post.ts": "ledger",
    "packages/secrets/src/seal.ts": "secrets",
    "packages/config/src/log.ts": "secrets",
    "apps/worker/src/index.ts": "imports",
    "apps/worker/src/publish-keys.ts": "imports",
    "apps/worker/src/jobs/import.ts": "imports",
    "packages/db/migrations/0068_x.sql": "migrations",
    "packages/db/src/context.ts": "migrations",
    "tests/workflow/test_poly277_risk.py": "gate",
    "tests/workflow/workflow_helpers.py": "gate",
    "scripts/cairn/cairnlib/hooks_push.py": "box",
    "scripts/cairn/check_lead_not_in_worktree.py": "box",
    "scripts/cairn/run_tests.py": "box",
    "scripts/layers/check.mjs": "box",
    "scripts/cairn/dashboard/package-lock.json": "box",
    "tools/pdf/package-lock.json": "box",
    "apps/web/src/index.ts": "box",
    "apps/web/src/startup.ts": "box",
    "apps/web/src/ops/server.ts": "box",
    "infra/ops/install.sh": "box",
    ".github/workflows/ci.yml": "box",
    ".githooks/pre-push": "box",
    "Dockerfile": "box",
    "apps/web/Dockerfile": "box",
    ".npmrc": "box",
    "apps/web/.npmrc": "box",
    "Dockerfile.web": "box",
    "tests/db/docker/Dockerfile": "box",
    "compose.yaml": "box",
    "infra-x/docker-compose.override.yml": "box",
    ".env": "box",
    "apps/web/.env.production": "box",
    ".pnpmfile.cjs": "box",
    "packages/ledger/src/post.test.ts": "ledger",
    "apps/web/package.json": "box",
    "package.json": "box",
    "pnpm-lock.yaml": "box",
    "layers.json": "box",
    "eslint.config.js": "box",
    "turbo.json": "box",
    "CLAUDE.md": "gate",
    ".claude/roles/team-lead.md": "gate",
    ".claude/agents/Plan.md": "gate",
    ".claude/skills/sweep-temp/SKILL.md": "gate",
    ".claude/skills/work-issue/scripts/risk.py": "gate",
    ".claude/settings.json": "gate",
    ".claude/settings.local.json": "gate",
    ".claude/hooks/worktree_identity.py": "gate",
    "process/WORKFLOW.md": "gate",
    "process/DECISIONS.md": "gate",
    "docs/SECURITY/index.html": "gate",
    "docs/SECURITY/SECURITY.pdf": "gate",
    "docs/CLAUDE.md": "gate",
    "process/cairn/CLAUDE.md": "gate",
    "docs/.claude/skills/x/SKILL.md": "gate",
    "apps/web/src/.claude/settings.json": "gate",
}
REVIEWED_PATHS = {
    "apps/web/src/routes/dashboard/+page.server.ts": "tenancy",
    "apps/web/src/routes/+layout.server.ts": "tenancy",
    "apps/web/src/routes/+layout.svelte": "tenancy",
    "apps/web/src/routes/dashboard/+page.svelte": "tenancy",
    "apps/web/src/lib/shell/AvatarMenu.svelte": "unlisted",
    "apps/web/static/theme.js": "unlisted",
    "apps/web/static/favicon.svg": "unlisted",
    "apps/web/static/manifest.webmanifest": "unlisted",
    "apps/web/src/routes/general-ledger/+page.ts": "tenancy",
    "apps/web/src/lib/gl/rows.ts": "unlisted",
    "apps/web/src/lib/dashboard/sparkline.ts": "unlisted",
    "apps/web/src/app.html": "unlisted",
    "apps/web/tests/e2e/gl.spec.ts": "tests",
    "apps/web/tests/e2e/gl-fixtures.ts": "tests",
    "apps/web/src/web-boundary.test.ts": "tests",
    "apps/web/src/routes/second-step-boundary.test.ts": "tests",
    "packages/reports/src/index.test.ts": "tests",
    "docs/x.spec.ts": "tests",
    "tests/db/rls-policy-pin.test.ts": "tests",
    "tests/db/tenancy.test.ts": "tests",
    "tests/ci/pins.test.ts": "tests",
    "tests/infra/ops/test_install.py": "tests",
    "tests/db/vitest.config.ts": "tests",
    "Docs/x.ts": "unlisted",
    "readme.md": "unlisted",
    "apps/web/vite.config.ts": "unlisted",
    "apps/web/svelte.config.js": "unlisted",
    "packages/reports/src/index.ts": "unlisted",
    "packages/ui/src/Button.svelte": "unlisted",
    "process/notes.md": "unlisted",
    "some-new-top-level-file.txt": "unlisted",
    "docs.md": "unlisted",
    "infrastructure-notes.md": "unlisted",
}
LOW_PATHS = [
    "docs/INFRA/index.html",
    "docs/INFRA/INFRA.pdf",
    "process/STATE.md",
    "process/cairn/issues/POLY-277.md",
    "process/cairn/reviews/POLY-277/review.md",
    "README.md",
    "apps/web/static/logo.png",
    "apps/web/src/lib/shell/hero.jpeg",
    "apps/web/src/app.css",
]


def load_script():
    spec = importlib.util.spec_from_file_location("poly277_risk_under_test", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    before, sys.dont_write_bytecode = sys.dont_write_bytecode, True  # leave no __pycache__ in the skill's folder
    try:
        spec.loader.exec_module(mod)
    finally:
        sys.dont_write_bytecode = before
    return mod


def run(*args: str, cwd: Path | None = None, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", str(SCRIPT), *args], cwd=cwd or REPO_ROOT, capture_output=True, text=True, env=env
    )


def first(r: subprocess.CompletedProcess[str]) -> str:
    return r.stdout.splitlines()[0] if r.stdout else "(nothing printed)"


class TheLists(unittest.TestCase):
    def test_the_lists_in_the_script_are_the_pinned_lists(self) -> None:
        mod = load_script()
        self.assertEqual(mod.HIGH, PINNED_HIGH)
        self.assertEqual(tuple(mod.HIGH_NAMES), PINNED_HIGH_NAMES)
        self.assertEqual(tuple(mod.HIGH_NAME_STARTS), PINNED_HIGH_NAME_STARTS)
        self.assertEqual(tuple(mod.TEST_FOLDERS), PINNED_TEST_FOLDERS)
        self.assertEqual(tuple(mod.TEST_NAME_PARTS), PINNED_TEST_NAME_PARTS)
        self.assertEqual(mod.LOW, PINNED_LOW)
        self.assertEqual(tuple(mod.GATE_ANYWHERE), PINNED_GATE_ANYWHERE)
        self.assertEqual(tuple(mod.LOW_WEB_SUFFIXES), PINNED_LOW_WEB_SUFFIXES)

    def test_every_high_rule_names_something_in_the_tree(self) -> None:
        """A rule with a typo in it guards nothing, and an invented path would never show that."""
        tracked = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "ls-files"], capture_output=True, text=True, check=True
        ).stdout.lower().splitlines()
        mod = load_script()
        for _, rule in PINNED_HIGH:
            with self.subTest(rule):
                hit = any(mod.matches(rule, p) for p in tracked)
                if rule in RULES_WITH_NO_FILE_YET:
                    self.assertFalse(hit, f"{rule} now names a file; take it out of RULES_WITH_NO_FILE_YET")
                else:
                    self.assertTrue(hit, f"{rule} matches no tracked file")

    def test_every_high_rule_makes_a_path_high(self) -> None:
        for surface, rule in PINNED_HIGH:
            path = rule + "x/y.ts" if rule.endswith("/") else rule.rstrip("*") + ("x.ts" if rule.endswith("*") else "")
            with self.subTest(rule):
                r = run("--paths", path)
                self.assertEqual(r.stdout.splitlines()[:2], ["high", f"high\t{surface}\t{path}"])

    def test_a_file_rule_matches_that_file_only_and_a_folder_rule_that_folder_only(self) -> None:
        for path in ("turbo.json.bak", "layers.jsonx", "infra-old/x.sh", "packages/ledger-notes/x.md", "testsuite/x.ts", "docs-old/x.md"):
            with self.subTest(path):
                self.assertEqual(first(run("--paths", path)), "reviewed")

    def test_a_bare_folder_name_is_high(self) -> None:
        """A submodule or a symlink shows up as the folder's own name, with no slash."""
        for path in ("infra", "packages/auth", ".claude", "scripts"):
            with self.subTest(path):
                self.assertEqual(first(run("--paths", path)), "high")


class ByPath(unittest.TestCase):
    def test_each_high_path_is_high_and_names_its_surface(self) -> None:
        for path, surface in HIGH_PATHS.items():
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(r.stdout.splitlines(), ["high", f"high\t{surface}\t{path}"])

    def test_each_path_on_no_list_is_reviewed_never_low(self) -> None:
        for path, surface in REVIEWED_PATHS.items():
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(r.stdout.splitlines(), ["reviewed", f"reviewed\t{surface}\t{path}"])

    def test_each_low_path_is_low(self) -> None:
        for path in LOW_PATHS:
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(r.stdout, "low\n")

    def test_markup_inside_a_high_folder_is_high(self) -> None:
        for path in ("apps/web/src/routes/sign-in/page.css", "apps/web/src/lib/auth/logo.png"):
            with self.subTest(path):
                self.assertEqual(first(run("--paths", path)), "high")

    def test_the_answer_is_the_highest_level_and_low_paths_are_not_listed(self) -> None:
        r = run("--paths", *LOW_PATHS, "apps/web/src/lib/gl/rows.ts")
        self.assertEqual(r.stdout.splitlines(), ["reviewed", "reviewed\tunlisted\tapps/web/src/lib/gl/rows.ts"])
        r = run("--paths", *LOW_PATHS, "apps/web/src/lib/gl/rows.ts", "packages/ledger/src/post.ts")
        self.assertEqual(first(r), "high")
        self.assertEqual(len(r.stdout.splitlines()), 3)

    def test_no_paths_given_by_hand_is_low(self) -> None:
        self.assertEqual(run("--paths").stdout, "low\n")

    def test_odd_spellings_of_a_high_path_are_high(self) -> None:
        for path in ("./infra/ops/install.sh", "././packages/auth/x.ts", "Infra/ops/install.sh", "PACKAGES/LEDGER/x.ts",
                     "claude.md", "apps/web/PACKAGE.JSON", "Docs/Security/index.html", "PROCESS/decisions.MD"):
            with self.subTest(path):
                self.assertEqual(first(run("--paths", path)), "high")

    def test_a_path_that_cannot_be_trusted_is_high(self) -> None:
        for path in ("../packages/ledger/x.ts", "/etc/passwd", "docs/../infra/ops/install.sh", "docs/./x.md", "docs//x.md",
                     "docs\\x.md", "", "docs/"):
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.stdout.splitlines()[:1], ["high"])
                self.assertIn("\tunreadable\t", r.stdout)


class FromGit(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.repo = Path(self._tmp.name).resolve()
        self.git("init", "-q", "-b", "main")
        self.write("README.md")
        self.write("docs/a.md")
        self.write("packages/ledger/src/post.ts")
        self.write("packages/ledger/src/keep.ts")
        self.commit("seed")
        self.git("checkout", "-q", "-b", "feature/x")

    def git(self, *args: str) -> str:
        return subprocess.run(
            ["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
            check=True, capture_output=True, text=True,
        ).stdout.strip()

    def commit(self, msg: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)

    def write(self, rel: str, text: str = "y\n") -> None:
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def risk(self, *args: str, cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
        return run("--base", "main", *args, cwd=cwd or self.repo)

    def test_a_branch_that_changes_only_low_paths_is_low(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        r = self.risk()
        self.assertEqual((r.returncode, r.stdout), (0, "low\n"), r.stderr)

    def test_a_high_path_in_an_earlier_commit_still_counts(self) -> None:
        self.write("infra/ops/install.sh")
        self.commit("ops")
        self.write("docs/notes.md")
        self.commit("docs")
        self.assertEqual(self.risk().stdout.splitlines(), ["high", "high\tbox\tinfra/ops/install.sh"])

    def test_a_high_path_added_and_then_removed_still_counts(self) -> None:
        self.write("packages/secrets/src/seal.ts")
        self.commit("add")
        (self.repo / "packages/secrets/src/seal.ts").unlink()
        self.write("docs/notes.md")
        self.commit("remove")
        self.assertEqual(first(self.risk()), "high", "every commit on the branch is read, not only the end state")

    def test_a_tracked_file_edited_and_not_committed_counts(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        self.write("packages/ledger/src/post.ts", "edited\n")
        self.assertEqual(self.risk().stdout.splitlines(), ["high", "high\tledger\tpackages/ledger/src/post.ts"])

    def test_an_untracked_file_counts_from_any_folder(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        self.write("packages/secrets/src/seal.ts")
        for cwd in (self.repo, self.repo / "docs", self.repo / "packages" / "secrets"):
            with self.subTest(cwd=cwd.name):
                self.assertEqual(
                    self.risk(cwd=cwd).stdout.splitlines(), ["high", "high\tsecrets\tpackages/secrets/src/seal.ts"]
                )

    def test_a_committed_move_out_of_a_high_folder_counts_under_its_old_name(self) -> None:
        self.git("mv", "packages/ledger/src/post.ts", "docs/post.md")
        self.commit("move")
        self.assertEqual(self.risk().stdout.splitlines(), ["high", "high\tledger\tpackages/ledger/src/post.ts"])

    def test_an_uncommitted_move_out_of_a_high_folder_counts_under_its_old_name(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        self.git("mv", "packages/ledger/src/keep.ts", "docs/keep.md")
        self.assertEqual(self.risk().stdout.splitlines(), ["high", "high\tledger\tpackages/ledger/src/keep.ts"])

    def test_a_checkout_with_no_change_from_the_base_answers_high(self) -> None:
        """Run on main, or against the wrong base, the script reads nothing. Nothing read is not low."""
        self.git("checkout", "-q", "main")
        r = self.risk()
        self.assertEqual((r.returncode, first(r)), (2, "high"))
        self.git("checkout", "-q", "feature/x")
        self.write("packages/ledger/src/post.ts", "edited\n")
        self.commit("ledger")
        r = run("--base", "HEAD", cwd=self.repo)
        self.assertEqual((r.returncode, first(r)), (2, "high"))

    def test_the_expected_head_must_be_this_checkout(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        head = self.git("rev-parse", "HEAD")
        self.assertEqual(self.risk("--expect-head", head).stdout, "low\n")
        self.assertEqual(self.risk("--expect-head", head[:9]).stdout, "low\n")
        for wrong in (self.git("rev-parse", "main"), "0" * 40, head[:6], ""):
            with self.subTest(wrong):
                r = self.risk("--expect-head", wrong)
                self.assertEqual((r.returncode, first(r)), (2, "high"))

    def test_an_unknown_base_answers_high_and_exits_2(self) -> None:
        r = run("--base", "no-such-ref", cwd=self.repo)
        self.assertEqual((r.returncode, first(r)), (2, "high"))

    def test_outside_a_repository_answers_high_and_exits_2(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            r = run("--base", "main", cwd=Path(d))
        self.assertEqual((r.returncode, first(r)), (2, "high"))

    def test_a_file_name_that_is_not_utf8_gets_an_answer(self) -> None:
        if sys.platform == "darwin":
            self.skipTest("this file system refuses a name that is not UTF-8")
        raw = os.fsencode(self.repo) + b"/docs/caf\xe9.md"
        with open(raw, "wb") as fh:
            fh.write(b"y\n")
        r = self.risk()
        self.assertEqual((r.returncode, first(r)), (0, "low"), r.stderr)

    def test_git_environment_from_a_hook_does_not_redirect_the_read(self) -> None:
        self.write("packages/ledger/src/post.ts", "edited\n")
        self.commit("ledger")
        with tempfile.TemporaryDirectory() as other:
            subprocess.run(["git", "init", "-q", other], check=True)
            env = {**os.environ, "GIT_DIR": str(Path(other) / ".git"), "GIT_WORK_TREE": other}
            r = run("--base", "main", cwd=self.repo, env=env)
        self.assertEqual(first(r), "high")
        self.assertIn("\tledger\t", r.stdout)


if __name__ == "__main__":
    unittest.main()
