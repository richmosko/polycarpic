"""POLY-224 ruling Addendum 3 (skips), the lead's form: a case skips only when the sandbox is detected and `CI` is unset;
otherwise its skip condition fails the test and names the cause. This file pins the argv skip in
test_poly224_worktree_identity_hook.py (`_sleeper`); tests/infra/ops/test_poly224_deploy_paths_skip_rule.py pins the other.

The condition (`ps` cannot read an argv) and the detection (`_sandboxed`) are set by patching the module's own functions,
so each of the four states runs on any machine. `_sandboxed` itself is pinned against a real home folder and planted errnos.
"""
from __future__ import annotations

import errno
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import test_poly224_worktree_identity_hook as hook_tests

NAMES_CAUSE = "ps cannot read a process argv, and this is not a local sandboxed shell"


def _outcome(fn) -> tuple:
    tc = unittest.TestCase()
    try:
        fn(tc)
    except unittest.SkipTest as exc:
        return "skip", str(exc)
    except AssertionError as exc:
        return "fail", str(exc)
    finally:
        tc.doCleanups()
    return "ran", ""


class SleeperSkipRuleTests(unittest.TestCase):
    def _state(self, ps_works: bool, sandboxed: bool, ci):
        env = {k: v for k, v in os.environ.items() if k != "CI"}
        if ci is not None:
            env["CI"] = ci
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(hook_tests, "_ps_works", return_value=ps_works), \
                mock.patch.object(hook_tests, "_sandboxed", return_value=sandboxed):
            return _outcome(lambda tc: hook_tests._sleeper(tc, "--agent-type", "qa-engineer"))

    def test_skips_only_when_sandboxed_and_ci_unset(self):
        status, msg = self._state(ps_works=False, sandboxed=True, ci=None)
        self.assertEqual(status, "skip", msg)
        self.assertIn("sandboxed shell", msg)

    def test_fails_naming_the_cause_in_ci_even_when_sandboxed(self):
        self.assertEqual(self._state(ps_works=False, sandboxed=True, ci="true"), ("fail", NAMES_CAUSE + ": the argv tests would prove nothing"))

    def test_fails_naming_the_cause_when_not_sandboxed(self):
        for ci in (None, "true"):
            with self.subTest(ci=ci):
                status, msg = self._state(ps_works=False, sandboxed=False, ci=ci)
                self.assertEqual(status, "fail", msg)
                self.assertIn(NAMES_CAUSE, msg)

    def test_no_skip_and_no_fail_when_ps_works(self):
        for sandboxed in (True, False):
            for ci in (None, "true"):
                with self.subTest(sandboxed=sandboxed, ci=ci):
                    self.assertEqual(self._state(ps_works=True, sandboxed=sandboxed, ci=ci)[0], "ran")

    def test_a_sleeper_without_an_argv_tail_never_reaches_the_rule(self):
        with mock.patch.object(hook_tests, "_ps_works", side_effect=AssertionError("asked")):
            self.assertEqual(_outcome(lambda tc: hook_tests._sleeper(tc))[0], "ran")


class SandboxedDetectionTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="poly224-skiprule-"))
        self.addCleanup(shutil.rmtree, self.home, True)

    def _detect(self, raises=None) -> bool:
        patches = [mock.patch.object(hook_tests.Path, "home", return_value=self.home)]
        if raises is not None:
            patches.append(mock.patch.object(hook_tests, "open", create=True, side_effect=raises))
        with contextlib_all(patches):
            return hook_tests._sandboxed()

    def test_a_home_write_that_succeeds_is_not_the_sandbox_and_leaves_no_file(self):
        self.assertFalse(self._detect())
        self.assertEqual(list(self.home.iterdir()), [])

    def test_eperm_and_eacces_are_the_sandbox(self):
        for code in (errno.EPERM, errno.EACCES):
            with self.subTest(errno=code):
                self.assertTrue(self._detect(OSError(code, os.strerror(code))))

    def test_other_errors_are_not_the_sandbox(self):
        for code in (errno.ENOENT, errno.ENOSPC, errno.EROFS):
            with self.subTest(errno=code):
                self.assertFalse(self._detect(OSError(code, os.strerror(code))))


class contextlib_all:
    def __init__(self, patches):
        self.patches = patches

    def __enter__(self):
        for p in self.patches:
            p.start()

    def __exit__(self, *exc):
        for p in reversed(self.patches):
            p.stop()


if __name__ == "__main__":
    unittest.main()
