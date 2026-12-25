"""POLY-224 ruling Addendum 3 (skips), the lead's form, for test_deploy_paths.py's unplantable-mode skip: it skips only when the
sandbox is detected and `CI` is unset; otherwise it fails and names the cause.

The condition (a mode that does not take at chmod) is planted by patching that module's `mode()` to report a mode no chmod gives,
so every plant counts as unplantable; the detection is set by patching its `_sandboxed`. The real test method then runs once per
state and its result is read: skipped, failed (with the message) or passed.
"""
import errno
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import test_deploy_paths as dp

METHOD = "test_a_mode_beyond_0755_is_refused_left_as_found_and_named_in_a_deploy_a_rollback_and_the_log"
NAMES_CAUSE = "could not be planted, and this is not a local sandboxed shell: the test would prove nothing"


class DeployPathsSkipRuleTests(unittest.TestCase):
    def _state(self, sandboxed: bool, ci):
        env = {k: v for k, v in os.environ.items() if k != "CI"}
        if ci is not None:
            env["CI"] = ci
        result = unittest.TestResult()
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(dp, "mode", return_value=-1), \
                mock.patch.object(dp, "_sandboxed", return_value=sandboxed):
            dp.Paths(METHOD).run(result)
        if result.errors:
            self.fail("the method raised: %s" % result.errors[0][1])
        if result.skipped:
            return "skip", result.skipped[0][1]
        if result.failures:
            return "fail", result.failures[0][1]
        return "pass", ""

    def test_skips_only_when_sandboxed_and_ci_unset(self):
        status, msg = self._state(sandboxed=True, ci=None)
        self.assertEqual(status, "skip", msg)
        self.assertIn("sandboxed shell, POLY-224", msg)

    def test_fails_naming_the_cause_otherwise(self):
        for sandboxed, ci in ((True, "true"), (False, None), (False, "true")):
            with self.subTest(sandboxed=sandboxed, ci=ci):
                status, msg = self._state(sandboxed=sandboxed, ci=ci)
                self.assertEqual(status, "fail", msg)
                self.assertIn(NAMES_CAUSE, msg)
                self.assertIn("0o777", msg, "names the modes it could not plant")


class SandboxedDetectionTests(unittest.TestCase):
    """test_deploy_paths._sandboxed: EPERM/EACCES on a home write is the sandbox; success or any other errno is not."""

    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="poly224-skiprule-"))
        self.addCleanup(shutil.rmtree, str(self.home), True)

    def _detect(self, raises=None):
        with mock.patch.object(dp.Path, "home", return_value=self.home):
            if raises is None:
                return dp._sandboxed()
            with mock.patch.object(dp, "open", create=True, side_effect=raises):
                return dp._sandboxed()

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


if __name__ == "__main__":
    unittest.main()
