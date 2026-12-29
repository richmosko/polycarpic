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

    def test_every_issue_it_cites_is_in_the_tracker(self) -> None:
        cited = set(re.findall(r"POLY-\d+", self.text))
        self.assertGreaterEqual(len(cited), 10)
        for issue in sorted(cited):
            with self.subTest(issue):
                self.assertTrue(list((REPO_ROOT / "process" / "cairn").rglob(f"{issue}.md")), issue)

    def test_no_rule_sits_outside_a_bullet(self) -> None:
        # the paragraph under the title points at other skills and states no rule of its own
        lead = self.text.split("# frontend\n", 1)[1].split("\n## ", 1)[0]
        self.assertNotRegex(lead, r"\b(never|must|before it is)\b")

    def test_the_names_it_cites_inside_a_file_are_still_there(self) -> None:
        for rel, word in [
            ("apps/web/src/lib/journal/journal.css", "--pop-max"),
            ("apps/web/src/lib/accounts/picker.ts", "scrollCues"),
            ("apps/web/tests/e2e/review-fixtures.ts", "REVIEW_NAMES"),
            ("apps/web/src/hooks.server.ts", "unsupported_media_type"),
            ("apps/web/src/lib/shell/Sidebar.svelte", "rail:sr-only"),
        ]:
            with self.subTest(word):
                # the skill itself names both, so the pair is the skill's claim and not this test's
                self.assertIn(f"`{rel}`", self.text)
                self.assertIn(word, self.text)
                self.assertIn(word, (REPO_ROOT / rel).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
