"""POLY-79 (M4): scripts/serve-docs.py request checks.

A POST needs a loopback Origin (if one is sent), a loopback Host with the bound
port, and Content-Type application/json; the Host check also covers GET (DNS
rebinding). Refusals assert the status AND that nothing was written.

In-process server on an ephemeral port with DOCS_DIR pointed at a temp dir, so
the same-origin positive case never writes into the repo's docs/.
"""
from __future__ import annotations

import http.client
import importlib.util
import json
import tempfile
import threading
import unittest
from pathlib import Path

import workflow_helpers

SCRIPT = workflow_helpers.REPO_ROOT / "scripts" / "serve-docs.py"
BODY = json.dumps({"doc": "PRD", "section": "intro", "body": "hello"})


def load_module():
    spec = importlib.util.spec_from_file_location("serve_docs_under_test", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class DocsRequestChecks(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.docs = Path(tmp.name)
        (self.docs / "PRD").mkdir()
        self.mod.DOCS_DIR = self.docs
        self.srv = self.mod.ReuseServer(("127.0.0.1", 0), self.mod.Handler)
        self.port = self.srv.server_address[1]
        t = threading.Thread(target=self.srv.serve_forever, daemon=True)
        t.start()
        self.addCleanup(lambda: (self.srv.shutdown(), self.srv.server_close(), t.join(5)))
        self.comments = self.docs / "PRD" / "comments.md"

    def req(self, method, path, headers=None, body=None, host="default"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        h = dict(headers or {})
        h["Host"] = f"127.0.0.1:{self.port}" if host == "default" else host
        for k, v in h.items():
            c.putheader(k, v)
        data = body.encode() if body is not None else None
        if data is not None:
            c.putheader("Content-Length", str(len(data)))
        c.endheaders(data)
        r = c.getresponse()
        r.read()
        c.close()
        return r.status

    def post(self, **kw):
        headers = {"Content-Type": "application/json"}
        headers.update(kw.pop("headers", {}))
        return self.req("POST", "/api/comments", headers=headers, body=BODY, **kw)

    def test_foreign_origin_is_403_and_writes_nothing(self):
        status = self.post(headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        self.assertFalse(self.comments.exists(), "a refused POST must not write comments.md")

    def test_null_origin_is_403(self):
        self.assertEqual(self.post(headers={"Origin": "null"}), 403)
        self.assertFalse(self.comments.exists())

    def test_loopback_origin_on_another_port_is_403(self):
        self.assertEqual(self.post(headers={"Origin": f"http://127.0.0.1:{self.port + 1}"}), 403)
        self.assertFalse(self.comments.exists())

    def test_text_plain_is_415_and_writes_nothing(self):
        status = self.req("POST", "/api/comments", headers={"Content-Type": "text/plain"}, body=BODY)
        self.assertEqual(status, 415)
        self.assertFalse(self.comments.exists())

    def test_missing_content_type_is_415(self):
        self.assertEqual(self.req("POST", "/api/comments", body=BODY), 415)
        self.assertFalse(self.comments.exists())

    def test_foreign_host_post_is_421_and_writes_nothing(self):
        self.assertEqual(self.post(host="evil.example"), 421)
        self.assertEqual(self.post(host=f"evil.example:{self.port}"), 421)
        self.assertFalse(self.comments.exists())

    def test_foreign_host_get_is_421(self):
        self.assertEqual(self.req("GET", "/api/comments?doc=PRD", host="evil.example"), 421)
        self.assertEqual(self.req("GET", "/PRD/", host=f"rebind.example:{self.port}"), 421)

    def test_foreign_host_head_is_421(self):
        self.assertEqual(self.req("HEAD", "/PRD/", host="evil.example"), 421)

    def test_rebinding_host_with_the_right_port_is_421_on_get_and_head(self):
        for method in ("GET", "HEAD"):
            self.assertEqual(self.req(method, "/api/comments?doc=PRD", host=f"attacker.example:{self.port}"), 421, method)

    def test_trailing_dot_origin_is_403(self):
        for origin in (f"http://127.0.0.1.:{self.port}", f"http://localhost.:{self.port}"):
            self.assertEqual(self.post(headers={"Origin": origin}), 403, origin)
        self.assertFalse(self.comments.exists())

    def test_same_origin_json_post_succeeds(self):
        for origin in (f"http://127.0.0.1:{self.port}", f"http://localhost:{self.port}"):
            self.assertEqual(self.post(headers={"Origin": origin}), 200, origin)
        self.assertIn("hello", self.comments.read_text())

    def test_post_without_origin_succeeds(self):
        self.assertEqual(self.post(), 200)
        self.assertIn("hello", self.comments.read_text())

    def test_localhost_host_and_json_charset_succeed(self):
        status = self.post(host=f"localhost:{self.port}", headers={"Content-Type": "application/json; charset=utf-8"})
        self.assertEqual(status, 200)

    def test_get_with_correct_host_succeeds(self):
        self.assertEqual(self.req("GET", "/api/comments?doc=PRD"), 200)


if __name__ == "__main__":
    unittest.main()
