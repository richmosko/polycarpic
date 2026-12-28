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
                self.assertEqual(len(re.findall(r"^\d+\. ", body, re.M)), 5, f"{s} does not have five questions")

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

    def test_the_skill_holds_its_hard_rules(self) -> None:
        text = SKILL.read_text()
        for sentence in (
            "You change nothing and run nothing.",
            "A changed path with no control is not automatically safe: say that it has none.",
            "A change that makes an accepted risk larger, or adds a risk nobody accepted, is a blocking finding.",
            "A new or changed R-n row in the range is always a finding:",
            "New surface with no entry is a finding.",
            "A promise the code does not keep is a blocking finding.",
            "In your own answer, never write a `NAME=value` secret shape, real or from a fixture:",
            "An accepted risk is never widened under an earlier signature.",
        ):
            with self.subTest(sentence):
                self.assertIn(sentence, text)

    def controls_at(self, name: str) -> list[tuple[str, int]]:
        # the skill's awk line, run on the real document, with its blank filled
        import subprocess
        line = [l for l in SKILL.read_text().splitlines() if l.strip().startswith("`awk ")]
        self.assertEqual(len(line), 1)
        cmd = line[0].strip().strip("`").replace("<folder or file name>", name)
        out = subprocess.run(cmd, shell=True, cwd=REPO_ROOT, capture_output=True, text=True, check=True).stdout
        hits = []
        for hit in out.strip().splitlines():
            self.assertRegex(hit, r"^C-\d+ line \d+$")
            hits.append((hit.split()[0], int(hit.split()[2])))
        return hits

    def test_the_search_for_controls_at_a_path_names_the_right_control(self) -> None:
        ids = [c for c, _ in self.controls_at("routing")]
        self.assertIn("C-87", ids)
        self.assertIn("C-84", ids)
        self.assertNotIn("C-01", ids)

    def test_the_search_for_controls_stays_inside_the_catalog(self) -> None:
        doc = (REPO_ROOT / "docs" / "SECURITY" / "index.html").read_text().splitlines()
        start = next(i for i, l in enumerate(doc, 1) if 'id="controls"' in l)
        end = next(i for i, l in enumerate(doc, 1) if i > start and "<section " in l)
        inside = [i for i, l in enumerate(doc, 1) if start < i < end and "Lives at" in l]
        self.assertLess(len(inside), sum("Lives at" in l for l in doc), "the document no longer has a hit outside the catalog")
        self.assertEqual([n for _, n in self.controls_at(".")], inside)

    def test_the_skill_carries_the_answer_shape_itself(self) -> None:
        text = SKILL.read_text()
        for line in ("BLOCKING  ", "NOTE      ", "Controls read: ", "Accepted risks: ", "Not checked: "):
            self.assertIn(line, text)


class TheRule(unittest.TestCase):
    def test_risk_review_starts_the_second_reviewer_for_a_high_change_on_a_security_surface(self) -> None:
        self.assertIn(
            "When the answer is `high` and names the auth, tenancy, ledger, migrations, secrets or imports surface, or lists a path "
            "under `docs/SECURITY/`, start a second reviewer in the same message: the same agent type, on Fable whatever model the "
            "session or an earlier reviewer ran on, given only "
            "`.claude/skills/security-read/assets/security-brief.md` with its blanks filled. It reads the change against SECURITY, "
            "not against the checklists here. Neither reviewer is shown the other's answer.", author_steps())

    def test_the_first_reviewer_has_no_edit_tools_so_neither_has_the_second(self) -> None:
        self.assertIn("Start one reviewer in a fresh context: the `Plan` agent type, which has no edit tools.", author_steps())

    def test_after_a_fix_every_reviewer_reads_again_and_a_stale_read_does_not_count(self) -> None:
        self.assertIn(
            "A fix is a new sha, and every reviewer that read the change reads the range from the sha it last read, whichever of "
            "them raised the finding. A read counts at the merge question only when its sha is the head, or "
            "`python3 -I .claude/skills/work-issue/scripts/risk.py --base <that sha>` prints `low`.", author_steps())

    def test_the_merge_step_itself_refuses_a_stale_read(self) -> None:
        text = (SKILLS / "work-issue" / "SKILL.md").read_text()
        merge = text.split("\n## 6. Merge\n", 1)[1].split("\n## ", 1)[0]
        # POLY-296: the check itself is merge_gate.py's (test_poly296_merge_gate.py: each read is checked on its own); the step says what follows a refusal
        self.assertIn("python3 -I .claude/skills/work-issue/scripts/merge_gate.py <n>", merge)
        self.assertIn("A reviewer whose read is older than a change that is not low reads again first.", merge)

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
