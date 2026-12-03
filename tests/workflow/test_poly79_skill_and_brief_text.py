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


class LeadCommitsFromMainCheckoutTests(unittest.TestCase):
    def check(self, rel):
        text = read(rel)
        self.assertRegex(text, r"(?is)lead[^.\n]{0,80}commits?[^.\n]{0,80}main checkout|commits?[^.\n]{0,80}from the main checkout",
                         f"{rel} must say the lead commits from the main checkout")
        self.assertRegex(text, r"git -C <worktree>[^\n]{0,200}(identity|does not count|not the main checkout)",
                         f"{rel} must say `git -C <worktree>` takes that worktree's identity and does not count")

    def test_merge_pr_says_it(self):
        self.check(".claude/skills/merge-pr/SKILL.md")

    def test_finish_feature_says_it(self):
        self.check(".claude/skills/finish-feature/SKILL.md")


class GitNameIsTheRoleNameTests(unittest.TestCase):
    def test_workflow_states_the_rule_with_the_suffix_exception(self):
        text = read("process/WORKFLOW.md")
        m = re.search(r"(?is)(user\.name[^\n]{0,300}role name|role name[^\n]{0,300}user\.name)", text)
        self.assertIsNotNone(m, "WORKFLOW.md must say a teammate's git user.name is its role name")
        window = text[max(0, m.start() - 400): m.end() + 400]
        self.assertRegex(window, r"(?i)suffix", "the rule must say a suffix lives only in the mailbox name")
        self.assertRegex(window, r"(?i)mailbox")

    def test_start_feature_spawn_text_does_not_suggest_a_suffixed_git_name(self):
        text = read(".claude/skills/start-feature/SKILL.md")
        for line in text.splitlines():
            if "user.name" in line:
                self.assertNotRegex(line, r"-<?(loop|id|n|\d+)>?", f"a suffixed git name in: {line.strip()}")


if __name__ == "__main__":
    unittest.main()
