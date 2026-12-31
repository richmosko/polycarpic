"""POLY-291: the review of a high-risk change runs on the most capable model, whatever the session's own.

The Agent tool takes the model from the agent's definition, or from the session, unless the spawn names one. So the rule lives in the
text that tells the lead how to spawn: the risk-review skill.
These tests read that text.
"""
from __future__ import annotations

import unittest

from workflow_helpers import REPO_ROOT

SKILLS_DIR = REPO_ROOT / ".claude" / "skills"
MODEL = '`model: "fable"`'


class ReviewerModel(unittest.TestCase):
    def test_the_pilot_reviewer_of_a_high_change_is_started_on_fable(self) -> None:
        text = (SKILLS_DIR / "risk-review" / "SKILL.md").read_text()
        author = text.split("\n## If you are the author\n", 1)[1].split("\n## ", 1)[0]
        # the sentence whole: a looser match let "every reviewer" and "ignoring the session's model" through
        self.assertIn(
            "When the risk script answered `high`, start it with `model: \"fable\"`, whatever model the session runs on; "
            "for a `reviewed` change, name no model, so it keeps the session's model.", author)
        self.assertEqual(author.count(MODEL), 1)


    def test_the_session_wide_override_is_left_unset_for_these_reviews(self) -> None:
        text = (SKILLS_DIR / "risk-review" / "SKILL.md").read_text()
        author = text.split("\n## If you are the author\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn("Leave `CLAUDE_CODE_SUBAGENT_MODEL` unset in a session that reviews a `high` change: set, it overrides the "
                      "model named at the spawn.", author, "override sentence")

    def test_a_change_that_turns_high_gets_a_fresh_reviewer_on_fable_from_the_base(self) -> None:
        # The model is fixed at the spawn: a reviewer started for a `reviewed` change runs on the session's model.
        text = (SKILLS_DIR / "risk-review" / "SKILL.md").read_text()
        author = text.split("\n## If you are the author\n", 1)[1].split("\n## ", 1)[0]
        self.assertIn("**A change that turns `high` after a reviewer read it as `reviewed` gets a fresh reviewer on Fable, "
                      "which reads the range from the branch's base.**", author, "rise sentence")
        # a fresh reviewer that read only the commits since the rise would miss what the first one passed
        self.assertIn("the earlier reviewer does not review the high path, and its read does not count for it", author, "earlier read")

    def test_no_agent_file_is_pinned_to_fable(self) -> None:
        # The rule is per review. A pin in a backup agent file would put every use of it on the costliest model.
        files = sorted((REPO_ROOT / ".claude" / "agents").glob("*.md"))
        self.assertGreaterEqual(len(files), 10)
        for f in files:
            head = f.read_text().split("\n---\n", 1)[0]
            self.assertNotRegex(head, r"(?im)^model:.*fable", f.name)
        # the check bites on the spellings a pin could take
        for pin in ("model: fable", 'model: "fable"', "model: Fable", "model: claude-fable-5-2"):
            self.assertRegex(pin, r"(?im)^model:.*fable")


if __name__ == "__main__":
    unittest.main()
