"""POLY-79 (79h): scripts/print-pdf.mjs must not leave its Chrome profile
(`/tmp/print-pdf-<pid>-<ms>`) behind when it is terminated by a signal.

A fake "Chrome" (a shell script) creates the --user-data-dir it is given, as
the real one does, records the path and its own pid, prints no DevTools
endpoint, and sleeps. print-pdf.mjs is then sent SIGTERM (or SIGINT) while it
waits for the endpoint. Any leftover profile dir and fake chrome are removed in
cleanup, so a failing run leaves nothing either.
"""
from __future__ import annotations

import os
import shutil
import signal
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import workflow_helpers

SCRIPT = workflow_helpers.REPO_ROOT / "scripts" / "print-pdf.mjs"
FAKE_CHROME = """#!/bin/sh
for a in "$@"; do
  case "$a" in --user-data-dir=*) d="${a#--user-data-dir=}";; esac
done
mkdir -p "$d"
echo "$d" > "$FAKE_CHROME_RECORD"
echo $$ >> "$FAKE_CHROME_RECORD"
exec sleep 120
"""


def node_available():
    return shutil.which("node") is not None


@unittest.skipUnless(node_available(), "node is not installed")
class PrintPdfCleanupTests(unittest.TestCase):
    def start(self):
        tmp = Path(tempfile.mkdtemp(prefix="print-pdf-test-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        chrome = tmp / "fake-chrome"
        chrome.write_text(FAKE_CHROME, encoding="utf-8")
        chrome.chmod(0o755)
        record = tmp / "record"
        env = dict(os.environ, FAKE_CHROME_RECORD=str(record))
        proc = subprocess.Popen(
            ["node", str(SCRIPT), str(chrome), "http://127.0.0.1:1/x/", str(tmp / "out.pdf")],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
        self.addCleanup(self._reap, proc, record)
        deadline = time.time() + 10
        while time.time() < deadline:
            if record.exists() and len(record.read_text().split()) >= 2:
                break
            time.sleep(0.05)
        else:
            self.fail("the fake chrome never started")
        profile, chrome_pid = record.read_text().split()[:2]
        self.addCleanup(shutil.rmtree, profile, ignore_errors=True)
        return proc, Path(profile), int(chrome_pid)

    @staticmethod
    def _reap(proc, record):
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        if record.exists():
            parts = record.read_text().split()
            if len(parts) >= 2:
                try:
                    os.kill(int(parts[1]), signal.SIGKILL)
                except OSError:
                    pass

    def wait_exit(self, proc):
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.fail("print-pdf.mjs did not exit after the signal")

    def alive(self, pid):
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False

    def test_sigterm_leaves_no_profile_dir_and_no_chrome(self):
        proc, profile, chrome_pid = self.start()
        self.assertTrue(profile.is_dir())
        proc.send_signal(signal.SIGTERM)
        self.wait_exit(proc)
        time.sleep(0.3)
        self.assertFalse(profile.exists(), f"a terminated export left {profile}")
        self.assertFalse(self.alive(chrome_pid), "a terminated export left its Chrome running")

    def test_sigint_leaves_no_profile_dir(self):
        proc, profile, _ = self.start()
        proc.send_signal(signal.SIGINT)
        self.wait_exit(proc)
        self.assertFalse(profile.exists(), f"an interrupted export left {profile}")

    def test_the_failure_path_still_cleans_up(self):
        """Positive control: chrome exiting early goes through fail() -> cleanup()."""
        tmp = Path(tempfile.mkdtemp(prefix="print-pdf-test-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        chrome = tmp / "fake-chrome"
        chrome.write_text(FAKE_CHROME.replace("exec sleep 120", "exit 3"), encoding="utf-8")
        chrome.chmod(0o755)
        record = tmp / "record"
        r = subprocess.run(
            ["node", str(SCRIPT), str(chrome), "http://127.0.0.1:1/x/", str(tmp / "out.pdf")],
            env=dict(os.environ, FAKE_CHROME_RECORD=str(record)), capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(r.returncode, 1, r.stderr)
        profile = Path(record.read_text().split()[0])
        self.addCleanup(shutil.rmtree, profile, ignore_errors=True)
        self.assertFalse(profile.exists(), f"the failure path left {profile}")


if __name__ == "__main__":
    unittest.main()
