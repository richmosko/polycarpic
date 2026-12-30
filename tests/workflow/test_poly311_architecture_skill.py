# POLY-311: the architecture skill is the author's side of a migration. Every rule line cites an issue the tracker holds,
# every file it names exists, and it points to the reviewer's checklist instead of repeating it.
from __future__ import annotations

import re
import unittest

from workflow_helpers import REPO_ROOT

SKILL = REPO_ROOT / ".claude" / "skills" / "architecture" / "SKILL.md"
CHECKLIST = ".claude/skills/risk-review/references/migrations.md"


class ArchitectureSkill(unittest.TestCase):
    def setUp(self) -> None:
        self.assertTrue(SKILL.is_file(), "the architecture skill does not exist")
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m, "no frontmatter")
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "architecture", "name")
        self.assertTrue(front.get("description", "").startswith("Use when "), "description says when")
        self.assertIn("migration", front["description"], "description names a migration")

    def test_it_is_short_and_has_gotchas(self) -> None:
        self.assertLessEqual(len(self.text.splitlines()), 80, "size budget")
        self.assertIn("\n## Gotchas\n", self.text, "Gotchas section")

    def test_every_rule_cites_an_issue_that_is_in_the_tracker(self) -> None:
        rules = [l for l in self.text.splitlines() if l.startswith("- ")]
        self.assertGreaterEqual(len(rules), 10, "rule count")
        for rule in rules:
            with self.subTest(rule[:40]):
                self.assertRegex(rule, r"\(POLY-\d+[^)]*\)", "a rule with no issue behind it")
        for issue in sorted(set(re.findall(r"POLY-\d+", self.text))):
            with self.subTest(issue):
                self.assertTrue(list((REPO_ROOT / "process" / "cairn").rglob(f"{issue}.md")), f"{issue} is not in the tracker")

    def test_every_file_it_names_exists(self) -> None:
        named = set(re.findall(r"((?:\.claude|infra|process|apps|tests|packages)/[A-Za-z0-9_./-]+\.(?:py|sh|md|ts|json|sql|txt))", self.text))
        self.assertGreaterEqual(len(named), 6, f"named files {sorted(named)}")
        for rel in sorted(named):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), f"{rel} does not exist")

    def test_it_points_to_the_reviewers_checklist(self) -> None:
        self.assertIn(CHECKLIST, self.text, "the reviewer's checklist is named")
        self.assertTrue((REPO_ROOT / CHECKLIST).is_file(), "the reviewer's checklist exists")


if __name__ == "__main__":
    unittest.main()
