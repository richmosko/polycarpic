// POLY-222: what Posted reads around an ungroup (ruling §3.5, §4, Addendum 1 A1.1; AC 5; traps 2, 13; seceng SC7). The real Transactions page load, as
// correct-import-reads.test.ts runs it. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { entry, type Raw, type User, type World } from './helpers/posting';
import { line } from './helpers/manual';
import { correctImportRoute, importBody } from './helpers/import-correct';
import { eachAlone, group, grouped, ungroupRoute } from './helpers/import-ungroup';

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
/** Every key at any depth of `v`. */
const keysDeep = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
};

// ------------------------------------------------------------------ the trail both ways (AC 5, D10)
describe('the trail after an ungroup (AC 5; ruling §3.5)', () => {
  it('each successor\'s row: its own entryId and number, corrected, the trail\'s original is E with replacedBy listing every successor {entryId, journalNumber, rawTransactionId} by journal number; the reversal\'s replacedBy is empty  [red if: no sibling read, or replacedBy on one side only]', async () => {
    const E = await grouped(w, [{ amount: '-4.00', payee: 'Trail A' }, { amount: '-5.00', payee: 'Trail B' }, { amount: '-6.00', payee: 'Trail C' }]);
    const eNo = entry(db, E.entry).number;
    const a = await ungroupRoute(w, w.manager, E.entry, { groups: [group([E.rows[0]!, E.rows[1]!], w.suspense), group([E.rows[2]!], w.expenses)] });
    expect(a.status, a.text).toBe(201);
    const [s1, s2] = a.body.entries as { entryId: string; journalNumber: string }[];
    const review = await load(w, 'manager');
    const want = [
      { entryId: s1!.entryId, journalNumber: s1!.journalNumber, rawTransactionId: [E.rows[0]!.id, E.rows[1]!.id].sort()[0] },
      { entryId: s2!.entryId, journalNumber: s2!.journalNumber, rawTransactionId: E.rows[2]!.id },
    ];
    for (const [i, r] of E.rows.entries()) {
      const row = postedOf(review, r);
      const mine = i < 2 ? s1! : s2!;
      expect(row, `row ${i + 1}`).toMatchObject({ kind: 'imported', entryId: mine.entryId, journalNumber: mine.journalNumber, corrected: true });
      const original = row.trail.find((t: any) => t.role === 'original');
      expect(original.journalNumber).toBe(eNo);
      expect(original.replacedBy).toEqual(want);
      for (const t of row.trail.filter((t: any) => t.role === 'reversal')) expect(t.replacedBy).toEqual([]);
    }
    expect(review.posted.filter((x: any) => x.journalNumber === eNo), 'E is on no row').toEqual([]);
  });
  it('a 1→1 correction\'s original has replacedBy of length one (the page reads "Corrected")  [red if: replacedBy missing on a correction]', async () => {
    const E = await grouped(w, [{ amount: '-8.00' }]);
    const a = await correctImportRoute(w, w.manager, E.entry, importBody([line(w.suspense, 'debit', '8.00')]));
    expect(a.status, a.text).toBe(201);
    const row = postedOf(await load(w, 'manager'), E.rows[0]!);
    const original = row.trail.find((t: any) => t.role === 'original');
    expect(original.replacedBy).toEqual([{ entryId: a.body.replacement.entryId, journalNumber: a.body.replacement.journalNumber, rawTransactionId: E.rows[0]!.id }]);
  });
});

// ------------------------------------------------------------------ ungroupable (D8; trap 2: one fixture for read and route)
describe('ungroupable on each Posted row (D8; ruling §4)', () => {
  it('"yes" with bankLine for a matching grouped entry; "one_line" for an entry of one bank line; "unmatched" for the planted-memo fixture, which the route refuses 409 ungroup_unmatched  [red if: the read and the route pair differently]', async () => {
    const x = await world(db);
    const ok = await grouped(x, [{ amount: '-1.00', payee: 'Pairs A' }, { amount: '-2.00', payee: 'Pairs B' }]);
    const single = await grouped(x, [{ amount: '-3.00' }]);
    const drift = await grouped(x, [{ amount: '-4.00', payee: 'Drift A' }, { amount: '-5.00', payee: 'Drift B' }], { memos: ['Drift A', 'not Drift B'] });
    const review = await load(x, 'manager');
    ok.rows.forEach((r, i) => expect([postedOf(review, r).ungroupable, postedOf(review, r).bankLine], `row ${i + 1}: yes, and the index of its own bank line (A1.1)`).toEqual(['yes', i]));
    expect([postedOf(review, single.rows[0]!).ungroupable, postedOf(review, single.rows[0]!).bankLine]).toEqual(['one_line', null]);
    for (const r of drift.rows) expect([postedOf(review, r).ungroupable, postedOf(review, r).bankLine], 'bankLine is null unless yes').toEqual(['unmatched', null]);
    const a = await ungroupRoute(x, x.manager, drift.entry, eachAlone(drift.rows, x.suspense));
    expect({ status: a.status, body: a.body }).toEqual({ status: 409, body: { code: 'ungroup_unmatched' } });
    const b = await ungroupRoute(x, x.manager, ok.entry, eachAlone(ok.rows, x.suspense));
    expect(b.status, b.text).toBe(201);
  });
});

// ------------------------------------------------------------------ a viewer's data (trap 13, SC7, P18)
describe('a viewer\'s Posted data after an ungroup (trap 13; SC7)', () => {
  it('no actorId at any depth, replacedBy included; replacedBy items carry exactly entryId, journalNumber, rawTransactionId; bankLines keep their four keys; neither holds custodialAccountId, currency or native  [red if: the sibling read carries who, or bankLinesOf\'s new fields reach the page]', async () => {
    const x = await world(db);
    const E = await grouped(x, [{ amount: '-11.00', payee: 'View A' }, { amount: '-12.00', payee: 'View B' }]);
    const a = await ungroupRoute(x, x.owner, E.entry, eachAlone(E.rows, x.suspense));
    expect(a.status, a.text).toBe(201);
    const m = postedOf(await load(x, 'manager'), E.rows[0]!);
    expect(m.trail.find((t: any) => t.role === 'original').replacedBy, 'the manager sees the siblings (the control)').toHaveLength(2);
    const review = await load(x, 'viewer');
    const v = postedOf(review, E.rows[0]!);
    const vo = v.trail.find((t: any) => t.role === 'original');
    expect(vo.replacedBy).toHaveLength(2);
    for (const s of vo.replacedBy) expect(Object.keys(s).sort()).toEqual(['entryId', 'journalNumber', 'rawTransactionId']);
    for (const b of v.bankLines) expect(Object.keys(b).sort()).toEqual(['amount', 'memo', 'path', 'side']);
    // source.custodialAccountId was served before this loop (list.ts sourceOf); the new fields must stay out of bankLines and replacedBy (architect @ this loop)
    for (const k of ['custodialAccountId', 'native', 'currency']) {
      for (const b of v.bankLines) expect(keysDeep(b).has(k), `bankLines ${k}`).toBe(false);
      for (const s of vo.replacedBy) expect(keysDeep(s).has(k), `replacedBy ${k}`).toBe(false);
    }
    expect(keysDeep(review).has('actorId'), 'actorId at any depth').toBe(false);
    const text = JSON.stringify(review);
    for (const u of [x.owner, x.manager]) expect(text).not.toContain(u.id); // POLY-198: a viewer reads the poster's name; no id rides with it
  });
});
