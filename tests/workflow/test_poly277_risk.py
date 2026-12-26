"""POLY-277: `.claude/skills/work-issue/scripts/risk.py`.

DECISIONS 2026-12-25 (POLY-276): a pull request that touches a high-risk path gets a fresh-context reviewer and waits
for the Principal's word; any other merges on green. That choice is made by this script from the list of changed
paths, never by the session's own reading of the diff, so the script is tested path by path. When it cannot tell, it
answers high.
"""
from __future__ import annotations

import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from workflow_helpers import REPO_ROOT

SCRIPT = REPO_ROOT / ".claude" / "skills" / "work-issue" / "scripts" / "risk.py"

HIGH = {
    "packages/auth/src/session.ts": "auth",
    "apps/auth/src/index.ts": "auth",
    "apps/web/src/hooks.server.ts": "auth",
    "apps/web/src/routes/sign-in/+page.server.ts": "auth",
    "packages/tenancy/src/roles.ts": "tenancy",
    "apps/web/src/routes/api/entities/+server.ts": "tenancy",
    "apps/web/src/lib/server/session.ts": "tenancy",
    "packages/ledger/src/post.ts": "ledger",
    "packages/posting/src/rules.ts": "ledger",
    "packages/secrets/src/seal.ts": "secrets",
    "packages/config/src/log.ts": "secrets",
    ".gitleaksignore": "secrets",
    "apps/parser/src/main.ts": "imports",
    "packages/parse/src/limits.ts": "imports",
    "packages/import/src/writer.ts": "imports",
    "apps/worker/src/jobs/import.ts": "imports",
    "packages/db/migrations/0068_x.sql": "migrations",
    "packages/db/sql/roles.sql": "migrations",
    "packages/db/src/context.ts": "migrations",
    "apps/migrate/src/index.ts": "migrations",
    "infra/ops/install.sh": "box",
    "infra/compose/prod.yml": "box",
    ".github/workflows/ci.yml": "box",
    "Dockerfile": "box",
    "pnpm-lock.yaml": "box",
    "apps/web/package.json": "box",
    "package.json": "box",
    ".claude/hooks/worktree_identity.py": "box",
    ".claude/settings.json": "box",
    ".githooks/pre-push": "box",
    # the gate guards itself
    ".claude/skills/work-issue/scripts/risk.py": "gate",
    ".claude/skills/risk-review/SKILL.md": "gate",
    ".claude/skills/testing/scripts/plant_fault.py": "gate",
    "tests/workflow/test_poly277_risk.py": "gate",
}
LOW = [
    "apps/web/src/routes/dashboard/+page.svelte",
    "apps/web/src/lib/components/Chart.svelte",
    "docs/INFRA/index.html",
    "process/STATE.md",
    "process/cairn/issues/POLY-277.md",
    "scripts/cairn/cairn.py",
    "tests/workflow/test_agent_git_identity.py",
    ".claude/skills/serve/SKILL.md",
    "README.md",
    "infrastructure-notes.md",
    "packages/authx/readme.md",
]


# Every rule, pinned. A rule cannot leave the script without this list changing in the same pull request, and this
# file sits under a high-risk path, so that pull request is reviewed and waits for the Principal.
PINNED_RULES = [
    ("gate", ".claude/skills/work-issue/"),
    ("gate", ".claude/skills/risk-review/"),
    ("gate", ".claude/skills/testing/"),
    ("gate", "tests/workflow/test_poly277_risk.py"),
    ("gate", "tests/workflow/test_poly278_plant_fault.py"),
    ("auth", "packages/auth/"),
    ("auth", "apps/auth/"),
    ("auth", "packages/mail/"),
    ("auth", "apps/web/src/hooks.server.ts"),
    ("auth", "apps/web/src/lib/public-routes.ts"),
    ("auth", "apps/web/src/lib/safe-next.ts"),
    ("auth", "apps/web/src/lib/csp.ts"),
    ("auth", "apps/web/src/lib/second-step/"),
    ("auth", "apps/web/src/routes/sign-in/"),
    ("auth", "apps/web/src/routes/sign-up/"),
    ("auth", "apps/web/src/routes/second-step/"),
    ("auth", "apps/web/src/routes/invitation/"),
    ("auth", "apps/web/src/routes/passkey-offer/"),
    ("tenancy", "packages/tenancy/"),
    ("tenancy", "apps/web/src/routes/api/"),
    ("tenancy", "apps/web/src/lib/server/"),
    ("tenancy", "tests/db/pgtap/"),
    ("ledger", "packages/ledger/"),
    ("ledger", "packages/posting/"),
    ("secrets", "packages/secrets/"),
    ("secrets", "packages/config/"),
    ("secrets", ".gitleaksignore"),
    ("imports", "apps/parser/"),
    ("imports", "packages/parse/"),
    ("imports", "packages/import/"),
    ("imports", "apps/worker/src/jobs/"),
    ("migrations", "packages/db/migrations/"),
    ("migrations", "packages/db/sql/"),
    ("migrations", "packages/db/src/"),
    ("migrations", "packages/db/scripts/"),
    ("migrations", "apps/migrate/"),
    ("box", "infra/"),
    ("box", ".github/"),
    ("box", ".githooks/"),
    ("box", ".claude/hooks/"),
    ("box", ".claude/settings.json"),
    ("box", ".claude/settings.local.json"),
    ("box", "Dockerfile"),
    ("box", "bin/"),
    ("box", "pnpm-lock.yaml"),
    ("box", "pnpm-workspace.yaml"),
    ("box", "renovate.json"),
]

def run(*args: str, cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, "-I", str(SCRIPT), *args], cwd=cwd or REPO_ROOT, capture_output=True, text=True)


class RiskByPath(unittest.TestCase):
    def test_each_high_risk_path_is_high_and_names_its_surface(self) -> None:
        for path, surface in HIGH.items():
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.returncode, 0, r.stderr)
                first = r.stdout.splitlines()[0]
                self.assertEqual(first, "high", r.stdout)
                self.assertIn(f"{surface}\t{path}", r.stdout)

    def test_every_rule_in_the_script_makes_a_path_high(self) -> None:
        """Read from the script, so a rule added later is tested without a second list; the table above pins the ones that must stay."""
        rules = re.findall(r'^    \("([a-z]+)", "([^"]+)"\),$', SCRIPT.read_text(), re.MULTILINE)
        self.assertGreaterEqual(len(rules), 40)
        for surface, rule in rules:
            path = rule + "x/y.ts" if rule.endswith("/") else rule
            with self.subTest(rule):
                r = run("--paths", path)
                self.assertEqual(r.stdout.splitlines()[:2], ["high", f"{surface}\t{path}"])
                if not rule.endswith("/"):
                    self.assertEqual(run("--paths", rule + ".bak").stdout.strip(), "low", "a file rule matches that file only")

    def test_the_rules_in_the_script_are_the_pinned_rules_in_order(self) -> None:
        rules = re.findall(r'^    \("([a-z]+)", "([^"]+)"\),$', SCRIPT.read_text(), re.MULTILINE)
        self.assertEqual(rules, PINNED_RULES)

    def test_a_folder_rule_does_not_match_a_sibling_with_the_same_prefix(self) -> None:
        for path in ("infra-old/x.sh", "packages/ledger-notes/x.md", "bin.txt"):
            with self.subTest(path):
                self.assertEqual(run("--paths", path).stdout.strip(), "low")

    def test_each_low_risk_path_is_low(self) -> None:
        for path in LOW:
            with self.subTest(path):
                r = run("--paths", path)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(r.stdout.strip(), "low")

    def test_one_high_path_among_low_ones_makes_the_whole_change_high(self) -> None:
        r = run("--paths", *LOW, "packages/ledger/src/post.ts")
        self.assertEqual(r.stdout.splitlines()[0], "high")
        self.assertEqual(len(r.stdout.splitlines()), 2, "only the high path is listed")

    def test_no_paths_is_low(self) -> None:
        r = run("--paths")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "low")

    def test_a_path_that_climbs_out_or_is_absolute_is_high(self) -> None:
        for path in ("../packages/ledger/x.ts", "/etc/passwd", "docs/../infra/ops/install.sh"):
            with self.subTest(path):
                self.assertEqual(run("--paths", path).stdout.splitlines()[0], "high")


class RiskFromGit(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.repo = Path(self._tmp.name)
        self.git("init", "-q", "-b", "main")
        (self.repo / "README.md").write_text("x\n")
        self.commit("seed")
        self.git("checkout", "-q", "-b", "feature/x")

    def git(self, *args: str) -> None:
        subprocess.run(
            ["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
            check=True, capture_output=True,
        )

    def commit(self, msg: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)

    def write(self, rel: str) -> None:
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("y\n")

    def test_a_branch_that_changes_only_low_paths_is_low(self) -> None:
        self.write("docs/notes.md")
        self.commit("docs")
        r = run("--base", "main", cwd=self.repo)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "low")

    def test_a_high_path_in_an_earlier_commit_of_the_branch_still_counts(self) -> None:
        self.write("infra/ops/install.sh")
        self.commit("ops")
        self.write("docs/notes.md")
        self.commit("docs")
        r = run("--base", "main", cwd=self.repo)
        self.assertEqual(r.stdout.splitlines()[0], "high")
        self.assertIn("box\tinfra/ops/install.sh", r.stdout)

    def test_a_high_path_added_and_then_removed_on_the_branch_still_counts(self) -> None:
        self.write("packages/ledger/src/post.ts")
        self.commit("add")
        (self.repo / "packages/ledger/src/post.ts").unlink()
        self.commit("remove")
        r = run("--base", "main", cwd=self.repo)
        self.assertEqual(r.stdout.splitlines()[0], "high", "every commit on the branch is read, not only the end state")

    def test_an_uncommitted_high_path_counts(self) -> None:
        self.write("packages/secrets/src/seal.ts")
        r = run("--base", "main", cwd=self.repo)
        self.assertEqual(r.stdout.splitlines()[0], "high")

    def test_a_renamed_high_path_counts_under_its_old_name(self) -> None:
        self.git("checkout", "-q", "main")
        self.write("packages/ledger/src/post.ts")
        self.commit("ledger on main")
        self.git("checkout", "-q", "-B", "feature/x")
        (self.repo / "docs").mkdir()
        self.git("mv", "packages/ledger/src/post.ts", "docs/post.ts")
        self.commit("move")
        r = run("--base", "main", cwd=self.repo)
        self.assertEqual(r.stdout.splitlines()[0], "high")

    def test_an_unknown_base_answers_high_and_exits_2(self) -> None:
        r = run("--base", "no-such-ref", cwd=self.repo)
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stdout.splitlines()[0], "high")

    def test_outside_a_repository_answers_high_and_exits_2(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            r = run("--base", "main", cwd=Path(d))
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stdout.splitlines()[0], "high")


if __name__ == "__main__":
    unittest.main()
