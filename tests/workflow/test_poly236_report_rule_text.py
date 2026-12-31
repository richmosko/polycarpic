"""POLY-236 ruling (process/cairn/reviews/POLY-236/ruling.md): a teammate's
closing text IS its report to the lead, the lead takes fewer steps, and a
helper does the routine work.

Quoted text is held word for word; the old rule's phrases must be gone from
every tracked instruction.
"""
from __future__ import annotations

import re
import subprocess
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
AGENTS_DIR = ROOT / ".claude" / "agents"


OLD_RULE = [
    r"500 characters of closing text",
    r"never more than 500",
    r"closing-text rule",
    r"reaches no one",
    r"idle notification is not a report",
    r"last text of your turn is not a report",
    r"Address reports to the `teammate_id`",
    r"Your communication primitive is",
    r"team-lead with `SendMessage`",
    r"`SendMessage` the lead\b",
    r"`SendMessage` to the team-lead",
    r"Delivery is a message",
    r"completion via `SendMessage` to the lead",
    r"Report EXACTLY ONCE\*\* via `SendMessage`",
    r"One report per turn, sha-first, ≤ 8 lines; the turn ends on the report",
]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def agent_files():
    return sorted(AGENTS_DIR.glob("*.md"))


class OldRuleIsGoneTests(unittest.TestCase):
    def test_no_tracked_instruction_holds_the_old_rule(self):
        files = subprocess.run(
            ["git", "ls-files", ".claude", "process/WORKFLOW.md", "CLAUDE.md"],
            cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        self.assertIn("CLAUDE.md", files)
        hits = [f"{rel}: {pat}" for rel in files for pat in OLD_RULE
                if re.search(pat, read(rel), re.I)]
        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
