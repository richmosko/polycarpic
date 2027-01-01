"""POLY-283: each role's agent file is a thin backup that names one skill; the one-session loop does not spawn it."""
import re
import unittest

from workflow_helpers import REPO_ROOT

AGENTS = REPO_ROOT / ".claude" / "agents"
SKILLS = REPO_ROOT / ".claude" / "skills"
ROLES = {
    "architect": "architecture", "backend-lead": "backend", "frontend-lead": "frontend", "devops-engineer": "infra",
    "qa-engineer": "testing", "seceng": "security-read", "ux-designer": "design", "product-manager": "generate-prd",
    "loop-helper": "verify",
}
READERS = {"seceng", "loop-helper"}  # they report; they hold no edit tool
EDIT_TOOLS = "Read, Write, Edit, Bash, Grep, Glob, Skill"
READ_TOOLS = "Read, Bash, Grep, Glob, Skill"
HEAD_KEYS = ["name", "description", "tools", "model", "skills"]
HELPER_LIMITS = ("merge, open or close a pull request", "push", "approve or rule on anything", "accept a risk",
                 "reach staging or any server", "use a key", "edit settings or hooks")
RETIRED_SKILLS = ("start-feature", "finish-feature", "merge-pr", "drive")


def parts(name: str):
    head, body = (AGENTS / f"{name}.md").read_text(encoding="utf-8").split("\n---\n", 1)
    return head, body


class BackupAgentFiles(unittest.TestCase):
    def test_the_agent_folder_holds_the_nine_roles_and_the_broker_only(self) -> None:
        self.assertEqual({p.stem for p in AGENTS.glob("*.md")}, set(ROLES) | {"mcp-broker"}, "agent folder")

    def test_the_broker_file_is_still_the_broker(self) -> None:
        text = (AGENTS / "mcp-broker.md").read_text(encoding="utf-8")
        self.assertRegex(text, r"(?m)^name: mcp-broker$")
        self.assertRegex(text, r"(?m)^mcpServers:\n  - claude_ai_Google_Drive$", "broker servers")
        # POLY-319 cut the team text; the broker keeps its own rule and its reads
        self.assertIn("**Never pass raw tool output back to the caller.**", text, "broker rule")
        self.assertGreater(len(text), 4_000, "broker body")

    def test_each_role_file_names_its_one_skill_and_the_skill_exists(self) -> None:
        for name, skill in ROLES.items():
            with self.subTest(name):
                head, _ = parts(name)
                listed = re.search(r"(?m)^skills:\n((?:  - .+\n?)+)", head + "\n")
                self.assertIsNotNone(listed, "no skills list")
                self.assertEqual(listed.group(1).split(), ["-", skill], "one skill, the role's own")
                self.assertTrue((SKILLS / skill / "SKILL.md").is_file(), f"skill folder missing: {skill}")

    def test_each_role_file_head_holds_the_five_keys_and_nothing_else(self) -> None:
        # a permission mode, a memory store, an MCP server or a team tool in the head would pass every other test
        for name in ROLES:
            with self.subTest(name):
                head, _ = parts(name)
                self.assertEqual(re.findall(r"(?m)^([^\s:]+):", head), HEAD_KEYS, "head keys")
                self.assertRegex(head, rf"(?m)^name: {name}$")
                tools = re.search(r"(?m)^tools: (.+)$", head).group(1)
                self.assertEqual(tools, READ_TOOLS if name in READERS else EDIT_TOOLS, "tools line")

    def test_each_role_file_says_it_is_backup_only(self) -> None:
        for name in ROLES:
            with self.subTest(name):
                head, body = parts(name)
                self.assertRegex(head, r"(?m)^description: Backup only; the normal loop does not spawn this\. ", "backup description")
                self.assertIn("does not spawn you", body)

    def test_each_editing_role_is_told_to_make_the_skill_call_the_edit_guard_counts(self) -> None:
        for name, skill in ROLES.items():
            if name in READERS:
                continue
            with self.subTest(name):
                _, body = parts(name)
                self.assertIn(f"Call the Skill tool for `{skill}` before your first edit.", body, "skill call sentence")
                self.assertIn("load each with the Skill tool and make the edit again", body, "guard sentence")

    def test_each_reader_is_told_it_edits_nothing(self) -> None:
        for name in sorted(READERS):
            with self.subTest(name):
                _, body = parts(name)
                self.assertIn("You read and report; you edit nothing.", body, "reader sentence")

    def test_the_helper_keeps_its_limits(self) -> None:
        _, body = parts("loop-helper")
        for limit in HELPER_LIMITS:
            self.assertIn(limit, body, f"helper limit: {limit}")
        self.assertIn("the staging read in `verify` stays the lead's", body, "helper limit: staging read")

    def test_each_role_file_is_thin(self) -> None:
        for name in ROLES:
            with self.subTest(name):
                _, body = parts(name)
                self.assertLessEqual(len(body.strip().splitlines()), 1, "body lines")
                self.assertLessEqual(len(body), 700, "body length")
                self.assertNotRegex(body, r"(?i)worktree|teammate|SendMessage|agent-memory", "team wording")

    def test_the_team_skills_are_gone_and_no_skill_file_points_at_them(self) -> None:
        for gone in RETIRED_SKILLS:
            self.assertFalse((SKILLS / gone / "SKILL.md").exists(), gone)
        for path in sorted(p for p in SKILLS.rglob("*") if p.is_file() and p.suffix in (".md", ".py", ".sh", ".json", ".txt")):
            text = path.read_text(encoding="utf-8")
            for gone in RETIRED_SKILLS:
                self.assertNotRegex(text, rf"/{gone}\b|skills/{gone}/|`{gone}`",
                                    f"{path.relative_to(SKILLS)} still names {gone}")


if __name__ == "__main__":
    unittest.main()
