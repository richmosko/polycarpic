"""POLY-319: what was left of the roster is gone: team mode in settings, the broker's worktree text, script comments."""
import json
import re
import unittest

from workflow_helpers import REPO_ROOT

RETIRED = ("start-feature", "finish-feature", "merge-pr", "/drive")
CODE_GLOBS = ("scripts/cairn/*.py", "scripts/cairn/cairnlib/*.py", ".claude/hooks/*.py", "infra/ci/*.mjs", "infra/ci/*.sh", "scripts/*.sh")


def settings() -> dict:
    return json.loads((REPO_ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))


KEPT_HOOKS = ("test_run_guard.py", "test_run_record.py", "message_cap.py", "check_lead_not_in_worktree.py", "otel_receiver.py")


def team_leftovers(s: dict) -> list:
    """What in a settings object still belongs to team mode."""
    found = [k for k in ("teammateMode", "worktree") if k in s]
    if "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS" in s.get("env", {}):
        found.append("env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS")
    for event, groups in s.get("hooks", {}).items():
        for group in groups:
            if re.search(r"EnterWorktree|ExitWorktree", group.get("matcher") or ""):
                found.append(f"{event} matcher {group.get('matcher')}")
            if any("worktree_identity" in h.get("command", "") for h in group.get("hooks", [])):
                found.append(f"{event} runs worktree_identity")
    return found


def missing_hooks(s: dict) -> list:
    # the script must be run, not only named: a line cut down to its `[ -f <script> ] || exit 0` test does not count
    commands = [h.get("command", "") for groups in s.get("hooks", {}).values() for g in groups for h in g.get("hooks", [])]
    return [name for name in KEPT_HOOKS if not any(re.search(rf"python3 [^;|&]*{re.escape(name)}", c) for c in commands)]


class TeamModeOff(unittest.TestCase):
    def test_settings_hold_nothing_of_team_mode(self) -> None:
        self.assertEqual(team_leftovers(settings()), [], "team mode leftovers")

    def test_the_hooks_the_loop_uses_are_still_wired(self) -> None:
        # a settings edit that dropped a whole event would pass the test above
        self.assertEqual(missing_hooks(settings()), [], "kept hooks")

    def test_each_check_bites_on_a_planted_settings_object(self) -> None:
        # settings.json is the Principal's file and is never planted in: the faults are planted in copies
        for label, change in (
            ("teammateMode", lambda s: s.update(teammateMode="tmux")),
            ("worktree", lambda s: s.update(worktree={"baseRef": "head"})),
            ("env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS", lambda s: s.setdefault("env", {}).update(CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS="1")),
            ("PostToolUse matcher EnterWorktree", lambda s: s["hooks"].setdefault("PostToolUse", []).append({"matcher": "EnterWorktree", "hooks": []})),
            ("PostToolUse runs worktree_identity", lambda s: s["hooks"].setdefault("PostToolUse", []).append({"matcher": "X", "hooks": [{"command": "python3 worktree_identity.py"}]})),
        ):
            with self.subTest(label):
                copy = json.loads(json.dumps(settings()))
                change(copy)
                self.assertEqual(team_leftovers(copy), [label], "planted leftover")
        for name in KEPT_HOOKS:
            with self.subTest(name):
                copy = json.loads(json.dumps(settings()).replace(name, "gone"))
                self.assertEqual(missing_hooks(copy), [name], "planted missing hook")
                # named in a file test but never run
                cut = json.loads(re.sub(rf"python3 [^;|&]*{re.escape(name)}", "true", json.dumps(settings())))
                cut["hooks"].setdefault("SessionStart", []).append({"matcher": "*", "hooks": [{"command": f"[ -f {name} ] || exit 0"}]})
                self.assertEqual(missing_hooks(cut), [name], "hook named but not run")


class RosterLeftovers(unittest.TestCase):
    def test_the_broker_file_holds_no_team_text(self) -> None:
        text = (REPO_ROOT / ".claude" / "agents" / "mcp-broker.md").read_text(encoding="utf-8")
        body = text.split("\n---\n", 1)[1]
        for word in (r"EnterWorktree", r"ExitWorktree", r"(?i)worktree", r"SendMessage", r"(?i)teammates?", r"Task(Create|Update|List|Get)"):
            with self.subTest(word):
                self.assertNotRegex(text if "Task" in word or "Worktree" in word else body, word, f"broker: {word}")
        for gone in RETIRED:
            self.assertNotIn(gone, text, f"broker names {gone}")
        self.assertRegex(text, r"(?m)^tools: Read, Grep, Glob, Write, ToolSearch$", "broker tools")

    def test_no_script_or_hook_names_a_deleted_skill(self) -> None:
        files = [p for g in CODE_GLOBS for p in sorted(REPO_ROOT.glob(g))]
        self.assertGreater(len(files), 40, "files scanned")
        for path in files:
            text = path.read_text(encoding="utf-8")
            for gone in RETIRED:
                with self.subTest(path=path.name, gone=gone):
                    self.assertIsNone(re.search(rf"(?<![\w.]){re.escape(gone)}\b", text), f"{path.name} names {gone}")

    def test_the_script_with_no_caller_is_gone(self) -> None:
        self.assertFalse((REPO_ROOT / "scripts" / "cairn" / "check_feature_branch_invariant.py").exists(), "invariant script")
        self.assertFalse((REPO_ROOT / "scripts" / "cairn" / "tests" / "test_feature_branch_invariant.py").exists(), "invariant test")

    def test_the_pre_pr_record_is_gone_with_its_writer_and_its_description(self) -> None:
        # POLY-320: nothing read the record after the finish-feature skill went; a writer left behind would describe a skip nobody takes
        for rel in ("scripts/cairn/pre_pr_record.py", "scripts/cairn/tests/test_pre_pr_record.py", "tests/ci/pre-pr-record.test.ts"):
            self.assertFalse((REPO_ROOT / rel).exists(), f"record file {rel}")
        files = sorted({p for g in CODE_GLOBS for p in REPO_ROOT.glob(g)} | {REPO_ROOT / "docs" / "INFRA" / "index.html"})
        self.assertIn(REPO_ROOT / "infra" / "ci" / "pre-pr.mjs", files, "control: the old writer is scanned")
        named = [p.name for p in files if re.search(r"pre[-_]pr[-_]record", p.read_text(encoding="utf-8"))]
        self.assertEqual(named, [], "record still named")


if __name__ == "__main__":
    unittest.main()
