import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { forbiddenIn, selfMapOf, walk } from './module-graph.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const pkgDir = resolve(here, '..');
const src = resolve(pkgDir, 'src');
const realSelf = selfMapOf(pkgDir);

describe('module graph of the real package (S9.2, S9.5)', () => {
  it('the self map is built from the exports map: "." and "./open"', () => {
    expect([...realSelf.keys()].sort()).toEqual(['@poly/secrets', '@poly/secrets/open']);
    expect(realSelf.get('@poly/secrets')).toBe(resolve(src, 'index.ts'));
    expect(realSelf.get('@poly/secrets/open')).toBe(resolve(src, 'open.ts'));
  });
  it('the index graph reaches neither open.ts, keyring.ts nor any fs specifier', () => {
    expect(forbiddenIn(walk(resolve(src, 'index.ts'), realSelf), src)).toEqual([]);
  });
  it('positive: the walk is not empty: it reaches suite.ts, aad.ts and the HPKE library from the index', () => {
    const g = walk(resolve(src, 'index.ts'), realSelf);
    for (const f of ['suite.ts', 'aad.ts', 'errors.ts', 'types.ts']) expect(g.has(resolve(src, f)), f).toBe(true);
    expect(g.has('@hpke/core')).toBe(true);
  });
  it('positive: the walk from open.ts does reach keyring.ts and node:fs (a walker that finds nothing cannot pass)', () => {
    const g = walk(resolve(src, 'open.ts'), realSelf);
    expect(g.has(resolve(src, 'keyring.ts'))).toBe(true);
    expect(g.has('node:fs')).toBe(true);
    expect(forbiddenIn(g, src).sort()).toEqual(['keyring.ts', 'node:fs', 'open.ts']);
  });
  it('keyring.ts is the only module that reaches node:fs', () => {
    const readers = ['suite.ts', 'aad.ts', 'errors.ts', 'types.ts', 'index.ts'].filter((f) => walk(resolve(src, f), realSelf).has('node:fs'));
    expect(readers).toEqual([]);
  });
});

// S9.4: each fault tree is written to its own mkdtemp directory at run time (none is a file in the repo), and must fail the
// same assertion the real index passes. R7.14, R7.17: .js spelling, extensionless, `/// <reference path>`, self-reference.
const base = mkdtempSync(join(tmpdir(), 'poly-secrets-graph-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

type Tree = Record<string, string>;
function build(name: string, files: Tree): { dir: string; self: Map<string, string> } {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  const all: Tree = { 'open.ts': 'export const open = 1;\n', 'keyring.ts': 'export const keyring = 1;\n', ...files };
  for (const [f, text] of Object.entries(all)) writeFileSync(join(dir, f), text);
  return { dir, self: new Map([['@poly/secrets', join(dir, 'index.ts')], ['@poly/secrets/open', join(dir, 'open.ts')]]) };
}

describe('fault trees fail the assertion (S9.4, R7.14, R7.17, self-reference)', () => {
  const faults: [string, Tree, string[]][] = [
    ['static-open', { 'index.ts': "import { open } from './open.ts';\nexport { open };\n" }, ['open.ts']],
    ['export-star', { 'index.ts': "export * from './open.ts';\n" }, ['open.ts']],
    ['export-named', { 'index.ts': "export { open } from './open.ts';\n" }, ['open.ts']],
    ['dynamic', { 'index.ts': "export const load = () => import('./open.ts');\n" }, ['open.ts']],
    ['transitive', { 'index.ts': "export { reach } from './helper.ts';\n", 'helper.ts': "export { open as reach } from './open.ts';\n" }, ['open.ts']],
    ['keyring', { 'index.ts': "import { keyring } from './keyring.ts';\nexport { keyring };\n" }, ['keyring.ts']],
    ['fs', { 'index.ts': "import { readFileSync } from 'fs';\nexport { readFileSync };\n" }, ['fs']],
    ['node-fs', { 'index.ts': "import { readFileSync } from 'node:fs';\nexport { readFileSync };\n" }, ['node:fs']],
    ['fs-promises', { 'index.ts': "import { readFile } from 'fs/promises';\nexport { readFile };\n" }, ['fs/promises']],
    ['node-fs-promises', { 'index.ts': "import { readFile } from 'node:fs/promises';\nexport { readFile };\n" }, ['node:fs/promises']],
    ['type-import', { 'index.ts': "import type { open } from './open.ts';\nexport type Reached = typeof open;\n" }, ['open.ts']],
    ['js-spelling', { 'index.ts': "export { open } from './open.js';\n" }, ['open.ts']],
    ['extensionless', { 'index.ts': "export { open } from './open';\n" }, ['open.ts']],
    ['reference-path', { 'index.ts': '/// <reference path="./open.ts" />\nexport const x = 1;\n' }, ['open.ts']],
    ['self-reference', { 'index.ts': "export { open } from '@poly/secrets/open';\n" }, ['open.ts']],
    ['self-reference-dynamic', { 'index.ts': "export const load = () => import('@poly/secrets/open');\n" }, ['open.ts']],
    ['self-reference-via-helper', { 'index.ts': "export { reach } from './helper.ts';\n", 'helper.ts': "export { open as reach } from '@poly/secrets/open';\n" }, ['open.ts']],
  ];
  for (const [name, files, expected] of faults) {
    it(`${name}: the index graph is refused, naming ${expected.join(', ')}`, () => {
      const { dir, self } = build(name, files);
      expect(forbiddenIn(walk(join(dir, 'index.ts'), self), dir)).toEqual(expected);
    });
  }
  it('positive beside them: the clean tree passes, and its walk reaches its helper (the pass is not an empty walk)', () => {
    const { dir, self } = build('clean', { 'index.ts': "export { value } from './helper.ts';\n", 'helper.ts': 'export const value = 1;\n' });
    const g = walk(join(dir, 'index.ts'), self);
    expect(forbiddenIn(g, dir)).toEqual([]);
    expect(g.has(join(dir, 'helper.ts'))).toBe(true);
    expect(g.size).toBe(2); // the unreferenced open.ts and keyring.ts in the same directory are not pulled in
  });
  it('a self-reference to the index itself is allowed and does not loop', () => {
    const { dir, self } = build('self-index', { 'index.ts': "export { x } from '@poly/secrets';\nexport const x = 1;\n" });
    expect(forbiddenIn(walk(join(dir, 'index.ts'), self), dir)).toEqual([]);
  });
  it('an @poly/secrets specifier missing from the self map fails the walk, and so does an unresolvable relative import', () => {
    const { dir, self } = build('unmapped', { 'index.ts': "export { z } from '@poly/secrets/nowhere';\n" });
    expect(() => walk(join(dir, 'index.ts'), self)).toThrow();
    const clean = build('missing', { 'index.ts': "export { z } from './nowhere.ts';\n" });
    expect(() => walk(join(clean.dir, 'index.ts'), clean.self)).toThrow();
  });
  it('other bare specifiers (a different package) are leaves, not self-references', () => {
    const { dir, self } = build('leaf', { 'index.ts': "export { x } from '@poly/other/open';\n" });
    const g = walk(join(dir, 'index.ts'), self);
    expect(g.has('@poly/other/open')).toBe(true);
    expect(forbiddenIn(g, dir)).toEqual([]);
  });
});
