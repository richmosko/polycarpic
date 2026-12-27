"""POLY-280: until the second security reviewer exists (POLY-293), a high change on a security surface also gets seceng's read.

The rule is text the lead follows at the review step, so this test holds the sentence whole in the risk-review skill.
POLY-293 removes the sentence and this file together.
"""
from __future__ import annotations

import unittest

from workflow_helpers import REPO_ROOT

SENTENCE = (
    "Until POLY-293 lands: when the answer is `high` and names the auth, tenancy, ledger or migrations surface, also start the "
    "`seceng` agent, on the same model as the reviewer of a `high` change, with the same brief and the instruction to edit, commit "
    "and push nothing; record its read, and the model it ran on, in `review.md` before the merge question "
    "(`process/DECISIONS.md`, 2026-12-27)."
)


class InterimSecurityRead(unittest.TestCase):
    def test_the_author_steps_hold_the_interim_rule_whole(self) -> None:
        text = (REPO_ROOT / ".claude" / "skills" / "risk-review" / "SKILL.md").read_text()
        author = text.split("\n## If you are the author\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn(SENTENCE, author)

    def test_the_decision_names_the_same_four_surfaces(self) -> None:
        ledger = (REPO_ROOT / "process" / "DECISIONS.md").read_text()
        entry = ledger.split("\n### 2026-12-27 — Convert fully to the single-session skills flow (POLY-280)\n", 1)[1].split("\n### ", 1)[0]
        self.assertIn("the auth, tenancy, ledger or migrations surface", entry)
        self.assertIn("Until POLY-293 lands, such a change also gets a read by the `seceng` agent", entry)


if __name__ == "__main__":
    unittest.main()
