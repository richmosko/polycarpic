"""POLY-299: the `backend` domain skill, the first slice of POLY-282.

A domain skill is a list of places and rules. It goes stale when a file it names moves, so every repository path it
names must exist, and every rule must cite the issue whose failure it records.
"""
from __future__ import annotations

import re
import unittest

from workflow_helpers import REPO_ROOT

SKILL = REPO_ROOT / ".claude" / "skills" / "backend" / "SKILL.md"
MAX_LINES = 500


class BackendSkill(unittest.TestCase):
    def setUp(self) -> None:
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m)
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "backend")
        self.assertTrue(front.get("description", "").startswith("Use when "), front.get("description"))

    def test_it_is_within_the_size_budget_and_has_gotchas(self) -> None:
        self.assertLessEqual(len(self.text.splitlines()), MAX_LINES)
        self.assertIn("\n## Gotchas\n", self.text)

    def test_every_file_it_names_exists(self) -> None:
        # a path in backticks that starts with a top-level folder of the repository and names a file
        named = set(re.findall(r"`((?:packages|apps|tests|infra|scripts|docs)/[A-Za-z0-9_./-]+\.[a-z]+)`", self.text))
        self.assertGreaterEqual(len(named), 7, named)
        for rel in sorted(named):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), rel)

    def test_every_rule_cites_the_issue_it_came_from(self) -> None:
        # every bullet of the skill, in whatever section, and the paragraph that heads the numbered list
        rules = [l for l in self.text.splitlines() if l.startswith("- ")]
        self.assertGreaterEqual(len(rules), 8)
        rules.append(self.text.split("## A new refusal code\n", 1)[1].split("\n1. ", 1)[0])
        for rule in rules:
            with self.subTest(rule[:40]):
                self.assertRegex(rule, r"POLY-\d+")

    def test_the_list_of_places_for_a_new_code_is_numbered_one_to_nine(self) -> None:
        block = self.text.split("## A new refusal code\n", 1)[1].split("\n## ", 1)[0]
        self.assertEqual(re.findall(r"^(\d+)\. ", block, re.M), [str(n) for n in range(1, 10)])


if __name__ == "__main__":
    unittest.main()
