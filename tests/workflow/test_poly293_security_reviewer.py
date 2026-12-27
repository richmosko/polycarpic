"""POLY-293: a high change on a security surface is read twice, by two fresh contexts that do not see each other.

The general reviewer reads the change against the risk-review checklists. The second reads it against SECURITY: the
controls that live at the changed paths, the accepted risks, the threat model. It is briefed only from the
`security-read` skill. The rule is text the session follows at the review step, so these tests hold that text whole.
"""
from __future__ import annotations

import re
import unittest

from workflow_helpers import REPO_ROOT

SKILLS = REPO_ROOT / ".claude" / "skills"
SKILL = SKILLS / "security-read" / "SKILL.md"
BRIEF = SKILLS / "security-read" / "assets" / "security-brief.md"
SURFACES = ("auth", "tenancy", "ledger", "migrations", "secrets", "imports")


def author_steps() -> str:
    text = (SKILLS / "risk-review" / "SKILL.md").read_text()
    return text.split("\n## If you are the author\n", 1)[1].split("\n## ", 1)[0]


class SecuritySkill(unittest.TestCase):
    def test_the_skill_is_named_for_its_folder_says_when_to_use_it_and_has_gotchas(self) -> None:
        text = SKILL.read_text()
        fm = re.match(r"---\n(.*?)\n---\n", text, re.DOTALL).group(1)
        self.assertIn("\nname: security-read\n", "\n" + fm + "\n")
        desc = [l for l in fm.splitlines() if l.startswith("description: ")][0][len("description: "):]
        self.assertTrue(desc.startswith("Use when"))
        self.assertLessEqual(len(desc), 1024)
        self.assertLessEqual(len(text.splitlines()), 500)
        self.assertIn("\n## Gotchas\n", text)

    def test_each_of_the_six_surfaces_has_its_own_questions(self) -> None:
        text = SKILL.read_text()
        for s in SURFACES:
            with self.subTest(s):
                section = text.split(f"\n### {s}\n", 1)
                self.assertEqual(len(section), 2, f"no section for {s}")
                body = section[1].split("\n### ", 1)[0].split("\n## ", 1)[0]
                self.assertGreaterEqual(len(re.findall(r"^\d+\. ", body, re.M)), 3, f"{s} has fewer than three questions")

    def test_every_section_of_the_security_doc_the_skill_points_at_exists(self) -> None:
        doc = (REPO_ROOT / "docs" / "SECURITY" / "index.html").read_text()
        anchors = set(re.findall(r"`#([a-z0-9-]+)`", SKILL.read_text()))
        self.assertGreaterEqual(len(anchors), 5, anchors)
        for a in sorted(anchors):
            with self.subTest(a):
                self.assertIn(f'id="{a}"', doc)

    def test_the_brief_exists_names_the_skill_and_the_doc_and_gives_no_other_checklist(self) -> None:
        brief = BRIEF.read_text()
        self.assertIn(".claude/skills/security-read/SKILL.md", brief)
        self.assertIn("docs/SECURITY/index.html", brief)
        self.assertNotIn("risk-review", brief)
        for blank in ("{repo path}", "{base sha}..{head sha}", "{surfaces}"):
            self.assertIn(blank, brief)
        self.assertIn("Edit nothing, commit nothing, push nothing, run no tests.", brief)

    def test_the_skill_carries_the_answer_shape_itself(self) -> None:
        text = SKILL.read_text()
        for line in ("BLOCKING  ", "NOTE      ", "Controls read: ", "Accepted risks: ", "Not checked: "):
            self.assertIn(line, text)


class TheRule(unittest.TestCase):
    def test_risk_review_starts_the_second_reviewer_for_a_high_change_on_a_security_surface(self) -> None:
        self.assertIn(
            "When the answer is `high` and names the auth, tenancy, ledger, migrations, secrets or imports surface, start a second "
            "reviewer in the same message: the same agent type on the same model, given only "
            "`.claude/skills/security-read/assets/security-brief.md` with its blanks filled. It reads the change against SECURITY, "
            "not against the checklists here. Neither reviewer is shown the other's answer.", author_steps())

    def test_both_reads_are_recorded(self) -> None:
        self.assertIn(
            "When two reviewers read, record each under its own heading with the sha it read; a blocking finding of either is "
            "fixed or goes to the Principal.", author_steps())

    def test_the_merge_question_names_both_results(self) -> None:
        text = (SKILLS / "work-issue" / "SKILL.md").read_text()
        merge = text.split("\n## 6. Merge\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn("Give each reviewer's result, the general one and the security one where one read, what was not checked,", merge)

    def test_the_interim_rule_and_its_test_are_gone(self) -> None:
        self.assertNotIn("Until POLY-293 lands", (SKILLS / "risk-review" / "SKILL.md").read_text())
        self.assertNotIn("seceng", author_steps())
        self.assertFalse((REPO_ROOT / "tests" / "workflow" / "test_poly280_interim_security_read.py").exists())
        self.assertNotIn("test_poly280_interim_security_read", (REPO_ROOT / "tests" / "workflow" / "test_cairn_test_boundary.py").read_text())


if __name__ == "__main__":
    unittest.main()
