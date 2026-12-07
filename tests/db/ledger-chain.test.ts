// POLY-109c: the chain written at commit and its head on the counter (architect-ruling.md §2, §4; seceng H6, H8–H11). Expected hashes come
// from the test-only reference encoder (§14.1): "a chain row exists" alone would pass a chain fired before the lines.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, postEntry, scratchEntity, seedAccounts, type LedgerFx, type Tx } from './helpers/ledger';
import { chainOf, expectedChain, headOf, seedHex } from './helpers/chain';

let f: LedgerFx;
const O = ID.owner;
let seq = 0;
type Accounts = { cash: string; sales: string };
/** A fresh Business owned by O with two accounts: nothing chained yet. */
async function fresh() { const e = await scratchEntity(f, O); return { e, a: seedAccounts(f.db, e, String(++seq)) }; }
const pair = (a: Accounts, amount = '2.0000') => [{ account: a.cash, amount }, { account: a.sales, amount: `-${amount}` }];
const post = (e: string, a: Accounts, description = 'qa') => f.tenant(O, (tx) => postEntry(f, tx, e, pair(a), { description }));

/** A reversal of `original` and a replacement of it, both in the caller's transaction: two entries, numbered in insert order. */
async function correction(tx: Tx, e: string, a: Accounts, original: string): Promise<[string, string]> {
  const entry = async (column: 'reverses_entry_id' | 'replaces_entry_id', lines: [string, string][]) => {
    const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, ${column}) VALUES ($1, '2026-01-16', 'corr', $2) RETURNING id`, [e, original]))[0].id as string;
    let n = 0;
    for (const [account, amount] of lines) {
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, e, ++n, account, amount]);
    }
    return id;
  };
  return [await entry('reverses_entry_id', [[a.cash, '-2.0000'], [a.sales, '2.0000']]), await entry('replaces_entry_id', [[a.cash, '3.0000'], [a.sales, '-3.0000']])];
}

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the chain is written at commit, and the head is on the counter', () => {
  // Mutant: the counter is created with no head, a NULL hash, or a hash that is not the seed.
  it('a new entity has head_number 0 and head_hash = its seed', async () => {
    const { e } = await fresh();
    expect(headOf(f.db, e)).toEqual({ lastNumber: 0, headNumber: 0, headHash: seedHex(e) });
  });
  // Mutants: no chain trigger; a chain fired before the lines (the hash would cover no line); a field out of order; a head not moved.
  it('a posting commits one chain row, number 1, linked to the seed, hashing the stored entry and lines; the head is that link', async () => {
    const { e, a } = await fresh();
    const id = await post(e, a, 'first');
    const want = expectedChain(f.db, e, [id]);
    expect(chainOf(f.db, e)).toEqual(want);
    expect(headOf(f.db, e)).toEqual({ lastNumber: 1, headNumber: 1, headHash: want[0]!.entryHash });
  });
  // Mutant: prev_hash always the seed, or taken from another entity's chain.
  it('each next posting links to the one before it, per entity', async () => {
    const x = await fresh();
    const y = await fresh();
    const x1 = await post(x.e, x.a);
    const y1 = await post(y.e, y.a);
    const x2 = await post(x.e, x.a, 'second');
    expect(chainOf(f.db, x.e)).toEqual(expectedChain(f.db, x.e, [x1, x2]));
    expect(chainOf(f.db, y.e)).toEqual(expectedChain(f.db, y.e, [y1]));
  });
  // Mutant: a non-deferred chain trigger (the row would exist before the lines are in).
  it('inside the posting transaction, after the lines, there is no chain row yet; after commit there is one', async () => {
    const { e, a } = await fresh();
    const seen = await f.tenant(O, async (tx) => {
      await postEntry(f, tx, e, pair(a));
      return (await f.q(tx, `SELECT count(*)::int AS n FROM public.journal_chain WHERE entity_id = $1`, [e]))[0].n as number;
    });
    expect(seen).toBe(0);
    expect(chainOf(f.db, e)).toHaveLength(1);
  });
  // Mutant: two entries of one transaction chained in the wrong order, or both onto the same previous link.
  it('a correction (two entries in one transaction) chains both, in number order', async () => {
    const { e, a } = await fresh();
    const original = await post(e, a);
    const [rev, rep] = await f.tenant(O, (tx) => correction(tx, e, a, original));
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, [original, rev, rep]));
    expect(headOf(f.db, e)).toMatchObject({ lastNumber: 3, headNumber: 3 });
  });
  // Mutant: the hash is stored on the entry (an UPDATE), against the append-only rule.
  it('journal_entry has no hash column: the chain lives in journal_chain only', () => {
    const cols = must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'journal_entry' ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(cols.filter((c) => /hash|chain/.test(c!))).toEqual([]);
    expect(chainOf(f.db, f.S.entity)).toEqual([]);
  });
});
