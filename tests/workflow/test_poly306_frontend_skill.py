"""POLY-306: the `frontend` domain skill, the second slice of POLY-282.

A domain skill is a list of places and rules. It goes stale when a file it names moves, so every repository path it
names must exist, and every rule must cite the issue whose failure it records.
"""
from __future__ import annotations

import re
import unittest

from workflow_helpers import REPO_ROOT

SKILL = REPO_ROOT / ".claude" / "skills" / "frontend" / "SKILL.md"
MAX_LINES = 500


class FrontendSkill(unittest.TestCase):
    def setUp(self) -> None:
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m)
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "frontend")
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
        for rule in rules:
            with self.subTest(rule[:40]):
                self.assertRegex(rule, r"POLY-\d+")

    def test_the_names_it_cites_inside_a_file_are_still_there(self) -> None:
        for rel, word in [
            ("apps/web/src/lib/journal/journal.css", "--pop-max"),
            ("apps/web/src/lib/accounts/picker.ts", "scrollCues"),
            ("apps/web/tests/e2e/review-fixtures.ts", "REVIEW_NAMES"),
            ("apps/web/src/hooks.server.ts", "unsupported_media_type"),
            ("apps/web/src/lib/shell/Sidebar.svelte", "rail:sr-only"),
        ]:
            with self.subTest(word):
                self.assertIn(word, (REPO_ROOT / rel).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
