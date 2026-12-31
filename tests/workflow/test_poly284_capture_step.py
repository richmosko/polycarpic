"""POLY-284: work-issue ends by adding a corrected mistake to the right skill."""
import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SKILL = REPO_ROOT / ".claude" / "skills" / "work-issue" / "SKILL.md"


def section(text, heading):
    m = re.search(rf"^## {re.escape(heading)}\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    return m.group(1) if m else ""


class CaptureStep(unittest.TestCase):
    def setUp(self):
        self.text = SKILL.read_text(encoding="utf-8")
        self.capture = section(self.text, "8. Capture")

    def test_capture_is_the_last_numbered_step(self):
        steps = re.findall(r"^## (\d+)\. ", self.text, re.M)
        self.assertEqual(steps[-1], "8", "the last numbered step")
        self.assertTrue(self.capture, "a Capture step")

    def test_a_first_mistake_goes_into_the_skill_that_should_have_prevented_it(self):
        self.assertRegex(self.capture, r"each mistake you had to correct", "what is captured")
        self.assertRegex(
            self.capture,
            r"\*\*First time:\*\* add one line to the Gotchas of the skill that should have prevented it",
            "where a first mistake goes",
        )

    def test_a_repeated_mistake_becomes_a_check(self):
        self.assertRegex(self.capture, r"\*\*Second time\*\*[^\n]*becomes a script or a CI check", "a repeat")

    def test_no_step_sends_a_lesson_to_a_memory_file(self):
        self.assertNotRegex(self.capture, r"(?i)memory", "the capture step names no memory store")


if __name__ == "__main__":
    unittest.main()
