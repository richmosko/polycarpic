import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { forbiddenIn, walk } from './module-graph.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const src = resolve(here, '../src');
const fx = (name: string) => resolve(here, 'fixtures/graph', name);

describe('module graph of the real package (S9.2, S9.5)', () => {
  it('the index graph reaches neither open.ts, keyring.ts nor any fs specifier', () => {
    expect(forbiddenIn(walk(resolve(src, 'index.ts')), src)).toEqual([]);
  });
  it('positive: the walk is not empty: it reaches suite.ts, aad.ts and the HPKE library from the index', () => {
    const g = walk(resolve(src, 'index.ts'));
    for (const f of ['suite.ts', 'aad.ts', 'errors.ts', 'types.ts']) expect(g.has(resolve(src, f)), f).toBe(true);
    expect(g.has('@hpke/core')).toBe(true);
  });
  it('positive: the walk from open.ts does reach keyring.ts and node:fs (a walker that finds nothing cannot pass)', () => {
    const g = walk(resolve(src, 'open.ts'));
    expect(g.has(resolve(src, 'keyring.ts'))).toBe(true);
    expect(g.has('node:fs')).toBe(true);
    expect(forbiddenIn(g, src).sort()).toEqual(['keyring.ts', 'node:fs', 'open.ts']);
  });
  it('the open graph does not reach the index-only seal path by accident of fs (keyring.ts is the only fs reader)', () => {
    const readers = ['suite.ts', 'aad.ts', 'errors.ts', 'types.ts', 'index.ts'].filter((f) => walk(resolve(src, f)).has('node:fs'));
    expect(readers).toEqual([]);
  });
});

// S9.4: each fault fixture must fail the same assertion the real index passes. R7.17: .js spelling and /// <reference path>.
describe('fault fixtures fail the assertion (S9.4, R7.14, R7.17)', () => {
  const faults: [string, string[]][] = [
    ['static-open', ['open.ts']],
    ['export-star', ['open.ts']],
    ['export-named', ['open.ts']],
    ['dynamic', ['open.ts']],
    ['transitive', ['open.ts']],
    ['keyring', ['keyring.ts']],
    ['fs', ['fs']],
    ['node-fs', ['node:fs']],
    ['fs-promises', ['fs/promises']],
    ['node-fs-promises', ['node:fs/promises']],
    ['type-import', ['open.ts']],
    ['js-spelling', ['open.ts']],
    ['extensionless', ['open.ts']],
    ['reference-path', ['open.ts']],
  ];
  for (const [name, expected] of faults) {
    it(`${name}: the index graph is refused, naming ${expected.join(', ')}`, () => {
      expect(forbiddenIn(walk(resolve(fx(name), 'index.ts')), fx(name))).toEqual(expected);
    });
  }
  it('positive beside them: the clean fixture passes, and its walk reaches its helper (the pass is not an empty walk)', () => {
    const g = walk(resolve(fx('clean'), 'index.ts'));
    expect(forbiddenIn(g, fx('clean'))).toEqual([]);
    expect(g.has(resolve(fx('clean'), 'helper.ts'))).toBe(true);
    // the unreferenced open.ts and keyring.ts sit in the same directory and are not pulled in
    expect(g.size).toBe(2);
  });
  it('an unresolvable relative import throws instead of passing silently', () => {
    expect(() => walk(resolve(fx('clean'), 'nowhere.ts'))).toThrow();
  });
});
