"""POLY-224 ruling Addendum 3 (install.sh accepted, interim guard): infra/ops/install.sh exits 2, before any git or ssh, when the
resolved temp folder is under /private/tmp/claude* or the repo; and POLY_INSTALL_TMP_OK, which turns the guard off, is set only by
the test harness.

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
from pathlib import Path

from base import OPS, REPO

GUARD_TEXT = "is under a sandbox temp area or the repo; run it with TMPDIR outside them"
FLAG = "POLY_INSTALL_TMP_OK"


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
        env = {k: v for k, v in os.environ.items() if k != FLAG}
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


class InstallTempFlagOnlyInTheHarness(unittest.TestCase):
    def test_the_flag_appears_only_in_install_sh_and_the_ops_test_harness(self):
        files = subprocess.run(["git", "ls-files", "-z"], cwd=str(REPO), capture_output=True, check=True).stdout.split(b"\0")
        seen = []
        for rel in filter(None, (f.decode() for f in files)):
            path = REPO / rel
            if not path.is_file() or path.is_symlink():
                continue
            try:
                if FLAG.encode() in path.read_bytes():
                    seen.append(rel)
            except OSError:
                continue
        outside = [f for f in seen if f != "infra/ops/install.sh" and not f.startswith("tests/infra/ops/")]
        self.assertEqual(outside, [], "%s is the test harness's alone" % FLAG)
        self.assertIn("infra/ops/install.sh", seen)

    def test_install_sh_reads_the_flag_once_and_never_sets_it(self):
        text = (OPS / "install.sh").read_text()
        code = [l for l in text.splitlines() if FLAG in l and not l.lstrip().startswith("#")]
        self.assertEqual(code, ['if [ "${%s:-}" != 1 ]; then' % FLAG], code)

    def test_only_the_harness_env_sets_the_flag(self):
        setters = []
        for f in sorted((REPO / "tests" / "infra" / "ops").glob("*.py")):
            if f.name == Path(__file__).name:
                continue
            for n, line in enumerate(f.read_text().splitlines(), 1):
                if FLAG in line:
                    setters.append((f.name, line.strip()[:60]))
        self.assertEqual([s[0] for s in setters], ["test_install.py"], setters)


if __name__ == "__main__":
    unittest.main()
