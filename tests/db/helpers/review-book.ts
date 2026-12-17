// POLY-238 (lead's item 3 for candidate C3): a book with real opening balances and reconciliation adjustments, all made through the product's
// routes, with near misses, for adjustmentMatches, openingsBefore and the chart's sums. The expected answers are written from the rules
// (review-reads.ts doc comments: POLY-216 R10 and R8; chart-types.ts `balance` and `total`), never from a read's output. backend-238 reuses
// the fixture to compare the old and new statements.
//
// Two linked accounts, checking (the world's) and savings, each fed from FEED_START. Openings (F1: before the feed) and bank rows dated
// before it; adjustments (on fed days) and bank rows after it. One adjustment is corrected, so its original is reversed and a replacement
// is posted.
import { expect } from 'vitest';
import { api } from './web-api';
import { plantRange } from './feeds';
import { opened } from './manual';
import { custodialOf, one, providerAccountOf, raw, world, type World } from './posting';

export const FEED_START = '2026-01-01';

export type ReviewBook = {
  w: World;
  savings: { custodial: string; account: string; providerAccount: string };
  /** Opening entries' journal numbers. */
  o: { checking: string; savings: string };
  /** Adjustment entries: A1, A2 (+25.00 checking), A4 (+25.00 savings), A3 (−40.00 checking, corrected) and A3r, its replacement. */
  a: Record<'A1' | 'A2' | 'A3' | 'A3r' | 'A4', { entryId: string; journalNumber: string }>;
  /** Bank rows by name. */
  rows: Record<string, string>;
};

async function adjust(w: World, custodialAccountId: string, direction: 'increase' | 'decrease', amount: string, postingDate: string) {
  const r = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: w.manager.handle, body: { kind: 'adjustment', custodialAccountId, direction, amount, postingDate, reason: `qa ${postingDate}`, offsetAccountId: null } });
  expect(r.status, `fixture: adjustment ${r.text}`).toBe(201);
  return { entryId: r.body.entryId as string, journalNumber: String(r.body.journalNumber) };
}

export async function reviewBook(db: string): Promise<ReviewBook> {
  const w = await world(db);
  plantRange(db, w, { custodial: w.custodial, kind: 'backfilled', start: FEED_START, actor: null, provider: { connection: w.connection, providerAccount: w.providerAccount } });
  const s = await custodialOf(db, w.e, w.owner.handle, 'savings', 'QA Savings');
  const savings = { custodial: s.custodial, account: s.account!, providerAccount: providerAccountOf(db, w.e, w.connection, s.custodial, 'qa-sav') };
  plantRange(db, w, { custodial: savings.custodial, kind: 'backfilled', start: FEED_START, actor: null, provider: { connection: w.connection, providerAccount: savings.providerAccount } });
  const chk = (date: string, amount: string) => raw(w, { date, amount }).id;
  const sav = (date: string, amount: string) => raw(w, { date, amount, providerAccount: savings.providerAccount }).id;
  // bank rows first: an adjustment needs the account to have imports
  const rows: Record<string, string> = {
    // openings (R8): a row dated on or before a live opening on its own account
    r1: chk('2025-12-10', '-5.00'), r2: chk('2025-12-20', '-5.00'), r3: chk('2025-12-21', '-5.00'), rs: sav('2025-12-24', '-5.00'), rs2: sav('2025-12-26', '-5.00'),
    // adjustments (R10): the same signed amount on its own account, within a day
    m1: chk('2026-03-10', '25.00'), m2: chk('2026-03-11', '25.00'), m3: chk('2026-03-13', '25.00'), m4: chk('2026-03-15', '25.00'), m5: chk('2026-03-10', '26.00'),
    m6: chk('2026-04-01', '-40.00'), m6r: chk('2026-04-20', '-40.00'), m7: sav('2026-03-10', '25.00'),
  };
  const o = { checking: (await opened(w, w.cash, '1000.00', '2025-12-20')).journalNumber, savings: (await opened(w, savings.account, '500.00', '2025-12-25')).journalNumber };
  const A1 = await adjust(w, w.custodial, 'increase', '25.00', '2026-03-10');
  const A2 = await adjust(w, w.custodial, 'increase', '25.00', '2026-03-12');
  const A4 = await adjust(w, savings.custodial, 'increase', '25.00', '2026-03-10');
  const A3 = await adjust(w, w.custodial, 'decrease', '40.00', '2026-04-01');
  const c = await api('POST', `/api/v1/entities/${w.e}/journal-entries/${A3.entryId}/correct`, { handle: w.manager.handle, body: { kind: 'adjustment', direction: 'decrease', amount: '40.00', postingDate: '2026-04-20', reason: 'qa moved', offsetAccountId: null } });
  expect(c.status, `fixture: correct ${c.text}`).toBe(201);
  const A3r = { entryId: one(db, `SELECT id FROM public.journal_entry WHERE replaces_entry_id = '${A3.entryId}'`), journalNumber: one(db, `SELECT journal_number::text FROM public.journal_entry WHERE replaces_entry_id = '${A3.entryId}'`) };
  expect(one(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${A3.entryId}'`), 'fixture: A3 is reversed').toBe('1');
  return { w, savings, o, a: { A1, A2, A3, A3r, A4 }, rows };
}

/** R10 from the rule: the row's nearest live adjustment on its own custodial account with the same signed amount, within a day; ties to the higher journal number. */
export const expectedAdjustments = (b: ReviewBook): Record<string, { entryId: string; journalNumber: string; date: string; amount: string }> => ({
  [b.rows.m1!]: { ...b.a.A1, date: '2026-03-10', amount: '25.00' },
  [b.rows.m2!]: { ...b.a.A2, date: '2026-03-12', amount: '25.00' }, // one day from A1 and from A2: the higher journal number
  [b.rows.m3!]: { ...b.a.A2, date: '2026-03-12', amount: '25.00' },
  [b.rows.m6r!]: { ...b.a.A3r, date: '2026-04-20', amount: '-40.00' },
  [b.rows.m7!]: { ...b.a.A4, date: '2026-03-10', amount: '25.00' }, // savings: not A1, which is checking's
  // m4 (two days off), m5 (other amount), m6 (its adjustment is reversed), and every opening-side row: none
});

/** R8 from the rule: the row's live opening on its own custodial account dated on or after the row; the latest such. */
export const expectedOpenings = (b: ReviewBook): Record<string, { journalNumber: string; date: string }> => ({
  [b.rows.r1!]: { journalNumber: b.o.checking, date: '2025-12-20' },
  [b.rows.r2!]: { journalNumber: b.o.checking, date: '2025-12-20' }, // same day
  [b.rows.rs!]: { journalNumber: b.o.savings, date: '2025-12-25' }, // savings: not checking's
  // r3 and rs2 (after their opening), and every adjustment-side row: none
});
