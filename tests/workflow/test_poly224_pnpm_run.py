"""POLY-224 ruling Addendum 3 (S5 extended): `scripts/sandbox/pnpm_run.py` sets XDG_RUNTIME_DIR for one command to
$TMPDIR/pnpm-xdg-<uid>, and refuses that folder unless lstat shows a real folder, this uid, mode 0700. probe.py L8 calls it.

Real folders under a throwaway TMPDIR. "Another uid's" is planted by reporting a different uid to the helper: the folder it
then names is a real one owned by the real uid, so its owner differs from the uid the helper checks against. A refusal asserts
SystemExit with the folder and "mode 0700" in the message; `os.execvpe` is replaced so pnpm never runs.
"""
from __future__ import annotations

import importlib.util
import os
import re
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import workflow_helpers

ROOT = workflow_helpers.REPO_ROOT
HELPER = ROOT / "scripts" / "sandbox" / "pnpm_run.py"
PROBE = ROOT / "scripts" / "sandbox" / "probe.py"
REFUSAL = "is not a real folder of this user with mode 0700"


def _load():
    spec = importlib.util.spec_from_file_location("poly224_pnpm_run", HELPER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PnpmRunLockDirTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(HELPER.is_file(), f"expected {HELPER} (ruling Addendum 3)")
        self.helper = _load()
        self.tmp = Path(tempfile.mkdtemp(prefix="poly224-pnpm-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        env = mock.patch.dict(os.environ, {"TMPDIR": str(self.tmp)})
        env.start()
        self.addCleanup(env.stop)
        self.d = self.tmp / f"pnpm-xdg-{os.getuid()}"

    def assertRefused(self, uid=None):
        with contextlib_uid(self.helper, uid), mock.patch.object(self.helper.os, "execvpe") as ex:
            with self.assertRaises(SystemExit) as cm:
                self.helper.main(["install", "--frozen-lockfile"])
            ex.assert_not_called()
        msg = str(cm.exception.code)
        self.assertIn(REFUSAL, msg)
        self.assertIn("pnpm-xdg-", msg)
        return msg

    # --- admitted ---
    def test_a_fresh_folder_is_made_0700_and_handed_to_pnpm(self):
        with mock.patch.object(self.helper.os, "execvpe") as ex:
            self.helper.main(["install", "--frozen-lockfile"])
        st = os.lstat(self.d)
        self.assertTrue(stat.S_ISDIR(st.st_mode))
        self.assertEqual(stat.S_IMODE(st.st_mode), 0o700)
        (file, argv, env), _ = ex.call_args
        self.assertEqual((file, argv), ("pnpm", ["pnpm", "install", "--frozen-lockfile"]))
        self.assertEqual(env["XDG_RUNTIME_DIR"], str(self.d))

    def test_an_existing_0700_folder_of_this_user_is_reused(self):
        os.mkdir(self.d, 0o700)
        os.chmod(self.d, 0o700)
        self.assertEqual(self.helper.lock_dir(), self.d)

    def test_a_fresh_folder_is_0700_under_a_permissive_umask(self):
        old = os.umask(0)
        self.addCleanup(os.umask, old)
        self.assertEqual(stat.S_IMODE(os.lstat(self.helper.lock_dir()).st_mode), 0o700)

    def test_xdg_runtime_dir_is_set_for_the_child_only(self):
        before = os.environ.get("XDG_RUNTIME_DIR")
        with mock.patch.object(self.helper.os, "execvpe"):
            self.helper.main(["--version"])
        self.assertEqual(os.environ.get("XDG_RUNTIME_DIR"), before)

    # --- refused ---
    def test_a_symlink_to_a_good_folder_is_refused(self):
        real = self.tmp / "real"
        os.mkdir(real, 0o700)
        os.chmod(real, 0o700)
        self.d.symlink_to(real)
        self.assertRefused()

    def test_a_dangling_symlink_is_refused(self):
        self.d.symlink_to(self.tmp / "nowhere")
        self.assertRefused()

    def test_a_plain_file_is_refused(self):
        self.d.write_text("")
        os.chmod(self.d, 0o700)
        self.assertRefused()

    def test_a_folder_with_a_mode_other_than_0700_is_refused(self):
        for mode in (0o755, 0o750, 0o770, 0o777, 0o711, 0o1700, 0o600):
            with self.subTest(mode=oct(mode)):
                if self.d.exists():
                    os.chmod(self.d, 0o700)
                    os.rmdir(self.d)
                os.mkdir(self.d)
                os.chmod(self.d, mode)
                if stat.S_IMODE(os.lstat(self.d).st_mode) != mode:
                    self.fail(f"cannot plant {oct(mode)} here")
                self.assertRefused()
                os.chmod(self.d, 0o700)

    def test_another_uids_folder_is_refused(self):
        other = os.getuid() + 1
        d = self.tmp / f"pnpm-xdg-{other}"
        os.mkdir(d, 0o700)
        os.chmod(d, 0o700)
        self.assertRefused(uid=other)


class contextlib_uid:
    """Report `uid` from the helper's os.getuid (None: leave it)."""

    def __init__(self, helper, uid):
        self.p = mock.patch.object(helper.os, "getuid", return_value=uid) if uid is not None else None

    def __enter__(self):
        if self.p:
            self.p.start()

    def __exit__(self, *exc):
        if self.p:
            self.p.stop()


class ProbeL8UsesTheHelperTests(unittest.TestCase):
    def test_l8_runs_pnpm_through_pnpm_run_py(self):
        lines = [l for l in PROBE.read_text().splitlines() if re.search(r'cmd_ok\("L8"', l)]
        self.assertEqual(len(lines), 1, lines)
        self.assertIn('"pnpm_run.py"', lines[0])
        self.assertNotIn('["pnpm", "install"', lines[0], "L8 never calls pnpm bare")


if __name__ == "__main__":
    unittest.main()
