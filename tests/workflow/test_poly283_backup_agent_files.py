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
UNCHANGED = {"mcp-broker"}
RETIRED_SKILLS = ("start-feature", "finish-feature", "merge-pr", "drive")


def parts(name: str):
    head, body = (AGENTS / f"{name}.md").read_text(encoding="utf-8").split("\n---\n", 1)
    return head, body


class BackupAgentFiles(unittest.TestCase):
    def test_the_agent_folder_holds_the_nine_roles_and_the_broker_only(self) -> None:
        self.assertEqual({p.stem for p in AGENTS.glob("*.md")}, set(ROLES) | UNCHANGED)

    def test_each_role_file_names_its_one_skill_and_the_skill_exists(self) -> None:
        for name, skill in ROLES.items():
            with self.subTest(name):
                head, _ = parts(name)
                listed = re.search(r"(?m)^skills:\n((?:  - .+\n?)+)", head + "\n")
                self.assertIsNotNone(listed, "no skills list")
                self.assertEqual(listed.group(1).split(), ["-", skill], "one skill, the role's own")
                self.assertTrue((SKILLS / skill / "SKILL.md").is_file(), f"skill folder missing: {skill}")

    def test_each_role_file_says_it_is_backup_only(self) -> None:
        for name in ROLES:
            with self.subTest(name):
                head, body = parts(name)
                self.assertRegex(head, r"(?m)^description: Backup only; the normal loop does not spawn this\. ", "description")
                self.assertIn("does not spawn you", body)

    def test_each_role_file_can_make_the_skill_call_the_edit_guard_counts(self) -> None:
        for name, skill in ROLES.items():
            with self.subTest(name):
                head, body = parts(name)
                tools = re.search(r"(?m)^tools: (.+)$", head).group(1).split(", ")
                self.assertIn("Skill", tools, "tools")
                self.assertIn(f"Call the Skill tool for `{skill}` before your first edit", body)

    def test_each_role_file_is_thin(self) -> None:
        for name in ROLES:
            with self.subTest(name):
                _, body = parts(name)
                self.assertLessEqual(len(body.strip().splitlines()), 3, "body lines")
                self.assertNotRegex(body, r"(?i)worktree|teammate|SendMessage|agent-memory", "team wording")

    def test_the_team_skills_are_gone_and_no_skill_points_at_them(self) -> None:
        for gone in RETIRED_SKILLS:
            self.assertFalse((SKILLS / gone / "SKILL.md").exists(), gone)
        for path in sorted(SKILLS.glob("*/SKILL.md")):
            text = path.read_text(encoding="utf-8")
            for gone in RETIRED_SKILLS:
                self.assertNotRegex(text, rf"/{gone}\b|skills/{gone}/", f"{path.parent.name} still names {gone}")


if __name__ == "__main__":
    unittest.main()
