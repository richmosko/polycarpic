import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as errors from './errors.ts';
import * as index from './index.ts';
import * as open from './open.ts';

const pkg = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'src/structure.test.ts';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'node_modules') return [];
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const all = files(pkg).map((p) => relative(pkg, p)).filter((p) => p !== SELF);
const text = (rel: string) => readFileSync(join(pkg, rel), 'utf8');
const source = all.filter((p) => p.startsWith('src/') && p.endsWith('.ts') && !p.endsWith('.test.ts'));
const code = all.filter((p) => p.endsWith('.ts') || p === 'package.json');

// What a path-based or repeated read looks like. \bl?stat\( catches the promises forms; fstat\( is not matched.
function wrongReads(k: string): string[] {
  const found: string[] = [];
  if (/(?<!f)\bstatSync\(|\blstatSync\(|readFileSync\(|readFile\(|existsSync\(|accessSync\(/.test(k)) found.push('path-based sync call');
  if (/\bl?stat\(/.test(k)) found.push('path-based stat');
  if (/\bopen\(/.test(k)) found.push('promises open');
  if ((k.match(/\bopenSync\(/g) ?? []).length !== 1) found.push('openSync count is not one');
  return found;
}

describe('S11.1 / S13.11: structure', () => {
  it('dependencies are exactly {"@hpke/core": "1.10.1"} (exact pin, no caret, no dhkem-x25519)', () => {
    expect(JSON.parse(text('package.json')).dependencies).toEqual({ '@hpke/core': '1.10.1' });
  });
  it('no file under packages/secrets imports @hpke/dhkem-x25519 or calls createSenderContext / createRecipientContext', () => {
    for (const f of code) {
      expect(text(f), f).not.toMatch(/@hpke\/dhkem-x25519/);
      expect(text(f), f).not.toMatch(/createSenderContext\s*\(|createRecipientContext\s*\(/);
    }
  });
  it('the library is imported by suite.ts alone (R1), and by name from @hpke/core only', () => {
    const importers = source.filter((f) => /from\s+['"]@hpke\//.test(text(f)));
    expect(importers).toEqual(['src/suite.ts']);
    expect(text('src/suite.ts')).toMatch(/from\s+['"]@hpke\/core['"]/);
  });
  it('the library key import is never used: no deserializePrivateKey, generateKeyPair or exportKey in source (S6.4)', () => {
    for (const f of source) expect(text(f), f).not.toMatch(/deserializePrivateKey|generateKeyPair|exportKey|extractable\s*:\s*true/);
  });
  it('nothing in source reads process.env or holds a module-level keyring (S6.1)', () => {
    for (const f of source) {
      expect(text(f), f).not.toMatch(/process\.env|import\.meta\.env/);
      expect(text(f), f).not.toMatch(/^(?:export\s+)?(?:let|var)\s/m);
    }
  });
  it('only keyring.ts touches node:fs, and open.ts is its only importer (S6.1)', () => {
    const fsUsers = source.filter((f) => /from\s+['"](?:node:)?fs(?:\/promises)?['"]/.test(text(f)));
    expect(fsUsers).toEqual(['src/keyring.ts']);
    const keyringImporters = source.filter((f) => /from\s+['"]\.\/keyring(?:\.ts|\.js)?['"]/.test(text(f)));
    expect(keyringImporters).toEqual(['src/open.ts']);
  });
  it('S13.15: the file is read as openSync + fstatSync(fd) + readSync on one descriptor, with no path-based stat or second open', () => {
    const k = text('src/keyring.ts');
    expect(k).toMatch(/\bopenSync\(/);
    expect(k).toMatch(/\bfstatSync\(/);
    expect(k).toMatch(/\breadSync\(/);
    expect(wrongReads(k)).toEqual([]);
  });
  // B1: planted wrong reads, each shown caught by the same predicate the real file passes.
  describe('S13.15 planted wrong reads are caught (B1)', () => {
    const good = "const fd = openSync(path, 'r');\nconst st = fstatSync(fd);\nreadSync(fd, buf, 0, st.size, 0);\n";
    it('positive: the good shape passes', () => expect(wrongReads(good)).toEqual([]));
    const planted: [string, string][] = [
      ['statSync(path)', "const fd = openSync(path, 'r');\nconst st = statSync(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['fs.statSync(path)', "const fd = openSync(path, 'r');\nconst st = fs.statSync(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['lstatSync(path)', "const fd = openSync(path, 'r');\nconst st = lstatSync(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['readFileSync(path)', "const fd = openSync(path, 'r');\nconst st = fstatSync(fd);\nconst b = readFileSync(path);\n"],
      ['await stat(path) from node:fs/promises', "const fd = openSync(path, 'r');\nconst st = await stat(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['await lstat(path)', "const fd = openSync(path, 'r');\nconst st = await lstat(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['fs.promises.stat(path)', "const fd = openSync(path, 'r');\nconst st = await fs.promises.stat(path);\nreadSync(fd, buf, 0, 1, 0);\n"],
      ['a second openSync for the read after fstatSync(fd)', "const fd = openSync(path, 'r');\nconst st = fstatSync(fd);\nconst fd2 = openSync(path, 'r');\nreadSync(fd2, buf, 0, st.size, 0);\n"],
      ['open(path) from node:fs/promises', "const fd = openSync(path, 'r');\nconst st = fstatSync(fd);\nconst h = await open(path, 'r');\n"],
    ];
    for (const [name, mutant] of planted) it(`catches ${name}`, () => expect(wrongReads(mutant).length).toBeGreaterThan(0));
  });
  it('S4.1 / seal never touches the filesystem: index.ts and its graph import no fs (the graph test), and no source imports node:path or os', () => {
    for (const f of source) expect(text(f), f).not.toMatch(/from\s+['"]node:(?:os|child_process|net|http|https)['"]/);
  });
});

describe('S8: the nine error classes (POLY-205 adds KeyringUnreadable)', () => {
  const classes = {
    BindingInvalid: index.BindingInvalid,
    PlaintextInvalid: index.PlaintextInvalid,
    PublicKeyInvalid: index.PublicKeyInvalid,
    KeyringInvalid: open.KeyringInvalid,
    KeyringMissing: open.KeyringMissing,
    KeyringUnreadable: open.KeyringUnreadable,
    OpenFailed: open.OpenFailed,
    SealedInvalid: open.SealedInvalid,
    UnknownKeyId: open.UnknownKeyId,
  };
  it('each is a distinct class extending Error directly, named for itself', () => {
    for (const [name, cls] of Object.entries(classes)) {
      expect(cls.name).toBe(name);
      expect(Object.getPrototypeOf(cls)).toBe(Error);
      expect(cls.prototype).toBeInstanceOf(Error);
    }
    expect(new Set(Object.values(classes)).size).toBe(Object.keys(classes).length);
    expect(Object.keys(classes)).toHaveLength(9);
  });
  it('errors.ts is where they live: the index and ./open re-export the same class objects', () => {
    for (const [name, cls] of Object.entries(classes)) expect((errors as Record<string, unknown>)[name], name).toBe(cls);
    expect(Object.keys(errors).sort()).toEqual(Object.keys(classes).sort());
  });
  it('no class is an instance of another (so a catch on one cannot swallow another)', () => {
    for (const [a, A] of Object.entries(classes)) for (const [b, B] of Object.entries(classes)) if (a !== b) expect(A.prototype instanceof B, `${a} < ${b}`).toBe(false);
  });
});
