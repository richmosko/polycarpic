// POLY-107c slice 2: append-only (security-conditions section 3 and R1/R2, arch-ruling section 2.1 and assertions 4, 5, 19).
// The per-role table of R1 is the plan. The trigger tests run as roles whose grants would let the statement through
// (superuser, poly_owner), so they prove the trigger and not the grant. Each case names its mutant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { ID, expectRefused, ledgerFixture, postEntry, runAs, scratchEntity, seedAccounts, tombstone, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
const M = ID.manager;
const O = ID.owner;
const count = (sql: string) => Number(must(sql, f.db).rows[0][0]);
const APPEND = 'journal rows are append-only';
const tables = ['journal_entry', 'journal_line'] as const;
let posted: { entity: string; entry: string } | undefined;
// lazy: one committed entry in E, so a missing table fails each case that needs it
const seed = async () => {
  if (posted) return posted;
  const a = seedAccounts(f.db, f.S.entity, 'ao');
  const entry = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '5.0000' }, { account: a.sales, amount: '-5.0000' }]));
  return (posted = { entity: f.S.entity, entry });
};
const stmt = (t: string, kind: 'UPDATE' | 'DELETE' | 'TRUNCATE') =>
  kind === 'UPDATE' ? (t === 'journal_entry' ? `UPDATE public.journal_entry SET description = 'x'` : `UPDATE public.journal_line SET memo = 'x'`)
    : kind === 'DELETE' ? `DELETE FROM public.${t}` : `TRUNCATE public.${t}`;

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('R1: refusal with a SQLSTATE, never zero rows, for every role', () => {
  for (const t of tables) for (const kind of ['UPDATE', 'DELETE'] as const) {
    // Mutant: statement-level trigger dropped -> the owner's statement touches zero rows (FORCE RLS, no policy) and no error is raised.
    it(`${kind} ${t} as poly_owner, the superuser, and the superuser in replica mode: 42501 "${APPEND}"`, async () => {
      await seed();
      expectRefused(runAs(f.db, 'poly_owner', stmt(t, kind)), '42501', APPEND, 'poly_owner');
      expectRefused(runAs(f.db, null, stmt(t, kind)), '42501', APPEND, 'superuser');
      // Mutant: triggers left ENABLE (origin) -> replica mode skips them.
      expectRefused(runAs(f.db, null, stmt(t, kind), { replica: true }), '42501', APPEND, 'replica');
    });
    it(`${kind} ${t} as poly_app, poly_worker${kind === 'UPDATE' ? ' and poly_purge' : ''}: 42501 permission denied (the grant layer)`, async () => {
      await seed();
      const roles = kind === 'UPDATE' ? ['poly_app', 'poly_worker', 'poly_purge'] : ['poly_app', 'poly_worker'];
      for (const role of roles) expectRefused(runAs(f.db, role, stmt(t, kind)), '42501', `permission denied for table ${t}`, role);
    });
  }
  // R14 (42d6f58a): Postgres checks privilege, then foreign keys, then fires BEFORE TRUNCATE triggers (named tables first). Exact messages.
  const FK0A = 'cannot truncate a table referenced in a foreign key constraint';
  const notPermitted = (t: string) => `TRUNCATE on ${t} is not permitted`;
  const trunc = (sql: string) => [['poly_owner', {}], [null, {}], [null, { replica: true }]].map(([role, o]) => ({ role: role as string | null, o: o as { replica?: boolean }, sql }));
  it('plain TRUNCATE of journal_entry (referenced by journal_line): owner, superuser and replica-mode superuser get 0A000 (a refusal that proves nothing about the trigger)', async () => {
    await seed();
    for (const { role, o, sql } of trunc('TRUNCATE public.journal_entry')) expectRefused(runAs(f.db, role, sql, o), '0A000', FK0A, String(role));
  });
  // Mutant: journal_entry's own trigger dropped -> the CASCADE form is refused by journal_line's trigger and the message names journal_line.
  // POLY-191, seceng E6: draft_entry_fk references journal_entry, so the two-table form now stops at the foreign key. The table stays
  // protected in every form; the trigger's text is reached once the referencing tables are named too. No trigger is disabled here.
  const held = () => must(`SELECT (SELECT count(*) FROM public.journal_entry), (SELECT count(*) FROM public.journal_line), (SELECT count(*) FROM public.draft), (SELECT count(*) FROM public.draft_line)`, f.db).rows[0];
  const refusedKeepingRows = (sql: string, code: string, message: string, detail?: string) => {
    const before = held();
    for (const { role, o } of trunc(sql)) {
      const r = runAs(f.db, role, sql, o);
      expectRefused(r, code, message, `${role} ${sql}`);
      if (detail) expect(r.err, `${role} ${sql}`).toContain(detail);
      expect(held(), `${role} ${sql}`).toEqual(before);
    }
  };
  it('TRUNCATE journal_entry, journal_line: 0A000, and the detail names draft; no row goes', async () => {
    await seed();
    refusedKeepingRows('TRUNCATE public.journal_entry, public.journal_line', '0A000', FK0A, 'Table "draft" references "journal_entry".');
  });
  it('with the referencing tables named, and with CASCADE: 42501 "TRUNCATE on journal_entry is not permitted" (the first table\'s trigger fires first); no row goes', async () => {
    await seed();
    refusedKeepingRows('TRUNCATE public.journal_entry, public.journal_line, public.draft, public.draft_line, public.journal_chain, public.journal_entry_original', '42501', notPermitted('journal_entry')); // POLY-109: journal_chain references journal_entry; POLY-223: so does the link table
    refusedKeepingRows('TRUNCATE public.journal_entry CASCADE', '42501', notPermitted('journal_entry'));
  });
  // Mutant: journal_line's trigger dropped -> the plain TRUNCATE succeeds.
  it('plain TRUNCATE of journal_line and of entity_journal_counter (nothing references them): 42501 "TRUNCATE on <table> is not permitted"', async () => {
    await seed();
    for (const t of ['journal_line', 'entity_journal_counter'])
      for (const { role, o, sql } of trunc(`TRUNCATE public.${t}`)) expectRefused(runAs(f.db, role, sql, o), '42501', notPermitted(t), `${role} ${t}`);
  });
  it('ledger_account: plain TRUNCATE is 0A000 (referenced), the CASCADE form is 42501 "TRUNCATE on ledger_account is not permitted"', async () => {
    await seed();
    for (const { role, o, sql } of trunc('TRUNCATE public.ledger_account')) expectRefused(runAs(f.db, role, sql, o), '0A000', FK0A, String(role));
    for (const { role, o, sql } of trunc('TRUNCATE public.ledger_account CASCADE')) expectRefused(runAs(f.db, role, sql, o), '42501', notPermitted('ledger_account'), String(role));
  });
  // R14 item 1 (5f56e97c): every role, every form; no role is dropped from the loop. The message names the first table in the statement.
  const FORMS = [['TRUNCATE public.journal_entry', 'journal_entry'], ['TRUNCATE public.journal_line', 'journal_line'], ['TRUNCATE public.journal_entry CASCADE', 'journal_entry'], ['TRUNCATE public.journal_entry, public.journal_line', 'journal_entry'], ['TRUNCATE public.ledger_account CASCADE', 'ledger_account'], ['TRUNCATE public.entity_journal_counter', 'entity_journal_counter']] as const;
  const GRANTLESS = ['poly_app', 'poly_auth', 'poly_worker', 'poly_purge', 'poly_journal', 'poly_govern', 'poly_authz', 'poly_rollup', 'poly_graph', 'poly_stake', 'poly_backup'];
  it('a role holding no TRUNCATE, any form: permission denied for table <first table> (by SET ROLE, every role with USAGE on public)', async () => {
    await seed();
    for (const role of GRANTLESS)
      for (const [sql, first] of FORMS) expectRefused(runAs(f.db, role, sql), '42501', `permission denied for table ${first}`, `${role} ${sql}`);
  });
  it('poly_operator and poly_migrator (no USAGE on public) are refused at the schema: permission denied for schema public', () => {
    // if a USAGE grant on public ever appears for either, this goes red: the message is asserted exactly
    for (const role of ['poly_operator', 'poly_migrator'])
      for (const [sql] of FORMS) expectRefused(runAs(f.db, role, sql), '42501', 'permission denied for schema public', `${role} ${sql}`);
  });
  it('poly_backup logged in as itself: 25006 "cannot execute TRUNCATE TABLE in a read-only transaction"', () => {
    expectRefused(psql('TRUNCATE public.journal_line', f.db, { role: 'poly_backup' }), '25006', 'cannot execute TRUNCATE TABLE in a read-only transaction', 'poly_backup login');
  });
  // Mutant per role: a rolled-back GRANT TRUNCATE moves the role to the trigger's message, so the exact message shows the grant layer is what refuses.
  it('mutant per role: with GRANT TRUNCATE on journal_line (rolled back) each role reaches the trigger: 42501 "TRUNCATE on journal_line is not permitted"', async () => {
    await seed();
    for (const role of GRANTLESS)
      expectRefused(psql(`BEGIN; GRANT TRUNCATE ON public.journal_line TO ${role}; SET ROLE ${role}; TRUNCATE public.journal_line; ROLLBACK;`, f.db), '42501', notPermitted('journal_line'), `${role} with the grant`);
    expectRefused(runAs(f.db, 'poly_app', 'TRUNCATE public.journal_line'), '42501', 'permission denied for table journal_line', 'the grant was rolled back');
  });
  it('the entity counter: DELETE and TRUNCATE are refused for owner and superuser; CASCADE on ledger_account and entity names the first table', async () => {
    await seed();
    expectRefused(runAs(f.db, 'poly_owner', 'DELETE FROM public.entity_journal_counter'), '42501', APPEND, 'owner delete');
    expectRefused(runAs(f.db, null, 'DELETE FROM public.entity_journal_counter'), '42501', APPEND, 'superuser delete');
    expectRefused(runAs(f.db, null, 'TRUNCATE public.entity_journal_counter'), '42501', 'TRUNCATE on entity_journal_counter is not permitted');
    expectRefused(runAs(f.db, null, 'TRUNCATE public.ledger_account CASCADE'), '42501', notPermitted('ledger_account'), 'ledger_account cascade');
    expectRefused(runAs(f.db, null, 'TRUNCATE public.entity CASCADE'), '42501', notPermitted('entity'), 'entity cascade');
    expect(count('SELECT count(*) FROM public.journal_entry')).toBeGreaterThan(0);
  });
  it('nothing changed: the posted rows are intact after every refusal above', async () => {
    const p = await seed();
    expect(must(`SELECT description FROM public.journal_entry WHERE id = '${p.entry}'`, f.db).rows[0][0]).toBe('qa');
    expect(count(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${p.entry}'`)).toBe(2);
  });
});

describe('catalog pins on the append-only triggers (security-conditions section 3, arch-ruling assertion 19)', () => {
  // Mutants: a missing statement trigger; ENABLE instead of ALWAYS; the function made SECURITY DEFINER.
  for (const t of tables) it(`${t}: BEFORE statement and row triggers on UPDATE OR DELETE, a BEFORE TRUNCATE trigger, all ENABLE ALWAYS and SECURITY INVOKER`, () => {
    const r = must(`SELECT (t.tgtype & 1), (t.tgtype & 2), (t.tgtype & 8), (t.tgtype & 16), (t.tgtype & 32), t.tgenabled, p.prosecdef
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.${t}'::regclass AND NOT t.tgisinternal AND (t.tgtype & (8 | 16 | 32)) <> 0
      ORDER BY t.tgtype`, f.db).rows;
    // statement UPDATE|DELETE (26), row UPDATE|DELETE (27), statement TRUNCATE (34)
    // POLY-110 Addendum G3: + the two write-sequence triggers this filter now sees (AFTER, STATEMENT, DELETE 8 / UPDATE 16, ENABLE ALWAYS, bump_write_seq is SECURITY DEFINER); the INSERT one has none of the filtered bits
    expect(r.map((x) => x.join(','))).toEqual(['0,0,8,0,0,A,t', '0,0,0,16,0,A,t', '0,2,8,16,0,A,f', '1,2,8,16,0,A,f', '0,2,0,0,32,A,f']);
  });
  it('the counter holds a BEFORE TRUNCATE and a BEFORE DELETE refusal, both ENABLE ALWAYS', () => {
    const r = must(`SELECT (t.tgtype & 8), (t.tgtype & 32), t.tgenabled FROM pg_trigger t WHERE t.tgrelid = 'public.entity_journal_counter'::regclass
      AND NOT t.tgisinternal AND (t.tgtype & (8 | 32)) <> 0 ORDER BY t.tgtype`, f.db).rows;
    expect(r.length).toBeGreaterThanOrEqual(2);
    expect(r.every((x) => x[2] === 'A')).toBe(true);
    expect(r.some((x) => x[0] === '8')).toBe(true);
    expect(r.some((x) => x[1] === '32')).toBe(true);
  });
});

describe('R13: UPDATE on entity_journal_counter, a loud refusal for every role but poly_journal', () => {
  const upd = (by = 'last_number + 1', extra = '') => `UPDATE public.entity_journal_counter SET last_number = ${by}${extra} WHERE entity_id = '${f.S.entity}'`;
  const TBL = 'permission denied for table entity_journal_counter';
  const lastNumber = () => count(`SELECT last_number FROM public.entity_journal_counter WHERE entity_id = '${f.S.entity}'`);
  // Mutant: the statement-level trigger dropped -> the owner's UPDATE touches zero rows, no error.
  it('owner, superuser and superuser in replica mode: 42501 "journal rows are append-only" (statement trigger, ENABLE ALWAYS)', () => {
    expectRefused(runAs(f.db, 'poly_owner', upd()), '42501', APPEND, 'owner');
    expectRefused(runAs(f.db, null, upd()), '42501', APPEND, 'superuser');
    expectRefused(runAs(f.db, null, upd(), { replica: true }), '42501', APPEND, 'replica');
  });
  it('poly_app, poly_worker and poly_purge: 42501 permission denied (the grant layer)', () => {
    for (const role of ['poly_app', 'poly_worker', 'poly_purge']) expectRefused(runAs(f.db, role, upd()), '42501', TBL, role);
  });
  // Mutant: no row trigger, or one that does not bind poly_journal: +2 / -1 pass.
  it('poly_journal: +1 passes; +2 and -1 are refused 42501 "journal counter moves by one"', () => {
    const before = lastNumber();
    const ok = runAs(f.db, 'poly_journal', upd());
    expect(ok.ok, ok.err).toBe(true);
    expect(lastNumber()).toBe(before + 1);
    expectRefused(runAs(f.db, 'poly_journal', upd('last_number + 2')), '42501', 'journal counter moves by one', '+2');
    expectRefused(runAs(f.db, 'poly_journal', upd('last_number - 1')), '42501', 'journal counter moves by one', '-1');
    expect(lastNumber()).toBe(before + 1);
  });
  // R13 (680a0c90): the grant stays last_number only, so a changed entity_id is refused by the grant first.
  it('poly_journal changing entity_id: 42501 permission denied (the UPDATE grant is last_number only)', () => {
    expectRefused(runAs(f.db, 'poly_journal', upd('last_number + 1', `, entity_id = '${f.S.otherEntity}'`)), '42501', TBL, 'entity_id by grant');
  });
  // Mutant: the entity_id comparison removed from the row trigger: with the column grant planted, the update succeeds.
  it('second layer: with UPDATE (entity_id) granted to poly_journal inside a rolled-back transaction, a changed entity_id is 42501 "journal counter moves by one"', () => {
    const r = runAs(f.db, null, `BEGIN; GRANT UPDATE (entity_id) ON public.entity_journal_counter TO poly_journal; SET LOCAL ROLE poly_journal;
      ${upd('last_number + 1', `, entity_id = '${f.S.otherEntity}'`)}; ROLLBACK;`);
    expectRefused(r, '42501', 'journal counter moves by one', 'row trigger with the grant planted');
    const grants = must(`SELECT has_column_privilege('poly_journal', 'public.entity_journal_counter', 'entity_id', 'UPDATE')`, f.db).rows[0][0];
    expect(grants, 'the planted grant did not survive the rollback').toBe('f');
  });
  it('catalog: the counter statement trigger on UPDATE OR DELETE and the row UPDATE trigger are ENABLE ALWAYS and SECURITY INVOKER', () => {
    const r = must(`SELECT (t.tgtype & 1), (t.tgtype & 2), (t.tgtype & 8), (t.tgtype & 16), t.tgenabled, p.prosecdef FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.entity_journal_counter'::regclass AND NOT t.tgisinternal AND (t.tgtype & (8 | 16)) <> 0 ORDER BY t.tgtype, t.tgname`, f.db).rows.map((x) => x.join(','));
    expect(r).toContain('0,2,8,16,A,f');
    expect(r.some((x) => /^1,2,0,16,A,f$/.test(x) || /^1,2,8,16,A,f$/.test(x))).toBe(true);
  });
});

describe('X1 and R2: the purge exception in the tombstone form', () => {
  let A: string, B: string;
  let ready = false;
  const rows = (e: string) => ['journal_line', 'journal_entry', 'entity_journal_counter', 'ledger_account', 'journal_chain'].map((t) => count(`SELECT count(*) FROM public.${t} WHERE entity_id = '${e}'`));
  const setup = async () => {
    if (ready) return;
    A = await scratchEntity(f, O);
    B = await scratchEntity(f, O);
    const a = seedAccounts(f.db, A), b = seedAccounts(f.db, B);
    for (const [e, x] of [[A, a], [B, b]] as const)
      await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: x.cash, amount: '3.0000' }, { account: x.sales, amount: '-3.0000' }]));
    ready = true;
  };
  it('fixture check (passes before the build): the tombstone statement is accepted by the entity checks and sets purged_at', async () => {
    const t = await scratchEntity(f, O);
    tombstone(f.db, t);
    expect(count(`SELECT count(*) FROM public.entity WHERE id = '${t}' AND purged_at IS NOT NULL`)).toBe(1);
  });
  it('both scratch entities hold two lines, one entry, a counter row and two accounts before the purge', async () => {
    await setup();
    expect(rows(A)).toEqual([2, 1, 1, 21, 1]); // accounts: 19 base (POLY-243 adds Expenses) + 2 seeded
    expect(rows(B)).toEqual([2, 1, 1, 21, 1]); // accounts: 19 base (POLY-243 adds Expenses) + 2 seeded
  });
  // Mutant: row trigger only / no live-entity test -> poly_purge deletes a live entity's rows.
  it('poly_purge DELETE of a LIVE entity\'s rows is refused: 42501 "journal rows are append-only"; the row trigger is the guard', async () => {
    await setup();
    for (const t of ['journal_line', 'journal_entry', 'entity_journal_counter', 'journal_chain'])
      expectRefused(runAs(f.db, 'poly_purge', `DELETE FROM public.${t} WHERE entity_id = '${B}'`), '42501', APPEND, t);
    expect(rows(B)).toEqual([2, 1, 1, 21, 1]); // accounts: 19 base (POLY-243 adds Expenses) + 2 seeded
  });
  // seceng d9e2ceb7, gap P3: ledger_account has the DELETE pair too. Mutant: no row guard -> poly_purge removes a live entity's unposted account.
  it('ledger_account: poly_purge deleting an UNPOSTED account of a live entity is refused 42501 "journal rows are append-only"; owner and superuser too; poly_app and poly_worker by grant', async () => {
    const C = await scratchEntity(f, O);
    const free = must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ('${C}', '7777', 'Unposted', 'asset', 'debit', 'USD') RETURNING id`, f.db).rows[0][0];
    const del = `DELETE FROM public.ledger_account WHERE id = '${free}'`;
    expectRefused(runAs(f.db, 'poly_purge', del), '42501', APPEND, 'poly_purge');
    expectRefused(runAs(f.db, 'poly_owner', del), '42501', APPEND, 'owner');
    expectRefused(runAs(f.db, null, del), '42501', APPEND, 'superuser');
    expectRefused(runAs(f.db, null, del, { replica: true }), '42501', APPEND, 'replica');
    for (const role of ['poly_app', 'poly_worker']) expectRefused(runAs(f.db, role, del), '42501', 'permission denied for table ledger_account', role);
    expect(count(`SELECT count(*) FROM public.ledger_account WHERE id = '${free}'`)).toBe(1);
    // the guard is DELETE only: poly_app's UPDATE of name stays granted
    expect(must(`SELECT has_column_privilege('poly_app', 'public.ledger_account', 'name', 'UPDATE')`, f.db).rows).toEqual([['t']]);
  });
  it('poly_purge UPDATE and TRUNCATE are refused, even after the tombstone', async () => {
    await setup();
    tombstone(f.db, A);
    expectRefused(runAs(f.db, 'poly_purge', `UPDATE public.journal_entry SET description = 'x' WHERE entity_id = '${A}'`), '42501', 'permission denied for table journal_entry');
    expectRefused(runAs(f.db, 'poly_purge', 'TRUNCATE public.journal_line'), '42501', 'permission denied for table journal_line');
  });
  // Mutant: the tombstone tested negatively (NOT EXISTS ... purged_at IS NULL) lets a live entity's rows go when poly_purge cannot see them.
  it('one DELETE naming a tombstoned and a live entity is refused whole: nothing is deleted from either', async () => {
    await setup();
    tombstone(f.db, A);
    expectRefused(runAs(f.db, 'poly_purge', 'DELETE FROM public.journal_line'), '42501', APPEND);
    expect(rows(A).slice(0, 3)).toEqual([2, 1, 1]);
    expect(rows(B).slice(0, 3)).toEqual([2, 1, 1]);
  });
  // Mutant: role not tested (the tombstone alone) -> the owner or the superuser deletes a tombstoned entity's rows outside the purge.
  it('poly_owner and the superuser still cannot delete the tombstoned entity\'s rows', async () => {
    await setup();
    tombstone(f.db, A);
    expectRefused(runAs(f.db, 'poly_owner', `DELETE FROM public.journal_line WHERE entity_id = '${A}'`), '42501', APPEND, 'owner');
    expectRefused(runAs(f.db, null, `DELETE FROM public.journal_line WHERE entity_id = '${A}'`), '42501', APPEND, 'superuser');
    expect(rows(A).slice(0, 3)).toEqual([2, 1, 1]);
  });
  // Second layer: the row trigger carries its own role test. With the statement trigger disabled (rolled back), only the row trigger can refuse.
  // Mutant: the role test removed from refuse_journal_row (the statement trigger alone then guards, so the case above stays green).
  it('row-trigger layer alone: with the statement trigger disabled in a rolled-back transaction, the superuser still cannot delete a tombstoned entity\'s rows (42501 append-only), poly_purge still can', async () => {
    await setup();
    tombstone(f.db, A);
    for (const t of ['journal_line', 'journal_entry', 'entity_journal_counter', 'ledger_account', 'journal_chain']) {
      expectRefused(runAs(f.db, null, `BEGIN; ALTER TABLE public.${t} DISABLE TRIGGER ${t}_05_refuse; DELETE FROM public.${t} WHERE entity_id = '${A}'; ROLLBACK;`), '42501', APPEND, t);
    }
    expect(rows(A).slice(0, 3)).toEqual([2, 1, 1]);
    const r = runAs(f.db, null, `BEGIN; ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_05_refuse; SET ROLE poly_purge; DELETE FROM public.journal_line WHERE entity_id = '${A}'; ROLLBACK;`);
    expect(r.ok, r.err).toBe(true);
  });
  it('poly_purge deletes the tombstoned entity\'s rows in dependency order and leaves the live entity intact', async () => {
    await setup();
    tombstone(f.db, A);
    const r = runAs(f.db, 'poly_purge', `DELETE FROM public.journal_chain WHERE entity_id = '${A}';
      DELETE FROM public.journal_line WHERE entity_id = '${A}';
      DELETE FROM public.journal_entry WHERE entity_id = '${A}';
      DELETE FROM public.entity_journal_counter WHERE entity_id = '${A}';
      DELETE FROM public.ledger_account WHERE entity_id = '${A}';`);
    expect(r.ok, r.err).toBe(true);
    expect(rows(A)).toEqual([0, 0, 0, 0, 0]);
    expect(rows(B)).toEqual([2, 1, 1, 21, 1]); // accounts: 19 base (POLY-243 adds Expenses) + 2 seeded
  });
  it('poly_purge\'s exact grants: SELECT and DELETE on the five tables, nothing else; entity: SELECT (id, purged_at) only, under a tombstone-only policy', () => {
    for (const t of ['journal_entry', 'journal_line', 'entity_journal_counter', 'ledger_account', 'journal_chain'])
      for (const p of ['SELECT', 'DELETE', 'INSERT', 'UPDATE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
        expect(must(`SELECT has_table_privilege('poly_purge', 'public.${t}', '${p}')`, f.db).rows[0][0], `${p} ${t}`).toBe(p === 'SELECT' || p === 'DELETE' ? 't' : 'f');
    const cols = must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.entity'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_purge', 'public.entity', a.attname, 'SELECT') ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(cols).toEqual(['id', 'purged_at']);
    const pol = must(`SELECT cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity' AND 'poly_purge' = ANY(roles)`, f.db).rows;
    expect(pol).toEqual([['SELECT', '(purged_at IS NOT NULL)']]);
    for (const p of ['INSERT', 'UPDATE'])
      for (const c of ['purged_at', 'id']) expect(must(`SELECT has_column_privilege('poly_purge', 'public.entity', '${c}', '${p}')`, f.db).rows[0][0]).toBe('f');
    expect(must(`SELECT has_table_privilege('poly_purge', 'public.entity', 'DELETE')`, f.db).rows[0][0]).toBe('f');
  });
  it('no login role is a member of poly_purge (R10)', () => {
    for (const role of ['poly_app', 'poly_worker', 'poly_auth', 'poly_operator', 'poly_backup'])
      expect(must(`SELECT pg_has_role('${role}', 'poly_purge', 'MEMBER')`, f.db).rows[0][0], role).toBe('f');
  });
  // R14 item 3: by name over every role; has_column_privilege counts inherited membership.
  const writers = () => must(`SELECT r.rolname FROM pg_roles r WHERE NOT r.rolsuper
    AND (has_column_privilege(r.oid, 'public.entity', 'purged_at', 'INSERT') OR has_column_privilege(r.oid, 'public.entity', 'purged_at', 'UPDATE')) ORDER BY 1`, f.db).rows.map((r) => r[0]);
  // Mutants: a login role granted pg_write_all_data; a column UPDATE granted to poly_purge.
  it('R14.3a: the non-superuser roles holding INSERT or UPDATE on entity.purged_at are exactly poly_owner and pg_write_all_data', () => {
    expect(writers()).toEqual(['pg_write_all_data', 'poly_owner']);
  });
  it('R14.3b: pg_write_all_data has no members; R14.3c: the superuser set is the bootstrap role alone', () => {
    expect(must(`SELECT count(*) FROM pg_auth_members WHERE roleid = 'pg_write_all_data'::regrole`, f.db).rows[0][0]).toBe('0');
    expect(must(`SELECT array_agg(rolname ORDER BY rolname) FROM pg_roles WHERE rolsuper`, f.db).rows[0][0]).toBe('{postgres}');
  });
  // No membership DDL here (tests/ci db-harness C5: role membership is cluster state shared by every parallel test database). R14.3 (a483048d):
  // the mutant is a table grant; the two controls need no grant at all.
  it('R14.3 controls: the same query for SELECT lists poly_backup (inherited membership counts), and pg_read_all_data has at least one member', () => {
    const readers = must(`SELECT r.rolname FROM pg_roles r WHERE NOT r.rolsuper AND has_column_privilege(r.oid, 'public.entity', 'purged_at', 'SELECT') ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(readers).toContain('poly_backup');
    expect(Number(must(`SELECT count(*) FROM pg_auth_members WHERE roleid = 'pg_read_all_data'::regrole`, f.db).rows[0][0])).toBeGreaterThanOrEqual(1);
  });
  it('R14.3 mutant: GRANT UPDATE (purged_at) ON public.entity TO poly_purge (rolled back) turns the pin red', () => {
    const planted = (grant: string) => must(`BEGIN; ${grant}; SELECT r.rolname FROM pg_roles r WHERE NOT r.rolsuper
      AND (has_column_privilege(r.oid, 'public.entity', 'purged_at', 'INSERT') OR has_column_privilege(r.oid, 'public.entity', 'purged_at', 'UPDATE')) ORDER BY 1; ROLLBACK;`, f.db).rows.map((r) => r[0]);
    expect(planted('GRANT UPDATE (purged_at) ON public.entity TO poly_purge')).toContain('poly_purge');
    expect(writers()).toEqual(['pg_write_all_data', 'poly_owner']);
  });
});
