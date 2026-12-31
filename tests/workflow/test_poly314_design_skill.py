# POLY-314: the design skill holds the look-and-feel work: design before build, a drawing that can be built, the check of a
# built screen. Every rule line cites an issue the tracker holds, every file it names exists, and the guard asks for it on
# the design folder and on the app's screen files.
from __future__ import annotations

import json
import re
import unittest

from workflow_helpers import REPO_ROOT

FOLDER = REPO_ROOT / ".claude" / "skills" / "design"
SKILL = FOLDER / "SKILL.md"
CAPTURES = FOLDER / "references" / "captures.md"
FILES = r"((?:\.claude|docs|scripts|apps|tests|packages)/[A-Za-z0-9_./-]+\.(?:py|sh|md|ts|json|css|html|svelte))"


class DesignSkill(unittest.TestCase):
    def setUp(self) -> None:
        self.assertTrue(SKILL.is_file(), "the design skill does not exist")
        self.text = SKILL.read_text(encoding="utf-8")

    def test_it_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        self.assertIsNotNone(m, "no frontmatter")
        front = dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)
        self.assertEqual(front.get("name"), "design", "name")
        description = front.get("description", "")
        self.assertTrue(description.startswith("Use when "), "description says when")
        for word in ("screen", "docs/DESIGN", "look"):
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
        # the four steps of the order are the only lines that carry no issue: a fifth numbered line is a rule without one
        steps = [l for l in self.text.splitlines() if re.match(r"\d+\. ", l)]
        self.assertEqual([l[:3] for l in steps], ["1. ", "2. ", "3. ", "4. "], "numbered lines other than the order's four steps")
        self.assertTrue(all(l in self.text.split("\n## ", 2)[1] for l in steps), "a numbered line outside the order")
        for issue in sorted(set(re.findall(r"POLY-\d+", self.text))):
            with self.subTest(issue):
                self.assertTrue(list((REPO_ROOT / "process" / "cairn").rglob(f"{issue}.md")), f"{issue} is not in the tracker")

    def test_design_comes_before_the_build_and_the_principal_sees_it(self) -> None:
        first = self.text.split("\n## ", 2)[1]
        self.assertRegex(first, r"(?i)^design before the build", "the first section is the order")
        self.assertIn("docs/DESIGN/styled-screens/", first, "the styled screen is where the drawing goes")
        # a numbered step of the order, on one line: a rule further down that mentions both words does not count
        self.assertRegex(first, r"(?m)^\d+\. [^\n]*Principal[^\n]*before any test or code", "the Principal sees it before the build")

    def test_every_file_the_skill_and_its_reference_name_exists(self) -> None:
        self.assertTrue(CAPTURES.is_file(), "references/captures.md does not exist")
        self.assertIn("references/captures.md", self.text, "the skill points to the capture recipes")
        named = set(re.findall(FILES, self.text)) | set(re.findall(FILES, CAPTURES.read_text(encoding="utf-8")))
        self.assertGreaterEqual(len(named), 6, f"named files {sorted(named)}")
        for rel in sorted(named):
            with self.subTest(rel):
                self.assertTrue((REPO_ROOT / rel).is_file(), f"{rel} does not exist")
        for folder in sorted(set(re.findall(r"`((?:docs|apps)/[A-Za-z0-9_./-]+/)`", self.text))):
            with self.subTest(folder):
                self.assertTrue((REPO_ROOT / folder).is_dir(), f"{folder} does not exist")

    def test_every_path_the_guard_maps_to_it_matches_a_file(self) -> None:
        paths = json.loads((REPO_ROOT / ".claude" / "hooks" / "skill_paths.json").read_text(encoding="utf-8"))["skills"]["design"]["paths"]
        self.assertGreaterEqual(len(paths), 5, "mapped paths")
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
