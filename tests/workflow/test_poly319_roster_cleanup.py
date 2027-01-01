"""POLY-319: what was left of the roster is gone: team mode in settings, the broker's worktree text, script comments."""
import json
import re
import unittest

from workflow_helpers import REPO_ROOT

RETIRED = ("start-feature", "finish-feature", "merge-pr")
CODE_GLOBS = ("scripts/cairn/*.py", "scripts/cairn/cairnlib/*.py", ".claude/hooks/*.py", "infra/ci/*.mjs", "infra/ci/*.sh", "scripts/*.sh")


def settings() -> dict:
    return json.loads((REPO_ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))


class TeamModeOff(unittest.TestCase):
    def test_settings_hold_no_team_key(self) -> None:
        s = settings()
        self.assertNotIn("teammateMode", s, "teammateMode")
        self.assertNotIn("CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS", s.get("env", {}), "agent teams env")
        self.assertNotIn("worktree", s, "worktree key")

    def test_no_hook_line_waits_for_a_worktree_entry(self) -> None:
        for event, groups in settings().get("hooks", {}).items():
            for group in groups:
                with self.subTest(event=event, matcher=group.get("matcher")):
                    self.assertNotRegex(group.get("matcher") or "", r"EnterWorktree|ExitWorktree", "worktree matcher")
                    for hook in group.get("hooks", []):
                        self.assertNotIn("worktree_identity", hook.get("command", ""), "identity hook line")

    def test_the_hooks_the_loop_uses_are_still_wired(self) -> None:
        # a careless settings edit that drops a whole event would pass the two tests above
        text = json.dumps(settings().get("hooks", {}))
        for needed in ("test_run_guard.py", "test_run_record.py", "message_cap.py", "check_lead_not_in_worktree.py", "otel_receiver.py"):
            self.assertIn(needed, text, f"kept hook: {needed}")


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
                    self.assertIsNone(re.search(rf"\b{gone}\b", text), f"{path.name} names {gone}")

    def test_the_script_with_no_caller_is_gone(self) -> None:
        self.assertFalse((REPO_ROOT / "scripts" / "cairn" / "check_feature_branch_invariant.py").exists(), "invariant script")
        self.assertFalse((REPO_ROOT / "scripts" / "cairn" / "tests" / "test_feature_branch_invariant.py").exists(), "invariant test")


if __name__ == "__main__":
    unittest.main()
