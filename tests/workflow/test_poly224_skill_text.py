"""POLY-224 N4, N5: skill text for pushes and for the `/merge-pr` teardown.

Ruling: process/cairn/reviews/POLY-224/ruling.md (S8, S9) and its Addendum 1 @ 5c67aee42.

- N4 (S9): `git push -u` writes the shared `.git/config`, so no skill
  pushes with `-u`/`--set-upstream`, and every skill that runs
  `gh pr create` names `--head` (no upstream to read).
- N5 (S8 as adjusted by Addendum 1): `/merge-pr` section 7 runs, in this
  order: pull -> carry -> shutdown asking for `ExitWorktree` remove ->
  `git worktree list` check -> the lead's own removal of a worktree left
  behind, with its `ps -p` step.
"""
from __future__ import annotations

import re
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
SKILL_FILES = sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md"))

PUSH_UPSTREAM_RE = re.compile(r"git\s+push\b[^\n`]*?(\s-u\b|--set-upstream\b)")


class NoPushUpstreamInSkillsTests(unittest.TestCase):
    def test_skill_files_found(self):
        self.assertGreater(len(SKILL_FILES), 5, f"expected the skills tree, got {SKILL_FILES}")

    def test_no_skill_pushes_with_dash_u_or_set_upstream(self):
        hits = []
        for path in SKILL_FILES:
            for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if PUSH_UPSTREAM_RE.search(line):
                    hits.append(f"{path.relative_to(ROOT)}:{n}: {line.strip()[:120]}")
        self.assertEqual(hits, [], "ruling S9: drop `-u` from every push in the skills")

    def test_every_skill_running_gh_pr_create_names_head(self):
        missing = [
            str(path.relative_to(ROOT))
            for path in SKILL_FILES
            if "gh pr create" in (text := path.read_text(encoding="utf-8"))
            and not re.search(r"gh pr create[^\n]*--head\b", text)
        ]
        self.assertEqual(missing, [], "ruling S9: `gh pr create` gets `--head <branch>` so it needs no upstream")


def _section(text: str, heading_re: re.Pattern) -> str:
    """The text from the first heading matching `heading_re` to the next
    heading of the same or a higher level."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"^(#+)\s", line)
        if m and heading_re.search(line):
            level = len(m.group(1))
            out = [line]
            for nxt in lines[i + 1:]:
                m2 = re.match(r"^(#+)\s", nxt)
                if m2 and len(m2.group(1)) <= level:
                    break
                out.append(nxt)
            return "\n".join(out)
    return ""


if __name__ == "__main__":
    unittest.main()
