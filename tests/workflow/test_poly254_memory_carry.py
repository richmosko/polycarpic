"""POLY-254 (teammate memory writes refused). The lead's plan on the issue
(route (a), confirmed by the Principal 2026-12-20): a teammate saves a
memory in its own worktree's `.claude/agent-memory/<role>/`; the lead
carries it to the main checkout at teardown (`/merge-pr` step 7). The
main checkout's shared folder stays refused to teammates.

Seam (qa proposal to implementation-lead-254; change it here and in the
build together):

  python3 .claude/skills/merge-pr/carry_agent_memory.py <worktree-root> <main-root>

stdlib only, under `.claude/` so the cairn CI job's path filter runs this
file when the script changes. For each regular file
`<worktree>/.claude/agent-memory/<role>/<name>.md` other than
`MEMORY.md`:
  - copy it to `<main>/.claude/agent-memory/<role>/<name>.md` (role dir
    created when missing);
  - a main file of the same name with DIFFERENT bytes is never
    overwritten: exit non-zero naming it (the lead merges by hand);
    identical bytes are a no-op;
  - a symlink is never followed or copied (exit non-zero naming it);
  - append the worktree index's line for that file to the main
    `MEMORY.md` only when the main index does not already link
    `(<name>.md)`; when the worktree index has no line for it, append
    `- [<frontmatter name>](<name>.md) — <frontmatter description>`.
The main `MEMORY.md` is never replaced: its prior bytes stay a prefix.
The worktree `MEMORY.md` itself is never copied. A worktree with no
`.claude/agent-memory/` is a no-op, exit 0.

The trial class builds a real git repo + `git worktree add`, writes a
memory in the worktree copy, runs the carry, removes the worktree as
step 7.3 does, and shows the memory survives in the main folder and
index (POLY-254 criterion 5).

Protocol tests: the shared WORKTREE PROTOCOL block in every
`.claude/agents/*.md` names the route and the never-retry-from-the-shell
rule (criteria 2 and 3), and `/merge-pr` step 7 calls the script
(criterion 4).
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import workflow_helpers

REPO_ROOT = workflow_helpers.REPO_ROOT
SCRIPT = REPO_ROOT / ".claude" / "skills" / "merge-pr" / "carry_agent_memory.py"
MERGE_PR = REPO_ROOT / ".claude" / "skills" / "merge-pr" / "SKILL.md"
AGENTS_DIR = REPO_ROOT / ".claude" / "agents"
AGENT_FILES = sorted(AGENTS_DIR.glob("*.md"))

BLOCK_RE = re.compile(
    re.escape("<!-- WORKTREE PROTOCOL (shared, do not edit per-file) -->")
    + r"(.*?)"
    + re.escape("<!-- END WORKTREE PROTOCOL -->"),
    re.DOTALL,
)

ROLE = "qa-engineer"
MAIN_INDEX_BEFORE = "- [Old lesson](old-lesson.md) — a lesson already in the shared index\n"
OLD_LESSON = "---\nname: old-lesson\ndescription: already shared\nmetadata:\n  type: feedback\n---\n\nold body\n"
NEW_LESSON = (
    "---\nname: new-lesson\ndescription: learned in the worktree\nmetadata:\n  type: feedback\n---\n\n"
    "new body\n"
)
NEW_LINE = "- [New lesson](new-lesson.md) — learned in the worktree"


def mem_dir(root: Path) -> Path:
    return root / ".claude" / "agent-memory" / ROLE


def run_carry(worktree: Path, main: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), str(worktree), str(main)],
        capture_output=True, text=True, timeout=60,
    )


def git(cwd: Path, *args: str) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    env.update({
        "GIT_AUTHOR_NAME": "qa-engineer", "GIT_AUTHOR_EMAIL": "qa-engineer@agents.polycarpic.local",
        "GIT_COMMITTER_NAME": "qa-engineer", "GIT_COMMITTER_EMAIL": "qa-engineer@agents.polycarpic.local",
        "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
    })
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, env=env, timeout=60, check=True)


class CarryScriptExistsTests(unittest.TestCase):
    def test_the_carry_script_exists(self):
        self.assertTrue(SCRIPT.is_file(), f"expected the teardown carry script at {SCRIPT}")


class _Fixture(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        base = Path(self._tmp.name)
        self.main = base / "main"
        self.wt = base / "wt"
        mem_dir(self.main).mkdir(parents=True)
        mem_dir(self.wt).mkdir(parents=True)
        (mem_dir(self.main) / "old-lesson.md").write_text(OLD_LESSON, encoding="utf-8")
        (mem_dir(self.main) / "MEMORY.md").write_text(MAIN_INDEX_BEFORE, encoding="utf-8")

    def tearDown(self):
        self._tmp.cleanup()

    def carry_ok(self) -> subprocess.CompletedProcess:
        self.assertTrue(SCRIPT.is_file(), f"no carry script at {SCRIPT}")
        result = run_carry(self.wt, self.main)
        self.assertEqual(result.returncode, 0, f"carry failed: {result.stdout}{result.stderr}")
        return result

    def main_index(self) -> str:
        return (mem_dir(self.main) / "MEMORY.md").read_text(encoding="utf-8")


class CarryTests(_Fixture):
    def test_a_new_memory_is_copied_byte_for_byte(self):
        (mem_dir(self.wt) / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        (mem_dir(self.wt) / "MEMORY.md").write_text(NEW_LINE + "\n", encoding="utf-8")
        self.carry_ok()
        self.assertEqual((mem_dir(self.main) / "new-lesson.md").read_text(encoding="utf-8"), NEW_LESSON)

    def test_the_main_index_keeps_its_bytes_and_gains_the_line_once(self):
        (mem_dir(self.wt) / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        (mem_dir(self.wt) / "MEMORY.md").write_text(NEW_LINE + "\n", encoding="utf-8")
        self.carry_ok()
        index = self.main_index()
        self.assertTrue(index.startswith(MAIN_INDEX_BEFORE), f"main index lost its prior bytes: {index!r}")
        self.assertEqual(index.count("(new-lesson.md)"), 1, f"new line not indexed exactly once: {index!r}")
        self.assertIn(NEW_LINE, index)
        # A second carry (a re-run of teardown) changes nothing.
        self.carry_ok()
        self.assertEqual(self.main_index(), index)

    def test_the_worktree_index_is_never_copied_over_the_main_index(self):
        # The worktree index holds only this loop's lines, and repeats a line
        # for a file main already lists: a copy would drop old-lesson's entry
        # or duplicate it.
        (mem_dir(self.wt) / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        wt_index = NEW_LINE + "\n- [Old lesson](old-lesson.md) — a worktree's restatement\n"
        (mem_dir(self.wt) / "MEMORY.md").write_text(wt_index, encoding="utf-8")
        self.carry_ok()
        index = self.main_index()
        self.assertNotEqual(index, wt_index)
        self.assertTrue(index.startswith(MAIN_INDEX_BEFORE))
        self.assertEqual(index.count("(old-lesson.md)"), 1, f"old-lesson indexed twice: {index!r}")
        self.assertNotIn("a worktree's restatement", index)

    def test_a_memory_with_no_worktree_index_line_is_indexed_from_its_frontmatter(self):
        (mem_dir(self.wt) / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        self.carry_ok()
        index = self.main_index()
        self.assertTrue(index.startswith(MAIN_INDEX_BEFORE))
        line = [ln for ln in index.splitlines() if "(new-lesson.md)" in ln]
        self.assertEqual(len(line), 1, f"new-lesson not indexed once: {index!r}")
        self.assertIn("learned in the worktree", line[0])

    def test_a_new_role_folder_is_created_in_main(self):
        other = self.wt / ".claude" / "agent-memory" / "seceng"
        other.mkdir(parents=True)
        (other / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        self.carry_ok()
        target = self.main / ".claude" / "agent-memory" / "seceng"
        self.assertEqual((target / "new-lesson.md").read_text(encoding="utf-8"), NEW_LESSON)
        self.assertIn("(new-lesson.md)", (target / "MEMORY.md").read_text(encoding="utf-8"))

    def test_a_different_main_file_of_the_same_name_is_never_overwritten(self):
        (mem_dir(self.wt) / "old-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
        self.assertTrue(SCRIPT.is_file(), f"no carry script at {SCRIPT}")
        result = run_carry(self.wt, self.main)
        self.assertNotEqual(result.returncode, 0, "a clash must stop the carry")
        self.assertIn("old-lesson.md", result.stdout + result.stderr)
        self.assertEqual((mem_dir(self.main) / "old-lesson.md").read_text(encoding="utf-8"), OLD_LESSON)
        self.assertEqual(self.main_index(), MAIN_INDEX_BEFORE)

    def test_an_identical_main_file_is_a_no_op(self):
        (mem_dir(self.wt) / "old-lesson.md").write_text(OLD_LESSON, encoding="utf-8")
        self.carry_ok()
        self.assertEqual(self.main_index(), MAIN_INDEX_BEFORE)

    def test_a_symlink_in_the_worktree_copy_is_never_followed(self):
        secret = Path(self._tmp.name) / "outside.md"
        secret.write_text("outside the worktree\n", encoding="utf-8")
        (mem_dir(self.wt) / "link.md").symlink_to(secret)
        self.assertTrue(SCRIPT.is_file(), f"no carry script at {SCRIPT}")
        result = run_carry(self.wt, self.main)
        self.assertNotEqual(result.returncode, 0, "a symlink must stop the carry")
        self.assertIn("link.md", result.stdout + result.stderr)
        self.assertFalse((mem_dir(self.main) / "link.md").exists())

    def test_a_worktree_with_no_memory_folder_is_a_no_op(self):
        shutil.rmtree(self.wt / ".claude")
        self.carry_ok()
        self.assertEqual(self.main_index(), MAIN_INDEX_BEFORE)
        self.assertEqual(sorted(p.name for p in mem_dir(self.main).iterdir()), ["MEMORY.md", "old-lesson.md"])


class TeardownTrialTests(unittest.TestCase):
    """Criterion 5: a memory saved in a real git worktree survives the
    teardown steps of `/merge-pr` step 7 (carry, then worktree remove)."""

    def test_a_worktree_memory_survives_worktree_removal(self):
        self.assertTrue(SCRIPT.is_file(), f"no carry script at {SCRIPT}")
        with tempfile.TemporaryDirectory() as tmp:
            main = Path(tmp) / "repo"
            main.mkdir()
            git(main, "init", "-q", "-b", "main")
            (main / ".gitignore").write_text("**/.claude/agent-memory/\n", encoding="utf-8")
            git(main, "add", ".gitignore")
            git(main, "commit", "-q", "-m", "init")
            mem_dir(main).mkdir(parents=True)
            (mem_dir(main) / "old-lesson.md").write_text(OLD_LESSON, encoding="utf-8")
            (mem_dir(main) / "MEMORY.md").write_text(MAIN_INDEX_BEFORE, encoding="utf-8")

            wt = main / ".claude" / "worktrees" / "qa"
            git(main, "worktree", "add", "-q", "-b", "worktree-qa", str(wt))
            mem_dir(wt).mkdir(parents=True)
            (mem_dir(wt) / "new-lesson.md").write_text(NEW_LESSON, encoding="utf-8")
            (mem_dir(wt) / "MEMORY.md").write_text(NEW_LINE + "\n", encoding="utf-8")
            self.assertEqual(git(wt, "status", "--porcelain").stdout, "", "the memory copy must be ignored")

            result = run_carry(wt, main)
            self.assertEqual(result.returncode, 0, f"carry failed: {result.stdout}{result.stderr}")
            git(main, "worktree", "remove", str(wt))
            git(main, "branch", "-d", "worktree-qa")

            self.assertFalse(wt.exists())
            self.assertEqual((mem_dir(main) / "new-lesson.md").read_text(encoding="utf-8"), NEW_LESSON)
            index = (mem_dir(main) / "MEMORY.md").read_text(encoding="utf-8")
            self.assertTrue(index.startswith(MAIN_INDEX_BEFORE))
            self.assertEqual(index.count("(new-lesson.md)"), 1)


def protocol_block(path: Path) -> str:
    match = BLOCK_RE.search(path.read_text(encoding="utf-8"))
    if not match:
        raise AssertionError(f"no WORKTREE PROTOCOL block in {path}")
    return match.group(1)


ROUTE_PATTERNS = {
    "names the worktree memory folder": re.compile(r"\.claude/agent-memory/<role>/"),
    "saves in its own worktree": re.compile(r"agent-memory[^.]{0,120}worktree|worktree[^.]{0,120}agent-memory", re.I),
    "never the main checkout's folder": re.compile(r"never[^.]{0,80}main checkout", re.I),
    "carried at teardown": re.compile(r"teardown", re.I),
    "a refused write is never retried from the shell": re.compile(r"never retried from the shell", re.I),
}


class ProtocolNamesTheRouteTests(unittest.TestCase):
    def test_every_agent_files_block_names_the_route(self):
        self.assertTrue(AGENT_FILES, f"expected agent definitions under {AGENTS_DIR}")
        missing = {}
        for path in AGENT_FILES:
            block = protocol_block(path)
            gaps = [name for name, pattern in ROUTE_PATTERNS.items() if not pattern.search(block)]
            if gaps:
                missing[path.name] = gaps
        self.assertEqual(missing, {}, f"protocol block lacks the memory route: {missing}")


class MergePrCallsTheCarryTests(unittest.TestCase):
    def test_teardown_step_runs_the_carry_script(self):
        text = MERGE_PR.read_text(encoding="utf-8")
        match = re.search(r"### 7\. Tear down the team(.*?)(?:\n### |\Z)", text, re.DOTALL)
        self.assertIsNotNone(match, "no step 7 in /merge-pr")
        self.assertIn("carry_agent_memory.py", match.group(1))


if __name__ == "__main__":
    unittest.main()
