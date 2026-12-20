// POLY-107c: the database's mirror check on a reversal (X2, journal_entry_30_mirror) and posting_date_allowed (X3).
// arch-ruling assertions 16a and 17; security-conditions section 7. The mirror is tested through raw SQL, because correctEntry always writes
// a true mirror and so would pass with no database check at all. Mutant for every refusal here: the mirror trigger dropped.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, expectRefused, fail, failOf, ledgerFixture, openSuper, postEntry, runAs, scratchEntity, seedAccounts, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
const O = ID.owner;
let n = 0;
type Acc = { cash: string; sales: string };
type L = { no: number; account: string; amount: string; native?: string; fx?: string | null; memo?: string; currency?: string };
const setup = async () => {
  const e = await scratchEntity(f, O);
  const a = seedAccounts(f.db, e, `m${++n}`);
  // the original: +10 cash, -4 sales, -6 sales, dated 2026-01-10
  const original = await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '10.0000' }, { account: a.sales, amount: '-4.0000' }, { account: a.sales, amount: '-6.0000' }], { date: '2026-01-10' }));
  return { e, a, original };
};
const mirrorOf = (a: Acc): L[] => [{ no: 1, account: a.cash, amount: '-10.0000' }, { no: 2, account: a.sales, amount: '4.0000' }, { no: 3, account: a.sales, amount: '6.0000' }];
/** Insert a reversal of `original` with `lines`, each in its own statement; returns its id. The commit is the caller's. */
async function reversal(tx: any, e: string, original: string, lines: L[], date = '2026-01-10'): Promise<string> {
  const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, $2, 'rev', $3) RETURNING id`, [e, date, original]))[0].id as string;
  for (const l of lines)
    await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, e, l.no, l.account, l.currency ?? 'USD', l.native ?? l.amount, l.amount, l.fx ?? null, l.memo ?? null]);
  return id;
}

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the mirror check (X2): a reversal must mirror its original (refused at the line insert since 0053 L1; the deferred check stays as the backstop)', () => {
  it('positive: the exact mirror, line by line in separate statements, commits (and memo is not compared)', async () => {
    const { e, a, original } = await setup();
    const id = await f.tenant(O, (tx) => reversal(tx, e, original, mirrorOf(a).map((l) => ({ ...l, memo: 'different memo' }))));
    expect(Number(must(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${id}'`, f.db).rows[0][0])).toBe(3);
  });
  it('positive: the mirror inserted as one multi-row statement commits too', async () => {
    const { e, a, original } = await setup();
    await f.tenant(O, async (tx) => {
      const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-01-10', 'rev', $2) RETURNING id`, [e, original]))[0].id;
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES
        ($1, $2, 1, $3, 'USD', -10, -10), ($1, $2, 2, $4, 'USD', 4, 4), ($1, $2, 3, $4, 'USD', 6, 6)`, [id, e, a.cash, a.sales]);
    });
  });
  const cases: [string, (a: Acc) => L[]][] = [
    ['one amount changed (-11 and +7 instead of -10 and +6; balanced)', (a) => [{ no: 1, account: a.cash, amount: '-11.0000' }, { no: 2, account: a.sales, amount: '4.0000' }, { no: 3, account: a.sales, amount: '7.0000' }]],
    ['one account swapped', (a) => [{ no: 1, account: a.sales, amount: '-10.0000' }, { no: 2, account: a.sales, amount: '4.0000' }, { no: 3, account: a.sales, amount: '6.0000' }]],
    ['one line missing (two lines, balanced)', (a) => [{ no: 1, account: a.cash, amount: '-10.0000' }, { no: 2, account: a.sales, amount: '10.0000' }]],
    ['one extra balanced pair (five lines)', (a) => [...mirrorOf(a), { no: 4, account: a.cash, amount: '1.0000' }, { no: 5, account: a.sales, amount: '-1.0000' }]],
    ['line numbers permuted', (a) => [{ no: 2, account: a.cash, amount: '-10.0000' }, { no: 1, account: a.sales, amount: '4.0000' }, { no: 3, account: a.sales, amount: '6.0000' }]],
    ['the sign not negated (a copy of the original, balanced)', (a) => [{ no: 1, account: a.cash, amount: '10.0000' }, { no: 2, account: a.sales, amount: '-4.0000' }, { no: 3, account: a.sales, amount: '-6.0000' }]],
    ['native amount differs from the negated original (base the same)', (a) => mirrorOf(a).map((l, i) => (i === 0 ? { ...l, native: '-9.0000' } : l))],
    ['fx_rate differs (null against 1.0)', (a) => mirrorOf(a).map((l, i) => (i === 0 ? { ...l, fx: '1.0000000000' } : l))],
  ];
  for (const [label, mk] of cases) {
    it(`refused 23514 "journal entry <id> does not mirror <original>" at the line insert (ruling Addendum 1, SC2 L1): ${label}`, async () => {
      const { e, a, original } = await setup();
      const r = await fail(f.tenant(O, async (tx) => { await reversal(tx, e, original, mk(a)); }));
      expect(r.code).toBe('23514');
      const m = new RegExp(`^journal entry ([0-9a-f-]{36}) does not mirror ${original}$`).exec(r.message);
      expect(m, `message was ${r.message}`).not.toBeNull();
      expect(Number(must(`SELECT count(*) FROM public.journal_entry WHERE id = '${m![1]}'`, f.db).rows[0][0])).toBe(0);
    });
  }
  // Architect build review B1: since 0053's L1 refuses a wrong line at its insert, every case above stops at L1 and journal_entry_30_mirror (the deferred
  // whole-entry check) has no failing input left. This one L1 lets through, line by line: each line mirrors a line of the original, the entry balances, and
  // a balanced pair of the original's lines is simply missing. Only _30 sees the missing pair, so it is refused at COMMIT, never at an insert.
  it('a reversal that omits a balanced pair of its original is refused by _30 at COMMIT (23514 does not mirror), after every line insert passed', async () => {
    const e = await scratchEntity(f, O);
    const a = seedAccounts(f.db, e, `m${++n}`);
    const original = await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '5.0000' }, { account: a.sales, amount: '-5.0000' }, { account: a.cash, amount: '5.0000' }, { account: a.sales, amount: '-5.0000' }], { date: '2026-01-10' }));
    let id = '';
    let inserted = false;
    const r = await fail(f.tenant(O, async (tx) => {
      id = await reversal(tx, e, original, [{ no: 1, account: a.cash, amount: '-5.0000' }, { no: 2, account: a.sales, amount: '5.0000' }]);
      inserted = true; // every line statement was admitted: the refusal that follows can only be the commit's
    }));
    expect(inserted, 'both mirror lines passed L1 at their inserts').toBe(true);
    expect([r.code, r.message]).toEqual(['23514', `journal entry ${id} does not mirror ${original}`]);
    expect(Number(must(`SELECT count(*) FROM public.journal_entry WHERE id = '${id}'`, f.db).rows[0][0])).toBe(0);
  });
  // Mutant: the mirror check not deferred: the reversal's lines do not exist when its entry row is inserted, so every correction would be refused (or the check passes on zero lines).
  it('catalog: the mirror trigger is a constraint trigger, deferrable and initially deferred, a poly_journal definer with an empty search_path', () => {
    const r = must(`SELECT c.condeferrable, c.condeferred, p.prosecdef, pg_get_userbyid(p.proowner), coalesce(p.proconfig @> ARRAY['search_path=""'], false)::text
      FROM pg_trigger t JOIN pg_constraint c ON c.oid = t.tgconstraint JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgname = 'journal_entry_30_mirror' AND t.tgrelid = 'public.journal_entry'::regclass`, f.db).rows;
    expect(r.length).toBe(1);
    expect(r[0]!.slice(0, 4)).toEqual(['t', 't', 't', 'poly_journal']);
    expect(r[0]![4]).toBe('true');
  });
  it('an entry that does not reverse anything is not subject to the mirror check (a plain entry still commits)', async () => {
    const { e, a } = await setup();
    await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
  });
});

describe('posting_date_allowed (X3, assertion 17)', () => {
  // the stub keeps the built parameter names (CREATE OR REPLACE refuses a rename)
  const FN = () => {
    const raw = must(`SELECT coalesce(proargnames::text, '-') FROM pg_proc WHERE oid = 'app.posting_date_allowed(uuid, date)'::regprocedure`, f.db).rows[0][0]!.replace(/[{}]/g, '');
    const [n1, n2] = raw !== '-' ? raw.split(',') : ['', ''];
    return `CREATE OR REPLACE FUNCTION app.posting_date_allowed(${n1} uuid, ${n2} date) RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT false $$`;
  };
  it('returns true by default, for poly_journal; EXECUTE is held by poly_journal only', () => {
    const e = f.S.entity;
    expect(must(`SET ROLE poly_journal; SELECT app.posting_date_allowed('${e}', '2026-01-01'); RESET ROLE`, f.db).rows).toEqual([['t']]);
    for (const role of ['poly_app', 'poly_worker', 'poly_auth', 'poly_operator', 'poly_backup', 'poly_purge'])
      expect(must(`SELECT has_function_privilege('${role}', 'app.posting_date_allowed(uuid, date)', 'EXECUTE')`, f.db).rows[0][0], role).toBe('f');
    expect(must(`SELECT has_function_privilege('public', 'app.posting_date_allowed(uuid, date)', 'EXECUTE')`, f.db).rows[0][0]).toBe('f');
    expectRefused(runAs(f.db, 'poly_app', `SELECT app.posting_date_allowed('${e}', '2026-01-01')`), '42501', 'permission denied for function posting_date_allowed');
  });
  it('is SQL, STABLE, with an empty search_path', () => {
    const r = must(`SELECT l.lanname, p.provolatile, coalesce(p.proconfig @> ARRAY['search_path=""'], false)::text FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = 'app.posting_date_allowed(uuid, date)'::regprocedure`, f.db).rows[0]!;
    expect(r.slice(0, 2)).toEqual(['sql', 's']);
    expect(r[2]).toBe('true');
  });
  // Mutant: the stamp never calls it ("only called, never wired").
  it('with the function replaced by one returning false (rolled back), posting is refused 23514 "posting date not allowed"', async () => {
    const e = await scratchEntity(f, O);
    const c = await openSuper(f.db, O);
    try {
      await c.q(FN());
      const x = await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-01', 'd', 'manual')`, [e]));
      expect(x).toMatchObject({ code: '23514', message: 'posting date not allowed' });
    } finally { await c.end(); }
    // the stub died with the rollback: the same posting passes again
    const a = seedAccounts(f.db, e, 'pd');
    await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
  });
  it('the refusal comes before the counter is touched: the counter is unchanged after it', async () => {
    const e = await scratchEntity(f, O);
    const c = await openSuper(f.db, O);
    try {
      await c.q(FN());
      await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-01', 'd', 'manual')`, [e]));
    } finally { await c.end(); }
    expect(must(`SELECT last_number FROM public.entity_journal_counter WHERE entity_id = '${e}'`, f.db).rows[0][0]).toBe('0');
  });
});
