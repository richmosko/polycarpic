"""POLY-277, POLY-278, POLY-279: the three pilot skills hold together as files.

A skill loads on its description and reads its other files only when a step names them, so a wrong name in the
frontmatter or a path that leads nowhere is a rule silently skipped. These tests read the skills as text.
"""
from __future__ import annotations

import re
import subprocess
import sys
import unittest

from workflow_helpers import REPO_ROOT

SKILLS_DIR = REPO_ROOT / ".claude" / "skills"
PILOT = ("work-issue", "testing", "risk-review", "security-read")
MAX_LINES = 500
SURFACES_WITH_A_CHECKLIST = ("auth", "tenancy", "ledger", "secrets", "imports", "migrations", "box")


def skill_text(name: str) -> str:
    return (SKILLS_DIR / name / "SKILL.md").read_text()


def frontmatter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.DOTALL)
    if not m:
        raise AssertionError("no frontmatter")
    return dict(line.split(": ", 1) for line in m.group(1).splitlines() if ": " in line)


class PilotSkillFiles(unittest.TestCase):
    def test_each_skill_is_named_for_its_folder_and_says_when_to_use_it(self) -> None:
        for name in PILOT:
            with self.subTest(name):
                fm = frontmatter(skill_text(name))
                self.assertEqual(fm.get("name"), name)
                self.assertTrue(fm.get("description", "").startswith("Use when"), "the description is the trigger")
                self.assertLessEqual(len(fm["description"]), 1024)

    def test_each_skill_is_within_its_size_budget_and_has_gotchas(self) -> None:
        for name in PILOT:
            with self.subTest(name):
                text = skill_text(name)
                self.assertLessEqual(len(text.splitlines()), MAX_LINES)
                self.assertIn("\n## Gotchas\n", text)

    def test_no_pilot_skill_takes_the_name_of_a_built_in_skill(self) -> None:
        self.assertFalse((SKILLS_DIR / "security-review").exists(), "security-review is a built-in skill's name")

    def test_every_file_a_skill_names_under_its_own_folder_exists(self) -> None:
        for name in PILOT:
            folder = SKILLS_DIR / name
            text = "\n".join(p.read_text() for p in folder.rglob("*.md"))
            # its own files: references/ and assets/ at any depth, and scripts/<name>.py (a longer scripts/ path is the repository's)
            named = set(re.findall(r"`((?:references|assets)/[A-Za-z0-9_./-]+|scripts/[a-z_]+\.py)`", text))
            named |= {m for m in re.findall(r"\.claude/skills/([a-z-]+/[A-Za-z0-9_./-]+)", text) if "<" not in m}
            self.assertTrue(named, f"{name} names none of its files")
            for rel in sorted(named):
                with self.subTest(skill=name, file=rel):
                    path = (SKILLS_DIR / rel) if rel.split("/")[0] in PILOT else (folder / rel)
                    self.assertTrue(path.exists(), f"{rel} is named and does not exist")

    def test_every_repository_path_a_checklist_names_exists(self) -> None:
        for ref in sorted((SKILLS_DIR / "risk-review" / "references").glob("*.md")) + sorted(
            (SKILLS_DIR / "testing" / "references").glob("*.md")
        ):
            for span in re.findall(r"`([^`\n]+)`", ref.read_text()):
                if not re.match(r"^(apps|packages|infra|tests|scripts|\.github|\.claude|\.githooks)/[\w./-]+$", span):
                    continue  # commands, globs and brace lists are not checked here
                with self.subTest(ref=ref.name, path=span):
                    self.assertTrue((REPO_ROOT / span).exists(), f"{span} does not exist")

    def test_every_surface_the_risk_script_can_print_has_a_row_in_the_review_skill(self) -> None:
        script = (SKILLS_DIR / "work-issue" / "scripts" / "risk.py").read_text()
        surfaces = set(re.findall(r'^\s*\("([a-z]+)", "', script, re.MULTILINE)) | {"unreadable", "unlisted"}
        table = skill_text("risk-review")
        for s in sorted(surfaces):
            with self.subTest(s):
                self.assertRegex(table, rf"(?m)^\| {s} \|", f"no row for the surface {s}")
        for s in SURFACES_WITH_A_CHECKLIST:
            self.assertTrue((SKILLS_DIR / "risk-review" / "references" / f"{s}.md").is_file(), s)

    def test_the_merge_rule_in_work_issue_reads_the_gate_and_asks_on_high(self) -> None:
        # POLY-296: step 6 runs merge_gate.py, which runs risk.py on the head itself; its three answers are pinned in test_poly296_merge_gate.py
        text = skill_text("work-issue")
        merge = text.split("\n## 6. Merge\n", 1)[1].split("\n## 7.", 1)[0]
        self.assertIn("scripts/merge_gate.py <n>", merge)
        self.assertRegex(merge, r"\| `ask` \| The risk is high\. Ask the Principal")
        self.assertRegex(merge, r"\| `merge` \| `gh pr merge <n> --merge --delete-branch --match-head-commit ")
        self.assertIn("never a squash", merge)

    def test_the_scripts_start_and_print_their_usage(self) -> None:
        for rel in ("work-issue/scripts/risk.py", "work-issue/scripts/merge_gate.py", "testing/scripts/plant_fault.py"):
            with self.subTest(rel):
                r = subprocess.run([sys.executable, "-I", str(SKILLS_DIR / rel), "--help"], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertIn("usage:", r.stdout)


if __name__ == "__main__":
    unittest.main()
