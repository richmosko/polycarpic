// POLY-65f (S32): `@poly/ledger/chart` is browser-safe because chart-types.ts imports NOTHING; the subpath maps to it and to nothing else; and no
// file a browser loads imports the package root. Each pin has a planted case that fails it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
/** Every module reference in a source text: static import/export-from, side-effect import, dynamic import(), require(). Comments are stripped first. */
function references(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const out: string[] = [];
  for (const m of code.matchAll(/(?:^|[;\s}])(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)) out.push(m[1]!);
  for (const m of code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  for (const m of code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  return out;
}
const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((n) => {
  const rel = join(dir, n);
  return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel];
});

describe('the reference finder (control: it sees what it must)', () => {
  it.each([
    ["import { a } from 'x';", ['x']], ["import type { A } from './a.ts';", ['./a.ts']], ["export * from './b';", ['./b']], ["import './c';", ['./c']],
    ["const f = () => import('d');", ['d']], ["const r = require('e');", ['e']], ["// import x from 'commented';\nexport const a = 1;", []],
  ])('%s', (src, want) => expect(references(src)).toEqual(want));
});

describe('S32: chart-types.ts imports nothing', () => {
  // Mutant: any import, re-export, dynamic import or require in the browser-safe module (even a type-only one).
  it('has no module reference at all', () => {
    expect(references(read('packages/ledger/src/chart-types.ts'))).toEqual([]);
  });
  it('the planted import is caught (the pin fails on it)', () => {
    expect(references(`${read('packages/ledger/src/chart-types.ts')}\nimport type { Tx } from './internal.ts';\n`)).toEqual(['./internal.ts']);
  });
  it('the subpath ./chart maps to chart-types.ts and the reads (chart.ts) have no subpath of their own', () => {
    const pkg = JSON.parse(read('packages/ledger/package.json')) as { exports: Record<string, unknown> };
    expect(pkg.exports['./chart']).toBe('./src/chart-types.ts');
    expect(Object.entries(pkg.exports).filter(([, v]) => String(v).endsWith('/chart.ts'))).toEqual([]);
  });
});

describe('S32: a browser file never imports the ledger package root', () => {
  // The files this loop adds that a browser loads: every Svelte component, and any client module whose path names the chart, categories or rules
  // (not server-only paths: +server, +page.server, +layout.server, lib/server, lib/api). Older modules (custodial/view.ts) are out of this pin.
  const SERVER = /\+server\.|\.server\.|[\\/]lib[\\/](server|api)[\\/]|\.test\./;
  const BROWSER = walk('apps/web/src').filter((p) => !SERVER.test(p) && (p.endsWith('.svelte') || (p.endsWith('.ts') && /chart|categor|rules/i.test(p))));
  it('the scan covers the web sources (control)', () => { expect(BROWSER.length).toBeGreaterThan(20); });
  it('none imports @poly/ledger (the root); only the /chart subpath is allowed', () => {
    const bad = BROWSER.filter((p) => references(read(p)).some((r) => r === '@poly/ledger' || (r.startsWith('@poly/ledger/') && r !== '@poly/ledger/chart')));
    expect(bad).toEqual([]);
  });
});
