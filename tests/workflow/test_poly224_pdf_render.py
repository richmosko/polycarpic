"""POLY-224 ruling Addendum 19 items 3-5: `scripts/print-pdf.mjs` runs the locked mermaid-cli by path and never npx, a diagram that
fails to render fails the export, and Chrome's --no-sandbox is passed on Linux only. A page that is not ready in time fails it too, and
`scripts/export-pdf.sh` passes that failure on.

A fake Chrome (a node script) speaks just enough of the DevTools protocol over a real WebSocket, so this runs where headless Chrome
cannot start (the macOS sandbox). It reports one diagram and records its own arguments. `mmdc` is a stub at the locked path.
The platform is set by a preload, so both sides of the Linux-only rule are checked on every machine.
"""
from __future__ import annotations

import functools
import http.server
import json
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

import workflow_helpers

SCRIPT = workflow_helpers.REPO_ROOT / "scripts" / "print-pdf.mjs"
EXPORT = workflow_helpers.REPO_ROOT / "scripts" / "export-pdf.sh"

FAKE_CHROME = r"""#!/usr/bin/env node
const http = require('http'), crypto = require('crypto'), fs = require('fs');
fs.writeFileSync(process.env.REC + '/chrome.json', JSON.stringify(process.argv.slice(2)));
const page = JSON.stringify({ sources: JSON.parse(process.env.DIAGRAMS), theme: {} });
let url = '';
const reply = (m) => {
  if (m.method === 'Page.navigate') url = m.params.url;
  if (m.method === 'Runtime.evaluate' && m.params.expression.includes('document.readyState')) return { result: { value: !(process.env.NOT_READY && url.includes(process.env.NOT_READY)) } };
  if (m.method === 'Target.createTarget') return { targetId: 't' };
  if (m.method === 'Target.attachToTarget') return { sessionId: 's' };
  if (m.method === 'Page.printToPDF') return { data: Buffer.from('%PDF-1.4 fake').toString('base64') };
  if (m.method === 'Runtime.evaluate') return { result: { value: m.params.expression.startsWith('JSON.stringify({sources') ? page : true } };
  return {};
};
const srv = http.createServer();
srv.on('upgrade', (req, sock) => {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  let buf = Buffer.alloc(0);
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4), op = buf[0] & 15;
      const body = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((b, i) => b ^ mask[i % 4]);
      buf = buf.subarray(at + 4 + len);
      if (op === 8) { sock.end(); return; }
      if (op !== 1) continue;
      const m = JSON.parse(body.toString());
      const out = Buffer.from(JSON.stringify({ id: m.id, result: reply(m) }));
      sock.write(Buffer.concat([out.length < 126 ? Buffer.from([0x81, out.length]) : Buffer.from([0x81, 126, out.length >> 8, out.length & 255]), out]));
    }
  });
});
srv.listen(0, '127.0.0.1', () => process.stderr.write('DevTools listening on ws://127.0.0.1:' + srv.address().port + '/devtools/browser/abc-1\n'));
setTimeout(() => process.exit(9), 60000);
"""

FAKE_MMDC = r"""#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2), arg = (f) => a[a.indexOf(f) + 1];
fs.appendFileSync(process.env.REC + '/mmdc.jsonl', JSON.stringify({ pptr: JSON.parse(fs.readFileSync(arg('-p'), 'utf8')) }) + '\n');
if (fs.readFileSync(arg('-i'), 'utf8').includes('BAD')) { console.error('stub: parse error'); process.exit(1); }
if (!fs.readFileSync(arg('-i'), 'utf8').includes('SILENT')) fs.writeFileSync(arg('-o'), 'png');
"""

FAKE_NPX = """#!/bin/sh
echo "$@" >> "$REC/npx"
exit 0
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class PrintPdfDiagramTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="poly224-render-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / "scripts").mkdir()
        shutil.copy(SCRIPT, self.tmp / "scripts" / "print-pdf.mjs")
        self.mmdc = self.tmp / "tools" / "pdf" / "node_modules" / ".bin" / "mmdc"
        self.mmdc.parent.mkdir(parents=True)
        self.exe(self.mmdc, FAKE_MMDC)
        (self.tmp / "bin").mkdir()
        self.exe(self.tmp / "bin" / "npx", FAKE_NPX)
        self.chrome = self.tmp / "chrome"
        self.exe(self.chrome, FAKE_CHROME)
        (self.tmp / "out").mkdir()
        self.out = self.tmp / "out" / "X.pdf"

    @staticmethod
    def exe(path, text):
        path.write_text(text)
        path.chmod(0o755)

    def export(self, diagrams=("graph TD; A-->B",), platform="linux", **extra):
        pre = self.tmp / "platform.cjs"
        pre.write_text("Object.defineProperty(process, 'platform', { value: %s });\n"
                       "require('os').platform = () => process.platform; require('module').syncBuiltinESMExports();\n" % json.dumps(platform))
        env = {"PATH": f"{self.tmp / 'bin'}:{os.environ['PATH']}", "HOME": str(self.tmp), "TMPDIR": str(self.tmp), "REC": str(self.tmp),
               "DIAGRAMS": json.dumps(list(diagrams)), **extra}
        return subprocess.run(["node", "--require", str(pre), str(self.tmp / "scripts" / "print-pdf.mjs"), str(self.chrome),
                               "http://127.0.0.1:1/X/index.html", str(self.out)], env=env, capture_output=True, text=True, timeout=90)

    def mmdc_calls(self):
        f = self.tmp / "mmdc.jsonl"
        return [json.loads(l) for l in f.read_text().splitlines()] if f.exists() else []

    def assertNoPdf(self, r):
        self.assertNotEqual(r.returncode, 0, "the export must fail: " + r.stderr)
        self.assertFalse(self.out.exists(), "no PDF is written")
        self.assertEqual(list(self.out.parent.iterdir()), [], "nothing is left beside the doc")

    def test_good_diagrams_go_through_the_locked_mmdc_and_a_pdf_is_written(self):
        r = self.export(("graph TD; A-->B", "graph TD; C-->D"))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(self.out.read_bytes().startswith(b"%PDF-"))
        self.assertEqual(len(self.mmdc_calls()), 2)
        self.assertFalse((self.tmp / "npx").exists(), "npx was run")

    def test_a_failed_diagram_fails_the_export(self):
        r = self.export(("graph TD; A-->B", "BAD"))
        self.assertNoPdf(r)
        self.assertIn("diagram 1", r.stderr)

    def test_a_diagram_with_no_image_fails_the_export_even_when_mmdc_exits_0(self):
        r = self.export(("SILENT",))
        self.assertNoPdf(r)
        self.assertIn("diagram 0", r.stderr)

    def test_a_missing_mmdc_fails_and_names_the_install_command(self):
        self.mmdc.unlink()
        r = self.export()
        self.assertNoPdf(r)
        self.assertIn("npm ci --ignore-scripts", r.stderr)
        self.assertFalse((self.tmp / "npx").exists(), "npx was run")

    # PRINT_PDF_READY_WAIT_MS shortens the wait for the page (30 s by default), as PRINT_PDF_DEVTOOLS_WAIT_MS does for the endpoint.
    def test_a_page_that_is_not_ready_in_time_fails_the_export(self):
        r = self.export(NOT_READY="/X/", PRINT_PDF_READY_WAIT_MS="1000")
        self.assertNoPdf(r)
        self.assertIn("not ready", r.stderr)

    def export_sh(self, *docs, **extra):
        """The real export-pdf.sh over the real print-pdf.mjs; a server that already answers on the port stands in for serve-docs.py."""
        shutil.copy(EXPORT, self.tmp / "scripts" / "export-pdf.sh")
        for d in docs:
            (self.tmp / "docs" / d).mkdir(parents=True, exist_ok=True)
            (self.tmp / "docs" / d / "index.html").write_text("<html></html>")
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(self.tmp / "docs"))
        handler.log_message = lambda *a: None
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        env = {"PATH": f"{self.tmp / 'bin'}:{os.environ['PATH']}", "HOME": str(self.tmp), "TMPDIR": str(self.tmp), "REC": str(self.tmp),
               "DIAGRAMS": "[]", "CHROME": str(self.chrome), "DOCS_PORT": str(srv.server_address[1]), "PRINT_PDF_READY_WAIT_MS": "1000", **extra}
        return subprocess.run(["bash", str(self.tmp / "scripts" / "export-pdf.sh"), *docs], env=env, capture_output=True, text=True, timeout=120)

    def test_export_pdf_sh_passes_the_failure_on_even_when_a_later_doc_renders(self):
        r = self.export_sh("PRD", "ARCH", NOT_READY="/PRD/")
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("not ready", r.stderr)
        self.assertFalse((self.tmp / "docs" / "PRD" / "PRD.pdf").exists())
        self.assertTrue((self.tmp / "docs" / "ARCH" / "ARCH.pdf").exists())

    def test_export_pdf_sh_succeeds_when_every_doc_renders(self):
        r = self.export_sh("PRD", "ARCH")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_no_npx_is_left_in_the_script(self):
        self.assertNotIn("npx", SCRIPT.read_text())

    def test_no_sandbox_is_passed_on_linux_only_at_both_sites(self):
        for platform, expected in (("linux", True), ("darwin", False)):
            with self.subTest(platform):
                (self.tmp / "mmdc.jsonl").unlink(missing_ok=True)
                r = self.export(platform=platform)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual("--no-sandbox" in json.loads((self.tmp / "chrome.json").read_text()), expected, "Chrome")
                calls = self.mmdc_calls()
                self.assertEqual(len(calls), 1, "the locked mmdc ran")
                self.assertEqual("--no-sandbox" in calls[0]["pptr"].get("args", []), expected, "mmdc's puppeteer config")


if __name__ == "__main__":
    unittest.main()
