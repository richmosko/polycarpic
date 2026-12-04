"""POLY-184 A4, skill text (record-format.md, seceng S14 and F8): /finish-feature skips ONLY the cairn Python suite, and only through the reader
`scripts/cairn/pre_pr_record.py check`, passing the root-form command string it would itself run. The JS suite, svelte-check and the dist/ freshness
check stay unconditional. Text checks on the load-bearing words, as the other tests of this directory do.
"""
from __future__ import annotations

import re
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
SKILL = ROOT / ".claude" / "skills" / "finish-feature" / "SKILL.md"
CMD = "python3 scripts/cairn/run_tests.py --gate finish"


class FinishFeatureSkipTests(unittest.TestCase):
    def setUp(self):
        self.text = SKILL.read_text(encoding="utf-8")

    def test_the_gate_runs_the_suite_in_the_root_form(self):
        # F8: one command string for the writer, the reader and the skill. The old `( cd scripts/cairn && python3 run_tests.py --gate finish )` is gone.
        self.assertIn(CMD, self.text)
        self.assertNotRegex(self.text, r"cd scripts/cairn\s*&&\s*python3 run_tests\.py")

    def test_the_skip_goes_through_the_reader_with_that_same_string(self):
        self.assertRegex(self.text, r"pre_pr_record\.py\s+check\s+--command\s+[\"']?" + re.escape(CMD))

    def test_the_skip_line_is_printed(self):
        self.assertRegex(self.text, r"cairn suite skipped: pre-pr green on")

    def test_a_refused_check_still_runs_the_suite_and_a_red_suite_still_blocks(self):
        self.assertIn("GATE FAIL: cairn Python suite is red", self.text)
        self.assertIn("pre_pr_record.py", self.text)
        i = self.text.index("pre_pr_record.py")
        self.assertIn(CMD, self.text[i:], "the suite command appears after the reader (it runs when the reader refuses)")

    def test_only_the_python_suite_is_skippable(self):
        # the other suites and checks are written after the reader and carry no reference to it
        head, _, tail = self.text.partition("pre_pr_record.py")
        self.assertTrue(tail, "no reader call")
        rest = tail[tail.index("GATE FAIL: cairn Python suite is red"):]
        for needle in ("node --test", "svelte-check", "check_dist_freshness.py"):
            self.assertIn(needle, rest, f"{needle} must still run after the Python-suite step")
        for needle in ("node --test", "svelte-check", "check_dist_freshness.py"):
            i = rest.index(needle)
            self.assertNotRegex(rest[max(0, i - 200):i], r"(?i)skipp?(ed)?\b[^\n]*pre-pr|pre_pr_record", f"{needle} must not be behind the pre-pr skip")


if __name__ == "__main__":
    unittest.main()
