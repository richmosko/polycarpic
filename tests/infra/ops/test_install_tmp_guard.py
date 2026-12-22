"""POLY-224 ruling Addendum 3 (install.sh accepted, interim guard) and Addendum 10 (no switch): infra/ops/install.sh exits 2, before
any git or ssh, when the resolved temp folder is under /private/tmp/claude* or the repo, and it reads no POLY_INSTALL_* variable.

Each run copies install.sh into a throwaway tree (its `repo` is that tree's root) with a logging `git` and `ssh` first on PATH. A
refusal asserts the exit code, the stderr text and that neither shim ran. The control (a temp folder outside both) asserts that the
guard admits it: install.sh goes on and calls git. The throwaway tree lives under this checkout's temp/ (gitignored), so on a
sandboxed Mac, where the default temp folder is itself under /private/tmp/claude, the control still has a folder outside both.
The /private/tmp/claude arm needs a real folder there, so it runs on macOS only.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

from base import OPS, REPO

GUARD_TEXT = "is under a sandbox temp area or the repo; run it with TMPDIR outside them"
FLAG_PREFIX = "POLY_INSTALL_"


class InstallTempGuard(unittest.TestCase):
    def setUp(self):
        scratch = REPO / "temp"
        scratch.mkdir(exist_ok=True)
        self.base = Path(tempfile.mkdtemp(prefix="poly224-install-", dir=str(scratch))).resolve()
        self.addCleanup(shutil.rmtree, str(self.base), True)
        self.tree, self.bin, self.log = self.base / "tree", self.base / "bin", self.base / "log"
        for d in (self.tree / "infra" / "ops", self.bin, self.log):
            d.mkdir(parents=True)
        shutil.copy2(str(OPS / "install.sh"), str(self.tree / "infra" / "ops" / "install.sh"))
        for name in ("git", "ssh"):
            shim = self.bin / name
            shim.write_text('#!/bin/sh\nprintf "%%s\\n" "$*" >> "$LOG/%s.log"\nexit 1\n' % name)
            os.chmod(str(shim), 0o755)

    def install(self, tmpdir):
        env = {k: v for k, v in os.environ.items() if not k.startswith(FLAG_PREFIX)}
        env.update(PATH="%s:%s" % (self.bin, os.environ["PATH"]), LOG=str(self.log), TMPDIR=str(tmpdir))
        p = subprocess.run(["sh", str(self.tree / "infra" / "ops" / "install.sh"), "polyops@box.example"], cwd=str(self.base),
                           env=env, capture_output=True, text=True, timeout=60)
        return p.returncode, p.stderr

    def calls(self, name):
        f = self.log / ("%s.log" % name)
        return f.read_text().splitlines() if f.exists() else []

    def assertRefused(self, tmpdir, expected_text=GUARD_TEXT):
        rc, err = self.install(tmpdir)
        self.assertEqual(rc, 2, "exit 2 -- stderr %r" % err)
        self.assertIn(expected_text, err)
        self.assertEqual(self.calls("git"), [], "no git before the guard")
        self.assertEqual(self.calls("ssh"), [], "no ssh before the guard")
        return err

    def test_temp_folder_inside_the_repo_is_refused_before_any_git_or_ssh(self):
        inside = self.tree / "temp"
        inside.mkdir()
        err = self.assertRefused(inside)
        self.assertIn(str(inside), err, "stderr names the resolved folder")

    def test_temp_folder_that_is_the_repo_root_is_refused(self):
        self.assertRefused(self.tree)

    def test_temp_folder_reached_through_a_symlink_into_the_repo_is_refused(self):
        inside = self.tree / "deep" / "tmp"
        inside.mkdir(parents=True)
        link = self.base / "link"
        link.symlink_to(inside)
        self.assertRefused(link)

    def test_temp_folder_that_is_not_a_folder_is_refused(self):
        self.assertRefused(self.base / "missing", "install.sh: TMPDIR is not a folder")

    @unittest.skipUnless(sys.platform == "darwin", "needs a real /private/tmp/claude* folder: macOS only (the laptop this guard is for)")
    def test_temp_folder_under_private_tmp_claude_is_refused(self):
        here = os.path.realpath(os.environ.get("TMPDIR") or "/tmp")
        parent = here if here.startswith("/private/tmp/claude") else "/private/tmp"
        d = Path(tempfile.mkdtemp(prefix="claude-poly224-", dir=parent))
        self.addCleanup(shutil.rmtree, str(d), True)
        self.assertTrue(os.path.realpath(d).startswith("/private/tmp/claude"), d)
        self.assertRefused(d)

    def test_control_a_temp_folder_outside_both_is_admitted(self):
        outside = self.base / "elsewhere"
        outside.mkdir()
        rc, err = self.install(outside)
        self.assertNotIn(GUARD_TEXT, err)
        self.assertNotIn("TMPDIR is not a folder", err)
        self.assertNotEqual(self.calls("git"), [], "past the guard install.sh calls git -- rc %d, stderr %r" % (rc, err))


class InstallInPlace(unittest.TestCase):
    """The real infra/ops/install.sh in this checkout, with logging git and ssh first on PATH (Addendum 10: wherever the refusal
    can be planted). In CI: a TMPDIR inside the checkout. Locally under the sandbox: the session's own TMPDIR."""

    def setUp(self):
        (REPO / "temp").mkdir(exist_ok=True)
        self.base = Path(tempfile.mkdtemp(prefix="poly224-inplace-", dir=str(REPO / "temp"))).resolve()
        self.addCleanup(shutil.rmtree, str(self.base), True)
        self.bin, self.log = self.base / "bin", self.base / "log"
        for d in (self.bin, self.log):
            d.mkdir()
        for name in ("git", "ssh"):
            shim = self.bin / name
            shim.write_text('#!/bin/sh\nprintf "%%s\\n" "$*" >> "$LOG/%s.log"\nexit 1\n' % name)
            os.chmod(str(shim), 0o755)

    def run_install(self, tmpdir):
        env = {k: v for k, v in os.environ.items() if not k.startswith(FLAG_PREFIX)}
        env.update(PATH="%s:%s" % (self.bin, os.environ["PATH"]), LOG=str(self.log), TMPDIR=str(tmpdir))
        p = subprocess.run(["sh", str(OPS / "install.sh"), "polyops@box.example"], cwd=str(self.base), env=env,
                           capture_output=True, text=True, timeout=60)
        calls = [n for n in ("git", "ssh") if (self.log / ("%s.log" % n)).exists()]
        return p.returncode, p.stderr, calls

    def test_a_temp_folder_inside_this_checkout_is_refused_before_any_git_or_ssh(self):
        inside = self.base / "tmp"
        inside.mkdir()
        rc, err, calls = self.run_install(inside)
        self.assertEqual((rc, calls), (2, []), err)
        self.assertIn(GUARD_TEXT, err)

    def test_the_session_temp_folder_is_refused_exactly_when_it_is_a_sandbox_temp_area(self):
        session = os.path.realpath(os.environ.get("TMPDIR") or "/tmp")
        rc, err, calls = self.run_install(session)
        if (session + "/").startswith("/private/tmp/claude") or (session + "/").startswith(str(REPO) + "/"):
            self.assertEqual((rc, calls), (2, []), err)
            self.assertIn(GUARD_TEXT, err)
        else:
            self.assertNotIn(GUARD_TEXT, err, "the session TMPDIR %s is neither area: the guard admits it" % session)


class InstallTempGuardHasNoSwitch(unittest.TestCase):
    def test_install_sh_reads_no_poly_install_variable(self):
        self.assertNotIn(FLAG_PREFIX, (OPS / "install.sh").read_text(), "Addendum 10: the guard has no switch")

    def test_no_code_or_test_file_sets_a_poly_install_variable(self):
        files = subprocess.run(["git", "ls-files", "-z", "--", "infra", "scripts", "tests", "apps", "packages", ".github", ".claude", ".githooks"],
                               cwd=str(REPO), capture_output=True, check=True).stdout.split(b"\0")
        hits = []
        for rel in filter(None, (f.decode() for f in files)):
            path = REPO / rel
            if rel == "tests/infra/ops/" + Path(__file__).name or not path.is_file() or path.is_symlink():
                continue
            try:
                if FLAG_PREFIX.encode() in path.read_bytes():
                    hits.append(rel)
            except OSError:
                continue
        self.assertEqual(hits, [], "no file outside the rulings names a POLY_INSTALL_* variable")


class InstallTestsSkipOnlyOnTheGuard(unittest.TestCase):
    """test_install.Install.install(): the guard's own exit 2 and message skip only with CI unset in a sandboxed shell; otherwise
    they fail the test naming the cause (the 253b220c8 form). Planted with a fake run result; the four states."""

    def _state(self, sandboxed, ci, rc=2, err="install.sh: the temp folder /x " + GUARD_TEXT + "\n"):
        import test_install as ti
        env = {k: v for k, v in os.environ.items() if k != "CI"}
        if ci is not None:
            env["CI"] = ci
        case = ti.Install("run")  # an instance only: setUp never runs, install() is called with its paths set below
        case.bin, case.log, case.repo = Path("/nonexistent"), Path("/nonexistent"), Path(".")
        fake = subprocess.CompletedProcess([], rc, "", err)
        with mock.patch.dict(os.environ, env, clear=True), mock.patch.object(ti, "_sandboxed", return_value=sandboxed), \
                mock.patch.object(ti.subprocess, "run", return_value=fake):
            try:
                return ("ran", case.install())
            except unittest.SkipTest as exc:
                return ("skip", str(exc))
            except AssertionError as exc:
                return ("fail", str(exc))

    def test_skips_only_when_sandboxed_and_ci_unset(self):
        status, msg = self._state(sandboxed=True, ci=None)
        self.assertEqual(status, "skip", msg)
        self.assertIn("Addendum 10", msg)

    def test_fails_naming_the_cause_otherwise(self):
        for sandboxed, ci in ((True, "true"), (False, None), (False, "true")):
            with self.subTest(sandboxed=sandboxed, ci=ci):
                status, msg = self._state(sandboxed, ci)
                self.assertEqual(status, "fail", msg)
                self.assertIn("this is not a local sandboxed shell", msg)

    def test_another_exit_2_is_returned_not_skipped(self):
        status, got = self._state(sandboxed=True, ci=None, err="install.sh: bad host\n")
        self.assertEqual((status, got[0]), ("ran", 2))


if __name__ == "__main__":
    unittest.main()
