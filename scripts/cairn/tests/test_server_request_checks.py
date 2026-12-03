"""POLY-79 (M5): request checks on the cairn board server.

A POST needs a loopback Origin (if one is sent), a loopback Host with the bound
port, and Content-Type application/json (403 / 421 / 415); the Host check also
covers GET, the SSE stream included (DNS rebinding). A refused POST must change
nothing on disk. Mirrors tests/workflow/test_docs_server_request_checks.py.
"""
from __future__ import annotations

import http.client
import json
import unittest

import helpers  # noqa: F401

import cairn

import test_server
from test_server import ServerTestCase

NEW_ISSUE = json.dumps({"title": "Probe"})


class BoardRequestChecks(ServerTestCase):
    def issue_files(self):
        return sorted(p.name for p in (self.data_dir / "issues").glob("*.md"))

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

    def post(self, path="/api/issue", body=NEW_ISSUE, **kw):
        headers = {"Content-Type": "application/json"}
        headers.update(kw.pop("headers", {}))
        return self.req("POST", path, headers=headers, body=body, **kw)

    def test_foreign_origin_is_403_and_creates_nothing(self):
        before = self.issue_files()
        self.assertEqual(self.post(headers={"Origin": "https://evil.example"}), 403)
        self.assertEqual(self.issue_files(), before)

    def test_null_origin_is_403(self):
        self.assertEqual(self.post(headers={"Origin": "null"}), 403)

    def test_foreign_origin_is_403_on_mutation_routes(self):
        hdr = {"Origin": "https://evil.example"}
        self.assertEqual(self.post("/api/issue/PT-1", json.dumps({"status": "done"}), headers=hdr), 403)
        self.assertEqual(self.post("/api/record/PT-1", json.dumps({}), headers=hdr), 403)

    def test_text_plain_is_415_and_creates_nothing(self):
        before = self.issue_files()
        status = self.req("POST", "/api/issue", headers={"Content-Type": "text/plain"}, body=NEW_ISSUE)
        self.assertEqual(status, 415)
        self.assertEqual(self.issue_files(), before)

    def test_missing_content_type_is_415(self):
        self.assertEqual(self.req("POST", "/api/issue", body=NEW_ISSUE), 415)

    def test_foreign_host_post_is_421_and_creates_nothing(self):
        before = self.issue_files()
        self.assertEqual(self.post(host="evil.example"), 421)
        self.assertEqual(self.post(host=f"evil.example:{self.port}"), 421)
        self.assertEqual(self.issue_files(), before)

    def test_foreign_host_get_is_421(self):
        self.assertEqual(self.req("GET", "/api/board", host="rebind.example"), 421)
        self.assertEqual(self.req("GET", "/api/board", host=f"rebind.example:{self.port}"), 421)

    def test_foreign_host_sse_is_421(self):
        import socket
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        self.addCleanup(s.close)
        s.sendall(b"GET /api/events HTTP/1.1\r\nHost: rebind.example\r\nConnection: close\r\n\r\n")
        status_line, _, _ = test_server._sse_read_headers(s)
        self.assertIn(" 421 ", status_line)

    def test_rebinding_host_with_the_right_port_is_421(self):
        self.assertEqual(self.req("GET", "/api/board", host=f"attacker.example:{self.port}"), 421)

    def test_trailing_dot_origin_is_403(self):
        before = self.issue_files()
        for origin in (f"http://127.0.0.1.:{self.port}", f"http://localhost.:{self.port}"):
            self.assertEqual(self.post(headers={"Origin": origin}), 403, origin)
        self.assertEqual(self.issue_files(), before)

    def test_same_origin_json_post_creates_issue(self):
        before = self.issue_files()
        status = self.post(headers={"Origin": f"http://127.0.0.1:{self.port}"})
        self.assertIn(status, (200, 201))
        self.assertEqual(len(self.issue_files()), len(before) + 1)

    def test_localhost_origin_and_host_and_charset_succeed(self):
        status = self.post(
            host=f"localhost:{self.port}",
            headers={"Origin": f"http://localhost:{self.port}", "Content-Type": "application/json; charset=utf-8"},
        )
        self.assertIn(status, (200, 201))

    def test_get_with_correct_host_succeeds(self):
        self.assertEqual(self.req("GET", "/api/board"), 200)


if __name__ == "__main__":
    unittest.main()
