"""POLY-79e stage 2 (seceng's review of 32dc13e5): the docs CSP and the pages under it.

The docs server sends a Content-Security-Policy. Pages must work under it, so no
page may carry an inline <script> body or an inline event-handler attribute (the
next one fails here), the header must carry the closing directives, and a styled
screen's state switcher (an external script reading location.hash) must still work
in a real headless Chrome.
"""
from __future__ import annotations

import re
import subprocess
import unittest
import urllib.request

import workflow_helpers
from test_docs_mermaid_linebreaks import chrome_gate, find_chrome, tried_paths
from test_docs_server_restart import free_port, start, stop, wait_serving

DOCS = workflow_helpers.REPO_ROOT / "docs"
SCRIPT_TAG = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.I | re.S)
HANDLER_ATTR = re.compile(r"<[a-zA-Z][^>]*\s(on[a-z]+)\s*=", re.I)


def doc_pages():
    return sorted(p for p in DOCS.rglob("*.html") if "vendor" not in p.parts)


class NoInlineScriptTests(unittest.TestCase):
    def test_there_are_pages_to_check(self):
        self.assertGreater(len(doc_pages()), 5)

    def test_no_page_has_an_inline_script_body(self):
        bad = []
        for p in doc_pages():
            for attrs, body in SCRIPT_TAG.findall(p.read_text(encoding="utf-8", errors="replace")):
                if body.strip():
                    bad.append(f"{p.relative_to(DOCS)}: inline <script{attrs}> body")
        self.assertEqual(bad, [], "inline scripts are blocked by the docs CSP; move them to an external file")

    def test_no_page_has_an_inline_event_handler_attribute(self):
        bad = []
        for p in doc_pages():
            text = SCRIPT_TAG.sub("", p.read_text(encoding="utf-8", errors="replace"))
            for m in HANDLER_ATTR.finditer(text):
                bad.append(f"{p.relative_to(DOCS)}: {m.group(1)}=")
        self.assertEqual(bad, [], "inline event handlers are blocked by the docs CSP")

    def test_the_scanner_sees_an_inline_script_and_a_handler(self):
        """Positive control: the regexes catch what they exist to catch."""
        self.assertTrue(any(b.strip() for _, b in SCRIPT_TAG.findall("<script>var a=1</script>")))
        self.assertFalse(any(b.strip() for _, b in SCRIPT_TAG.findall('<script src="x.js"></script>')))
        self.assertTrue(HANDLER_ATTR.search('<a href="#" onclick="go()">'))
        self.assertIsNone(HANDLER_ATTR.search('<a href="#" data-on="x">'))


class ServedHeaderAndStateSwitcherTests(unittest.TestCase):
    def setUp(self):
        self.port = free_port()
        self.srv = start(self.port)
        self.addCleanup(self._stop)
        self.assertTrue(wait_serving(self.srv, self.port), "docs server did not start")

    def _stop(self):
        stop(self.srv)
        if self.srv.stderr:
            self.srv.stderr.close()

    def test_the_csp_header_closes_object_base_and_framing(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/DESIGN/", timeout=10) as r:
            csp = r.headers.get("Content-Security-Policy", "")
        for directive in ("script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"):
            self.assertIn(directive, csp, f"CSP is {csp!r}")
        for weakening in ("'unsafe-inline'", "'unsafe-eval'"):
            self.assertNotIn(weakening, csp, f"CSP is {csp!r}")

    def test_a_styled_screen_state_switcher_works_under_the_csp(self):
        chrome = find_chrome()
        if not chrome:
            self.skipTest(f"SKIP CASE no-chrome: no headless Chrome found; tried: {tried_paths()}")
        chrome_gate(self, chrome)
        url = f"http://127.0.0.1:{self.port}/DESIGN/styled-screens/sign-in-second-step.html#wrong"
        run = subprocess.run(
            [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
             "--virtual-time-budget=5000", "--dump-dom", url],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(run.returncode, 0, f"chrome-launch-failed: exit={run.returncode} {run.stderr[-200:]}")
        shown = re.findall(r'<div class="([^"]*)" data-state="([^"]+)"', run.stdout)
        self.assertTrue(shown, "no .auth-state element in the dumped DOM")
        on = [state for cls, state in shown if "is-shown" in cls.split()]
        self.assertEqual(on, ["wrong"], f"states shown for #wrong: {on}")


if __name__ == "__main__":
    unittest.main()
