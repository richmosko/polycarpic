"""POLY-143 seceng condition 10: the gate class decides which tests run, never whether seceng reviews.

process/WORKFLOW.md must carry the clause. The matcher is shown to fail on text without it
(a fixture copy with the clause removed), so the check cannot pass vacuously.
"""
from __future__ import annotations

import re
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
CLAUSE = re.compile(
    r"The gate class does not decide the security review:[^\n]{0,200}?"
    r"(auth|data flow|secrets|third-party)[^\n]{0,200}?seceng's review whatever its class",
    re.I,
)


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class GateClassSecurityReviewTests(unittest.TestCase):
    def test_workflow_carries_the_clause(self):
        self.assertRegex(read("process/WORKFLOW.md"), CLAUSE,
                         "process/WORKFLOW.md must say the gate class does not decide the security review")

    def test_clause_names_auth_data_flow_secrets_and_integrations(self):
        m = CLAUSE.search(read("process/WORKFLOW.md"))
        self.assertIsNotNone(m)
        for word in ("auth", "data flow", "secrets", "third-party integration"):
            self.assertIn(word, m.group(0), f"the clause must name {word!r}")

    def test_matcher_fails_without_the_clause(self):
        text = read("process/WORKFLOW.md")
        stripped = "\n".join(l for l in text.splitlines() if "does not decide the security review" not in l)
        self.assertNotEqual(stripped, text)
        self.assertIsNone(CLAUSE.search(stripped))
        weakened = text.replace("seceng's review whatever its class", "seceng's review when light")
        self.assertIsNone(CLAUSE.search(weakened))


if __name__ == "__main__":
    unittest.main()
