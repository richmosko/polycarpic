"""POLY-230: `milestone_windows` is cached per milestone file, so the receiver's flush (and its
SIGTERM final flush) no longer re-runs two `git log --follow` subprocesses per milestone file.

Pins: (1) a second call over 24 unchanged milestone files spawns no subprocess and takes under 0.5 s;
(2) a changed or newly committed milestone file is picked up by the next call; (3) the receiver exits
within 5 s of SIGTERM with 50 milestone files even when every `git` call costs 0.1 s (a PATH shim),
which the uncached code cannot do (50 files x 2 calls x 0.1 s = 10 s per flush).
"""
from __future__ import annotations

import json
import os
import shutil
import signal
import socket
import stat
import subprocess
import sys
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

import helpers  # noqa: F401
import cairn

SCRIPT_PATH = helpers.CAIRN_DIR / "otel_receiver.py"
FIXTURES = helpers.FIXTURES_DIR / "otlp"

# The warm call is proved by count (no git subprocess); the time bound is a second check:
# measured 1 ms against 0.5 s, 500x. SIGTERM with a prior flush: measured 0.15 s against 5 s, 33x.
# SIGTERM with NO prior flush (cold) is proved by a count of work, not by its time (POLY-187 row 14): the shim
# logs each call's start and end, so the test counts the git calls made after SIGTERM and how many ran at once.
# The lookup pool holds 4 (POLY-265): 4 at once measured, 2 when the origin lookups run one at a time. The calls
# overlap only while they wait in the shim, so the cold case waits 1 s, 10x the other case's, against a slow runner. It
# takes 16 files, so that lookups run one at a time (19 s) still end inside the 30 s wait and fail on the count.
FLUSH_BOUND_SECONDS = 0.5
SIGTERM_BOUND_SECONDS = 5.0
SHIM_DELAY_SECONDS = 0.1
COLD_SHIM_DELAY_SECONDS = 1.0
COLD_FILES = 16
COLD_AT_ONCE = 4


def _genv(i: int = 0) -> dict:
    date = f"2026-01-01T00:{i // 60:02d}:{i % 60:02d}+00:00"
    env = dict(os.environ)
    env.update({
        "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
        "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid",
        "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date,
    })
    return env


def _write_milestone(root: Path, i: int) -> None:
    d = root / "process" / "cairn" / "milestones"
    d.mkdir(parents=True, exist_ok=True)
    (d / f"POLY-M{i}.md").write_text(
        f"---\nid: POLY-M{i}\nname: milestone number {i} {'x' * i}\nstatus: in-progress\n---\n\nbody {i}\n",
        encoding="utf-8",
    )


def _commit(root: Path, i: int, msg: str) -> None:
    subprocess.run(["git", "add", "-A"], cwd=str(root), check=True, env=_genv(i))
    subprocess.run(["git", "commit", "-q", "-m", msg], cwd=str(root), check=True, env=_genv(i))


def _make_repo(testcase, count: int) -> Path:
    """One `git fast-import` process builds the whole history (one commit per file, a distinct
    author date each), instead of 3 git processes per file: this suite runs beside timing-sensitive
    files on a small runner, so process count matters."""
    root = helpers.make_empty_tmp_dir(testcase)
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=str(root), check=True)
    stream = []
    for i in range(count):
        body = (f"---\nid: POLY-M{i}\nname: milestone number {i} {'x' * i}\nstatus: in-progress\n---\n\nbody {i}\n").encode()
        date = f"{1767225600 + i} +0000"
        msg = f"add {i}".encode()
        stream.append(
            b"commit refs/heads/main\n"
            + f"author t <t@example.invalid> {date}\ncommitter t <t@example.invalid> {date}\n".encode()
            + f"data {len(msg)}\n".encode() + msg + b"\n"
            + f"M 100644 inline process/cairn/milestones/POLY-M{i}.md\ndata {len(body)}\n".encode() + body + b"\n"
        )
    subprocess.run(["git", "fast-import", "--quiet"], cwd=str(root), input=b"".join(stream), check=True, stderr=None)
    subprocess.run(["git", "reset", "-q", "--hard"], cwd=str(root), check=True)
    return root


class MilestoneWindowsCacheTests(unittest.TestCase):
    def test_second_call_with_24_files_spawns_nothing_and_is_fast(self):
        root = _make_repo(self, 24)
        first = cairn.milestone_windows(root)
        self.assertEqual(len(first), 24)

        real_run = subprocess.run
        calls = []

        def counting(*a, **kw):
            calls.append(a)
            return real_run(*a, **kw)

        with mock.patch("subprocess.run", counting):
            t0 = time.monotonic()
            second = cairn.milestone_windows(root)
            elapsed = time.monotonic() - t0
        self.assertEqual(second, first)
        self.assertEqual(calls, [], "an unchanged milestone set must not spawn git again")
        self.assertLess(elapsed, FLUSH_BOUND_SECONDS, f"cached call took {elapsed:.3f}s")

    def test_a_new_milestone_file_after_the_first_call_is_picked_up(self):
        root = _make_repo(self, 3)
        before = cairn.milestone_windows(root)
        self.assertEqual(len(before), 3)
        # Uncommitted: no origin commit yet, so no window, and nothing negative is cached.
        _write_milestone(root, 3)
        self.assertEqual(len(cairn.milestone_windows(root)), 3)
        _commit(root, 10, "add 3")
        after = cairn.milestone_windows(root)
        self.assertEqual([m for _s, m in after], ["POLY-M0", "POLY-M1", "POLY-M2", "POLY-M3"])

    def test_a_rewritten_milestone_file_is_looked_up_again(self):
        root = _make_repo(self, 2)
        cairn.milestone_windows(root)
        real_run = subprocess.run
        calls = []

        def counting(*a, **kw):
            calls.append(a)
            return real_run(*a, **kw)

        path = root / "process" / "cairn" / "milestones" / "POLY-M1.md"
        path.write_text(path.read_text(encoding="utf-8") + "\nmore body text\n", encoding="utf-8")
        with mock.patch("subprocess.run", counting):
            cairn.milestone_windows(root)
        self.assertEqual(len(calls), 1, "only the changed file is looked up again")


class StatusCacheInvalidatedByCommitTests(unittest.TestCase):
    def test_status_edit_then_commit_with_no_further_file_change_gives_the_new_window(self):
        root = helpers.make_empty_tmp_dir(self)
        subprocess.run(["git", "init", "-q", "-b", "main"], cwd=str(root), check=True)
        for i in (0, 1):  # two planned milestones created in one commit: a tie group
            d = root / "process" / "cairn" / "milestones"
            d.mkdir(parents=True, exist_ok=True)
            (d / f"POLY-T{i}.md").write_text(f"---\nid: POLY-T{i}\nname: tie {i}\nstatus: planned\n---\n\nbody\n", encoding="utf-8")
        _commit(root, 0, "add both")
        self.assertEqual(cairn.milestone_windows(root), [], "both still planned: no window yet")
        path = root / "process" / "cairn" / "milestones" / "POLY-T0.md"
        path.write_text(path.read_text(encoding="utf-8").replace("status: planned", "status: in-progress"), encoding="utf-8")
        cairn.milestone_windows(root)  # a flush before the commit
        _commit(root, 30, "start T0")  # no further change to the file after this
        # The window starts at the status commit (i=30 -> 00:00:30Z), not at the shared creation commit.
        self.assertEqual(cairn.milestone_windows(root), [("2026-01-01T00:00:30Z", "POLY-T0")])


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ReceiverSigtermWithManyMilestonesTests(unittest.TestCase):
    """The 0.1 s `git` shim stands for the measured real per-call cost: 4.75 s / 52 calls = 91 ms per
    `git log --follow` in this repo (POLY-230 issue). The 5 s bound is the acceptance criterion, not
    tuned to the shim: 50 files x 2 calls x 0.1 s = 10 s serial."""

    def test_receiver_exits_within_5s_of_sigterm_with_50_milestone_files(self):
        self._run(prior_flush=True)

    def test_sigterm_with_no_prior_flush_runs_its_git_lookups_side_by_side(self):
        self._run(prior_flush=False)

    def _run(self, prior_flush: bool):
        files, delay = (50, SHIM_DELAY_SECONDS) if prior_flush else (COLD_FILES, COLD_SHIM_DELAY_SECONDS)
        root = _make_repo(self, files)
        shim_dir = helpers.make_empty_tmp_dir(self)
        real_git = shutil.which("git")
        shim = shim_dir / "git"
        calls_log = shim_dir / "calls.log"
        shim.write_text(f'#!/bin/sh\necho "s $$" >> "{calls_log}"\nsleep {delay}\necho "e $$" >> "{calls_log}"\n'
                        f'exec "{real_git}" "$@"\n', encoding="utf-8")
        shim.chmod(shim.stat().st_mode | stat.S_IXUSR)

        out_dir = helpers.make_empty_tmp_dir(self)
        out_path = out_dir / "token-usage.jsonl"
        transcripts_dir = helpers.make_empty_tmp_dir(self)
        (transcripts_dir / "fake-session-abc123.jsonl").write_text(  # basic.json's session.id; no transcript = dropped
            json.dumps({"type": "agent-setting", "agentSetting": "qa-engineer"}) + "\n", encoding="utf-8")
        claude_cfg = helpers.make_empty_tmp_dir(self)
        env = {"PATH": f"{shim_dir}{os.pathsep}{os.environ.get('PATH', '/usr/bin:/bin')}",
               "CLAUDE_CONFIG_DIR": str(claude_cfg), "CLAUDE_CODE_ENABLE_TELEMETRY": "1"}
        if "HOME" in os.environ:
            env["HOME"] = os.environ["HOME"]
        port = _free_port()
        proc = subprocess.Popen(
            [sys.executable, str(SCRIPT_PATH), "--port", str(port), "--out-file", str(out_path),
             "--pidfile", str(out_dir / ".receiver.pid"), "--transcripts-dir", str(transcripts_dir),
             "--repo-root", str(root)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, text=True, env=env,
        )

        def cleanup():
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
        self.addCleanup(cleanup)

        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.05)
        body = (FIXTURES / "basic.json").read_bytes()

        def post():
            req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/metrics", data=body,
                                         headers={"Content-Type": "application/json"}, method="POST")
            urllib.request.urlopen(req, timeout=5).close()

        if prior_flush:
            post()
            os.kill(proc.pid, signal.SIGUSR1)
            deadline = time.time() + 90
            while time.time() < deadline and not (out_path.is_file() and out_path.stat().st_size):
                time.sleep(0.1)
            self.assertTrue(out_path.is_file() and out_path.stat().st_size, "the first flush never landed a row")

        post()  # something to flush at shutdown
        calls_before = calls_log.read_text(encoding="utf-8").splitlines() if calls_log.exists() else []
        t0 = time.monotonic()
        os.kill(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self.fail("receiver did not exit within 30 s of SIGTERM")
        elapsed = time.monotonic() - t0
        self.assertEqual(proc.returncode, 0)
        if prior_flush:
            self.assertLess(elapsed, SIGTERM_BOUND_SECONDS, f"SIGTERM to exit took {elapsed:.2f}s (bound {SIGTERM_BOUND_SECONDS}s)")
            return
        events = calls_log.read_text(encoding="utf-8").splitlines()[len(calls_before):]
        started = sum(1 for e in events if e.startswith("s "))
        # By pid: a call already running when `calls_before` was read logs only its end here, and that end
        # must not cancel another call's start.
        running, most = set(), 0
        for kind, pid in (e.split() for e in events):
            (running.add if kind == "s" else running.discard)(pid)
            most = max(most, len(running))
        # At least one lookup for each file, all after SIGTERM (no flush ran before it).
        self.assertGreaterEqual(started, files, f"the cold flush made {started} git calls after SIGTERM: {elapsed:.2f}s")
        self.assertLessEqual(started, 2 * files + 5, f"the cold flush made {started} git calls after SIGTERM: {elapsed:.2f}s")
        self.assertGreaterEqual(most, COLD_AT_ONCE, f"at most {most} git lookup(s) ran at once over {started} calls ({elapsed:.2f}s): the cold origin lookups ran one at a time")


if __name__ == "__main__":
    unittest.main()
