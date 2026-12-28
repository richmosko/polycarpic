"""POLY-286: when a pull request edits a design doc, and that doc PDFs are not committed.

Decided by the Principal on 2026-12-28: a design doc changes only when what it states changes, and its PDF is
rendered on request and never committed. These tests hold WORKFLOW and the closing skills to the two rules as text.
"""
from __future__ import annotations

import re
import subprocess
import unittest

from workflow_helpers import REPO_ROOT

SKILLS = REPO_ROOT / ".claude" / "skills"
DOCS = ("PRD", "ARCH", "SECURITY", "INFRA", "DESIGN")
EDIT_RULE = (
    "A pull request edits a design doc only when it changes a boundary, an invariant, a control or an accepted risk, "
    "or when the doc would otherwise state something false after the merge."
)
PDF_RULE = "Doc PDFs are rendered on request and never committed."


def skill(name: str) -> str:
    return (SKILLS / name / "SKILL.md").read_text()


class TheRules(unittest.TestCase):
    def test_workflow_states_both_rules_in_the_doc_header_section(self) -> None:
        text = (REPO_ROOT / "process" / "WORKFLOW.md").read_text()
        section = text.split("\n### Doc header: version, status, last updated\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn(EDIT_RULE, section)
        self.assertIn(PDF_RULE, section)
        self.assertNotIn("Each merged doc-update PR that changes substance bumps the minor", section)

    def test_work_issue_follows_both_rules(self) -> None:
        text = skill("work-issue")
        step5 = text.split("\n## 5. Pull request\n", 1)[1].split("\n## 6.", 1)[0]
        self.assertIn(EDIT_RULE, step5)
        self.assertIn("No PDF is rendered or committed for a pull request", step5)
        self.assertNotIn("commit the PDF", text)

    def test_no_closing_skill_tells_the_session_to_commit_a_pdf(self) -> None:
        for name in ("work-issue", "finish-feature", "finish-doc-update", "merge-pr", "export-doc"):
            with self.subTest(name):
                text = skill(name)
                self.assertNotRegex(text, r"git add[^\n]*\.pdf")
                self.assertNotRegex(text, r"(?i)commit the pdfs?\b(?! is| are)")
                self.assertNotIn("regenerate PDF artifacts", text)
                self.assertNotIn("Regenerate PDF artifacts", text)

    def test_the_two_finish_skills_say_why_there_is_no_pdf_step(self) -> None:
        for name in ("finish-feature", "finish-doc-update"):
            with self.subTest(name):
                self.assertIn(PDF_RULE, skill(name))

    def test_the_two_finish_skills_state_the_doc_edit_rule(self) -> None:
        for name in ("finish-feature", "finish-doc-update"):
            with self.subTest(name):
                self.assertIn(EDIT_RULE, skill(name))

    def test_export_doc_renders_on_request_and_never_commits(self) -> None:
        text = skill("export-doc")
        self.assertIn(PDF_RULE, text)
        self.assertNotIn("Committing PDFs is optional", text)
        self.assertNotIn("or to commit the PDFs", text)


class TheRepository(unittest.TestCase):
    def test_doc_pdfs_are_ignored(self) -> None:
        lines = (REPO_ROOT / ".gitignore").read_text().splitlines()
        self.assertIn("docs/*/*.pdf", lines)

    def test_no_doc_pdf_is_tracked(self) -> None:
        r = subprocess.run(["git", "ls-tree", "-r", "--name-only", "HEAD", "docs"], cwd=REPO_ROOT, capture_output=True, text=True, check=True)
        tracked = [p for p in r.stdout.splitlines() if re.fullmatch(r"docs/[^/]+/[^/]+\.pdf", p)]
        self.assertEqual(tracked, [])

    def test_the_render_and_fetch_tools_stay(self) -> None:
        # control: the decision removes the committed files, not the way to make one
        for rel in ("scripts/export-pdf.sh", "scripts/pdf-fetch.sh", ".github/workflows/pdf.yml"):
            self.assertTrue((REPO_ROOT / rel).is_file(), rel)


if __name__ == "__main__":
    unittest.main()
