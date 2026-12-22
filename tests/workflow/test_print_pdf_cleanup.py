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

import functools
import glob
import http.server
import threading

import workflow_helpers
from test_docs_mermaid_linebreaks import chrome_gate, find_chrome, no_chrome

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
        deadline = time.time() + 30  # generous: a loaded runner starts node slowly; a healthy run leaves at once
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
            proc.wait(timeout=30)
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
            env=dict(os.environ, FAKE_CHROME_RECORD=str(record)), capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(r.returncode, 1, r.stderr)
        profile = Path(record.read_text().split()[0])
        self.addCleanup(shutil.rmtree, profile, ignore_errors=True)
        self.assertFalse(profile.exists(), f"the failure path left {profile}")


@unittest.skipUnless(node_available(), "node is not installed")
class PrintPdfEndpointWaitTests(unittest.TestCase):
    """The wait for Chrome's DevTools endpoint: set by PRINT_PDF_DEVTOOLS_WAIT_MS, and a timeout says what Chrome wrote."""

    def export(self, body, wait_ms):
        tmp = Path(tempfile.mkdtemp(prefix="print-pdf-test-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        chrome = tmp / "fake-chrome"
        chrome.write_text(FAKE_CHROME.replace("exec sleep 120", body), encoding="utf-8")
        chrome.chmod(0o755)
        record = tmp / "record"
        r = subprocess.run(
            ["node", str(SCRIPT), str(chrome), "http://127.0.0.1:1/x/", str(tmp / "out.pdf")],
            env=dict(os.environ, FAKE_CHROME_RECORD=str(record), PRINT_PDF_DEVTOOLS_WAIT_MS=str(wait_ms)),
            capture_output=True, text=True, timeout=60,
        )
        profile = Path(record.read_text().split()[0])
        self.addCleanup(shutil.rmtree, profile, ignore_errors=True)
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertFalse(profile.exists(), f"a failed export left {profile}")
        return r.stderr

    def test_a_timeout_names_the_wait_and_shows_what_chrome_wrote(self):
        err = self.export('echo "dbus is slow" >&2\nexec sleep 120', 1500)
        self.assertIn("timeout waiting for DevTools endpoint after 1500 ms", err)
        self.assertIn("dbus is slow", err)

    def test_an_endpoint_inside_the_wait_is_taken(self):
        # the address answers nothing, so the run fails one step later: that step is only reached with the endpoint read
        late = 'sleep 2\necho "ws://127.0.0.1:1/devtools/browser/abc-123" >&2\nexec sleep 120'
        err = self.export(late, 30000)
        self.assertIn("failed to open DevTools WebSocket", err)
        self.assertNotIn("timeout waiting", err)


SLOW_CHROME = """#!/bin/sh
# Real headless Chrome behind a wrapper that shuts down slowly and recreates its
# cache dir on the way out: the measured behaviour, made deterministic.
for a in "$@"; do
  case "$a" in --user-data-dir=*) d="${a#--user-data-dir=}";; esac
done
"$REAL_CHROME" "$@" &
child=$!
trap 'sleep 1; kill $child 2>/dev/null; wait $child 2>/dev/null; mkdir -p "$d/Default/Cache"; exit 0' TERM
wait $child
"""

STRAGGLER_CHROME = """#!/bin/sh
# Real headless Chrome behind a wrapper that exits as soon as it is told to, while a helper it started (as Chrome's
# zygote, GPU and network processes can) outlives it and keeps writing into the profile: the late write, made deterministic.
for a in "$@"; do
  case "$a" in --user-data-dir=*) d="${a#--user-data-dir=}";; esac
done
"$REAL_CHROME" "$@" &
child=$!
( while :; do mkdir -p "$d/Default/Cache" 2>/dev/null; sleep 0.1; done ) >/dev/null 2>&1 &
trap 'kill $child 2>/dev/null; wait $child 2>/dev/null; exit 0' TERM
wait $child
"""


@unittest.skipUnless(node_available(), "node is not installed")
class PrintPdfNormalRunTests(unittest.TestCase):
    """devops measured (poly-79h exporter-leak note): even a run that finishes
    normally leaves /tmp/print-pdf-<pid>-<ms> behind, because Chrome recreates
    Default/Cache after the same-tick delete. Real headless Chrome, a one-page
    static site (no Mermaid, so no mmdc), exit 0, then no folder for that pid."""

    def test_a_normal_export_leaves_no_profile_dir(self):
        self.export_leaves_nothing(SLOW_CHROME)

    def test_a_helper_that_outlives_chrome_cannot_recreate_the_profile(self):
        """POLY-264: a process Chrome started that outlives the main one is stopped with it, so it cannot write into the profile after the delete."""
        self.export_leaves_nothing(STRAGGLER_CHROME)

    def export_leaves_nothing(self, wrapper_script):
        if not find_chrome():
            no_chrome(self)
        chrome_gate(self, find_chrome())  # POLY-224 E2: the real Chrome is refused at start in a sandboxed shell
        site = Path(tempfile.mkdtemp(prefix="print-pdf-site-"))
        self.addCleanup(shutil.rmtree, site, ignore_errors=True)
        (site / "index.html").write_text("<html><body><h1>Probe</h1></body></html>", encoding="utf-8")
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site))
        handler.log_message = lambda *a, **k: None
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close(), t.join(5)))
        out = site / "out.pdf"
        bases = {"/tmp", tempfile.gettempdir(), os.path.realpath(tempfile.gettempdir())}

        def profiles():
            return {d for base in bases for d in glob.glob(os.path.join(base, "print-pdf-*"))}

        before = profiles()
        wrapper = site / "slow-chrome"
        wrapper.write_text(wrapper_script, encoding="utf-8")
        wrapper.chmod(0o755)
        proc = subprocess.Popen(
            ["node", str(SCRIPT), str(wrapper), f"http://127.0.0.1:{srv.server_address[1]}/index.html", str(out)],
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
            env=dict(os.environ, REAL_CHROME=find_chrome()),
        )
        try:
            _, err = proc.communicate(timeout=180)  # above the endpoint wait (60 s) plus the page-ready wait (30 s)
        except subprocess.TimeoutExpired:
            proc.kill()
            self.fail("print-pdf.mjs did not finish")
        time.sleep(2.5)  # a still-shutting-down Chrome recreates its cache dir after the exporter exits
        left = sorted(d for d in profiles() - before if "print-pdf-site-" not in d and "print-pdf-test-" not in d)
        for d in left:
            self.addCleanup(shutil.rmtree, d, ignore_errors=True)
        self.assertEqual(proc.returncode, 0, err)
        self.assertTrue(out.exists() and out.stat().st_size > 0, "the export must still write the PDF")
        self.assertEqual(left, [], f"a normal export left its Chrome profile: {left}")


if __name__ == "__main__":
    unittest.main()
