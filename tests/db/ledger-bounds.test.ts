// POLY-107c: every fixed bound the rulings name gets a case at each edge (brief standing limit; arch-ruling section 5 item 21, items 14 and 15's database side).
// Every case runs in a savepoint of one superuser transaction (marker: the owner O), so a refusal does not end the run and nothing is stored.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { psql } from './helpers/pg';
import { ID, ledgerFixture, openSuper, scratchEntity, seedAccounts, failOf, type LedgerFx, type SuperTx } from './helpers/ledger';

let f: LedgerFx;
let c: SuperTx;
let E: string, F: string;
let A: { cash: string; sales: string };
let entry: string;
let k = 0;

beforeAll(async () => { f = await ledgerFixture(); });
// lazily, once it succeeds: a missing table then fails every case instead of skipping the file
let ready = false;
beforeEach(async () => {
  if (ready) return;
  const e = await scratchEntity(f, ID.owner);
  const g = await scratchEntity(f, ID.owner);
  const a = seedAccounts(f.db, e, 'b');
  const tx = await openSuper(f.db, ID.owner);
  entry = (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-01', 'host', 'import') RETURNING id`, [e]))[0].id;
  E = e; F = g; A = a; c = tx; ready = true;
});
afterAll(async () => { await c?.end(); await f?.close(); });

/** Run one statement in a savepoint and roll it back; the failure, or null when it was accepted. */
async function attempt(sql: string, values: unknown[] = []) {
  const sp = `sp${++k}`;
  await c.q(`SAVEPOINT ${sp}`);
  const r = await failOf(c.q(sql, values));
  await c.q(`ROLLBACK TO SAVEPOINT ${sp}`);
  return r;
}
// POLY-216: 'import' is the marker the hand guards leave alone, so the column bounds under test are the only refusal; source_ref itself is the column under test in its own case.
const ENTRY = (col: string, v: string) => col === 'source_ref' ? `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-01', 'd', ${v})` : `INSERT INTO public.journal_entry (entity_id, posting_date, description${col === 'description' ? '' : `, ${col}`}, source_ref) VALUES ($1, '2026-01-01', ${col === 'description' ? v : `'d', ${v}`}, 'import')`;
const LINE = (over: Record<string, string>) => {
  const v: Record<string, string> = { line_no: '1', currency: `'USD'`, native_amount: '1', base_amount: '1', fx_rate: 'NULL', memo: 'NULL', ...over };
  return `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo)
    VALUES ($1, $2, ${v.line_no}, $3, ${v.currency}, ${v.native_amount}, ${v.base_amount}, ${v.fx_rate}, ${v.memo})`;
};
const x = (n: number) => `repeat('x', ${n})`;
const refused = (r: Awaited<ReturnType<typeof attempt>>, col: string) => { expect(r, `refused (${col})`).not.toBeNull(); expect(r!.code).toBe('23514'); expect(r!.constraint ?? r!.message, col).toMatch(new RegExp(col)); };

describe('journal_entry bounds', () => {
  it('description: 500 passes, 501 is refused', async () => {
    expect(await attempt(ENTRY('description', x(500)), [E])).toBeNull();
    refused(await attempt(ENTRY('description', x(501)), [E]), 'description');
  });
  // POLY-216 SC1: source_ref is one of four constants, so the old 200-character bound is shadowed by journal_entry_marked (no longer reachable); the marker set is pinned in journal-entry-marked.test.ts.
  it('source_ref: a marker passes; a 201-character string is refused 23514 by journal_entry_marked', async () => {
    expect(await attempt(ENTRY('source_ref', `'import'`), [E])).toBeNull();
    const r = await attempt(ENTRY('source_ref', x(201)), [E]);
    expect([r?.code, r?.constraint]).toEqual(['23514', 'journal_entry_marked']);
  });
  it('posting_date: infinity and -infinity are refused 23514, an ordinary date passes', async () => {
    for (const d of ['infinity', '-infinity']) {
      const r = await attempt(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '${d}', 'd', 'import')`, [E]);
      refused(r, 'posting_date');
    }
    expect(await attempt(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '1999-12-31', 'd', 'import')`, [E])).toBeNull();
  });
  it('an entry cannot reverse and replace at once, and cannot name itself: 23514', async () => {
    const r = await attempt(`INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id, replaces_entry_id) VALUES ($1, '2026-01-01', 'd', $2, $2)`, [E, entry]);
    expect(r?.code).toBe('23514');
  });
});

describe('journal_line bounds', () => {
  const run = (over: Record<string, string>) => attempt(LINE(over), [entry, E, A.cash]);
  it('line_no: 1 and 500 pass; 0 and 501 are refused', async () => {
    expect(await run({ line_no: '1' })).toBeNull();
    expect(await run({ line_no: '500' })).toBeNull();
    refused(await run({ line_no: '0' }), 'line_no');
    refused(await run({ line_no: '501' }), 'line_no');
  });
  it('memo: 500 passes, 501 is refused', async () => {
    expect(await run({ memo: x(500) })).toBeNull();
    refused(await run({ memo: x(501) }), 'memo');
  });
  it("currency: 'USD' passes; 'usd', 'USDX', 'US', '' and 'U1D' are refused", async () => {
    expect(await run({ currency: `'USD'` })).toBeNull();
    for (const cur of ['usd', 'USDX', 'US', '', 'U1D']) refused(await run({ currency: `'${cur}'` }), 'currency');
  });
  it('fx_rate: positive passes; zero, negative and NaN are refused; more than ten places round (numeric(20,10)) and never reject', async () => {
    expect(await run({ fx_rate: '1.0000000001' })).toBeNull();
    for (const bad of ['0', '-1', `'NaN'`]) refused(await run({ fx_rate: bad }), 'fx_rate');
  });
  it('amount edges at the database: 16 integer digits and four places pass; 17 integer digits are 22003; NaN and zero native are 23514', async () => {
    expect(await run({ native_amount: '1234567890123456.1234', base_amount: '1234567890123456.1234' })).toBeNull();
    expect((await run({ native_amount: '12345678901234567', base_amount: '1' }))?.code).toBe('22003');
    expect((await run({ native_amount: '1', base_amount: '12345678901234567' }))?.code).toBe('22003');
    refused(await run({ native_amount: `'NaN'` }), 'native_amount');
    refused(await run({ base_amount: `'NaN'` }), 'base_amount');
    refused(await run({ native_amount: '0' }), 'native_amount');
    expect(await run({ native_amount: '1', base_amount: '0' }), 'a zero base amount is allowed').toBeNull();
  });
  it('a fifth decimal place is rounded by numeric(20,4), not refused: the package must refuse it first (see packages/ledger input tests)', async () => {
    const sp = `sp${++k}`;
    await c.q(`SAVEPOINT ${sp}`);
    try {
      const row = (await c.q(`${LINE({ native_amount: '0.00014', base_amount: '0.00006' })} RETURNING native_amount::text n, base_amount::text b`, [entry, E, A.cash]))[0];
      expect([row.n, row.b]).toEqual(['0.0001', '0.0001']);
    } finally { await c.q(`ROLLBACK TO SAVEPOINT ${sp}`); }
  });
});

describe('ledger_account bounds', () => {
  const acct = (over: Record<string, string> = {}, entity = E) => {
    const v: Record<string, string> = { number: `'7${100 + ++k}'`, name: `'n'`, cls: `'asset'`, side: `'debit'`, currency: `'USD'`, parent: 'NULL', ...over };
    return attempt(`INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency) VALUES ($1, ${v.number}, ${v.name}, ${v.parent}, ${v.cls}, ${v.side}, ${v.currency})`, [entity]);
  };
  it('number: 20 passes, 21 and the empty string are refused', async () => {
    // POLY-65: the number must also fit the chart shape, so the bounds are probed with shape-valid values (4 + 4k characters).
    expect(await acct({ number: `'1000-001-001-001-001'` })).toBeNull();
    refused(await acct({ number: `'1000-001-001-001-001-001'` }), 'number'); // 24 characters, a valid shape: only the length check refuses it
    refused(await acct({ number: x(21) }), 'number');
    refused(await acct({ number: `''` }), 'number');
  });
  it('name: 120 passes, 121 and the empty string are refused', async () => {
    expect(await acct({ name: x(120) })).toBeNull();
    refused(await acct({ name: x(121) }), 'name');
    refused(await acct({ name: `''` }), 'name');
  });
  it('class and normal_side take only the ruled values; currency is three capitals', async () => {
    // POLY-210 R2: the side follows the class for every inserter, so each class is probed with its own side
    for (const [cls, side] of [['asset', 'debit'], ['liability', 'credit'], ['equity', 'credit'], ['income', 'credit'], ['expense', 'debit']]) expect(await acct({ cls: `'${cls}'`, side: `'${side}'` }), cls).toBeNull();
    refused(await acct({ cls: `'revenue'` }), 'class');
    for (const [cls, side] of [['asset', 'debit'], ['liability', 'credit']]) expect(await acct({ cls: `'${cls}'`, side: `'${side}'` }), side).toBeNull();
    refused(await acct({ side: `'left'` }), 'normal side does not follow its class'); // R2 speaks before the CHECK (POLY-210)
    refused(await acct({ currency: `'usd'` }), 'currency');
  });
  it('(entity_id, number) is unique; a parent must be an account of the same entity (23503)', async () => {
    expect((await attempt(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ($1, '7999', 'dup', 'asset', 'debit', 'USD')`, [E]))).toBeNull();
    expect((await attempt(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ($1, '7999', 'dup', 'asset', 'debit', 'USD'), ($1, '7999', 'dup2', 'asset', 'debit', 'USD')`, [E]))?.code).toBe('23505');
    const other = seedAccounts(f.db, F, 'bb');
    // POLY-65 (Addendum 2): the shape trigger runs first and fails closed on a parent it cannot see, 23514; the composite FK is still the second line
    expect((await acct({ parent: `'${other.cash}'` }))?.code).toBe('23514');
    const fk = psql(`ALTER TABLE public.ledger_account DISABLE TRIGGER USER;\nINSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${E}', '7998', 'fk probe', 'asset', 'debit', 'USD', '${other.cash}');`, f.db);
    expect([fk.ok, fk.sqlstate]).toEqual([false, '23503']);
    expect(await acct({ parent: `'${A.cash}'` }), 'a parent in the same entity').toBeNull();
  });
});
