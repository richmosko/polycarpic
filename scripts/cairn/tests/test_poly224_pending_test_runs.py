"""POLY-224 N7 (ruling S12): test-run records from a linked worktree.

Under the sandbox a teammate's `run_tests.py` cannot append to the main
checkout's `process/cairn/metrics/test-runs.jsonl`, and the runner's
`except Exception: pass` would swallow that. Ruled form:
- in a linked worktree (and `CAIRN_TEST_RUNS_FILE` unset) the runner
  appends to `<worktree>/process/cairn/metrics/test-runs.pending.jsonl`
  and leaves the main file alone;
- `.claude/hooks/test_run_record.py` (PostToolUse, outside the sandbox)
  moves the pending line whose `session` equals its `session_id` into
  the main file, with `who` = `agent_type`, under an exclusive `flock`
  of the main file -- only when the payload `cwd` is a registered linked
  worktree of the repo.

Real subprocesses and real git repos throughout; the runner case runs a
copy of the real `run_tests.py` inside a real linked worktree.
"""
from __future__ import annotations

import fcntl
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

import helpers

REPO_ROOT = helpers.CAIRN_DIR.parent.parent
HOOK = REPO_ROOT / ".claude" / "hooks" / "test_run_record.py"
METRICS_REL = Path("process") / "cairn" / "metrics"
MAIN_FILE = METRICS_REL / "test-runs.jsonl"
PENDING_FILE = METRICS_REL / "test-runs.pending.jsonl"
SESSION = "poly224-session-mine"
OTHER_SESSION = "poly224-session-other"
ROLE = "qa-engineer"
GREEN = "import unittest\n\n\nclass T(unittest.TestCase):\n    def test_one(self):\n        self.assertTrue(True)\n"


def _clean_env(**extra) -> dict:
    env = dict(os.environ)
    for k in ("CAIRN_TEST_RUNS_FILE", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "CLAUDE_PROJECT_DIR"):
        env.pop(k, None)
    env.update(extra)
    return env


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True,
                          check=True, env=_clean_env()).stdout


def _make_repo(testcase, with_engine: bool = False):
    base = Path(tempfile.mkdtemp(prefix="poly224-runs-")).resolve()
    testcase.addCleanup(shutil.rmtree, base, ignore_errors=True)
    main = base / "main"
    main.mkdir()
    _git(main, "init", "-q", "-b", "main")
    _git(main, "config", "user.name", "fixture")
    _git(main, "config", "user.email", "fixture@example.invalid")
    (main / ".gitignore").write_text(".claude/worktrees/\nprocess/cairn/metrics/\n__pycache__/\n", encoding="utf-8")
    if with_engine:
        engine = main / "scripts" / "cairn"
        engine.mkdir(parents=True)
        engine.joinpath("run_tests.py").write_bytes((helpers.CAIRN_DIR / "run_tests.py").read_bytes())
        helpers.copy_engine(engine, ["worktree_root.py"])
        (engine / "tests").mkdir()
        (engine / "tests" / "test_poly224_green.py").write_text(GREEN, encoding="utf-8")
    else:
        (main / "README").write_text("fixture\n", encoding="utf-8")
    _git(main, "add", ".")
    _git(main, "commit", "-q", "-m", "seed")
    wt = main / ".claude" / "worktrees" / "wt"
    _git(main, "worktree", "add", "-q", "-b", "worktree-wt", str(wt))
    return main, wt


def _record(session, who=None, marker="x") -> dict:
    return {"ts": "2026-12-20T00:00:00.000Z", "who": who, "gate": None, "full": False, "runner": "run_tests",
            "tests": 1, "ok": True, "session": session, "marker": marker}


def _write_lines(path: Path, records) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")


def _read_lines(path: Path) -> list:
    if not path.exists():
        return []
    return [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]


def _payload(cwd: Path) -> dict:
    return {
        "session_id": SESSION,
        "transcript_path": "/nonexistent/poly224.jsonl",
        "cwd": str(cwd),
        "permission_mode": "auto",
        "hook_event_name": "PostToolUse",
        "tool_name": "Bash",
        "tool_input": {"command": "python3 scripts/cairn/run_tests.py -p test_poly224_green.py", "description": "x"},
        "tool_response": {"stdout": "", "stderr": "", "interrupted": False},
        "agent_type": ROLE,
    }


def _hook_proc(main: Path, cwd: Path) -> subprocess.Popen:
    proc = subprocess.Popen([sys.executable, str(HOOK)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, env=_clean_env(CLAUDE_PROJECT_DIR=str(main)))
    proc.stdin.write(json.dumps(_payload(cwd)))
    proc.stdin.close()
    return proc


def _run_hook(testcase, main: Path, cwd: Path) -> None:
    proc = _hook_proc(main, cwd)
    rc = proc.wait(timeout=30)
    testcase.assertEqual(rc, 0, proc.stderr.read())


class RunnerInALinkedWorktreeWritesThePendingFileTests(unittest.TestCase):
    def test_runner_appends_to_the_worktree_pending_file_not_the_main_file(self):
        main, wt = _make_repo(self, with_engine=True)
        result = subprocess.run(
            [sys.executable, str(wt / "scripts" / "cairn" / "run_tests.py"), "-p", "test_poly224_green.py"],
            cwd=str(wt), capture_output=True, text=True, timeout=120,
            env=_clean_env(CLAUDE_CODE_SESSION_ID=SESSION),
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(_read_lines(main / MAIN_FILE), [], "the runner must not write the main file from a worktree")
        self.assertFalse((wt / MAIN_FILE).exists(), "nor the worktree's own test-runs.jsonl")
        pending = _read_lines(wt / PENDING_FILE)
        self.assertEqual(len(pending), 1, f"expected one pending record -- got {pending!r}")
        self.assertEqual(pending[0].get("session"), SESSION)
        self.assertIsNone(pending[0].get("who"))
        self.assertEqual(pending[0].get("tests"), 1)

    def test_pending_file_is_gitignored_in_this_repo(self):
        result = subprocess.run(["git", "-C", str(REPO_ROOT), "check-ignore", "-q", str(PENDING_FILE)],
                                env=_clean_env())
        self.assertEqual(result.returncode, 0, f"{PENDING_FILE} must be gitignored (ruling S12)")


class HookMovesTheMatchingPendingLineTests(unittest.TestCase):
    def test_matching_line_moves_into_the_main_file_with_who(self):
        main, wt = _make_repo(self)
        _write_lines(main / MAIN_FILE, [_record("older", who="seceng", marker="kept")])
        _write_lines(wt / PENDING_FILE, [_record(OTHER_SESSION, marker="theirs"), _record(SESSION, marker="mine")])
        _run_hook(self, main, wt)
        main_lines = _read_lines(main / MAIN_FILE)
        self.assertEqual([r["marker"] for r in main_lines], ["kept", "mine"], f"got {main_lines!r}")
        self.assertEqual(main_lines[1]["who"], ROLE)
        self.assertEqual(main_lines[1]["session"], SESSION)
        self.assertEqual([r["marker"] for r in _read_lines(wt / PENDING_FILE)], ["theirs"],
                         "the moved line leaves the pending file; the other session's line stays")

    def test_the_move_waits_on_an_exclusive_lock_of_the_main_file(self):
        main, wt = _make_repo(self)
        _write_lines(main / MAIN_FILE, [_record("older", who="seceng", marker="kept")])
        _write_lines(wt / PENDING_FILE, [_record(SESSION, marker="mine")])
        with open(main / MAIN_FILE, "r+", encoding="utf-8") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            proc = _hook_proc(main, wt)
            self.addCleanup(lambda: proc.poll() is None and proc.kill())
            time.sleep(1.5)
            still_running = proc.poll() is None
            during = [r["marker"] for r in _read_lines(main / MAIN_FILE)]
            fcntl.flock(held, fcntl.LOCK_UN)
        rc = proc.wait(timeout=30)
        self.assertEqual(rc, 0)
        self.assertTrue(still_running, "the hook must wait on the main file's lock, not write past it")
        self.assertEqual(during, ["kept"], "nothing reaches the main file while another holder has the lock")
        self.assertEqual([r["marker"] for r in _read_lines(main / MAIN_FILE)], ["kept", "mine"])


class HookWritesNothingTests(unittest.TestCase):
    def _assert_unchanged(self, main_path: Path, main_before: list, pending_path: Path, pending_before: list):
        self.assertEqual(_read_lines(main_path), main_before, "the main file must be unchanged")
        self.assertEqual(_read_lines(pending_path), pending_before, "the pending file must be unchanged")

    def test_no_session_match(self):
        main, wt = _make_repo(self)
        main_before = [_record("older", who="seceng", marker="kept")]
        pending_before = [_record(OTHER_SESSION, marker="theirs")]
        _write_lines(main / MAIN_FILE, main_before)
        _write_lines(wt / PENDING_FILE, pending_before)
        _run_hook(self, main, wt)
        self._assert_unchanged(main / MAIN_FILE, main_before, wt / PENDING_FILE, pending_before)

    def test_cwd_is_a_plain_folder(self):
        main, _ = _make_repo(self)
        plain = Path(tempfile.mkdtemp(prefix="poly224-plain-")).resolve()
        self.addCleanup(shutil.rmtree, plain, ignore_errors=True)
        main_before = [_record("older", who="seceng", marker="kept")]
        pending_before = [_record(SESSION, marker="mine")]
        _write_lines(main / MAIN_FILE, main_before)
        _write_lines(plain / PENDING_FILE, pending_before)
        _run_hook(self, main, plain)
        self._assert_unchanged(main / MAIN_FILE, main_before, plain / PENDING_FILE, pending_before)

    def test_cwd_is_the_main_checkout_itself(self):
        main, _ = _make_repo(self)
        main_before = [_record("older", who="seceng", marker="kept")]
        pending_before = [_record(SESSION, marker="mine")]
        _write_lines(main / MAIN_FILE, main_before)
        _write_lines(main / PENDING_FILE, pending_before)
        _run_hook(self, main, main)
        self._assert_unchanged(main / MAIN_FILE, main_before, main / PENDING_FILE, pending_before)

    def test_cwd_is_a_linked_worktree_of_another_repo(self):
        main, _ = _make_repo(self)
        _, foreign_wt = _make_repo(self)
        main_before = [_record("older", who="seceng", marker="kept")]
        pending_before = [_record(SESSION, marker="mine")]
        _write_lines(main / MAIN_FILE, main_before)
        _write_lines(foreign_wt / PENDING_FILE, pending_before)
        _run_hook(self, main, foreign_wt)
        self._assert_unchanged(main / MAIN_FILE, main_before, foreign_wt / PENDING_FILE, pending_before)


class HookRefusesSymlinkedPendingPathsTests(unittest.TestCase):
    """seceng review F1 (process/cairn/reviews/POLY-224/review-9a77e1087.md):
    the hook runs outside the sandbox, so a pending path that leads out of
    the worktree must be refused -- no move, and the outside file is
    byte-identical afterwards."""

    def _outside(self, testcase_dir: Path) -> Path:
        outside = testcase_dir / "outside.jsonl"
        _write_lines(outside, [_record(OTHER_SESSION, marker="other"), _record(SESSION, marker="outside")])
        return outside

    def test_pending_file_is_a_symlink(self):
        main, wt = _make_repo(self)
        outside = self._outside(main.parent)
        before = outside.read_bytes()
        main_before = [_record("older", who="seceng", marker="kept")]
        _write_lines(main / MAIN_FILE, main_before)
        (wt / PENDING_FILE).parent.mkdir(parents=True, exist_ok=True)
        (wt / PENDING_FILE).symlink_to(outside)
        _run_hook(self, main, wt)
        self.assertEqual(outside.read_bytes(), before, "the file behind the symlink must be untouched")
        self.assertEqual(_read_lines(main / MAIN_FILE), main_before, "nothing moves through a symlinked pending file")

    def test_metrics_folder_is_a_symlink(self):
        main, wt = _make_repo(self)
        outside_dir = main.parent / "outside-metrics"
        outside_dir.mkdir()
        outside = outside_dir / "test-runs.pending.jsonl"
        _write_lines(outside, [_record(OTHER_SESSION, marker="other"), _record(SESSION, marker="outside")])
        before = outside.read_bytes()
        main_before = [_record("older", who="seceng", marker="kept")]
        _write_lines(main / MAIN_FILE, main_before)
        (wt / METRICS_REL).parent.mkdir(parents=True, exist_ok=True)
        (wt / METRICS_REL).symlink_to(outside_dir, target_is_directory=True)
        _run_hook(self, main, wt)
        self.assertEqual(outside.read_bytes(), before, "the file behind the symlinked folder must be untouched")
        self.assertEqual(_read_lines(main / MAIN_FILE), main_before, "nothing moves through a symlinked metrics folder")


def _load_record_hook():
    import importlib.util
    spec = importlib.util.spec_from_file_location("poly224_test_run_record", HOOK)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class OpenPendingWalkRefusesEverySymlinkTests(unittest.TestCase):
    """seceng race fix R1, plant 1 (review-9a77e1087.md @ 26542893b): the
    swap between the hook's `resolve()` checks and its open cannot be
    timed, so `_open_pending` is called directly. With each of `process/`,
    `cairn/`, `metrics/` and then the pending file itself a symlink to an
    outside copy, it returns None and the outside file is byte-identical."""

    def _layout(self):
        base = Path(tempfile.mkdtemp(prefix="poly224-walk-")).resolve()
        self.addCleanup(shutil.rmtree, base, ignore_errors=True)
        wt = base / "wt"
        outside = base / "outside"
        (outside / PENDING_FILE).parent.mkdir(parents=True)
        _write_lines(outside / PENDING_FILE, [_record(SESSION, marker="outside")])
        wt.mkdir()
        return wt, outside

    def _assert_refused(self, wt: Path, outside: Path):
        before = (outside / PENDING_FILE).read_bytes()
        fd = _load_record_hook()._open_pending(wt)
        if fd is not None:
            os.close(fd)
        self.assertIsNone(fd, "the walk must refuse a symlink at any level")
        self.assertEqual((outside / PENDING_FILE).read_bytes(), before)

    def test_control_a_real_pending_file_opens(self):
        wt, _ = self._layout()
        _write_lines(wt / PENDING_FILE, [_record(SESSION)])
        fd = _load_record_hook()._open_pending(wt)
        self.assertIsNotNone(fd, "control: a plain pending file must open, or the refusals below prove nothing")
        os.close(fd)

    def test_process_folder_is_a_symlink(self):
        wt, outside = self._layout()
        (wt / "process").symlink_to(outside / "process", target_is_directory=True)
        self._assert_refused(wt, outside)

    def test_cairn_folder_is_a_symlink(self):
        wt, outside = self._layout()
        (wt / "process").mkdir()
        (wt / "process" / "cairn").symlink_to(outside / "process" / "cairn", target_is_directory=True)
        self._assert_refused(wt, outside)

    def test_metrics_folder_is_a_symlink(self):
        wt, outside = self._layout()
        (wt / METRICS_REL).parent.mkdir(parents=True)
        (wt / METRICS_REL).symlink_to(outside / METRICS_REL, target_is_directory=True)
        self._assert_refused(wt, outside)

    def test_pending_file_is_a_symlink(self):
        wt, outside = self._layout()
        (wt / METRICS_REL).mkdir(parents=True)
        (wt / PENDING_FILE).symlink_to(outside / PENDING_FILE)
        self._assert_refused(wt, outside)


if __name__ == "__main__":
    unittest.main()
