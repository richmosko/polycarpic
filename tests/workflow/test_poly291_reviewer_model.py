"""POLY-291: the review of a high-risk change runs on the most capable model, whatever the session's own.

The Agent tool takes the model from the agent's definition, or from the session, unless the spawn names one. So the rule lives in the
text that tells the lead how to spawn: the risk-review skill for a single-session loop, WORKFLOW and /start-feature for a roster loop.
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

    def test_a_full_roster_loop_starts_architect_and_seceng_on_fable(self) -> None:
        wf = (REPO_ROOT / "process" / "WORKFLOW.md").read_text()
        tiers = wf.split("\n#### Loop tiers (sized to risk)\n", 1)[1].split("\n### ", 1)[0]
        self.assertIn(
            "The lead spawns `architect` and `seceng` with `model: \"fable\"` in a Full loop, whatever model the session runs on and "
            "whatever their agent files say; in a Standard or Light loop no model is named and each agent runs on its own file's model.", tiers)
        start = (SKILLS_DIR / "start-feature" / "SKILL.md").read_text()
        spawn = start.split("\n### 6. Spawn the Implement team\n", 1)[1].split("\n### 7.", 1)[0]
        self.assertIn(
            "- In a Full-tier loop, spawn `architect` and `seceng` with `model: \"fable\"` (WORKFLOW → Loop tiers). "
            "In every other tier name no model.\n", spawn)
        self.assertEqual(spawn.count(MODEL), 1)

    def test_a_loop_that_rises_to_full_gets_fresh_reviewers_on_fable(self) -> None:
        # The model is fixed at the spawn: a Standard loop's architect on Opus would otherwise review the Full path.
        wf = (REPO_ROOT / "process" / "WORKFLOW.md").read_text()
        tiers = wf.split("\n#### Loop tiers (sized to risk)\n", 1)[1].split("\n### ", 1)[0]
        rise = next((ln for ln in tiers.splitlines() if ln.startswith("- **A loop that rises to Full")), "")
        self.assertIn("already running on another model does not review the Full path", rise)
        self.assertIn("the lead starts a fresh `architect` and `seceng` with `model: \"fable\"`", rise)
        # a fresh reviewer that read only the commits since the rise would miss what the first one passed
        self.assertIn("each reads the range from the loop's base", rise)

    def test_the_session_wide_override_is_left_unset_for_these_reviews(self) -> None:
        wf = (REPO_ROOT / "process" / "WORKFLOW.md").read_text()
        section = wf.split("\n### Global override (one-shot sessions)\n", 1)[1].split("\n### ", 1)[0]
        self.assertIn("Leave it unset in a session that runs a Full loop or reviews a `high` change", section)

    def test_no_agent_file_is_pinned_to_fable(self) -> None:
        # The rule is per loop. A pin in an agent file would put every Standard and Light loop on the costliest model too.
        files = sorted((REPO_ROOT / ".claude" / "agents").glob("*.md"))
        self.assertGreaterEqual(len(files), 11)
        for f in files:
            head = f.read_text().split("\n---\n", 1)[0]
            self.assertNotRegex(head, r"(?im)^model:.*fable", f.name)
        # the check bites on the spellings a pin could take
        for pin in ("model: fable", 'model: "fable"', "model: Fable", "model: claude-fable-5-2"):
            self.assertRegex(pin, r"(?im)^model:.*fable")


if __name__ == "__main__":
    unittest.main()
