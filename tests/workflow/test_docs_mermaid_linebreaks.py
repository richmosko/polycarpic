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
import os
import shutil
import subprocess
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


def tried_paths() -> str:
    return ", ".join(str(c) for c in chrome_candidates() if c) or "(none resolved; PATH has no chrome-headless-shell, chromium or google-chrome)"


class MermaidLineBreakTests(unittest.TestCase):
    def test_arch_labels_break_onto_two_lines(self):
        chrome = find_chrome()
        if not chrome:
            self.skipTest(f"SKIP CASE no-chrome: no headless Chrome found; tried: {tried_paths()}")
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
