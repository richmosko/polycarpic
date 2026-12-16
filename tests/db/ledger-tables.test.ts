// POLY-107c slice 1: the journal tables (migration 0033) and the balance rule at commit (migration 0034).
// Refusals assert the SQLSTATE and the message (security-conditions.md section 1, arch-ruling.md sections 2.1 and 5).
// Each case names the mutant that must turn it red. Posting runs as poly_app through the real withSession, as manager M of E.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, addLine, expectGuardsArmed, fail, ledgerFixture, postEntry, seedAccounts, withLineGuardOff, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
let E: string;
let A: { cash: string; sales: string } | undefined;
// lazy, so a missing table fails each case that needs accounts instead of skipping the file
const acc = () => (A ??= seedAccounts(f.db, E));
const M = ID.manager;
const count = (sql: string) => Number(must(sql, f.db).rows[0][0]);
const linesOf = (entry: string) => count(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${entry}'`);
const entryExists = (entry: string) => count(`SELECT count(*) FROM public.journal_entry WHERE id = '${entry}'`);

beforeAll(async () => {
  f = await ledgerFixture();
  E = f.S.entity;
});
afterAll(async () => { try { expectGuardsArmed(f.db); } finally { await f?.close(); } });

describe('the tables (0033)', () => {
  const T = ['journal_entry', 'journal_line', 'ledger_account', 'entity_journal_counter'];
  // Mutant: a table created without FORCE (or owned by another role).
  it('exist, are owned by poly_owner, with RLS enabled and forced', () => {
    const rows = must(`SELECT c.relname, pg_get_userbyid(c.relowner), c.relrowsecurity, c.relforcerowsecurity FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('${T.join("','")}') ORDER BY 1`, f.db).rows;
    expect(rows).toEqual(T.slice().sort().map((t) => [t, 'poly_owner', 't', 't']));
  });
  // Mutant: a column dropped, renamed, or left nullable.
  it('journal_entry and journal_line carry exactly the ruled columns, nullability as ruled', () => {
    const cols = (t: string) => must(`SELECT column_name || ':' || data_type || ':' || is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = '${t}' ORDER BY column_name`, f.db).rows.map((r) => r[0]);
    expect(cols('journal_entry')).toEqual([
      'actor_id:uuid:NO', 'actor_kind:text:NO', 'created_at:timestamp with time zone:NO', 'created_txid:xid8:NO', 'description:text:NO',
      'description_search:tsvector:YES', // POLY-225 ruling.md §2: generated from description, 'simple'
      'entity_id:uuid:NO', 'id:uuid:NO', 'journal_number:bigint:NO', 'posting_date:date:NO', 'replaces_entry_id:uuid:YES',
      'reverses_entry_id:uuid:YES', 'source_ref:text:YES']);
    expect(cols('journal_line')).toEqual([
      'account_id:uuid:NO', 'base_amount:numeric:NO', 'currency:text:NO', 'entity_id:uuid:NO', 'entry_id:uuid:NO', 'fx_rate:numeric:YES',
      'id:uuid:NO', 'line_no:integer:NO', 'memo:text:YES', 'memo_search:tsvector:YES', 'native_amount:numeric:NO']); // memo_search: POLY-225 §2
  });
  it('amount columns have the ruled precision: numeric(20,4) amounts, numeric(20,10) rate', () => {
    const p = must(`SELECT attname, format_type(atttypid, atttypmod) FROM pg_attribute WHERE attrelid = 'public.journal_line'::regclass
      AND attname IN ('native_amount','base_amount','fx_rate') ORDER BY 1`, f.db).rows;
    expect(p).toEqual([['base_amount', 'numeric(20,4)'], ['fx_rate', 'numeric(20,10)'], ['native_amount', 'numeric(20,4)']]);
  });
  // Mutant: the balance triggers made non-deferrable or INITIALLY IMMEDIATE (arch-ruling section 5, item 2).
  it('the two balance triggers are constraint triggers, deferrable and initially deferred', () => {
    const r = must(`SELECT t.tgrelid::regclass::text, t.tgname, c.condeferrable, c.condeferred, t.tgenabled
      FROM pg_trigger t JOIN pg_constraint c ON c.oid = t.tgconstraint
      WHERE t.tgname IN ('journal_entry_20_lines', 'journal_line_20_balanced') ORDER BY 2`, f.db).rows;
    expect(r).toEqual([['journal_entry', 'journal_entry_20_lines', 't', 't', 'A'], ['journal_line', 'journal_line_20_balanced', 't', 't', 'A']]);
  });
  it('no login role holds TRUNCATE, REFERENCES or TRIGGER on any of the four tables', () => {
    for (const t of T) for (const role of ['poly_app', 'poly_worker', 'poly_auth', 'poly_operator', 'poly_backup'])
      for (const p of ['TRUNCATE', 'REFERENCES', 'TRIGGER'])
        expect(must(`SELECT has_table_privilege('${role}', 'public.${t}', '${p}')`, f.db).rows[0][0], `${role} ${p} ${t}`).toBe('f');
  });
  it('poly_worker holds nothing on the journal tables or the counter (X6)', () => {
    for (const t of ['journal_entry', 'journal_line', 'entity_journal_counter'])
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        expect(must(`SELECT has_table_privilege('poly_worker', 'public.${t}', '${p}')`, f.db).rows[0][0], `${p} ${t}`).toBe('f');
  });
});

describe('balanced at commit (C-22, G1)', () => {
  // Positive control for every refusal below. Mutant: a trigger that is not deferred refuses the first one-line state.
  it('an entry and its lines inserted in separate statements, balanced by commit, commits', async () => {
    const id = await f.tenant(M, (tx) => postEntry(f, tx, E, [{ account: acc().cash, amount: '10.0000' }, { account: acc().sales, amount: '-4.0000' }, { account: acc().sales, amount: '-6.0000' }]));
    expect(linesOf(id)).toBe(3);
  });
  it('a line whose base amount is zero is allowed, because an FX line can round to zero (B4)', async () => {
    // L2 (hand-entry line guard) refuses a zero-base line under every marker: the guard is off for this one entry (SC §4.1), and the CHECK still binds ('manual').
    const id = await withLineGuardOff(f.db, () => f.tenant(M, (tx) => postEntry(f, tx, E, [{ account: acc().cash, amount: '0.0000', native: '3.0000' }, { account: acc().sales, amount: '0.0000', native: '-3.0000' }])));
    expect(linesOf(id)).toBe(2);
  });
  it('two balanced entries in one transaction commit (a correction)', async () => {
    const ids = await f.tenant(M, async (tx) => [
      await postEntry(f, tx, E, [{ account: acc().cash, amount: '7.0000' }, { account: acc().sales, amount: '-7.0000' }]),
      await postEntry(f, tx, E, [{ account: acc().cash, amount: '8.0000' }, { account: acc().sales, amount: '-8.0000' }])]);
    expect(ids.map(entryExists)).toEqual([1, 1]);
  });
  // Mutant: the sum is not checked, or is checked per statement.
  it('an unbalanced entry is refused at commit: 23514, "journal entry <id> is not balanced", nothing persists', async () => {
    let id = '';
    const r = await fail(f.tenant(M, async (tx) => { id = await postEntry(f, tx, E, [{ account: acc().cash, amount: '10.0000' }, { account: acc().sales, amount: '-9.9999' }]); }));
    expect(r.code).toBe('23514');
    expect(r.message).toBe(`journal entry ${id} is not balanced`);
    expect(entryExists(id)).toBe(0);
  });
  // Mutant: the sum taken per transaction or per entity, not per entry (security-conditions section 1: this case is required).
  it('two entries, +10/-5 and +5/-10, that net to zero together are each refused: the sum is per entry', async () => {
    const ids: string[] = [];
    const r = await fail(f.tenant(M, async (tx) => {
      ids.push(await postEntry(f, tx, E, [{ account: acc().cash, amount: '10.0000' }, { account: acc().sales, amount: '-5.0000' }]));
      ids.push(await postEntry(f, tx, E, [{ account: acc().cash, amount: '5.0000' }, { account: acc().sales, amount: '-10.0000' }]));
    }));
    expect(r.code).toBe('23514');
    expect(r.message).toMatch(/^journal entry [0-9a-f-]{36} is not balanced$/);
    expect(ids.map(entryExists)).toEqual([0, 0]);
  });
  // Mutant: the trigger on journal_line only (arch-ruling section 5, item 1): an entry with no lines never fires it.
  it('an entry with no lines is refused at commit: 23514, "journal entry <id> has fewer than two lines"', async () => {
    let id = '';
    const r = await fail(f.tenant(M, async (tx) => { id = await postEntry(f, tx, E, []); }));
    expect(r.code).toBe('23514');
    expect(r.message).toBe(`journal entry ${id} has fewer than two lines`);
    expect(entryExists(id)).toBe(0);
  });
  // Mutant: count(*) >= 2 omitted, so a single zero-base line sums to zero and commits.
  it('an entry with one line, even a zero-base one, is refused: "has fewer than two lines"', async () => {
    let id = '';
    const r = await fail(withLineGuardOff(f.db, () => f.tenant(M, async (tx) => { id = await postEntry(f, tx, E, [{ account: acc().cash, amount: '0.0000', native: '1.0000' }]); })));
    expect(r.code).toBe('23514');
    expect(r.message).toBe(`journal entry ${id} has fewer than two lines`);
  });
  // Mutant: the NaN/Infinity CHECK removed: NaN reaches the sum, where the refusal would come from the wrong place.
  it('a NaN base or native amount is refused by the column CHECK at the statement, not at commit', async () => {
    for (const col of ['base_amount', 'native_amount']) {
      const r = await fail(f.tenant(M, async (tx) => {
        const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'nan', 'import') RETURNING id`, [E]))[0].id;
        await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
          VALUES ($1, $2, 1, $3, 'USD', ${col === 'native_amount' ? "'NaN'" : '1'}, ${col === 'base_amount' ? "'NaN'" : '1'})`, [id, E, acc().cash]);
      }));
      expect(r.code, col).toBe('23514');
      expect(r.constraint, col).toMatch(new RegExp(`journal_line_${col}`));
    }
  });
  it('Infinity is refused by the numeric(20,4) typmod: 22003', async () => {
    const r = await fail(f.tenant(M, async (tx) => {
      const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'inf', 'import') RETURNING id`, [E]))[0].id;
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 'Infinity')`, [id, E, acc().cash]);
    }));
    expect(r.code).toBe('22003');
  });
  // Mutant: the native_amount <> 0 CHECK dropped (two all-zero lines would form an entry).
  it('a zero native amount is refused by its CHECK: 23514', async () => {
    const r = await fail(f.tenant(M, async (tx) => { await postEntry(f, tx, E, [{ account: acc().cash, amount: '0.0000', native: '0.0000' }, { account: acc().sales, amount: '0.0000', native: '0.0000' }]); }));
    expect(r.code).toBe('23514');
    expect(r.constraint).toMatch(/journal_line_native_amount/);
  });
  // Mutant: the check runs at statement end (not deferred), so the second line's INSERT refuses at once, and a balanced entry in one multi-row INSERT is the only thing that passes.
  it('SET CONSTRAINTS ALL IMMEDIATE after the first line refuses at that point (fails closed)', async () => {
    let id = '';
    const r = await fail(f.tenant(M, async (tx) => {
      id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'imm', 'import') RETURNING id`, [E]))[0].id;
      await addLine(f, tx, E, id, { account: acc().cash, amount: '5.0000' }, 1);
      await f.q(tx, 'SET CONSTRAINTS ALL IMMEDIATE');
    }));
    expect(r.code).toBe('23514');
    expect(r.message).toMatch(/^journal entry [0-9a-f-]{36} (is not balanced|has fewer than two lines)$/);
    expect(entryExists(id)).toBe(0);
  });
  it('a balanced entry posted under SET CONSTRAINTS ALL IMMEDIATE in one statement commits (positive)', async () => {
    const id = await f.tenant(M, async (tx) => {
      await f.q(tx, 'SET CONSTRAINTS ALL IMMEDIATE');
      // one statement: the entry and both lines, so the statement-end trigger sees them together
      const e = (await f.q(tx, `WITH e AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'imm2', 'manual') RETURNING id)
        INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
        SELECT e.id, $1, v.n, v.a, 'USD', v.x, v.x FROM e, (VALUES (1, $2::uuid, 5), (2, $3::uuid, -5)) v(n, a, x) RETURNING entry_id`, [E, acc().cash, acc().sales]))[0].entry_id;
      return e;
    });
    expect(linesOf(id)).toBe(2);
  });
});
