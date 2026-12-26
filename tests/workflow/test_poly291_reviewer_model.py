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
        line = next((ln for ln in author.splitlines() if MODEL in ln), "")
        self.assertTrue(line, "the author's steps never name the reviewer's model")
        self.assertIn("`high`", line)
        self.assertIn("whatever model the session runs on", line)
        # a `reviewed` change keeps the session's model: the rule must not read as "every reviewer"
        self.assertRegex(line, r"`reviewed` change[^.]*session's model")

    def test_a_full_roster_loop_starts_architect_and_seceng_on_fable(self) -> None:
        wf = (REPO_ROOT / "process" / "WORKFLOW.md").read_text()
        tiers = wf.split("\n#### Loop tiers (sized to risk)\n", 1)[1].split("\n### ", 1)[0]
        line = next((ln for ln in tiers.splitlines() if MODEL in ln), "")
        self.assertTrue(line, "the tier rules never name the reviewers' model")
        for word in ("Full", "`architect`", "`seceng`", "Standard", "Light"):
            self.assertIn(word, line)
        start = (SKILLS_DIR / "start-feature" / "SKILL.md").read_text()
        spawn = start.split("\n### 6. Spawn the Implement team\n", 1)[1].split("\n### 7.", 1)[0]
        self.assertIn(MODEL, spawn)
        self.assertIn("Full", spawn)

    def test_no_agent_file_is_pinned_to_fable(self) -> None:
        # The rule is per loop. A pin in an agent file would put every Standard and Light loop on the costliest model too.
        for f in sorted((REPO_ROOT / ".claude" / "agents").glob("*.md")):
            head = f.read_text().split("\n---\n", 1)[0]
            self.assertNotIn("model: fable", head, f.name)


if __name__ == "__main__":
    unittest.main()
