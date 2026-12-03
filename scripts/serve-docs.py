#!/usr/bin/env python3
"""
serve-docs.py — Local server for docs/ with a comments API.

Serves docs/ over http://localhost:PORT (default 8765) and adds:

  GET  /api/comments?doc=<PRD|ARCH|SECURITY|DESIGN>
       → returns the parsed comments from docs/<doc>/comments.md as JSON.

  POST /api/comments
       body: {"doc": "<PRD|ARCH|SECURITY|DESIGN>", "section": "<id>", "body": "..."}
       → appends a `## §<section>\n\n<body>` block to docs/<doc>/comments.md
         (creates the file with a standard preamble if missing).

Localhost-only — binds 127.0.0.1; no auth needed. Path-validates the `doc`
parameter against a whitelist so it can't be coerced into reading or writing
arbitrary files.

Run from the repo root:
    ./scripts/serve-docs.sh        # wrapper that calls this script
    python3 scripts/serve-docs.py  # direct invocation (cross-platform)

Override the port via env: DOCS_PORT=8080 ./scripts/serve-docs.sh
"""

import http.server
import json
import os
import re
import socketserver
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("DOCS_PORT", "8765"))
HOST = "127.0.0.1"

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"

VALID_DOCS = {"PRD", "ARCH", "SECURITY", "DESIGN"}
ANCHOR_RE = re.compile(r"^## §([a-z][a-z0-9-]*)\s*$")
SECTION_ID_RE = re.compile(r"^[a-z][a-z0-9-]*$")


def comments_path(doc: str) -> Path:
    if doc not in VALID_DOCS:
        raise ValueError(f"invalid doc: {doc!r}")
    return DOCS_DIR / doc / "comments.md"


def parse_comments(path: Path) -> list[dict]:
    """Return [{section, body}, ...] from a comments.md file (or [] if absent)."""
    if not path.exists():
        return []
    blocks: list[dict] = []
    current_section: str | None = None
    current_body: list[str] = []
    for line in path.read_text().splitlines():
        m = ANCHOR_RE.match(line)
        if m:
            if current_section is not None:
                blocks.append({"section": current_section, "body": "\n".join(current_body).strip()})
            current_section = m.group(1)
            current_body = []
        elif current_section is not None:
            current_body.append(line)
    if current_section is not None:
        blocks.append({"section": current_section, "body": "\n".join(current_body).strip()})
    return blocks


def append_comment(doc: str, section: str, body: str) -> None:
    """Append a `## §section\\n\\nbody` block to docs/<doc>/comments.md."""
    if not body.strip():
        raise ValueError("empty comment body")
    if not SECTION_ID_RE.match(section):
        raise ValueError(f"invalid section id: {section!r}")
    path = comments_path(doc)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        preamble = (
            f"# {doc} Comments\n\n"
            f"Working notes for review of `docs/{doc}/index.html`. "
            f"Comments are removed when `/refine-doc` addresses them.\n\n---\n\n"
        )
        path.write_text(preamble)
    existing = path.read_text()
    sep = "" if existing.endswith("\n\n") else ("\n" if existing.endswith("\n") else "\n\n")
    with path.open("a") as f:
        f.write(f"{sep}## §{section}\n\n{body.strip()}\n")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS_DIR), **kwargs)

    def guess_type(self, path):
        """Declare UTF-8 on every text/* response. Without a charset the
        browser guesses Windows-1252 for .md (text/markdown) and renders
        em-dashes as 'â€”'; docs are always UTF-8."""
        ctype = super().guess_type(path)
        if ctype.startswith("text/") and "charset" not in ctype:
            ctype += "; charset=utf-8"
        return ctype

    def log_message(self, fmt, *args):
        sys.stderr.write(f"  {self.command} {self.path} → {args[1] if len(args) > 1 else '-'}\n")

    def end_headers(self):  # noqa: N802
        """Every response -- static files via SimpleHTTPRequestHandler's own
        send_head() (which calls this before returning the file object to
        copy), and the JSON API via _send_json below -- must tell the
        browser never to use a cached copy. SimpleHTTPRequestHandler only
        ever sends Last-Modified, which several browsers treat as a
        heuristic-caching green light; the Principal has twice hit a stale
        index.html or docs/_assets/*.js during review (black Mermaid boxes,
        a flow that wouldn't render) as a result. Cache-Control: no-store
        is the directive that actually stops that; Pragma: no-cache is
        belt-and-suspenders for any HTTP/1.0-era cache still in the path."""
        self.send_header("Cache-Control", "no-store")
        self.send_header("Pragma", "no-cache")
        # The docs load only same-origin script (the pinned, vendored Mermaid)
        # and talk only to this server: a hostile script can neither be
        # injected inline nor send what it reads anywhere else.
        # Also: no plugins, no re-pointed relative URLs, no framing (a framed
        # comment form would post same-origin), and images/fonts only from here
        # or inline data (closes CSS-driven fetches to another host).
        self.send_header(
            "Content-Security-Policy",
            "script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; "
            "frame-ancestors 'none'; img-src 'self' data:; font-src 'self'; form-action 'self'",
        )
        super().end_headers()

    def _refuse(self, status: int, message: str) -> None:
        """Refuse before any body is read or any file is touched; close the
        connection so an unread request body cannot desync a kept-alive one."""
        self.close_connection = True
        self._send_json(status, {"error": message})

    def _loopback_names(self) -> set:
        port = self.server.server_address[1]
        return {f"127.0.0.1:{port}", f"localhost:{port}"}

    def _host_ok(self) -> bool:
        """DNS-rebinding guard, GET and POST: Host must be this server's own
        loopback name and bound port (a missing Host is refused too)."""
        if self.headers.get("Host", "") in self._loopback_names():
            return True
        self._refuse(421, "misdirected request: unexpected Host")
        return False

    def _post_checks_ok(self) -> bool:
        """Cross-site POST guard: a present Origin must be our own loopback
        origin (403); the body must be declared application/json (415), which
        forces a CORS preflight this server never answers."""
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {f"http://{n}" for n in self._loopback_names()}:
            self._refuse(403, "forbidden: cross-origin request")
            return False
        ctype = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if ctype != "application/json":
            self._refuse(415, "unsupported media type: application/json required")
            return False
        return True

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):  # noqa: N802
        if self._host_ok():
            super().do_HEAD()

    def do_GET(self):  # noqa: N802
        if not self._host_ok():
            return
        parsed = urlparse(self.path)
        if parsed.path == "/api/comments":
            qs = parse_qs(parsed.query)
            doc = qs.get("doc", [""])[0]
            try:
                comments = parse_comments(comments_path(doc))
            except ValueError as e:
                self._send_json(400, {"error": str(e)})
                return
            except Exception as e:
                self._send_json(500, {"error": str(e)})
                return
            self._send_json(200, {"doc": doc, "comments": comments})
            return
        super().do_GET()

    def do_POST(self):  # noqa: N802
        if not (self._host_ok() and self._post_checks_ok()):
            return
        if urlparse(self.path).path != "/api/comments":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length))
            append_comment(payload.get("doc", ""), payload.get("section", ""), payload.get("body", ""))
            self._send_json(200, {"status": "ok"})
        except ValueError as e:
            self._send_json(400, {"error": str(e)})
        except Exception as e:
            self._send_json(500, {"error": str(e)})


class ReuseServer(socketserver.ThreadingTCPServer):
    # Rebind immediately after a restart despite TIME_WAIT leftovers.
    allow_reuse_address = True
    # One handler thread per connection: a browser's idle keep-alive or
    # speculative preconnect used to hold the single-threaded accept loop,
    # hanging every later request until that socket closed.
    daemon_threads = True


def main():
    os.chdir(REPO_ROOT)
    print(f"Serving docs/ at http://{HOST}:{PORT}/")
    print(f"  Index:    http://{HOST}:{PORT}/")
    print(f"  PRD:      http://{HOST}:{PORT}/PRD/")
    print(f"  ARCH:     http://{HOST}:{PORT}/ARCH/")
    print(f"  SECURITY: http://{HOST}:{PORT}/SECURITY/")
    print(f"  DESIGN:   http://{HOST}:{PORT}/DESIGN/")
    print(f"\nComments API:")
    print(f"  GET  /api/comments?doc=<PRD|ARCH|SECURITY|DESIGN>")
    print(f"  POST /api/comments  body={{doc, section, body}}")
    print(f"\nCtrl+C to stop.\n")
    with ReuseServer((HOST, PORT), Handler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")


if __name__ == "__main__":
    main()
