"""POLY-224 N4, N4a, N5: skill and WORKFLOW text for the shell sandbox.

Ruling: process/cairn/reviews/POLY-224/ruling.md (S7, S8, S9) and its
Addendum 1 @ 5c67aee42. The text must work with the sandbox off (today)
and on.

- N4 (S9): `git push -u` writes the shared `.git/config`, a protected
  path, so no skill pushes with `-u`/`--set-upstream`, and every skill
  that runs `gh pr create` names `--head` (no upstream to read).
- N4a (S7, criterion 7): WORKFLOW names the sandbox in its own section,
  and that section says a staging read is a `!` command (ssh is
  refused in the sandbox) and names the Docker limit.
- N5 (S8 as adjusted by Addendum 1): `/merge-pr` section 7 runs, in this
  order: pull -> carry -> shutdown asking for `ExitWorktree` remove ->
  `git worktree list` check -> the lead's own removal of a worktree left
  behind, with its `ps -p` step -> a `!` command on a refusal.
"""
from __future__ import annotations

import re
import unittest

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
SKILL_FILES = sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md"))
WORKFLOW = ROOT / "process" / "WORKFLOW.md"
MERGE_PR = ROOT / ".claude" / "skills" / "merge-pr" / "SKILL.md"

PUSH_UPSTREAM_RE = re.compile(r"git\s+push\b[^\n`]*?(\s-u\b|--set-upstream\b)")
BANG_RE = re.compile(r"`!`|`!\s|\"!\s|!\s?command|! command", re.IGNORECASE)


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


class WorkflowNamesTheSandboxTests(unittest.TestCase):
    def _sandbox_section(self) -> str:
        section = _section(WORKFLOW.read_text(encoding="utf-8"), re.compile(r"sandbox", re.IGNORECASE))
        self.assertTrue(section, "expected a heading naming the sandbox in process/WORKFLOW.md (criterion 7)")
        return section

    def test_staging_read_is_a_bang_command(self):
        section = self._sandbox_section()
        self.assertRegex(section, re.compile(r"staging", re.IGNORECASE))
        self.assertRegex(section, re.compile(r"\bssh\b"))
        self.assertRegex(section, BANG_RE, "ruling S7: a staging read is a `!` command the Principal pastes")

    def test_section_names_the_docker_limit(self):
        self.assertRegex(self._sandbox_section(), re.compile(r"Docker"), "criterion 7: WORKFLOW names the Docker limit")


class MergePrTeardownOrderTests(unittest.TestCase):
    def _section7(self) -> str:
        section = _section(MERGE_PR.read_text(encoding="utf-8"), re.compile(r"^###\s+7\."))
        self.assertTrue(section, "expected `### 7.` in .claude/skills/merge-pr/SKILL.md")
        return section

    def _first(self, section: str, pattern: str, what: str) -> int:
        m = re.search(pattern, section)
        self.assertIsNotNone(m, f"expected {what} in /merge-pr section 7 -- got: {section!r}")
        return m.start()

    def test_steps_run_in_the_ruled_order(self):
        s = self._section7()
        order = [
            (self._first(s, r"(?i)\bpull", "the lead's pull of the feature branch"), "pull"),
            (self._first(s, r"carry_agent_memory\.py", "the memory carry"), "carry"),
            (self._first(s, r"ExitWorktree", "the shutdown asking for `ExitWorktree`"), "ExitWorktree"),
            (self._first(s, r"git worktree list", "the `git worktree list` check"), "git worktree list"),
            (self._first(s, r"ps -p", "the lead's own removal with its `ps -p` step"), "ps -p"),
        ]
        names = [name for _, name in sorted(order)]
        self.assertEqual(names, [name for _, name in order], f"ruled order broken -- found {names}")

    def test_exit_worktree_asks_for_remove(self):
        s = self._section7()
        idx = self._first(s, r"ExitWorktree", "`ExitWorktree`")
        self.assertRegex(s[idx:idx + 200], r"remove", "the shutdown asks for `ExitWorktree` with `action: \"remove\"`")

    def test_a_refused_removal_becomes_a_bang_command_after_the_ps_step(self):
        s = self._section7()
        ps_idx = self._first(s, r"ps -p", "`ps -p`")
        self.assertRegex(s[ps_idx:], BANG_RE, "Addendum 1: a refused removal step is handed to the Principal as a `!` command")

    def test_force_and_capital_d_still_wait_for_the_principal(self):
        s = self._section7()
        self.assertRegex(s, r"-D", "a branch that needs `-D` waits for the Principal's word")
        self.assertRegex(s, r"--force", "Addendum 1: never `--force` without the Principal's word")


if __name__ == "__main__":
    unittest.main()
