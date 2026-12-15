// POLY-223: what Posted reads around a combine (ruling §3.3, §5 rows 16–19; AC 4; §8.13; seceng SC12, P18). The real Transactions page load, as
// ungroup-reads.test.ts runs it. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { entry, type Raw, type User, type World } from './helpers/posting';
import { line } from './helpers/manual';
import { eachAlone, grouped, ungroupRoute } from './helpers/import-ungroup';
import { body, combineRoute } from './helpers/import-combine';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

type As = 'owner' | 'manager' | 'viewer';
async function load(x: World, as: As): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const user: User = x[as];
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: x.e, switcher: [{ id: x.e, name: 'E', type: 'trust', role: as }] }),
    url: new URL('https://app.qa.test/transactions'),
    cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review;
}
const postedOf = (review: any, r: Raw) => review.posted.find((x: any) => x.rawTransactionId === r.id);
const keysDeep = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
};
const jn = (id: string) => entry(db, id).number;

describe('the trail after a combine (AC 4; ruling §3.3)', () => {
  it('every row of R: R\'s entryId and number; the trail holds the three originals at depth 1, each with its reversal, sorted by the original\'s journal number, reversal before original; each original\'s replacedBy is R  [red if: the up walk follows replaces_entry_id only]', async () => {
    const A = await grouped(w, [{ amount: '-1.00', payee: 'Trail A' }]);
    const B = await grouped(w, [{ amount: '-2.00', payee: 'Trail B' }, { amount: '-3.00', payee: 'Trail B2' }]);
    const C = await grouped(w, [{ amount: '-4.00', payee: 'Trail C' }]);
    const a = await combineRoute(w.e, w.manager, body([C.entry, A.entry, B.entry], [line(w.expenses, 'debit', '10.00')]));
    expect(a.status, a.text).toBe(201);
    const R = a.body.entry as { entryId: string; journalNumber: string };
    const review = await load(w, 'manager');
    const rows = [...A.rows, ...B.rows, ...C.rows];
    const rawIds = rows.map((r) => r.id);
    const originals = [A, B, C].map((o) => jn(o.entry));
    for (const r of rows) {
      const row = postedOf(review, r);
      expect(row, r.payee).toMatchObject({ kind: 'imported', entryId: R.entryId, journalNumber: R.journalNumber });
      const t = row.trail as any[];
      expect(t.map((x) => [x.depth, x.role]), 'three originals and three reversals at depth 1').toEqual([[1, 'reversal'], [1, 'original'], [1, 'reversal'], [1, 'original'], [1, 'reversal'], [1, 'original']]);
      expect(t.filter((x) => x.role === 'original').map((x) => x.journalNumber)).toEqual(originals);
      for (const o of t.filter((x) => x.role === 'original')) {
        expect(o.replacedBy).toHaveLength(1);
        expect(o.replacedBy[0]).toMatchObject({ entryId: R.entryId, journalNumber: R.journalNumber });
        expect(rawIds).toContain(o.replacedBy[0].rawTransactionId);
      }
      for (const v of t.filter((x) => x.role === 'reversal')) expect(v.replacedBy).toEqual([]);
    }
    for (const o of [A, B, C]) expect(review.posted.filter((x: any) => x.journalNumber === jn(o.entry)), 'no original is on a row').toEqual([]);
  });
  it('O10 round trip: combine A, B into R1; ungroup R1 into S1, S2; combine S1, S2 into R2: R2\'s trail has S1, S2 at depth 1, R1 at depth 2 and A, B at depth 3  [red if: the walk stops at one kind of parent]', async () => {
    const x = await world(db);
    const A = await grouped(x, [{ amount: '-5.00', payee: 'Deep A' }]);
    const B = await grouped(x, [{ amount: '-6.00', payee: 'Deep B' }]);
    const c1 = await combineRoute(x.e, x.manager, body([A.entry, B.entry], [line(x.expenses, 'debit', '11.00')]));
    expect(c1.status, c1.text).toBe(201);
    const u = await ungroupRoute(x, x.manager, c1.body.entry.entryId, eachAlone([...A.rows, ...B.rows], x.suspense));
    expect(u.status, u.text).toBe(201);
    const S = u.body.entries.map((e: { entryId: string }) => e.entryId) as string[];
    const c2 = await combineRoute(x.e, x.manager, body(S, [line(x.expenses, 'debit', '11.00')]));
    expect(c2.status, c2.text).toBe(201);
    const t = postedOf(await load(x, 'manager'), A.rows[0]!).trail as any[];
    const at = (d: number) => t.filter((e) => e.depth === d && e.role === 'original').map((e) => e.journalNumber);
    expect(at(1)).toEqual(S.map(jn));
    expect(at(2)).toEqual([c1.body.entry.journalNumber]);
    expect(at(3)).toEqual([jn(A.entry), jn(B.entry)]);
  });
});

describe('a viewer\'s Posted data after a combine (SC12; P18)', () => {
  it('after the O10 round trip a viewer sees the trail at every depth with no actorId anywhere; the manager\'s control shows the depth-2 entry  [red if: the actor mapping skipped for depth > 1]', async () => {
    const x = await world(db);
    const A = await grouped(x, [{ amount: '-7.00', payee: 'View A' }]);
    const B = await grouped(x, [{ amount: '-8.00', payee: 'View B' }]);
    const c1 = await combineRoute(x.e, x.manager, body([A.entry, B.entry], [line(x.expenses, 'debit', '15.00')]));
    const u = await ungroupRoute(x, x.manager, c1.body.entry.entryId, eachAlone([...A.rows, ...B.rows], x.suspense));
    const S = u.body.entries.map((e: { entryId: string }) => e.entryId) as string[];
    expect((await combineRoute(x.e, x.manager, body(S, [line(x.expenses, 'debit', '15.00')]))).status).toBe(201);
    const review = await load(x, 'viewer');
    const t = postedOf(review, A.rows[0]!).trail as any[];
    expect(t.some((e) => e.depth === 2), 'the depth-2 entry is in the viewer\'s trail').toBe(true);
    expect(keysDeep(review).has('actorId'), 'actorId at any depth').toBe(false);
    expect(JSON.stringify(review)).not.toContain(x.manager.id);
  });
});

describe('the trail read\'s SQL (SC12)', () => {
  const SRC = readFileSync(join(__dirname, '..', '..', 'packages', 'ledger', 'src', 'manual-reads.ts'), 'utf8');
  it('every read of journal_entry_original in manual-reads.ts filters entity_id; nothing reads raw_transaction.payload  [red if: a walk reads link rows of every entity]', () => {
    const reads = [...SRC.matchAll(/journal_entry_original\s+([a-z_0-9]+)/gi)];
    expect(reads.length, 'both walks read the link table').toBeGreaterThanOrEqual(2);
    for (const m of reads) expect(SRC.slice(m.index!, m.index! + 400), `read ${m[1]}`).toMatch(new RegExp(`\\b${m[1]}\\.entity_id\\s*=`));
    expect(SRC).not.toMatch(/payload/);
  });
});
