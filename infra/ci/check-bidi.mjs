// POLY-134 B6: no literal bidirectional override or isolate characters in tracked text. U+202A-U+202E and U+2066-U+2069
// reorder displayed text, so a reviewer reads something other than what the parser sees. Write the escape (`U+202E`)
// instead. The marks U+200E, U+200F and U+061C are not refused. No allowlist: every tracked text file is read.
// It reads the git index and the files on disk. A file with a source or text extension, or none, is scanned whatever
// bytes it holds (a NUL is legal in a comment and must not hide a control); a NUL byte skips only the other files.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Built from code points, never written as literals: this file is scanned like any other.
const REFUSED = new RegExp(`[${String.fromCodePoint(0x202a)}-${String.fromCodePoint(0x202e)}${String.fromCodePoint(0x2066)}-${String.fromCodePoint(0x2069)}]`, "u");

const TEXT = /\.(ts|mts|cts|js|mjs|cjs|svelte|sql|md|json|yml|yaml|html|css|sh|py|toml|txt)$/i;
const isText = (path) => TEXT.test(path) || !/.\./.test(path.slice(path.lastIndexOf('/') + 1));

export const bidiHits = (text) => {
  const hits = [];
  let line = 1;
  let col = 0;
  for (const c of text) {
    if (c === '\n') {
      line += 1;
      col = 0;
      continue;
    }
    col += 1;
    REFUSED.lastIndex = 0;
    if (REFUSED.test(c)) {
      hits.push({ line, col, code: `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}` });
    }
  }
  return hits;
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // A failing git throws and exits non-zero: it never reads as "no offenders".
  const listing = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let bad = 0;
  for (const path of listing.split('\0')) {
    if (!path) continue;
    const buf = readFileSync(path);
    if (buf.includes(0) && !isText(path)) continue;
    for (const h of bidiHits(buf.toString('utf8'))) {
      // JSON quoting: a file name holding a newline cannot start a log line of its own (a workflow command).
      console.error(`${JSON.stringify(path).slice(1, -1)}:${h.line}:${h.col} ${h.code}`);
      bad += 1;
    }
  }
  if (bad) {
    console.error('Literal bidi control characters are refused: write the escape as text, for example U+202E.');
    process.exit(1);
  }
}
