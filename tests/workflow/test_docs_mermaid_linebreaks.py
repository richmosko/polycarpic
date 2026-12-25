"""POLY-79a: Mermaid node labels authored with `<br/>` must render as two lines.

Approach: a REAL render. Serve docs/ with scripts/serve-docs.py, load ARCH in
headless Chrome (the same binary search as scripts/export-pdf.sh), dump the DOM,
and assert the labels are not run together. A static loader-config test would
not do: investigation showed the cause is NOT htmlLabels/loader config (forcing
htmlLabels:true still yields "Off-boxbackup"). Root cause: the docs put the
source in `<pre class="mermaid">` as raw `<br/>`; the HTML parser turns that
into a real <br> element, and mermaid-init.js captures `el.textContent`
(dataset.source) and Mermaid reads textContent too, both of which drop element
nodes, so the break vanishes before Mermaid sees it. The assertion is fix-agnostic
(escape the source, or have the loader rebuild it).

Skipped only when no headless Chrome is installed. Mermaid is vendored and
same-origin, so a Chrome that fails to launch or a page that does not render
fails the test, as does a render that ran the labels together.
"""
from __future__ import annotations

import glob
import hashlib
import os
import shutil
import subprocess
import tempfile
import unittest

import workflow_helpers
from test_docs_server_restart import free_port, start, stop, wait_serving


def chrome_candidates() -> list:
    home = os.path.expanduser("~")
    cands = [shutil.which("chrome-headless-shell")]
    cands += sorted(glob.glob(f"{home}/.cache/puppeteer/chrome-headless-shell/*/*/chrome-headless-shell"), reverse=True)
    cands += [
        "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        shutil.which("chromium"), shutil.which("google-chrome"),
    ]
    return cands


def find_chrome() -> str | None:
    return next((c for c in chrome_candidates() if c and os.path.exists(c)), None)


_MACH_REFUSED: dict = {}


def chrome_mach_refused(chrome: str) -> bool:
    """POLY-224 E2: does this Chrome die at start on the sandbox's refused Mach rendezvous? One probe launch per binary; the answer is the
    probe's own stderr (`bootstrap_check_in ... MachPortRendezvousServer ... Permission denied`), never a test's exit code."""
    if chrome not in _MACH_REFUSED:
        with tempfile.TemporaryDirectory(prefix="poly224-chrome-probe-") as profile:
            try:
                r = subprocess.run([chrome, "--headless", "--disable-gpu", f"--user-data-dir={profile}", "--dump-dom", "about:blank"],
                                   capture_output=True, text=True, timeout=30)
                err = r.stderr
            except (OSError, subprocess.TimeoutExpired):
                err = ""
        _MACH_REFUSED[chrome] = "mach_port_rendezvous" in err or "bootstrap_check_in" in err
    return _MACH_REFUSED[chrome]


def chrome_gate(tc: unittest.TestCase, chrome: str) -> None:
    """Skip only when the Mach refusal is seen, the shell sandbox is on and CI is unset; with CI set or no sandbox, the refusal fails the test."""
    if not chrome_mach_refused(chrome):
        return
    from test_poly224_worktree_identity_hook import _sandboxed
    if os.environ.get("CI") or not _sandboxed():
        tc.fail("headless Chrome was refused at start (Mach rendezvous), and this is not a local sandboxed shell: the test would prove nothing")
    tc.skipTest("headless Chrome is refused at start in a sandboxed shell (Mach rendezvous, POLY-224 E2)")


def no_chrome(tc: unittest.TestCase) -> None:
    """POLY-224 Addendum 11: with CI set, a missing Chrome is a failure, not a skip (the runner must have one)."""
    msg = f"no headless Chrome found; tried: {tried_paths()}"
    if os.environ.get("CI"):
        tc.fail("SKIP CASE no-chrome is a failure in CI: " + msg)
    tc.skipTest("SKIP CASE no-chrome: " + msg)


def tried_paths() -> str:
    return ", ".join(str(c) for c in chrome_candidates() if c) or "(none resolved; PATH has no chrome-headless-shell, chromium or google-chrome)"


def dump_dom(chrome: str, page: str):
    """Serve docs/ and dump the rendered DOM of one page. Returns (run, dom)."""
    port = free_port()
    srv = start(port)
    try:
        if not wait_serving(srv, port):
            raise AssertionError("docs server did not start")
        run = subprocess.run(
            [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
             "--virtual-time-budget=20000", "--dump-dom", f"http://127.0.0.1:{port}/{page}/"],
            capture_output=True, text=True, timeout=90,
        )
        return run, run.stdout
    finally:
        stop(srv)
        if srv.stderr:
            srv.stderr.close()


class EveryDiagramParsesTests(unittest.TestCase):
    """Mermaid draws "Syntax error in text" in place of a diagram it cannot parse;
    no rendered doc may show it (ARCH 3.1c did: a `;` in a sequence-diagram Note)."""

    def test_no_doc_renders_a_mermaid_syntax_error(self):
        chrome = find_chrome()
        if not chrome:
            no_chrome(self)
        chrome_gate(self, chrome)
        for page in ("ARCH", "SECURITY", "DESIGN"):
            with self.subTest(page=page):
                run, dom = dump_dom(chrome, page)
                self.assertEqual(run.returncode, 0, f"chrome-launch-failed on {page}: exit={run.returncode} {run.stderr[-200:]}")
                self.assertIn('id="mermaid-', dom, f"{page}: no Mermaid diagram rendered at all")
                self.assertNotIn("Syntax error in text", dom, f"{page}: a diagram failed to parse")


class VendoredBundleIntegrityTests(unittest.TestCase):
    """The committed 3.6 MB bundle hashes to the committed sha256 (written by
    scripts/vendor-mermaid.sh); a hand edit fails here."""

    VENDOR = workflow_helpers.REPO_ROOT / "docs" / "_assets" / "vendor"

    def test_bundle_matches_its_committed_sha256(self):
        sha_file = self.VENDOR / "mermaid.min.js.sha256"
        self.assertTrue(sha_file.is_file(), f"{sha_file} is missing: the expected hash must be committed beside the bundle")
        fields = sha_file.read_text(encoding="utf-8").split()
        self.assertTrue(fields and len(fields[0]) == 64, f"{sha_file.name} must start with a 64-hex sha256")
        actual = hashlib.sha256((self.VENDOR / "mermaid.min.js").read_bytes()).hexdigest()
        self.assertEqual(actual, fields[0].lower(), "docs/_assets/vendor/mermaid.min.js differs from its committed sha256")


class MermaidLineBreakTests(unittest.TestCase):
    def test_arch_labels_break_onto_two_lines(self):
        chrome = find_chrome()
        if not chrome:
            no_chrome(self)
        chrome_gate(self, chrome)
        port = free_port()
        srv = start(port)
        try:
            self.assertTrue(wait_serving(srv, port), "docs server did not start")
            run = subprocess.run(
                [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
                 "--virtual-time-budget=20000", "--dump-dom",
                 f"http://127.0.0.1:{port}/ARCH/"],
                capture_output=True, text=True, timeout=90,
            )
            dom = run.stdout
        finally:
            stop(srv)
            if srv.stderr:
                srv.stderr.close()
        if 'id="mermaid-' not in dom or "Off-box" not in dom:
            # Environmental: Mermaid is CDN-loaded; offline/slow runners (CI) never
            # get a rendered diagram, which says nothing about <br/> handling.
            svgs = dom.count('id="mermaid-')
            seen = [m for m in ("Syntax error", "Failed to fetch", "Failed to load", "ERR_", "net::", "Unable to", "is not defined")
                    if m in dom or m in run.stderr]
            err_tail = " | ".join(l.strip() for l in run.stderr.splitlines() if l.strip())[-300:]
            detail = (
                f"chrome={chrome} exit={run.returncode} dom_bytes={len(dom)} "
                f"mermaid_svgs={svgs} off_box_label={'Off-box' in dom} visible_errors={seen or 'none'} "
                f"chrome_stderr_tail={err_tail or 'empty'}"
            )
            # Chrome that exits non-zero or dumps an empty DOM is a broken launch,
            # not an environment that cannot reach the CDN: that must fail, not skip.
            if run.returncode != 0 or not dom.strip():
                self.fail(f"chrome-launch-failed: {detail}")
            # Mermaid is vendored (docs/_assets/vendor/mermaid.min.js, same-origin):
            # a render that did not happen has no network excuse.
            self.fail(f"mermaid-did-not-render: {detail}")
        for run_together in ("Off-boxbackup", "Web app+ API", "Login IdPs,Resend"):
            self.assertFalse(run_together in dom, f"<br/> dropped: {run_together!r} rendered run together")


if __name__ == "__main__":
    unittest.main()
