"""POLY-310: two hooks make work-issue's "load the domain skill" step mechanical.
skill_use_log.py (PostToolUse on Skill) appends one line per skill use; skill_guard.py
(PreToolUse on Edit, Write, NotebookEdit) refuses an edit to a mapped path until every
skill mapped to it has a line for this session. Both pass on anything unexpected: a
broken hook must never stop all edits."""
from __future__ import annotations

import importlib.util
import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
HOOKS = ROOT / ".claude" / "hooks"
LOG_HOOK = HOOKS / "skill_use_log.py"
GUARD = HOOKS / "skill_guard.py"
MAP = HOOKS / "skill_paths.json"
SKILLS = ROOT / ".claude" / "skills"


def run(hook: Path, payload, log: Path, cwd: str | None = None) -> subprocess.CompletedProcess:
    data = payload if isinstance(payload, str) else json.dumps(payload)
    env = dict(os.environ, SKILL_USE_LOG=str(log))
    return subprocess.run(["python3", str(hook)], input=data, capture_output=True, text=True, env=env, cwd=cwd)


def used(log: Path, session: str, skill: str) -> None:
    r = run(LOG_HOOK, {"session_id": session, "tool_name": "Skill", "tool_input": {"skill": skill}}, log)
    assert r.returncode == 0, r.stderr


def edit(path: str, session: str = "s1", tool: str = "Edit") -> dict:
    key = "notebook_path" if tool == "NotebookEdit" else "file_path"
    return {"session_id": session, "tool_name": tool, "tool_input": {key: str(ROOT / path)}}


class SkillHookCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.log = Path(self.tmp.name) / "skill-use.jsonl"

    def lines(self) -> list[dict]:
        if not self.log.exists():
            return []
        return [json.loads(x) for x in self.log.read_text().splitlines() if x.strip()]


class SkillUseLogTests(SkillHookCase):
    def test_a_skill_call_appends_one_line(self):
        used(self.log, "s1", "backend")
        used(self.log, "s1", "testing")
        used(self.log, "s1", "apps/web:deploy")
        got = self.lines()
        self.assertEqual([(x["session"], x["skill"]) for x in got], [("s1", "backend"), ("s1", "testing"), ("s1", "apps/web:deploy")], "log lines")
        self.assertRegex(got[0]["ts"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$", "log time is UTC")

    def test_other_tools_and_bad_input_append_nothing(self):
        for payload in ({"session_id": "s1", "tool_name": "Bash", "tool_input": {"command": "ls", "skill": "backend"}}, "not json",
                        {"session_id": "s1", "tool_name": "Skill"}, {"tool_name": "Skill", "tool_input": {"skill": "backend"}},
                        {"session_id": "s1", "tool_name": "Skill", "tool_input": {"skill": "a\nb"}},
                        {"session_id": "s1", "tool_name": "Skill", "tool_input": {"skill": "backend\n"}}):
            self.assertEqual(run(LOG_HOOK, payload, self.log).returncode, 0, "log hook never fails")
        self.assertEqual(self.lines(), [], "nothing logged")

    def test_a_log_that_cannot_be_written_does_not_fail_the_call(self):
        r = run(LOG_HOOK, {"session_id": "s1", "tool_name": "Skill", "tool_input": {"skill": "backend"}}, Path(self.tmp.name))
        self.assertEqual(r.returncode, 0, "unwritable log")


    def test_the_default_log_is_the_main_checkouts_metrics_file(self):
        env = {k: v for k, v in os.environ.items() if k != "SKILL_USE_LOG"}
        r = subprocess.run(["python3", "-c", "import _skill_shared; print(_skill_shared.log_path())"], cwd=HOOKS, env=env, capture_output=True, text=True)
        common = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--path-format=absolute", "--git-common-dir"], capture_output=True, text=True).stdout.strip()
        self.assertEqual(r.stdout.strip(), str(Path(common).parent / "process" / "cairn" / "metrics" / "skill-use.jsonl"), f"default log path {r.stderr}")


class SkillGuardTests(SkillHookCase):
    def test_a_mapped_path_is_refused_until_its_skill_is_loaded(self):
        r = run(GUARD, edit("packages/ledger/src/post.ts"), self.log)
        self.assertEqual(r.returncode, 2, "backend edit refused")
        self.assertIn("backend", r.stderr, "names the skill")
        self.assertIn("Skill tool", r.stderr, "says how")
        self.assertNotIn("frontend", r.stderr, "names only the missing skill")
        used(self.log, "s1", "backend")
        self.assertEqual(run(GUARD, edit("packages/ledger/src/post.ts"), self.log).returncode, 0, "backend edit passes once loaded")

    def test_another_sessions_load_does_not_count(self):
        used(self.log, "s2", "backend")
        self.assertEqual(run(GUARD, edit("packages/ledger/src/post.ts"), self.log).returncode, 2, "other session's line")

    def test_a_path_under_two_skills_needs_both(self):
        used(self.log, "s1", "backend")
        r = run(GUARD, edit("packages/ledger/src/post.test.ts"), self.log)
        self.assertEqual(r.returncode, 2, "test under packages needs testing too")
        self.assertIn("testing", r.stderr, "names testing")
        self.assertNotIn("backend", r.stderr, "backend already loaded")
        used(self.log, "s1", "testing")
        self.assertEqual(run(GUARD, edit("packages/ledger/src/post.test.ts"), self.log).returncode, 0, "both loaded")

    def test_the_web_app_splits_between_frontend_and_backend(self):
        used(self.log, "s1", "frontend")
        self.assertEqual(run(GUARD, edit("apps/web/src/lib/journal/copy.ts"), self.log).returncode, 0, "a screen's script needs frontend only")
        for path in ("apps/web/src/lib/server/db.ts", "apps/web/src/lib/api/schemas.ts", "apps/web/src/routes/api/v1/offers/+server.ts"):
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"server path {path} needs backend")
            self.assertIn("backend", r.stderr, f"server path {path} names backend")
        used(self.log, "s4", "backend")
        self.assertEqual(run(GUARD, edit("apps/web/src/lib/server/db.ts", session="s4"), self.log).returncode, 0, "server path needs backend only")
        r = run(GUARD, edit("apps/web/src/routes/+layout.svelte", session="s3"), self.log)
        self.assertEqual(r.returncode, 2, "screen without frontend")
        self.assertIn("frontend", r.stderr, "screen names frontend")
        self.assertNotIn("backend", r.stderr, "screen does not name backend")

    def test_tests_need_the_testing_skill_on_each_edit_tool(self):
        for tool, path in (("Edit", "tests/db/offers.test.ts"), ("Write", "tests/workflow/test_new.py"), ("NotebookEdit", "tests/notes.ipynb"),
                           ("Write", "apps/web/tests/e2e/shell.spec.ts"), ("Edit", "scripts/cairn/tests/test_x.py")):
            r = run(GUARD, edit(path, tool=tool), self.log)
            self.assertEqual(r.returncode, 2, f"{tool} {path} refused")
            self.assertIn("testing", r.stderr, f"{tool} {path} names testing")

    def test_a_migration_the_role_file_and_the_layer_map_need_architecture(self):
        used(self.log, "s1", "backend")
        for path in ("packages/db/migrations/0072_new.sql", "packages/db/migrations/meta/_journal.json", "packages/db/sql/definers.json",
                     "packages/db/src/schema/ledger.ts", "layers.json"):
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"{path} refused without architecture")
            self.assertIn("architecture", r.stderr, f"{path} names architecture")
            self.assertNotIn("backend", r.stderr, f"{path}: backend is loaded")
        self.assertEqual(run(GUARD, edit("packages/db/src/migrate.ts"), self.log).returncode, 0, "the runner needs backend only")
        self.assertEqual(run(GUARD, edit("apps/web/layers.json"), self.log).returncode, 0, "only the root layer map")
        used(self.log, "s1", "architecture")
        self.assertEqual(run(GUARD, edit("packages/db/migrations/0072_new.sql"), self.log).returncode, 0, "a migration passes with both loaded")
        self.assertEqual(run(GUARD, edit("layers.json"), self.log).returncode, 0, "the layer map passes once loaded")
        used(self.log, "s5", "architecture")
        r = run(GUARD, edit("packages/db/migrations/0072_new.sql", session="s5"), self.log)
        self.assertEqual(r.returncode, 2, "a migration needs backend too")
        self.assertIn("backend", r.stderr, "a migration names backend when only architecture is loaded")

    def test_the_design_folder_and_a_screen_file_need_design(self):
        # POLY-314
        used(self.log, "s1", "frontend")
        for path in ("apps/web/src/lib/journal/AdjustDialog.svelte", "apps/web/src/routes/+layout.svelte", "apps/web/src/routes/sign-up/+page.svelte",
                     "apps/web/src/app.css", "apps/web/src/lib/auth/auth.css", "apps/web/src/error.html", "apps/web/src/app.html"):
            self.assertTrue((ROOT / path).is_file(), f"{path} is a real file")
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"{path} refused without design")
            self.assertIn("design", r.stderr, f"{path} names design")
            self.assertNotIn("frontend", r.stderr, f"{path}: frontend is loaded")
        for path in ("docs/DESIGN/index.html", "docs/DESIGN/tokens.css", "docs/DESIGN/styled-screens/home.html"):
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"{path} refused without design")
            self.assertIn("design", r.stderr, f"{path} names design")
        self.assertEqual(run(GUARD, edit("apps/web/src/lib/journal/copy.ts"), self.log).returncode, 0, "a screen's script needs frontend only")
        self.assertEqual(run(GUARD, edit("docs/ARCH/index.html"), self.log).returncode, 0, "another design doc is not mapped")
        for path in ("scripts/cairn/dashboard/src/App.svelte", "scripts/cairn/dashboard/src/app.css", "docs/_assets/doc.css", "docs/index.html",
                     "scripts/cairn/dashboard/index.html"):
            self.assertTrue((ROOT / path).is_file(), f"{path} is a real file")
            self.assertEqual(run(GUARD, edit(path), self.log).returncode, 0, f"{path}: outside the web app, not a screen file")
        used(self.log, "s1", "design")
        self.assertEqual(run(GUARD, edit("apps/web/src/lib/journal/AdjustDialog.svelte"), self.log).returncode, 0, "a screen file passes with both loaded")
        self.assertEqual(run(GUARD, edit("docs/DESIGN/tokens.css"), self.log).returncode, 0, "the design folder passes once loaded")
        # the mail templates are drawn in DESIGN (the two email screens) and are server code: both skills
        r = run(GUARD, edit("packages/mail/src/templates.ts"), self.log)
        self.assertEqual(r.returncode, 2, "the mail templates need backend too")
        self.assertIn("backend", r.stderr, "the mail templates name backend")
        r = run(GUARD, edit("packages/mail/src/templates.ts", session="s4b"), self.log)
        self.assertIn("design", r.stderr, "the mail templates name design")
        self.assertEqual(run(GUARD, edit("packages/mail/src/index.ts", session="s4b"), self.log).returncode, 2, "s4b has loaded nothing")
        used(self.log, "s4b", "backend")
        self.assertEqual(run(GUARD, edit("packages/mail/src/index.ts", session="s4b"), self.log).returncode, 0, "other mail code needs backend only")
        used(self.log, "s6", "design")
        r = run(GUARD, edit("apps/web/src/app.css", session="s6"), self.log)
        self.assertEqual(r.returncode, 2, "a screen file needs frontend too")
        self.assertIn("frontend", r.stderr, "a screen file names frontend when only design is loaded")

    def test_the_box_the_workflows_and_the_images_need_infra(self):
        # POLY-315
        used(self.log, "s1", "backend")
        used(self.log, "s1", "testing")
        for path in ("infra/backup/restore-lib.sh", "infra/ops/install.sh", "infra/compose/staging.yml", "infra/ci/changes.mjs", "infra/caddy/Dockerfile",
                     "infra/drill.sh", "infra/backup/tools.Dockerfile", ".github/workflows/ci.yml", ".github/workflows/build.yml", "Dockerfile",
                     "tests/db/docker/Dockerfile", "tests/infra/provision/Dockerfile", "tests/infra/backup/tools/Dockerfile"):
            self.assertTrue((ROOT / path).is_file(), f"{path} is a real file")
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"{path} refused without infra")
            self.assertIn("infra", r.stderr.replace(path, ""), f"{path} names infra")
        for path in ("tests/infra/drill-dr3.test.ts", "scripts/serve.sh", "packages/db/src/migrate.ts", "docs/INFRA/index.html", ".github/dependabot.yml",
                     "tests/db/docker/init.sql", "docs/Dockerfile.md", ".gitleaksignore"):
            self.assertEqual(run(GUARD, edit(path), self.log).returncode, 0, f"{path}: not the box, a workflow or the image")
        used(self.log, "s1", "infra")
        self.assertEqual(run(GUARD, edit("infra/backup/restore-lib.sh"), self.log).returncode, 0, "an infra file passes once loaded")
        self.assertEqual(run(GUARD, edit(".github/workflows/ci.yml"), self.log).returncode, 0, "a workflow passes once loaded")
        self.assertEqual(run(GUARD, edit("Dockerfile"), self.log).returncode, 0, "the image passes once loaded")

    def test_unmapped_paths_bad_input_and_other_tools_pass(self):
        for payload in (edit("docs/ARCH/index.html"), edit("process/WORKFLOW.md"), edit(".claude/hooks/skill_guard.py"), edit("README.md"),
                        {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": "/nowhere/elsewhere/packages/x.ts"}},
                        {"session_id": "s1", "tool_name": "Bash", "tool_input": {"command": "echo > packages/x.ts"}},
                        "not json", {"session_id": "s1", "tool_name": "Edit"}, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": 7}},
                        {"tool_name": "Edit", "tool_input": {"file_path": str(ROOT / "docs/x.md")}}):
            r = run(GUARD, payload, self.log)
            self.assertEqual(r.returncode, 0, f"passes: {str(payload)[:80]} {r.stderr}")

    def test_a_file_in_another_repository_is_not_guarded(self):
        other = Path(self.tmp.name) / "other"
        (other / "packages").mkdir(parents=True)
        subprocess.run(["git", "init", "-q", str(other)], check=True)
        r = run(GUARD, {"session_id": "s1", "tool_name": "Write", "tool_input": {"file_path": str(other / "packages" / "x.ts")}}, self.log)
        self.assertEqual(r.returncode, 0, f"another repository's file passes {r.stderr}")

    def test_an_edit_inside_a_linked_worktree_is_held_to_the_same_map(self):
        # a linked worktree of this repository, as a teammate's is: its .git is a file that points into the repository's worktrees folder
        common = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--path-format=absolute", "--git-common-dir"], capture_output=True, text=True, check=True).stdout.strip()
        wt = Path(self.tmp.name) / "wt"
        wt.mkdir()
        (wt / ".git").write_text(f"gitdir: {common}/worktrees/poly-310-fixture\n")
        for path, skill in (("packages/ledger/src/post.ts", "backend"), ("tests/db/a.py", "testing")):
            r = run(GUARD, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": str(wt / path)}}, self.log)
            self.assertEqual(r.returncode, 2, f"worktree edit of {path} refused")
            self.assertIn(skill, r.stderr, f"worktree edit of {path} names {skill}")
        self.assertEqual(run(GUARD, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": str(wt / "docs/x.md")}}, self.log).returncode, 0, "worktree unmapped path passes")

    def test_case_and_odd_names_do_not_slip_past(self):
        # each path names the skill its own glob asks for: a refusal for another skill's sake proves nothing about that glob
        for path, skill, why in (("PACKAGES/ledger/src/post.ts", "backend", "upper-case folder"), ("packages/ledger/src/po\nst.ts", "backend", "newline in the name"),
                                 ("apps/web/src/lib/Panel.test.tsx", "testing", "tsx test"), ("packages/ledger/src/x.spec.js", "testing", "js spec")):
            r = run(GUARD, edit(path), self.log)
            self.assertEqual(r.returncode, 2, f"{why} refused")
            self.assertIn(skill, r.stderr.split("is mapped to")[1], f"{why} names {skill}")

    def test_a_file_that_only_looks_like_a_test_is_not_held(self):
        for path in ("docs/api.spec.md", "process/cairn/reviews/POLY-100/public-health.test.ts.txt"):
            self.assertEqual(run(GUARD, edit(path), self.log).returncode, 0, f"not a test: {path}")

    def test_a_link_into_the_checkout_is_followed(self):
        link = Path(self.tmp.name) / "link"
        link.symlink_to(ROOT / "packages", target_is_directory=True)
        r = run(GUARD, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": str(link / "ledger" / "src" / "post.ts")}}, self.log)
        self.assertEqual(r.returncode, 2, "edit through a link refused")

    def test_a_relative_path_with_no_cwd_is_read_against_the_hooks_checkout(self):
        r = run(GUARD, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": "packages/ledger/src/post.ts"}}, self.log, cwd=self.tmp.name)
        self.assertEqual(r.returncode, 2, "relative path with no cwd refused")

    def test_a_relative_path_is_read_against_the_checkout(self):
        # the hook process starts elsewhere: only the payload's cwd places the path in the checkout
        r = run(GUARD, {"session_id": "s1", "tool_name": "Edit", "tool_input": {"file_path": "packages/ledger/src/post.ts"}, "cwd": str(ROOT)}, self.log, cwd=self.tmp.name)
        self.assertEqual(r.returncode, 2, "relative path refused")

    def test_a_broken_log_line_is_skipped_not_fatal(self):
        self.log.write_text('garbage\n{"session": "s1"}\n[1]\n')
        used(self.log, "s1", "backend")
        self.assertEqual(run(GUARD, edit("packages/ledger/src/post.ts"), self.log).returncode, 0, "good line after bad ones")
        # a reader that gives up on the bad lines would pass everything: the guard fails open on an error
        self.assertEqual(run(GUARD, edit("tests/db/offers.test.ts"), self.log).returncode, 2, "still refuses after bad lines")


class SkillMapTests(unittest.TestCase):
    def setUp(self):
        self.map = json.loads(MAP.read_text())
        self.dirs = {p.parent.name for p in SKILLS.glob("*/SKILL.md")}

    def test_every_named_skill_exists(self):
        named = set(self.map["skills"]) | set(self.map["no_edit_paths"])
        self.assertEqual(named - self.dirs, set(), "map names a skill with no SKILL.md")

    def test_every_skill_folder_is_placed(self):
        named = set(self.map["skills"]) | set(self.map["no_edit_paths"])
        self.assertEqual(self.dirs - named, set(), "a skill is in neither list: give it paths, or a reason it guards no edit")
        self.assertEqual(set(self.map["skills"]) & set(self.map["no_edit_paths"]), set(), "a skill is in both lists")

    def test_every_mapped_skill_has_a_path_and_every_other_a_reason(self):
        for name, entry in self.map["skills"].items():
            self.assertTrue(entry.get("paths"), f"{name} has no path")
        for name, reason in self.map["no_edit_paths"].items():
            self.assertGreater(len(reason.strip()), 10, f"{name} has no reason")

    def test_the_domain_skills_guard_edits(self):
        self.assertLessEqual({"backend", "frontend", "testing"}, set(self.map["skills"]), "domain skills mapped")


class MetricsSyncTests(unittest.TestCase):
    SYNC = SKILLS / "work-issue" / "scripts" / "metrics_sync.sh"

    def sync(self, present: list[str]) -> tuple[subprocess.CompletedProcess, str]:
        # a throwaway repository with a metrics worktree, an origin to push to, and only the logs named
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        top, origin = Path(tmp.name) / "repo", Path(tmp.name) / "origin.git"
        git = lambda *a, cwd=top: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *a], cwd=cwd, check=True, capture_output=True, text=True)
        subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
        top.mkdir()
        git("init", "-q", "-b", "main")
        git("commit", "-q", "--allow-empty", "-m", "root")
        git("remote", "add", "origin", str(origin))
        git("branch", "metrics")
        git("push", "-q", "origin", "metrics")
        m = top / "process" / "cairn" / "metrics"
        m.parent.mkdir(parents=True)
        git("worktree", "add", "-q", str(m), "metrics")
        git("config", "user.name", "t")
        git("config", "user.email", "t@example.invalid")
        for name in present:
            (m / name).write_text('{"n": 1}\n')
        r = subprocess.run(["bash", str(self.SYNC)], cwd=top, capture_output=True, text=True)
        pushed = subprocess.run(["git", "--git-dir", str(origin), "ls-tree", "--name-only", "metrics"], capture_output=True, text=True).stdout
        return r, pushed

    def test_the_sync_pushes_the_skill_use_log(self):
        r, pushed = self.sync(["test-runs.jsonl", "token-usage.jsonl", "skill-use.jsonl"])
        self.assertTrue(r.stdout.startswith("synced "), f"sync answer: {r.stdout}{r.stderr}")
        self.assertIn("skill-use.jsonl", pushed, "skill-use log pushed")
        self.assertIn("test-runs.jsonl", pushed, "timings pushed")

    def test_the_sync_runs_before_any_skill_was_logged(self):
        r, pushed = self.sync(["test-runs.jsonl", "token-usage.jsonl"])
        self.assertTrue(r.stdout.startswith("synced "), f"sync with no skill-use log: {r.stdout}{r.stderr}")
        self.assertIn("token-usage.jsonl", pushed, "token records pushed without the skill-use log")


# ---- POLY-285: the hooks are wired, a skill stays within its size, and a script shows a skill that does not load

SETTINGS = ROOT / ".claude" / "settings.json"
TRIGGERS = SKILLS / "testing" / "assets" / "skill-triggers.json"
TRIGGER_SCRIPT = SKILLS / "testing" / "scripts" / "skill_triggers.py"
SKILL_BUDGET = 16_000
WIRED = (("PostToolUse", ("Skill",), "skill_use_log.py"), ("PreToolUse", ("Edit", "Write", "NotebookEdit"), "skill_guard.py"))


def OWN_NAME(name: str) -> re.Pattern:
    # the name as a word of its own, whatever punctuation stands beside it
    return re.compile(rf"(?<![\w-]){re.escape(name)}(?![\w-])", re.I)


def unwired(settings: dict) -> list:
    # a hook counts for a tool only under its own event, with a matcher that names the tool, and a command that is
    # exactly the call: anything before or after it (`exit 0;`, `|| true`) can switch the hook off
    out = []
    for event, tools, script in WIRED:
        for tool in tools:
            ok = any(
                tool in str(g.get("matcher", "")).split("|") and h.get("command", "") == f'python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/{script}"'
                for g in settings.get("hooks", {}).get(event, []) for h in g.get("hooks", []))
            if not ok:
                out.append(f"{event}:{tool}:{script}")
    return out


def triggers_mod():
    spec = importlib.util.spec_from_file_location("skill_triggers", TRIGGER_SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def call(skill: str, n: int = 1, tool: str = "Skill") -> str:
    return json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": f"toolu_{n}", "name": tool, "input": {"skill": skill}, "caller": {"type": "direct"}}]}})


def result(n: int = 1, error: bool = False) -> str:
    block = {"type": "tool_result", "tool_use_id": f"toolu_{n}", "content": "Launching skill"}
    if error:
        block["is_error"] = True
    return json.dumps({"type": "user", "message": {"content": [block, {"type": "text", "text": "Base directory for this skill"}]}})


def stream(*skills: str, end: str = "success", error: bool | None = None) -> str:
    # the line shapes are those of a recorded headless run (2027-01-01): tool_use with an id, its tool_result in a user line
    lines = [json.dumps({"type": "system", "subtype": "init"})]
    for n, s in enumerate(skills):
        lines += [call(s, n), result(n)]
    # a recorded turn-cap end carries is_error true (2027-01-02)
    lines.append(json.dumps({"type": "result", "subtype": end, "is_error": end != "success" if error is None else error, "num_turns": 2}))
    return "\n".join(lines)


class SkillSettingsTests(unittest.TestCase):
    def test_both_skill_hooks_are_wired_to_their_tools(self):
        self.assertEqual(unwired(json.loads(SETTINGS.read_text())), [], "skill hooks wired")

    def test_the_wiring_check_bites_on_planted_settings(self):
        # settings.json is the Principal's file and is never planted in: the faults are planted in objects here
        def group(matcher, script):
            return {"matcher": matcher, "hooks": [{"type": "command", "command": f'python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/{script}"'}]}
        good = {"hooks": {"PostToolUse": [group("Skill", "skill_use_log.py")], "PreToolUse": [group("Edit|Write|NotebookEdit", "skill_guard.py")]}}
        self.assertEqual(unwired(good), [], "a wired object passes")
        swapped = {"hooks": {"PreToolUse": good["hooks"]["PostToolUse"], "PostToolUse": good["hooks"]["PreToolUse"]}}
        self.assertEqual(len(unwired(swapped)), 4, "a hook under the wrong event")
        narrow = {"hooks": {"PostToolUse": good["hooks"]["PostToolUse"], "PreToolUse": [group("Edit|Write", "skill_guard.py")]}}
        self.assertEqual(unwired(narrow), ["PreToolUse:NotebookEdit:skill_guard.py"], "a matcher that leaves a tool out")
        named = {"hooks": {"PostToolUse": [{"matcher": "Skill", "hooks": [{"command": "[ -f skill_use_log.py ] || exit 0"}]}],
                           "PreToolUse": good["hooks"]["PreToolUse"]}}
        self.assertEqual(unwired(named), ["PostToolUse:Skill:skill_use_log.py"], "a hook named but not run")
        self.assertEqual(len(unwired({"hooks": {}})), 4, "no hooks at all")
        for label, wrap in (("an exit before the call", "exit 0; {}"), ("a refusal swallowed", "{} || true"), ("a guard before the call", "[ -f x ] && {}")):
            cmd = wrap.format('python3 "$CLAUDE_PROJECT_DIR/.claude/hooks/skill_use_log.py"')
            bent = {"hooks": {"PostToolUse": [{"matcher": "Skill", "hooks": [{"command": cmd}]}], "PreToolUse": good["hooks"]["PreToolUse"]}}
            self.assertEqual(unwired(bent), ["PostToolUse:Skill:skill_use_log.py"], label)


class SkillBudgetTests(unittest.TestCase):
    def test_every_skill_file_is_within_the_budget(self):
        sizes = {p.parent.name: len(p.read_bytes()) for p in SKILLS.glob("*/SKILL.md")}
        self.assertGreater(len(sizes), 20, "skill files found")
        self.assertEqual({n: s for n, s in sizes.items() if s > SKILL_BUDGET}, {}, f"a SKILL.md over {SKILL_BUDGET} bytes: move detail to references/")


class SkillTriggerTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(TRIGGERS.read_text())
        self.dirs = {p.parent.name for p in SKILLS.glob("*/SKILL.md")}

    def test_every_skill_has_a_phrase_or_a_reason_it_is_typed(self):
        phrases, typed = self.data["phrases"], self.data["typed_only"]
        self.assertEqual(self.dirs - set(phrases) - set(typed), set(), "a skill with neither a phrase nor a typed-only reason")
        self.assertEqual((set(phrases) | set(typed)) - self.dirs, set(), "the file names a skill with no SKILL.md")
        self.assertEqual(set(phrases) & set(typed), set(), "a skill in both lists")
        for name, items in phrases.items():
            self.assertTrue(items and all(isinstance(p, str) and len(p) > 20 for p in items), f"{name}: phrases")
            for p in items:
                self.assertIsNone(OWN_NAME(name).search(p), f"{name}: a phrase that names its own skill tests nothing")
        for name, reason in typed.items():
            self.assertGreater(len(reason.strip()), 10, f"{name}: reason")

    def test_the_own_name_check_sees_a_name_beside_punctuation(self):
        for phrase in ("Use testing, then write the checks", "/work-issue POLY-200", "Run Work-Issue."):
            name = "testing" if "testing" in phrase else "work-issue"
            self.assertIsNotNone(OWN_NAME(name).search(phrase), phrase)
        for name, phrase in (("design", "redesign the page"), ("verify", "verify-later is a file"), ("infra", "the infrastructure")):
            self.assertIsNone(OWN_NAME(name).search(phrase), phrase)

    def test_the_skills_the_loop_rests_on_are_run(self):
        relied = set(json.loads(MAP.read_text())["skills"]) | {"work-issue", "risk-review", "security-read", "verify"}
        self.assertEqual(relied - set(self.data["phrases"]), set(), "a skill the loop rests on has no phrase")

    def test_the_stream_is_read_for_skill_calls_only(self):
        m = triggers_mod()
        self.assertEqual(m.loaded_skills(stream("testing", "backend")), ["testing", "backend"])
        self.assertEqual(m.loaded_skills(stream()), [], "no call")
        said = json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": '{"name": "Skill", "input": {"skill": "testing"}}'}]}})
        user = json.dumps({"type": "user", "message": {"content": [{"type": "tool_use", "id": "toolu_1", "name": "Skill", "input": {"skill": "testing"}}]}})
        for label, lines in (("another tool", [call("testing", tool="Bash"), result()]), ("text", [said, result()]),
                             ("a user line", [user, result()]), ("bad lines", ["not json", "[1]", result()])):
            self.assertEqual(m.loaded_skills("\n".join(lines)), [], label)

    def test_a_skill_call_counts_only_when_its_result_came_back_good(self):
        m = triggers_mod()
        self.assertEqual(m.loaded_skills("\n".join([call("testing"), result()])), ["testing"], "a good result")
        self.assertEqual(m.loaded_skills("\n".join([call("testing"), result(error=True)])), [], "a refused call")
        self.assertEqual(m.loaded_skills(call("testing")), [], "a call with no result")
        self.assertEqual(m.loaded_skills("\n".join([call("testing", 1), result(2)])), [], "another call's result")
        no_id = json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Skill", "input": {"skill": "testing"}}]}})
        no_ref = json.dumps({"type": "user", "message": {"content": [{"type": "tool_result", "content": "x"}]}})
        self.assertEqual(m.loaded_skills("\n".join([no_id, no_ref])), [], "a call and a result with no id do not pair")

    def test_a_run_that_did_not_finish_is_not_a_verdict(self):
        m = triggers_mod()
        self.assertTrue(m.finished(stream("testing")), "a run that ended")
        self.assertTrue(m.finished(stream(end="error_max_turns")), "a turn cap is still an end")
        self.assertFalse(m.finished(stream(end="error_during_execution")), "an error end is a harness fault")
        self.assertFalse(m.finished(stream(end="success", error=True)), "a success marked as an error is a harness fault")
        self.assertFalse(m.finished(json.dumps({"type": "system", "subtype": "init"})), "no result line")
        self.assertFalse(m.finished(""), "empty output")

    def test_the_report_names_what_loaded_on_no_phrase(self):
        m = triggers_mod()
        rows = [{"skill": "design", "phrase": "p", "verdict": "NOT LOADED", "loaded": ["frontend"]},
                {"skill": "testing", "phrase": "q", "verdict": "LOADED", "loaded": ["testing"]}]
        lines = m.report(rows)
        self.assertIn("loaded: frontend", lines[0])
        self.assertEqual(lines[-1], "2 phrases, 2 skills; loaded on no phrase: design")

    def test_an_unknown_skill_name_is_exit_two_and_runs_nothing(self):
        r = subprocess.run(["python3", "-I", str(TRIGGER_SCRIPT), "--skill", "no-such-skill"], capture_output=True, text=True, timeout=30)
        self.assertEqual((r.returncode, r.stdout), (2, ""), r.stderr)
        self.assertIn("no phrases for: no-such-skill", r.stderr)

    def test_a_skill_fails_only_when_none_of_its_phrases_loads_it(self):
        m = triggers_mod()
        answers = {"p-one": stream("backend"), "p-two": stream("testing"), "p-three": stream(), "p-four": stream("frontend")}
        rows, code = m.check({"testing": ["p-one", "p-two"], "design": ["p-three", "p-four"]}, lambda phrase: answers[phrase])
        self.assertEqual([(r["skill"], r["phrase"], r["verdict"]) for r in rows],
                         [("testing", "p-one", "NOT LOADED"), ("testing", "p-two", "LOADED"),
                          ("design", "p-three", "NOT LOADED"), ("design", "p-four", "NOT LOADED")])
        self.assertEqual(rows[0]["loaded"], ["backend"], "what loaded in its place is reported")
        self.assertEqual(code, 1, "design loaded on no phrase")
        rows, code = m.check({"testing": ["p-one", "p-two"]}, lambda phrase: answers[phrase])
        self.assertEqual(code, 0, "one phrase in two is enough")

    def test_a_run_with_no_end_is_exit_two_not_a_pass_or_a_fail(self):
        m = triggers_mod()
        rows, code = m.check({"testing": ["p"]}, lambda phrase: "")
        self.assertEqual((rows[0]["verdict"], code), ("NO RESULT", 2))
        rows, code = m.check({}, lambda phrase: "")
        self.assertEqual(code, 2, "nothing run proves nothing")

    def test_a_probe_has_read_only_tools_and_its_own_skill_log(self):
        m = triggers_mod()
        with tempfile.TemporaryDirectory() as d:
            argv, env = m.probe("a phrase", Path(d))
            tools = argv[argv.index("--tools") + 1]
            self.assertEqual(tools, "Skill,Read,Grep,Glob", "the tools a probe has")
            self.assertEqual(argv[argv.index("-p") + 1], "a phrase", "the phrase goes bare")
            self.assertEqual(argv[argv.index("--max-turns") + 1], "2", "two turns")
            self.assertEqual(Path(env["SKILL_USE_LOG"]).parent, Path(d), "a probe never writes the real skill-use log")

    def test_a_probe_that_cannot_run_or_times_out_gives_no_result(self):
        m = triggers_mod()
        self.assertEqual(m.headless("p", binary="/nonexistent/claude"), "", "a missing binary")
        with tempfile.TemporaryDirectory() as d:
            # a stand-in that prints a whole stream and then hangs: only the timeout can end it
            slow = Path(d) / "slow"
            slow.write_text("#!/bin/sh\necho '{\"type\": \"result\", \"subtype\": \"success\"}'\nexec sleep 30\n")
            slow.chmod(0o755)
            self.assertEqual(m.headless("p", binary=str(slow), timeout=1), "", "a timeout")
            # a stand-in that reports where it ran and which log its hooks would write
            tell = Path(d) / "tell"
            tell.write_text('#!/bin/sh\nprintf \'{"type": "result", "subtype": "success", "cwd": "%s", "log": "%s"}\\n\' "$PWD" "$SKILL_USE_LOG"\n')
            tell.chmod(0o755)
            told = json.loads(m.headless("p", binary=str(tell), timeout=30))
            self.assertEqual(Path(told["cwd"]).resolve(), ROOT.resolve(), "a probe runs in the checkout")
            self.assertTrue(told["log"].endswith("/skill-use.jsonl"), "the probe's log reaches the session")
            self.assertNotIn(str(ROOT.resolve()), str(Path(told["log"]).resolve()), "and it is not the real log")
            quick = Path(d) / "quick"
            quick.write_text("#!/bin/sh\necho '{\"type\": \"result\", \"subtype\": \"success\"}'\n")
            quick.chmod(0o755)
            self.assertTrue(m.finished(m.headless("p", binary=str(quick), timeout=30)), "a run that ends is read")
        rows, code = m.check({"testing": ["p"]}, lambda phrase: m.headless(phrase, binary="/nonexistent/claude"))
        self.assertEqual((rows[0]["verdict"], code), ("NO RESULT", 2))


if __name__ == "__main__":
    unittest.main()
