// POLY-223: combining posted imported entries, the ledger call end to end (ruling §1, §3.2; acceptance criteria 1–3; §8 traps 6, 7, 10).
// @poly/ledger combineImportEntries and @poly/posting combineEntries, against seam.md @ d5b42a58. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world, plantRange } from './helpers/feeds';
import { must } from './helpers/pg';
import { credit, custodialOf, debit, providerAccountOf, statusOf, type World } from './helpers/posting';
import { bankOf, bookBank, draftState, draftsOn, grouped, headerOf, managerOf, rawState } from './helpers/import-ungroup';
import { algOf, body, combineLedger, combinePosting, originalsOf, recomputed, reversalsOf, verify } from './helpers/import-combine';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

const ids = { entryId: expect.any(String), journalNumber: expect.any(String) };
const jn = (id: string): number => Number(must(`SELECT journal_number FROM public.journal_entry WHERE id = '${id}'`, db).rows[0]![0]);

// ------------------------------------------------------------------ the thin slice: one combine of two, the chain verifying
describe('thin slice: combine two entries (AC 1; ruling §3.2; §8.1)', () => {
  it('two one-row entries of one date: a reversal of each, then R (import, replaces nothing, dated as them) holding both drafts and both bank lines, two link rows; R\'s chain row is version 2 and the chain verifies ok  [red if: no combineImportEntries, no link table, R chained at version 1]', async () => {
    const A = await grouped(w, [{ amount: '-10.00', payee: 'Corner Shop' }]);
    const B = await grouped(w, [{ amount: '-5.25', payee: 'Fuel Stop' }]);
    const out = await combineLedger(w, w.manager, body([B.entry, A.entry], [debit(w.expenses, '15.25')]));
    expect(out).toEqual({ reversals: [ids, ids], entry: ids, draftCount: 2 });
    expect(out.reversals.map((r) => r.entryId)).toEqual([reversalsOf(db, A.entry)[0], reversalsOf(db, B.entry)[0]]); // original journal-number order
    const R = out.entry.entryId;
    expect(headerOf(db, R)).toEqual({ sourceRef: 'import', replaces: '', reverses: '', date: headerOf(db, A.entry).date, description: 'Combined by qa' });
    expect(originalsOf(db, R)).toEqual([A.entry, B.entry].sort());
    expect(draftsOn(db, R)).toEqual([...A.drafts, ...B.drafts].sort());
    expect(bankOf(db, R)).toEqual([...bankOf(db, A.entry), ...bankOf(db, B.entry)]);
    expect(managerOf(db, R)).toEqual([[w.expenses, 'USD', '15.2500', '15.2500', '<null>']]);
    expect(algOf(db, R)).toBe(2);
    expect(verify(db, w.e)[0]).toBe('ok');
  });
  it('R\'s stored hash equals the reference encoder\'s v2 link over its rows and its two originals; every row of the chain recomputes  [red if: the writer encodes v1 labelled 2, or leaves out the originals block]', async () => {
    const A = await grouped(w, [{ amount: '-3.00' }]);
    const B = await grouped(w, [{ amount: '-4.00' }]);
    const out = await combineLedger(w, w.manager, body([A.entry, B.entry], [debit(w.expenses, '7.00')]));
    const chain = recomputed(db, w.e);
    const r = chain.find((c) => c.number === Number(out.entry.journalNumber))!;
    expect(r.alg).toBe(2);
    expect(r.stored).toBe(r.expected);
    for (const c of chain) expect(c.stored, `journal number ${c.number} v${c.alg}; R ${out.entry.entryId} originals ${originalsOf(db, out.entry.entryId).join(',')} (A ${A.entry} #${jn(A.entry)}, B ${B.entry} #${jn(B.entry)})`).toBe(c.expected);
  });
  it('SC2 deterministic: two originals whose id order is the reverse of their journal-number and body order; R\'s stored hash is the encoder\'s, originals ascending by id (byte order)  [red if: the writer or verifier orders the originals by journal number, insertion or anything but the uuid]', async () => {
    // make entries until the later one (higher journal number) has the lower id; each try is a coin toss on random uuids
    let pair: [string, string] | null = null;
    for (let i = 0; i < 40 && !pair; i++) {
      const a = (await grouped(w, [{ amount: '-1.00' }])).entry;
      const b = (await grouped(w, [{ amount: '-1.00' }])).entry;
      if (b < a) pair = [a, b];
    }
    expect(pair, 'found two entries whose id order is the reverse of their journal order').not.toBeNull();
    const [first, second] = pair!;
    expect(jn(first)).toBeLessThan(jn(second));
    expect(second < first, 'ids descend while journal numbers ascend').toBe(true);
    const out = await combineLedger(w, w.manager, body([first, second], [debit(w.expenses, '2.00')]));
    const R = out.entry.entryId;
    expect(originalsOf(db, R)).toEqual([second, first]);
    const r = recomputed(db, w.e).find((c) => c.number === Number(out.entry.journalNumber))!;
    expect(r.alg).toBe(2);
    expect(r.stored, `R ${R}; originals by journal number ${first}, ${second}`).toBe(r.expected);
    expect(verify(db, w.e)[0]).toBe('ok');
  });
});

// ------------------------------------------------------------------ AC 1, 2: every original reversed, every draft on R, nothing back to For review
describe('every original is reversed and every bank transaction is on R (AC 1, 2; §8.6)', () => {
  it('three entries of 1, 2 and 1 rows through @poly/posting: three reversals, each original reversed exactly once; R holds all four drafts; no draft links a reversed entry; every raw row stays posted with its dedup hash, drafts unchanged but entry_id  [red if: an original left live, a draft left behind, a row returned to For review]', async () => {
    const A = await grouped(w, [{ amount: '-1.00' }]);
    const B = await grouped(w, [{ amount: '-2.00' }, { amount: '-3.00' }]);
    const D = await grouped(w, [{ amount: '-4.00' }]);
    const rows = [...A.rows, ...B.rows, ...D.rows].map((r) => r.id);
    const drafts = [...A.drafts, ...B.drafts, ...D.drafts];
    const rawBefore = rawState(db, rows);
    const draftBefore = draftState(db, drafts);
    const out = await combinePosting(w, w.manager, body([D.entry, A.entry, B.entry], [debit(w.expenses, '10.00')]));
    expect(out.reversals).toHaveLength(3);
    expect(out.draftCount).toBe(4);
    for (const o of [A, B, D]) expect(reversalsOf(db, o.entry), o.entry).toHaveLength(1);
    expect(draftsOn(db, out.entry.entryId)).toEqual([...drafts].sort());
    for (const o of [A, B, D]) expect(draftsOn(db, o.entry)).toEqual([]);
    expect(rawState(db, rows)).toEqual(rawBefore);
    for (const r of rows) expect(statusOf(db, r)).toBe('posted');
    expect(draftState(db, drafts)).toEqual(draftBefore);
    expect(jn(out.entry.entryId)).toBeGreaterThan(Math.max(...out.reversals.map((v) => jn(v.entryId))));
  });
});

// ------------------------------------------------------------------ AC 3: no bank line changes; each account's reconciled balance holds
describe('no bank line changes (AC 3; §8.7)', () => {
  it('R\'s bank lines are the originals\' bank lines byte for byte, by original journal number then line order (D9), memos kept  [red if: a bank line rebuilt from the row or the body, or ordered by body]', async () => {
    const A = await grouped(w, [{ amount: '-6.10', payee: 'Alpha' }, { amount: '-6.20', payee: 'Beta' }]);
    const B = await grouped(w, [{ amount: '-6.30', payee: 'Gamma' }]);
    const out = await combineLedger(w, w.manager, body([B.entry, A.entry], [debit(w.expenses, '18.60')]));
    expect(bankOf(db, out.entry.entryId)).toEqual([...bankOf(db, A.entry), ...bankOf(db, B.entry)]);
  });
  it('two custodial accounts: per account, the balance before equals the balance after, and R\'s bank lines keep each account  [red if: a copied line taken to the wrong custodial account (SC10)]', async () => {
    const x = await world(db);
    const sav = await custodialOf(db, x.e, x.owner.handle, 'savings', 'Bank Z');
    plantRange(db, x, { custodial: sav.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
    const pa = providerAccountOf(db, x.e, x.connection, sav.custodial, `sav-${sav.custodial}`);
    const A = await grouped(x, [{ amount: '-20.00' }]);
    const B = await grouped(x, [{ amount: '30.00', providerAccount: pa }], { bankAccounts: [sav.account!] });
    const before = bookBank(db, x.e);
    expect(before.map((r) => r[0]).sort(), 'the fixture spans two custodial accounts').toEqual([x.cash, sav.account!].sort());
    const out = await combineLedger(x, x.manager, body([A.entry, B.entry], [credit(x.expenses, '10.00')]));
    expect(bookBank(db, x.e)).toEqual(before);
    expect(bankOf(db, out.entry.entryId).map((l) => [l[0], l[2]])).toEqual([[x.cash, '-20.0000'], [sav.account!, '30.0000']]);
  });
});
