// POLY-223: the link row's checks and the widened mover and X2, as raw SQL with no application gate (ruling §2.2–§2.4; §8.8, §8.9; seceng SC9).
// As poly_app in the manager's session transaction, or by SET LOCAL ROLE poly_app in a planted superuser transaction that never commits (openPlanted)
// when the caller's identity must be one the product cannot give it. Texts: seam.md §5 @ 79de42d0. Each refusal asserts SQLSTATE and the whole text.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { asUser, debit, type Q, type World } from './helpers/posting';
import { openPlanted } from './helpers/manual';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { correctImport, importBody } from './helpers/import-correct';
import { M, draftsOn, entryOfDraft, grouped, refusalOf, reverseRaw, successorRaw, type Grouped } from './helpers/import-ungroup';
import { C, combineRaw, combinedHeaderRaw, combinedLinesRaw, draftsOfRaw, linkRaw, originalsOf, routeRaw, verify } from './helpers/import-combine';

let db: string;
let w: World;
let x: World; // another entity; w's manager holds no role on it
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); x = await world(db); });
afterAll(async () => { await disconnect(); });

const DATE = '2026-01-12';
const UNKNOWN = '00000000-0000-4000-8000-00000000beef';
const two = async (): Promise<[Grouped, Grouped]> => [await grouped(w, [{ amount: '-10.00' }]), await grouped(w, [{ amount: '-5.00' }])];
/** Every draft of each original still links it (nothing moved). */
const unmoved = (...os: Grouped[]) => { for (const o of os) expect(o.drafts.map((d) => entryOfDraft(db, d)), `no draft left ${o.entry}`).toEqual(o.drafts.map(() => o.entry)); };
/** A committed entry of `e` by hand (source_ref `ref`, Expenses against Suspense, no draft), as `w`'s manager. */
const handEntry = (v: World, ref: 'manual' | 'import', date = DATE): Promise<string> =>
  asUser(v.manager, async (_q, tx) => (await postEntry(tx, { entityId: v.e, postingDate: date, description: 'qa by hand', sourceRef: ref, lines: [
    { accountId: v.expenses, currency: 'USD', nativeAmount: '1.00', baseAmount: '1.00' }, { accountId: v.suspense, currency: 'USD', nativeAmount: '-1.00', baseAmount: '-1.00' }] })).id);
/** As the manager: reverse each of `rev`, then `fn`; the transaction is expected to abort. */
const refusedAs = (rev: string[], fn: (q: Q, Vs: string[]) => Promise<unknown>) =>
  refusalOf(asUser(w.manager, async (q) => { const Vs: string[] = []; for (const o of rev) Vs.push(await reverseRaw(q, o)); await fn(q, Vs); }));
/** As the manager: reverse A and B, write R (import, dated DATE) with their bank lines; then `fn(q, R)`. */
const withR = (A: Grouped, B: Grouped, fn: (q: Q, R: string) => Promise<unknown>) =>
  refusedAs([A.entry, B.entry], async (q) => { const R = await combinedHeaderRaw(q, w.e, DATE); await combinedLinesRaw(q, w, [A.entry, B.entry], R); await fn(q, R); });

// ------------------------------------------------------------------ the positive case (every refusal below is a variant of it)
describe('the link row admits the combine it exists for (§2.2)', () => {
  it('as poly_app: reverse A and B, R with both bank lines, a link row each, the drafts routed; the transaction commits; the chain verifies ok  [red if: no link table, no INSERT policy for poly_app, or the mover not widened]', async () => {
    const [A, B] = await two();
    const R = await asUser(w.manager, (q) => combineRaw(q, w, [A.entry, B.entry], DATE, reverseRaw));
    expect(originalsOf(db, R)).toEqual([A.entry, B.entry].sort());
    expect(draftsOn(db, R)).toEqual([...A.drafts, ...B.drafts].sort());
    expect(verify(db, w.e)[0]).toBe('ok');
  });
});

// ------------------------------------------------------------------ R's checks (C1–C6)
describe('R must be this entity\'s import entry, new in this transaction and not yet chained (C1–C6; §8.8)', () => {
  it('C1: R an unknown id, and R another entity\'s entry: "not an entry of this entity" for R  [red if: the R read drops entity_id = NEW.entity_id]', async () => {
    const [A, B] = await two();
    expect(await refusedAs([A.entry], (q) => linkRaw(q, w.e, UNKNOWN, A.entry))).toEqual(C.R_ENTITY(UNKNOWN));
    const xEntry = await handEntry(x, 'manual'); // C1 is read first, so any entry of x answers it (an import entry needs a draft to commit)
    expect(await refusedAs([A.entry], (q) => linkRaw(q, w.e, xEntry, A.entry))).toEqual(C.R_ENTITY(xEntry));
    unmoved(A, B);
  });
  it('C2: R a reversal written in this transaction  [red if: the R reversal check removed]', async () => {
    const [A, B] = await two();
    let V = '';
    expect(await refusedAs([A.entry, B.entry], async (q, [VA]) => { V = VA!; await linkRaw(q, w.e, VA!, B.entry); })).toEqual(C.R_REVERSAL(V));
    expect(V, 'the reversal was written').not.toBe('');
  });
  it('C3: R a manual entry written in this transaction  [red if: the R import check removed]', async () => {
    const [A, B] = await two();
    let R = '';
    expect(await withRHeader(A, B, 'manual', (r) => (R = r))).toEqual(C.R_NOT_IMPORT(R));
  });
  it('C4: R an import successor replacing A  [red if: the R replaces check removed]', async () => {
    const [A, B] = await two();
    let R = '';
    expect(await refusedAs([A.entry, B.entry], async (q) => { R = await successorRaw(q, A.entry); await linkRaw(q, w.e, R, B.entry); })).toEqual(C.R_REPLACES(R));
  });
  it('C5: R an import entry committed earlier  [red if: the R created_txid check removed]', async () => {
    const [A, B] = await two();
    const old = await grouped(w, [{ amount: '-1.00' }]);
    expect(await refusedAs([A.entry, B.entry], (q) => linkRaw(q, w.e, old.entry, A.entry))).toEqual(C.R_OLD(old.entry));
  });
  it('C6: R chained before its link row (SET CONSTRAINTS journal_entry_50_chain IMMEDIATE): 42501 "is chained"  [red if: the chained-R check removed, so a link lands outside the hash]', async () => {
    const [A, B] = await two();
    let R = '';
    expect(await withR(A, B, async (q, r) => { R = r; await q(`SET CONSTRAINTS public.journal_entry_50_chain IMMEDIATE`); await linkRaw(q, w.e, r, A.entry); })).toEqual(C.R_CHAINED(R));
  });
});

// ------------------------------------------------------------------ the original's checks (C7–C13)
describe('each original must be this entity\'s live import entry of R\'s date, reversed in this transaction (C7–C13; §8.8; SC9)', () => {
  it('C7: an unknown original, and another entity\'s entry  [red if: the original read drops entity_id = NEW.entity_id]', async () => {
    const [A, B] = await two();
    expect(await withR(A, B, (q, R) => linkRaw(q, w.e, R, UNKNOWN))).toEqual(C.O_ENTITY(UNKNOWN));
    const xEntry = await handEntry(x, 'manual'); // C7 is read before C10
    expect(await withR(A, B, (q, R) => linkRaw(q, w.e, R, xEntry))).toEqual(C.O_ENTITY(xEntry));
  });
  it('C8 (A1.5): an original written in this transaction; and R as its own original  [red if: the original created_txid check removed (two R\'s could then combine each other)]', async () => {
    const [A, B] = await two();
    let R2 = '';
    expect(await withR(A, B, async (q, R) => { R2 = await combinedHeaderRaw(q, w.e, DATE); await linkRaw(q, w.e, R, R2); })).toEqual(C.O_NEW(R2));
    let R = '';
    expect(await withR(A, B, async (q, r) => { R = r; await linkRaw(q, w.e, r, r); })).toEqual(C.O_NEW(R));
  });
  it('C9: an original that is a reversal committed earlier  [red if: the original reversal check removed]', async () => {
    const [A, B] = await two();
    const hand = await handEntry(w, 'manual');
    const V = await asUser(w.manager, (q) => reverseRaw(q, hand));
    expect(await withR(A, B, (q, R) => linkRaw(q, w.e, R, V))).toEqual(C.O_REVERSAL(V));
  });
  it('C10: an original that is a manual entry  [red if: the original import check removed]', async () => {
    const [A, B] = await two();
    const hand = await handEntry(w, 'manual');
    expect(await withR(A, B, async (q, R) => { await reverseRaw(q, hand); await linkRaw(q, w.e, R, hand); })).toEqual(C.O_NOT_IMPORT(hand));
  });
  it('C11: an original of another date, reversed in this transaction  [red if: the date check removed]', async () => {
    const [A, B] = await two();
    const other = await grouped(w, [{ amount: '-2.00', date: '2026-01-13' }]);
    expect(await withR(A, B, async (q, R) => { await reverseRaw(q, other.entry); await linkRaw(q, w.e, R, other.entry); })).toEqual(C.O_DATE(other.entry));
  });
  it('C12: an original corrected earlier (replaced by its successor)  [red if: the replaced check removed]', async () => {
    const [A, B] = await two();
    const fixed = await grouped(w, [{ amount: '-3.00' }]);
    await correctImport(w, w.manager, fixed.entry, importBody([debit(w.expenses, '3.00') as never]));
    expect(await withR(A, B, (q, R) => linkRaw(q, w.e, R, fixed.entry))).toEqual(C.O_REPLACED(fixed.entry));
  });
  it('C13: an original not reversed in this transaction  [red if: the reversal-in-this-transaction check removed]', async () => {
    const [A, B] = await two();
    const live = await grouped(w, [{ amount: '-4.00' }]);
    expect(await withR(A, B, (q, R) => linkRaw(q, w.e, R, live.entry))).toEqual(C.O_UNREVERSED(live.entry));
    unmoved(live);
  });
});

// ------------------------------------------------------------------ at commit, the table's own constraints, the policy
describe('the count at commit, uniqueness, the INSERT policy and append-only (C14; §2.1, §2.2)', () => {
  it('C14: R with one link row commits nothing: "combines fewer than two entries"  [red if: the deferred count trigger missing]', async () => {
    const [A] = await two();
    let R = '';
    expect(await refusalOf(asUser(w.manager, async (q) => {
      await reverseRaw(q, A.entry);
      R = await combinedHeaderRaw(q, w.e, DATE);
      await combinedLinesRaw(q, w, [A.entry], R);
      await linkRaw(q, w.e, R, A.entry);
      await routeRaw(q, R, await draftsOfRaw(q, [A.entry]));
    }))).toEqual(C.FEWER(R));
    unmoved(A);
  });
  it('one original linked by two R\'s in one transaction: 23505 on journal_entry_original_original_id_key  [red if: UNIQUE (original_id) missing]', async () => {
    const [A, B] = await two();
    const err = await rejectionOf(withRRaw(A, B, async (q, R) => {
      await linkRaw(q, w.e, R, A.entry);
      const R2 = await combinedHeaderRaw(q, w.e, DATE);
      await linkRaw(q, w.e, R2, A.entry);
    }));
    expect([err.code, err.constraint]).toEqual(['23505', 'journal_entry_original_original_id_key']);
  });
  it('a viewer\'s identity on the transaction: 42501 row-level security on the link insert, after every trigger check passed  [red if: the INSERT policy is not has_role(entity, manager)]', async () => {
    const [A, B] = await two();
    const p = await openPlanted(db, w.manager.id);
    try {
      for (const o of [A.entry, B.entry]) await reverseRaw(p.q, o);
      const R = await combinedHeaderRaw(p.q, w.e, DATE);
      await combinedLinesRaw(p.q, w, [A.entry, B.entry], R);
      await p.q(`UPDATE app.tx_identity SET user_id = $1 WHERE xid = pg_current_xact_id()`, [w.viewer.id]);
      await p.q(`SET LOCAL ROLE poly_app`);
      expect(await refusalOf(linkRaw(p.q, w.e, R, A.entry))).toEqual(C.RLS);
    } finally { await p.end(); }
  });
  it('after a committed combine: UPDATE and DELETE as poly_app are 42501; as the superuser the statement trigger refuses "journal rows are append-only"  [red if: a grant or the _05/_90 triggers missing]', async () => {
    const [A, B] = await two();
    const R = await asUser(w.manager, (q) => combineRaw(q, w, [A.entry, B.entry], DATE, reverseRaw));
    for (const sql of [`UPDATE public.journal_entry_original SET original_id = original_id WHERE entry_id = $1`, `DELETE FROM public.journal_entry_original WHERE entry_id = $1`]) {
      const r = await refusalOf(asUser(w.manager, (q) => q(sql, [R])));
      expect([r.code, r.message], sql).toEqual(['42501', 'permission denied for table journal_entry_original']);
    }
    for (const sql of [`UPDATE public.journal_entry_original SET original_id = original_id WHERE entry_id = '${R}'`, `DELETE FROM public.journal_entry_original WHERE entry_id = '${R}'`]) {
      expect(() => must(sql, db), sql).toThrow(/journal rows are append-only/);
    }
    expect(() => must(`TRUNCATE public.journal_entry_original`, db)).toThrow(/TRUNCATE on journal_entry_original is not permitted/);
    expect(originalsOf(db, R)).toEqual([A.entry, B.entry].sort());
  });
});

// ------------------------------------------------------------------ the mover and X2 widened only for R's own originals (§2.3, §2.4; §8.9)
describe('drafts move only from R\'s own originals, and only after the link row (§8.9; SC9 plant on X2)', () => {
  it('the mover: drafts of A routed to R that links B only: 42501 "not a draft of an entry R combines"  [red if: step 5 reads any import original]', async () => {
    const [A, B] = await two();
    let R = '';
    expect(await withR(A, B, async (q, r) => { R = r; await linkRaw(q, w.e, r, B.entry); await routeRaw(q, r, A.drafts); })).toEqual(C.MOVER_NOT_OF(R));
    unmoved(A, B);
  });
  it('the mover before any link row: R is not a successor (the 0057 text)  [red if: step 2 admits any import entry of this transaction]', async () => {
    const [A, B] = await two();
    let R = '';
    expect(await withR(A, B, async (q, r) => { R = r; await routeRaw(q, r, A.drafts); })).toEqual(M.NOT_SUCCESSOR(R));
  });
  it('X2 direct: a draft of A set to R that links B only: 42501 "a posted draft is frozen"; the same with A linked is admitted  [red if: X2\'s clause widened to any import entry made this transaction]', async () => {
    const [A, B] = await two();
    expect(await withR(A, B, async (q, R) => { await linkRaw(q, w.e, R, B.entry); await q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, A.drafts[0]]); }))
      .toEqual({ code: '42501', message: 'a posted draft is frozen' });
    // the positive case goes through the mover: X2 admits a move only as poly_journal (0056), so poly_app's own UPDATE is always frozen
    expect(await withR(A, B, async (q, R) => { await linkRaw(q, w.e, R, A.entry); await linkRaw(q, w.e, R, B.entry); await routeRaw(q, R, A.drafts); throw new Error('admitted'); }))
      .toEqual({ code: '', message: 'admitted' });
  });
  it('X2 direct before the link row: a draft of A set to R is "a posted draft is frozen"  [red if: X2 reads link rows of any R]', async () => {
    const [A, B] = await two();
    expect(await withR(A, B, (q, R) => q(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [R, A.drafts[0]]))).toEqual({ code: '42501', message: 'a posted draft is frozen' });
  });
});

// ------------------------------------------------------------------ local helpers
function withRHeader(A: Grouped, B: Grouped, ref: string, seen: (r: string) => void) {
  return refusedAs([A.entry, B.entry], async (q) => { const R = await combinedHeaderRaw(q, w.e, DATE, ref); seen(R); await linkRaw(q, w.e, R, A.entry); });
}
function withRRaw(A: Grouped, B: Grouped, fn: (q: Q, R: string) => Promise<unknown>) {
  return asUser(w.manager, async (q) => { for (const o of [A.entry, B.entry]) await reverseRaw(q, o); const R = await combinedHeaderRaw(q, w.e, DATE); await combinedLinesRaw(q, w, [A.entry, B.entry], R); await fn(q, R); });
}
async function rejectionOf(p: Promise<unknown>): Promise<{ code: string; constraint: string }> {
  try { await p; } catch (e: any) { const x2 = e?.code ? e : (e?.cause ?? e); return { code: String(x2.code ?? ''), constraint: String(x2.constraint ?? '') }; }
  throw new Error('expected a refusal, but the statement succeeded');
}
