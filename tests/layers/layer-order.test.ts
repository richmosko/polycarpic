// POLY-210g §10.11, ruling §11 (the Principal's decision 2): the eight-layer order. A relabelling: the same edges, new numbers and names. Everything is
// built on the General Ledger; import and aggregators supplement it from above and are never required. Each case names its mutant.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const layers = JSON.parse(readFileSync(join(root, 'layers.json'), 'utf8'));

const WANT: Record<string, number> = {
  db: 0, config: 0, mail: 0, auth: 1, tenancy: 1, secrets: 1, refdata: 2, ledger: 3, securities: 3, import: 4, posting: 5,
  reports: 6, tax: 6, portfolio: 6, ui: 7, web: 7, 'auth-app': 7, worker: 7, migrate: 7,
  parse: 4, parser: 7, // POLY-196 (ARCH @ 61b06440c): the parser sandbox's package and app
};

describe('layers.json carries the eight layers', () => {
  // Mutant: the old seven-layer names or numbers left in place.
  it('names are Platform, Identity, Reference data, Books, Sources, Posting, Insight, Delivery for 0 to 7', () => {
    expect(layers.layers).toEqual({ '0': 'Platform', '1': 'Identity', '2': 'Reference data', '3': 'Books', '4': 'Sources', '5': 'Posting', '6': 'Insight', '7': 'Delivery' });
  });
  it('every package sits on the ruled layer (ruling §11 table)', () => {
    const got = Object.fromEntries(Object.entries<any>(layers.packages).map(([k, v]) => [k, v.layer]));
    expect(got).toEqual(WANT);
  });
  // The point of the change: Sources sit above Books, so nothing in Books may import from import (it never did), and import may import ledger.
  it('the ledger and securities do not allow import, and import sits above the ledger', () => {
    expect(layers.packages.ledger.allow).not.toContain('import');
    expect(layers.packages.securities.allow).not.toContain('import');
    expect(layers.packages.import.layer).toBeGreaterThan(layers.packages.ledger.layer);
    expect(layers.packages.refdata.layer).toBeLessThan(layers.packages.securities.layer);
  });
  it('no allow-list changed: every edge still points at the same or a lower layer', () => {
    const byName = (n: string) => layers.packages[n.split('/')[0]!];
    for (const [k, p] of Object.entries<any>(layers.packages)) for (const a of p.allow as string[]) expect(byName(a).layer, `${k} -> ${a}`).toBeLessThanOrEqual(p.layer);
  });
});

describe('the structural check passes on the renumbered map', () => {
  // Mutant: layers.json and ARCH §2.1 disagree (the check compares them), or an edge now points upward.
  it('scripts/layers/check.mjs exits 0 on the real tree', () => {
    const r = spawnSync('node', [join(root, 'scripts/layers/check.mjs')], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
