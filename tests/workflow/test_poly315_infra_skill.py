# POLY-315: the infra skill is the author's side of a change to the box, the deploy, the backup scripts, the images and the CI
# workflows. Every rule line cites an issue the tracker holds, every file it names exists, it points to the reviewer's checklist
# and to verify instead of repeating them, and the guard asks for it on infra, the workflows and the root Dockerfile.
from __future__ import annotations

import json
import re
import unittest

from workflow_helpers import REPO_ROOT

FOLDER = REPO_ROOT / ".claude" / "skills" / "infra"
SKILL = FOLDER / "SKILL.md"
CHECKLIST = ".claude/skills/risk-review/references/box.md"
VERIFY = ".claude/skills/verify/SKILL.md"
FILES = r"((?:\.claude|docs|scripts|apps|tests|packages|infra|\.github)/[A-Za-z0-9_./-]+\.(?:py|sh|md|ts|json|mjs|yml|txt|sql))"


class InfraSkill(unittest.TestCase):
    def setUp(self) -> None:
        self.assertTrue(SKILL.is_file(), "the infra skill does not exist")
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m, "no frontmatter")
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "infra", "name")
        description = front.get("description", "")
        self.assertTrue(description.startswith("Use when "), "description says when")
        for word in ("infra/", "workflow", "Dockerfile"):
            self.assertIn(word, description, f"description names {word}")

    def test_it_is_short_and_has_gotchas(self) -> None:
        self.assertLessEqual(len(self.text.splitlines()), 80, "size budget")
        self.assertIn("\n## Gotchas\n", self.text, "Gotchas section")

    def test_every_rule_cites_an_issue_that_is_in_the_tracker(self) -> None:
        rules = [l for l in self.text.splitlines() if l.startswith("- ")]
        self.assertGreaterEqual(len(rules), 10, "rule count")
        for rule in rules:
            with self.subTest(rule[:40]):
                self.assertRegex(rule, r"\(POLY-\d+[^)]*\)", "a rule with no issue behind it")
        self.assertEqual([l for l in self.text.splitlines() if re.match(r"\d+\. ", l)], [], "a numbered line is a rule with no issue")
        for issue in sorted(set(re.findall(r"POLY-\d+", self.text))):
            with self.subTest(issue):
                self.assertTrue(list((REPO_ROOT / "process" / "cairn").rglob(f"{issue}.md")), f"{issue} is not in the tracker")

    def test_it_points_to_the_checklist_and_to_verify_and_every_named_file_exists(self) -> None:
        for rel, what in ((CHECKLIST, "the reviewer's checklist"), (VERIFY, "the verify skill")):
            self.assertIn(rel, self.text, f"{what} is named")
        named = set(re.findall(FILES, self.text))
        self.assertGreaterEqual(len(named), 8, f"named files {sorted(named)}")
        for rel in sorted(named):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), f"{rel} does not exist")

    def test_every_path_the_guard_maps_to_it_matches_a_file(self) -> None:
        paths = json.loads((REPO_ROOT / ".claude" / "hooks" / "skill_paths.json").read_text(encoding="utf-8"))["skills"]["infra"]["paths"]
        self.assertGreaterEqual(len(paths), 3, "mapped paths")
        for glob in paths:
            with self.subTest(glob):
                if glob.endswith("/**"):
                    folder = REPO_ROOT / glob[:-3]
                    self.assertTrue(folder.is_dir() and any(folder.iterdir()), f"{glob} matches no file")
                elif "/**/" in glob:
                    root, _, tail = glob.partition("/**/")
                    self.assertTrue(any((REPO_ROOT / root).rglob(tail)), f"{glob} matches no file")
                else:
                    self.assertTrue(any(REPO_ROOT.glob(glob)), f"{glob} matches no file")


if __name__ == "__main__":
    unittest.main()
