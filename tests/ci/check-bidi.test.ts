// POLY-134 B6: no literal bidirectional override or isolate characters in tracked text -- infra/ci/check-bidi.mjs.
// Contract: `bidiHits(text)` returns `{ line, col, code }` per literal U+202A-U+202E and U+2066-U+2069 (1-based line and
// column, `code` as `U+XXXX`). U+200E, U+200F and U+061C (the marks) pass. As a CLI it reads `git ls-files -z` in the cwd
// repo and prints `path:line` per hit: exit 1 with any hit, 0 with none. No allowlist. A file with a NUL byte is binary: skipped.
// Every character is built at run time: a literal here would trip the guard on this file.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { node, runBodies, steps, wf } from './helpers.ts';

type Hit = { line: number; col: number; code: string };
const bidiHits = async (text: string): Promise<Hit[]> => {
  const mod = (await import(new URL('../../infra/ci/check-bidi.mjs', import.meta.url).href)) as {
    bidiHits: (t: string) => Hit[];
  };
  return mod.bidiHits(text);
};

const ch = (cp: number) => String.fromCodePoint(cp);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const REFUSED = [...range(0x202a, 0x202e), ...range(0x2066, 0x2069)];
const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;

describe('bidiHits', () => {
  for (const cp of REFUSED) {
    it(`refuses ${hex(cp)}  [red if: that character is allowed]`, async () => {
      expect(await bidiHits(`a${ch(cp)}b`)).toEqual([{ line: 1, col: 2, code: hex(cp) }]);
    });
  }
  for (const cp of [0x200e, 0x200f, 0x061c, 0x2029, 0x202f, 0x2065, 0x206a, 0x2010]) {
    it(`accepts ${hex(cp)}  [red if: the range is wider than the refused set]`, async () => {
      expect(await bidiHits(`a${ch(cp)}b`)).toEqual([]);
    });
  }
  it('accepts the ASCII spellings of an escape  [red if: the text U+202E is refused]', async () => {
    expect(await bidiHits('write U+202E and \\u202E and &#x202E; here')).toEqual([]);
  });
  it('reports line and column of every hit  [red if: only the first hit is reported or positions drift]', async () => {
    const text = `ok\nx${ch(0x202e)}y${ch(0x2066)}\r\n${ch(0x2069)}`;
    expect(await bidiHits(text)).toEqual([
      { line: 2, col: 2, code: 'U+202E' },
      { line: 2, col: 4, code: 'U+2066' },
      { line: 3, col: 1, code: 'U+2069' },
    ]);
  });
});

describe('check-bidi.mjs CLI', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    });
    expect(r.status, r.stderr).toBe(0);
  };
  const repo = (files: Record<string, string | Buffer>, { tracked = true } = {}) => {
    const d = mkdtempSync(join(tmpdir(), 'bidi-'));
    made.push(d);
    git(d, 'init', '-q');
    for (const [f, body] of Object.entries(files)) {
      mkdirSync(dirname(join(d, f)), { recursive: true });
      writeFileSync(join(d, f), body);
    }
    if (tracked) git(d, 'add', '-f', '--', ...Object.keys(files));
    return d;
  };

  it('this repository holds no literal bidi control  [red if: a tracked file holds one]', () => {
    const r = node('check-bidi.mjs');
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('a planted U+202E exits 1 and names path:line  [red if: the character passes]', () => {
    const d = repo({ 'README.md': 'clean\n', 'docs/a.md': `one\ntwo ${ch(0x202e)}\n` });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(1);
    expect(r.stdout + r.stderr).toContain('docs/a.md:2');
    expect(r.stdout + r.stderr).not.toContain('README.md');
  });
  it('its ASCII escape exits 0  [red if: the escape text is refused]', () => {
    const d = repo({ 'docs/a.md': 'two U+202E\n' });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('the marks pass  [red if: U+200E, U+200F or U+061C is refused]', () => {
    const d = repo({ 'a.txt': `${ch(0x200e)}${ch(0x200f)}${ch(0x061c)}\n` });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('a test file is checked like any other  [red if: an allowlist exists]', () => {
    const d = repo({ 'tests/ci/x.test.ts': `// ${ch(0x2067)}\n` });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(1);
    expect(r.stdout + r.stderr).toContain('tests/ci/x.test.ts:1');
  });
  for (const name of ['notes.md', 'db/0001.sql', 'LICENSE']) {
    it(`a UTF-8 file ${name} is refused with path:line  [red if: binary-skip drops text files or the name decides]`, () => {
      const d = repo({ [name]: `héllo é\nline ${ch(0x2068 + 1)}\n`, 'ok.md': 'clean\n' });
      const r = node('check-bidi.mjs', { cwd: d });
      expect(r.code, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toContain(`${name}:2:6 U+2069`);
    });
  }
  for (const name of ['a.ts', 'a.svelte', 'db/a.sql', 'a.md', 'a.yml', 'a.sh', 'LICENSE']) {
    it(`${name} holding a NUL byte is still scanned  [red if: a NUL exempts a source or text file]`, () => {
      const body = Buffer.concat([Buffer.from('// x\n'), Buffer.from([0]), Buffer.from(`y${ch(0x202e)}\n`)]);
      const d = repo({ [name]: body });
      const r = node('check-bidi.mjs', { cwd: d });
      expect(r.code, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toContain(`${name}:2:`);
    });
  }
  for (const name of ['A.TS', 'B.Md', 'db/C.SQL', 'D.Svelte']) {
    it(`${name} holding a NUL byte is still scanned  [red if: the extension match is case-sensitive]`, () => {
      const body = Buffer.concat([Buffer.from('// x\n'), Buffer.from([0]), Buffer.from(`y${ch(0x202e)}\n`)]);
      const d = repo({ [name]: body });
      const r = node('check-bidi.mjs', { cwd: d });
      expect(r.code, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toContain(`${name}:2:`);
    });
  }
  it('a PNG holding the bytes of a bidi control is still skipped  [red if: real binaries are scanned]', () => {
    const body = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]), Buffer.from(ch(0x202e))]);
    const d = repo({ 'a.png': body });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('a binary file (NUL byte) is skipped  [red if: binaries are scanned as text]', () => {
    const d = repo({ 'a.bin': Buffer.concat([Buffer.from([0]), Buffer.from(ch(0x202e))]) });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('an untracked file passes  [red if: the check walks the filesystem]', () => {
    const d = repo({ 'a.md': ch(0x202e) }, { tracked: false });
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });
  it('outside a git repository it fails  [red if: a failed git ls-files reads as no offenders]', () => {
    const d = mkdtempSync(join(tmpdir(), 'bidi-norepo-'));
    made.push(d);
    const r = node('check-bidi.mjs', { cwd: d });
    expect(r.code, r.stdout + r.stderr).not.toBe(0);
  });
});

describe('ci.yml runs the bidi check on every PR', () => {
  it('the always-on guard job runs it, unconditionally  [red if: the step is missing, gated, or in a path-filtered job]', () => {
    const w = wf('ci.yml');
    const guard = w.jobs.guard!;
    expect(guard.if).toBeUndefined();
    const found = steps(guard).filter((s) => s.run?.includes('node infra/ci/check-bidi.mjs'));
    expect(found).toHaveLength(1);
    expect(found[0]!.if).toBeUndefined();
    expect(found[0]!.run).not.toMatch(/\|\|\s*(true|:)/);
    expect(runBodies(w).join('\n')).toContain('check-bidi.mjs');
  });
});
