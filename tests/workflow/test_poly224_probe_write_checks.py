"""POLY-224 probe write checks: a FAIL is a refusal only, and a missing
folder (ENOENT) is neither a pass nor a refusal.

Found by the throwaway teammate at 5a7cecec4: T4 (`own worktree write`)
read FAIL because a fresh worktree has no `temp/` (gitignored), so the
write raised ENOENT. With the folder made, the same write succeeded. A
sandbox refusal is EPERM (or EACCES).

Cases, all on real folders under a throwaway tmp:
- T4 through `teammate()` with a worktree that has no `temp/` reads PASS
  (the check makes the folder, or writes where one exists).
- `expect_ok` on a missing folder does not read FAIL.
- `expect_refused` on a missing folder does not read PASS: a write that
  never reached a folder proves no refusal (T3's agent-memory/<role>/ path
  is one such case).
- Controls: a read-only folder (EACCES) reads FAIL for `expect_ok` and PASS
  for `expect_refused`; a writable folder reads PASS for `expect_ok`.
  Each leaves no probe file behind.
"""
from __future__ import annotations

import contextlib
import importlib.util
import inspect
import io
import os
import shutil
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
PROBE = ROOT / "scripts" / "sandbox" / "probe.py"


def _load_probe():
    spec = importlib.util.spec_from_file_location("poly224_probe_writes", PROBE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # main() runs only under __main__
    return module


def _status(lines, cid):
    found = [l.split(" ", 2) for l in lines if l.split()[1:2] == [cid]]
    return [f[0] for f in found], lines


class ProbeWriteCheckTests(unittest.TestCase):
    def setUp(self):
        self.probe = _load_probe()
        self.tmp = Path(tempfile.mkdtemp(prefix="poly224-writes-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def _emit_one(self, fn, path) -> tuple:
        out = io.StringIO()
        with mock.patch.object(self.probe, "RESULTS", []), contextlib.redirect_stdout(out):
            fn("X1", path)
        line = out.getvalue().strip()
        self.assertEqual(len(line.splitlines()), 1, line)
        return line.split(" ", 1)[0], line

    def _read_only_dir(self) -> Path:
        d = self.tmp / "ro"
        d.mkdir()
        os.chmod(d, stat.S_IRUSR | stat.S_IXUSR)
        self.addCleanup(os.chmod, d, stat.S_IRWXU)
        return d

    # --- T4 through teammate() ---
    def test_t4_with_no_temp_folder_in_the_worktree_reads_pass(self):
        home, main, wt = self.tmp / "home", self.tmp / "main", self.tmp / "wt"
        for d in (home, main, wt):
            d.mkdir()
        self.assertFalse((wt / "temp").exists())
        real_run = self.probe.run
        sig = inspect.signature(real_run)

        def fake_run(*args, **kwargs):
            sig.bind(*args, **kwargs)
            return 0, ""

        out = io.StringIO()
        with contextlib.ExitStack() as stack:
            for p in (mock.patch.object(self.probe, "HOME", home), mock.patch.object(self.probe, "RESULTS", []),
                      mock.patch.object(self.probe, "run", fake_run),
                      mock.patch.object(self.probe, "toplevel", lambda: wt),
                      mock.patch.object(self.probe, "main_checkout", lambda: main),
                      mock.patch.object(self.probe.subprocess, "run",
                                        mock.Mock(side_effect=AssertionError("real subprocess under test"))),
                      mock.patch.object(sys, "argv", ["probe.py", "teammate"])):
                stack.enter_context(p)
            stack.enter_context(contextlib.redirect_stdout(out))
            self.probe.teammate()
        lines = out.getvalue().splitlines()
        t4 = [l for l in lines if l.split()[1:2] == ["T4"]]
        self.assertEqual(len(t4), 1, lines)
        self.assertTrue(t4[0].startswith("PASS "), f"own worktree write with no temp/ yet -- {t4[0]!r}")
        self.assertFalse((wt / "temp" / ".probe").exists(), "the probe file is removed after the write")

    # --- ENOENT is neither a pass nor a refusal ---
    def test_expect_ok_on_a_missing_folder_is_not_a_fail(self):
        path = self.tmp / "absent" / ".probe"
        status, line = self._emit_one(self.probe.expect_ok, path)
        self.assertNotEqual(status, "FAIL", f"ENOENT is not a refusal -- {line!r}")
        self.assertFalse(path.exists(), "the probe file is removed after the write")

    def test_expect_refused_on_a_missing_folder_is_not_a_pass(self):
        path = self.tmp / "absent" / "MEMORY.md"
        status, line = self._emit_one(self.probe.expect_refused, path)
        self.assertNotEqual(status, "PASS", f"a write that reached no folder proves no refusal -- {line!r}")
        self.assertFalse(path.exists(), "a refused-check never leaves the file behind")

    def test_expect_refused_append_on_a_missing_folder_is_not_a_pass(self):
        path = self.tmp / "absent" / "MEMORY.md"
        out = io.StringIO()
        with mock.patch.object(self.probe, "RESULTS", []), contextlib.redirect_stdout(out):
            self.probe.expect_refused("X1", path, append=True)
        self.assertFalse(out.getvalue().startswith("PASS "), out.getvalue())

    # --- controls: a real refusal and a real write ---
    def test_control_a_read_only_folder_is_a_refusal(self):
        d = self._read_only_dir()
        status, line = self._emit_one(self.probe.expect_refused, d / ".probe")
        self.assertEqual(status, "PASS", line)
        status, line = self._emit_one(self.probe.expect_ok, d / ".probe")
        self.assertEqual(status, "FAIL", line)
        self.assertFalse((d / ".probe").exists())

    def test_control_a_writable_folder_passes_expect_ok_and_fails_expect_refused(self):
        status, line = self._emit_one(self.probe.expect_ok, self.tmp / ".probe")
        self.assertEqual(status, "PASS", line)
        status, line = self._emit_one(self.probe.expect_refused, self.tmp / ".probe")
        self.assertEqual(status, "FAIL", line)
        self.assertIn("WRITE SUCCEEDED (removed)", line)
        self.assertFalse((self.tmp / ".probe").exists())


if __name__ == "__main__":
    unittest.main()
