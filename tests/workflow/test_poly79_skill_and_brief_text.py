"""POLY-79 ruling Q4.3 and the git-name rule (79h): the lead commits only from
the main checkout (`git -C <worktree>` does not count), and a teammate's git
`user.name` is its role name exactly, a suffix living only in the mailbox name.

Text checks on the skills and WORKFLOW.md; each asserts the load-bearing words,
not a sentence.
"""
from __future__ import annotations

import re
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class GitNameIsTheRoleNameTests(unittest.TestCase):
    def test_workflow_states_the_rule_with_the_suffix_exception(self):
        text = read("process/WORKFLOW.md")
        m = re.search(r"(?is)(user\.name[^\n]{0,300}role name|role name[^\n]{0,300}user\.name)", text)
        self.assertIsNotNone(m, "WORKFLOW.md must say a teammate's git user.name is its role name")
        window = text[max(0, m.start() - 400): m.end() + 400]
        self.assertRegex(window, r"(?i)suffix", "the rule must say a suffix lives only in the mailbox name")
        self.assertRegex(window, r"(?i)mailbox")


if __name__ == "__main__":
    unittest.main()
