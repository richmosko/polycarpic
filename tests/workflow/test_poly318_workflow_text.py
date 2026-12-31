"""POLY-318: CLAUDE.md, the team-lead role file and WORKFLOW.md describe the one-session loop only, within size budgets."""
import re
import unittest

from workflow_helpers import REPO_ROOT

BUDGETS = {"CLAUDE.md": 8_000, ".claude/roles/team-lead.md": 8_000, "process/WORKFLOW.md": 60_000}
SKILLS = ("sweep-memory", "sweep-temp", "generate-prd", "generate-archdoc", "generate-secdoc", "generate-designdoc")
RETIRED_SKILLS = ("start-feature", "finish-feature", "merge-pr", "drive")
ROLE_NAMES = ("architect", "backend-lead", "frontend-lead", "devops-engineer", "qa-engineer", "seceng", "ux-designer",
              "product-manager", "loop-helper", "implementation-lead")
# words that only make sense with teammates
TEAM_WORDS = (r"teammates?", r"SendMessage", r"EnterWorktree", r"ExitWorktree", r"anchor task", r"Session Cycles?",
              r"I→V", r"teammateMode", r"spawn brief")


def read(rel: str) -> str:
    return (REPO_ROOT / rel).read_text(encoding="utf-8")


class WorkflowText(unittest.TestCase):
    def test_each_file_is_within_its_budget(self) -> None:
        for rel, budget in BUDGETS.items():
            with self.subTest(rel):
                self.assertLessEqual(len(read(rel).encode("utf-8")), budget, f"{rel} over its budget")

    def test_none_of_the_three_names_a_deleted_skill(self) -> None:
        for rel in BUDGETS:
            for gone in RETIRED_SKILLS:
                with self.subTest(rel=rel, gone=gone):
                    self.assertNotRegex(read(rel), rf"/{gone}\b|skills/{gone}/|`{gone}`", f"{rel} names {gone}")

    def test_none_of_the_three_or_the_six_skills_speaks_of_a_team(self) -> None:
        files = list(BUDGETS) + [f".claude/skills/{name}/SKILL.md" for name in SKILLS]
        for rel in files:
            for word in TEAM_WORDS:
                with self.subTest(rel=rel, word=word):
                    self.assertNotRegex(read(rel), rf"(?i)\b{word}\b" if word[0].isalpha() else word, f"{rel} holds team wording: {word}")

    def test_no_role_is_named_as_an_actor(self) -> None:
        # the backup files are named as a folder; a role name in these texts would send work to a role nobody spawns
        files = list(BUDGETS) + [f".claude/skills/{name}/SKILL.md" for name in SKILLS]
        for rel in files:
            for role in ROLE_NAMES:
                with self.subTest(rel=rel, role=role):
                    self.assertNotRegex(read(rel), rf"`{role}`", f"{rel} names the role {role}")

    def test_none_of_the_three_tells_the_lead_to_spawn_a_role(self) -> None:
        for rel in BUDGETS:
            with self.subTest(rel):
                # any spawn or dispatch word, unless it says the thing is not done ("does not spawn them", "not spawnable")
                self.assertNotRegex(read(rel), r"(?i)(?<!not )(?<!never )\b(spawn(?!able)|dispatch)\w*|subagent_type: (?!team-lead)",
                                    f"{rel} tells the lead to spawn")

    def test_the_backup_files_are_named_as_backup(self) -> None:
        for rel in BUDGETS:
            with self.subTest(rel):
                text = read(rel)
                mentions = [m.start() for m in re.finditer(r"\.claude/agents/`?\)? (are|is) backup", text)]
                self.assertEqual(len(mentions), 1, f"{rel}: the agent folder is called backup once")

    def test_the_role_file_opens_with_the_one_session_loop(self) -> None:
        text = read(".claude/roles/team-lead.md")
        self.assertIn("**You do the work yourself, one issue at a time, by the `work-issue` skill.**", text, "role opening")
        self.assertNotIn("You orchestrate; you do not execute", text, "old opening")

    def test_workflow_keeps_the_rules_the_loop_rests_on(self) -> None:
        text = read("process/WORKFLOW.md")
        section = text.split("\n### Implement and Validate\n", 1)[1].split("\n## ", 1)[0]
        for rule, label in (
            ("a `high` change touching auth, tenancy, the ledger, migrations, secrets or imports gets a second reader for security", "security reader"),
            ("A `high` change merges only on the Principal's word, and nothing merges red", "merge rule"),
            ("**Risk acceptances are the Principal's**", "risk acceptance"),
            ("the last run on the head sha is the only run that must be green", "CI gate"),
        ):
            self.assertIn(rule, section, f"workflow rule: {label}")
        self.assertIn("`git commit --no-verify` and `git push --no-verify` need the Principal's word each time", text, "workflow rule: no-verify")

    def test_the_rules_moved_out_of_workflow_are_in_their_skills(self) -> None:
        for rel, phrase, label in (
            (".claude/skills/work-issue/SKILL.md", "`--no-verify` on a commit or a push, each time.", "no-verify"),
            (".claude/skills/work-issue/SKILL.md", "read every failing step before naming a cause", "failing steps"),
            (".claude/skills/work-issue/SKILL.md", "amends the criterion in place on the issue", "criterion amended"),
            (".claude/skills/testing/SKILL.md", "never touches the running receiver's state", "receiver state"),
            (".claude/skills/testing/SKILL.md", "is read from the thing that defines it", "counts from source"),
            (".claude/skills/frontend/SKILL.md", "A status code in the network log is not proof of a server answer", "browser finding"),
        ):
            with self.subTest(label):
                self.assertIn(phrase, read(rel), f"moved rule: {label}")


if __name__ == "__main__":
    unittest.main()
