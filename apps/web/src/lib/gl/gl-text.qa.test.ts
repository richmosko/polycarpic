// POLY-206d (qa): G12's source scan and G8's hash edges, beside frontend's journal.test.ts.
// G12 (seceng M1): the General Ledger components and lib/journal (the Transactions popovers) draw stored text as Svelte text only: no {@html}, innerHTML, outerHTML, insertAdjacentHTML or DOMParser.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseJeHash } from './journal';

const web = fileURLToPath(new URL('../../..', import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const SOURCES = [join(web, 'src/lib/gl'), join(web, 'src/routes/general-ledger'), join(web, 'src/lib/journal')].flatMap(walk).filter((p) => /\.(svelte|ts)$/.test(p) && !/\.test\.ts$/.test(p));

describe('G12: GL components draw text as text', () => {
  it('scans a non-empty set of GL sources (the walk finds the screens) [red if: the scan reads nothing]', () => {
    expect(SOURCES.some((p) => p.endsWith('MapTab.svelte'))).toBe(true);
    expect(SOURCES.some((p) => p.endsWith('EntryDetail.svelte'))).toBe(true);
    expect(SOURCES.filter((p) => p.includes('routes/general-ledger')).length).toBeGreaterThan(0);
    expect(SOURCES.some((p) => p.endsWith('ManualPopover.svelte'))).toBe(true);
  });
  it('no source uses {@html}, innerHTML, outerHTML, insertAdjacentHTML or DOMParser [red if: a label or description goes through an HTML sink]', () => {
    const hits = SOURCES.flatMap((p) => readFileSync(p, 'utf8').split('\n').flatMap((l, i) =>
      /\{@html\b|\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bDOMParser\b/.test(l) ? [`${p.slice(web.length)}:${i + 1}`] : []));
    expect(hits).toEqual([]);
  });
});

describe('G8: the #je- hash, edges beyond journal.test.ts', () => {
  it.each([
    ['#je-1234567890123456789', '1234567890123456789'],
    ['#je-0000000000000000001', '1'],
  ])('admits %s as %s (19 digits is the bound) [red if: the bound is under 19]', (h, n) => expect(parseJeHash(h)).toBe(n));
  it.each(['#JE-12', '#je-+12', '#je--1', '#je-1.5', '#je-1e3', '#je-١٢', '#je-１２', '#je-12\n', 'x#je-12', '#je-12#je-13', '##je-12', '#je-12%00', '#je- 12'])(
    'refuses %j [red if: the pattern loses an anchor, takes a sign, case or a non-ASCII digit]', (h) => expect(parseJeHash(h)).toBeNull());
});
