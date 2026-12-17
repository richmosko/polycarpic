// POLY-238 (lead's item 3 for candidate C3): the rows adjustmentMatches and openingsBefore return, and the chart's sums, on a book of real
// openings and reconciliation adjustments made through the product's routes (helpers/review-book.ts), near misses included: another date,
// another amount, another account, a reversed (corrected) adjustment, a row after its opening. Expected values come from the rules
// (POLY-216 R10 and R8 as review-reads.ts states them; chart-types.ts `balance` and `total`), never from a read's output. A rewrite of these
// statements must return the same rows. Tenancy area, parallel. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withSession } from '../../packages/db/src/index.ts';
import { adjustmentMatches, chartTree, openingsBefore } from '../../packages/ledger/src/index.ts';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { one } from './helpers/posting';
import { expectedAdjustments, expectedOpenings, reviewBook, type ReviewBook } from './helpers/review-book';

let db: string;
let b: ReviewBook;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  b = await reviewBook(db);
}, 300_000);
afterAll(async () => { await disconnect(); });

const all = () => Object.values(b.rows);

describe('POLY-216 R10 and R8 as read for the review rows', () => {
  it('adjustmentMatches: each row\'s nearest live adjustment on its own account, same signed amount, within a day; none for the near misses  [red if: a rewrite drops or adds a match]', async () => {
    const got = await withSession(b.w.manager.handle, (tx) => adjustmentMatches(tx as never, b.w.e, all()));
    expect(Object.fromEntries(got)).toEqual(expectedAdjustments(b));
  });
  it('openingsBefore: each row\'s latest live opening on its own account dated on or after it; none for the near misses  [red if: a rewrite drops or adds a match]', async () => {
    const got = await withSession(b.w.manager.handle, (tx) => openingsBefore(tx as never, b.w.e, all()));
    expect(Object.fromEntries(got)).toEqual(expectedOpenings(b));
  });
  it('a subset of rows answers for those rows alone  [red if: the rows asked for are not the filter]', async () => {
    const got = await withSession(b.w.manager.handle, (tx) => adjustmentMatches(tx as never, b.w.e, [b.rows.m1!, b.rows.m4!]));
    expect([...got.keys()]).toEqual([b.rows.m1]);
  });
});

describe('the chart\'s sums (chartTree, as of today)', () => {
  // debit-positive sums from the entries posted: openings 1000.00 (checking) and 500.00 (savings) against Opening Balance Equity; adjustments
  // +25.00 (A1, A2 checking; A4 savings), −40.00 (A3), its reversal +40.00, the replacement −40.00, each against the adjustment's offset account
  const side = (id: string, v: string) => (one(db, `SELECT normal_side FROM public.ledger_account WHERE id = '${id}'`) === 'debit' ? v : v.startsWith('-') ? v.slice(1) : `-${v}`);
  it('balances and totals on each account\'s normal side  [red if: a rewritten sum drops a line, counts the reversal pair twice, or adds another account\'s]', async () => {
    const tree = await withSession(b.w.manager.handle, (tx) => chartTree(tx as never, b.w.e));
    const row = (id: string) => tree.accounts.find((r) => r.id === id)!;
    const offset = one(db, `SELECT account_id FROM public.journal_line WHERE entry_id = '${b.a.A1.entryId}' AND account_id <> '${b.w.cash}'`);
    const obe = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${b.w.e}' AND system_key = 'opening_balance_equity'`);
    const assets = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${b.w.e}' AND system_key = 'assets'`);
    expect({ balance: row(b.w.cash).balance, total: row(b.w.cash).total }, 'checking cash: 1000 + 25 + 25 − 40 + 40 − 40').toEqual({ balance: '1010.00', total: '1010.00' });
    expect({ balance: row(b.savings.account).balance, total: row(b.savings.account).total }, 'savings cash: 500 + 25').toEqual({ balance: '525.00', total: '525.00' });
    expect(row(obe).balance, 'Opening Balance Equity: −1500 debit-positive').toBe(side(obe, '-1500.00'));
    expect(row(offset).balance, 'the adjustments\' offset: −25 −25 −25 +40 −40 +40').toBe(side(offset, '-35.00'));
    expect(row(assets).total, 'Assets: the two cash accounts, nothing else posted under it').toBe('1535.00');
  });
});
