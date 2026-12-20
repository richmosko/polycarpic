// POLY-107c slice 4: the gapless journal number and the counter (A-23, security-conditions section 5 and R3, arch-ruling section 5 items 7-12, 19).
// Written from the rulings, not from the build. Most of it passes as soon as the stamp trigger exists, so each case names the mutant that must turn it red.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, psql } from './helpers/pg';
import { cloneMigrated } from './helpers/api';
import { open, type Conn } from './helpers/founder';
import { ID, expectRefused, fail, failOf, ledgerFixture, openSuper, postEntry, runAs, scratchEntity, seedAccounts, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
const O = ID.owner;
const ENTRY = (e: string) => `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${e}', '2026-03-01', 'n', 'manual') RETURNING id, journal_number`;
const numberOf = (id: string) => Number(must(`SELECT journal_number FROM public.journal_entry WHERE id = '${id}'`, f.db).rows[0][0]);
const last = (e: string) => Number(must(`SELECT last_number FROM public.entity_journal_counter WHERE entity_id = '${e}'`, f.db).rows[0][0]);
const numbers = (e: string) => must(`SELECT journal_number FROM public.journal_entry WHERE entity_id = '${e}' ORDER BY 1`, f.db).rows.map((r) => Number(r[0]));
let seq = 0;
/** A fresh Business owned by O with two accounts; its counter starts at 0. */
async function fresh() { const e = await scratchEntity(f, O); return { e, a: seedAccounts(f.db, e, String(++seq)) }; }
const pair = (a: { cash: string; sales: string }) => [{ account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-2.0000' }];
const lines = (c: Conn, e: string, id: string, a: { cash: string; sales: string }) =>
  c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 2, 2), ($1, $2, 2, $4, 'USD', -2, -2)`, [id, e, a.cash, a.sales]);
// A blocked statement is shown by behaviour, not by the cluster views (tests/ci C5): it has not settled after a pause that a free one never needs.
async function stillWaiting(p: Promise<unknown>, ms = 800): Promise<boolean> {
  let settled = false;
  p.then(() => { settled = true; }, () => { settled = true; });
  await new Promise((r) => setTimeout(r, ms));
  return !settled;
}

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('gapless numbering per entity', () => {
  // Mutant: a sequence or max()+1 gives 1,2,3 too; the cases below are what separate them.
  it('postings number 1, 2, 3 from a counter that starts at 0; one transaction with two entries takes n and n+1', async () => {
    const { e, a } = await fresh();
    const ids = [await f.tenant(O, (tx) => postEntry(f, tx, e, pair(a)))];
    ids.push(...await f.tenant(O, async (tx) => [await postEntry(f, tx, e, pair(a)), await postEntry(f, tx, e, pair(a))]));
    expect(ids.map(numberOf)).toEqual([1, 2, 3]);
    expect(last(e)).toBe(3);
  });
  // Mutant: a sequence (a rolled-back posting burns a number).
  it('post, ROLLBACK, post: the same number is reused', async () => {
    const { e, a } = await fresh();
    await f.tenant(O, (tx) => postEntry(f, tx, e, pair(a)));
    await fail(f.tenant(O, async (tx) => { await postEntry(f, tx, e, pair(a)); throw new Error('abandon'); })).catch(() => {});
    const id = await f.tenant(O, (tx) => postEntry(f, tx, e, pair(a)));
    expect(numberOf(id)).toBe(2);
    expect(numbers(e)).toEqual([1, 2]);
  });
  it('a posting refused at COMMIT by the balance check leaves no gap: the next one reuses its number', async () => {
    const { e, a } = await fresh();
    const r = await fail(f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-1.0000' }])));
    expect(r.code).toBe('23514');
    expect(last(e)).toBe(0);
    expect(numberOf(await f.tenant(O, (tx) => postEntry(f, tx, e, pair(a))))).toBe(1);
  });
  it('a posting inside a rolled-back savepoint leaves no gap', async () => {
    const { e, a } = await fresh();
    const c = await openSuper(f.db, O);
    try {
      await c.q('SAVEPOINT s');
      await c.q(ENTRY(e));
      await c.q('ROLLBACK TO SAVEPOINT s');
      const r = await c.q(ENTRY(e));
      expect(Number(r[0].journal_number)).toBe(1);
      void a;
    } finally { await c.end(); }
  });
  // Mutant: IF NEW.journal_number IS NULL THEN ...: the caller's value is kept.
  it('a role holding the column that supplies journal_number 999 is overwritten: stored is counter + 1', async () => {
    const { e } = await fresh();
    const c = await openSuper(f.db, O);
    try {
      const r = await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, journal_number, source_ref) VALUES ($1, '2026-03-01', 'n', 999, 'manual') RETURNING journal_number`, [e]);
      expect(Number(r[0].journal_number)).toBe(1);
    } finally { await c.end(); }
  });
  it('journal_number is unique per entity: UNIQUE (entity_id, journal_number) is a constraint on journal_entry', () => {
    const d = must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.journal_entry'::regclass AND contype = 'u'`, f.db).rows.map((r) => r[0]);
    expect(d).toContain('UNIQUE (entity_id, journal_number)');
  });
});

describe('concurrency: the counter row lock is held to commit', () => {
  // Mutant: max(journal_number) + 1, or SELECT-then-UPDATE without the row lock: the second poster does not wait.
  it('a second poster on the same entity waits until the first commits, then gets n+1', async () => {
    const { e, a } = await fresh();
    const c1 = await open(f.db, { role: 'poly_app', user: O });
    const c2 = await open(f.db, { role: 'poly_app', user: O });
    try {
      await c2.q(`SET LOCAL lock_timeout = '20s'`);
      const id1 = (await c1.q(ENTRY(e))).rows[0].id;
      const second = c2.q(ENTRY(e));
      expect(await stillWaiting(second), 'the second insert must be waiting on the counter lock').toBe(true);
      await lines(c1, e, id1, a);
      expect(await c1.commit()).toBeNull();
      const row = (await second).rows[0];
      expect(Number(row.journal_number)).toBe(2);
      await lines(c2, e, row.id, a);
      expect(await c2.commit()).toBeNull();
    } finally { await c1.end(); await c2.end(); }
    expect(numbers(e)).toEqual([1, 2]);
  });
  it('if the first rolls back, the waiting second gets n (no gap, no 23505)', async () => {
    const { e, a } = await fresh();
    const c1 = await open(f.db, { role: 'poly_app', user: O });
    const c2 = await open(f.db, { role: 'poly_app', user: O });
    try {
      await c2.q(`SET LOCAL lock_timeout = '20s'`);
      await c1.q(ENTRY(e));
      const second = c2.q(ENTRY(e));
      expect(await stillWaiting(second)).toBe(true);
      await c1.q('ROLLBACK');
      const row = (await second).rows[0];
      expect(Number(row.journal_number)).toBe(1);
      await lines(c2, e, row.id, a);
      expect(await c2.commit()).toBeNull();
    } finally { await c1.end(); await c2.end(); }
    expect(numbers(e)).toEqual([1]);
  });
  // Mutant: one global lock or a table lock: different entities contend.
  it('two entities never wait on each other (lock_timeout 1s, no 55P03)', async () => {
    const x = await fresh(), y = await fresh();
    const c1 = await open(f.db, { role: 'poly_app', user: O });
    const c2 = await open(f.db, { role: 'poly_app', user: O });
    try {
      await c1.q(ENTRY(x.e));
      await c2.q(`SET LOCAL lock_timeout = '1s'`);
      const id = (await c2.q(ENTRY(y.e))).rows[0].id;
      await lines(c2, y.e, id, y.a);
      expect(await c2.commit()).toBeNull();
    } finally { await c1.end(); await c2.end(); }
  });
  // X4 residual (lead's word on the gate): lock order is a package guarantee. Around the package, two transactions posting to A and B in opposite
  // order by raw SQL deadlock; the database picks one victim (40P01) within a bounded time, the other commits, and neither entity has a gap.
  it('raw SQL in opposite entity order as poly_app: one is refused 40P01 (deadlock detected), the other commits, no gap on either entity', async () => {
    const A = await fresh(), B = await fresh();
    const c1 = await open(f.db, { role: 'poly_app', user: O });
    const c2 = await open(f.db, { role: 'poly_app', user: O });
    try {
      for (const c of [c1, c2]) await c.q(`SET LOCAL lock_timeout = '20s'`);
      const a1 = (await c1.q(ENTRY(A.e))).rows[0].id;
      const b2 = (await c2.q(ENTRY(B.e))).rows[0].id;
      const t0 = Date.now();
      const p1 = c1.q(ENTRY(B.e));
      await new Promise((r) => setTimeout(r, 300)); // c1 is now queued behind c2's counter row
      const p2 = c2.q(ENTRY(A.e));
      const [r1, r2] = await Promise.allSettled([p1, p2]);
      // POLY-187 row 14: 1008 ms measured (deadlock_timeout), 11x; each side's lock_timeout (20 s) is the unbounded case.
      expect(Date.now() - t0, 'the deadlock is resolved within a bounded time').toBeLessThan(11_000);
      const codes = [r1, r2].map((r) => (r.status === 'rejected' ? (r.reason as { code?: string }).code : 'ok'));
      expect(codes.filter((c) => c === '40P01'), `exactly one victim: ${codes}`).toHaveLength(1);
      expect(codes.filter((c) => c === 'ok'), `the other proceeds: ${codes}`).toHaveLength(1);
      if (r1.status === 'fulfilled') { // c2 was the victim; c1 holds A's and B's counters
        await lines(c1, A.e, a1, A.a);
        await lines(c1, B.e, (r1.value as { rows: { id: string }[] }).rows[0]!.id, B.a);
        expect(await c1.commit()).toBeNull();
      } else {
        await lines(c2, B.e, b2, B.a);
        await lines(c2, A.e, (r2 as PromiseFulfilledResult<{ rows: { id: string }[] }>).value.rows[0]!.id, A.a);
        expect(await c2.commit()).toBeNull();
      }
    } finally { await c1.end(); await c2.end(); }
    expect(numbers(A.e)).toEqual([1]);
    expect(numbers(B.e)).toEqual([1]);
  });
  // Mutant: none known beyond a skipped retry: posting runs at READ COMMITTED; under REPEATABLE READ the second poster gets 40001 and leaves no gap.
  it('under REPEATABLE READ the second poster gets 40001 and no number is lost', async () => {
    const { e, a } = await fresh();
    const c1 = await open(f.db, { role: 'poly_app', user: O });
    const c2 = await openSuper(f.db, O, 'session', 'REPEATABLE READ');
    try {
      await c2.q('SELECT 1'); // the snapshot is taken before c1 commits
      await c2.q(`SET LOCAL lock_timeout = '20s'`);
      const id1 = (await c1.q(ENTRY(e))).rows[0].id;
      const second = failOf(c2.q(ENTRY(e)));
      await new Promise((r) => setTimeout(r, 300));
      await lines(c1, e, id1, a);
      expect(await c1.commit()).toBeNull();
      expect((await second)?.code).toBe('40001');
    } finally { await c1.end(); await c2.end(); }
    const id = await f.tenant(O, (tx) => postEntry(f, tx, e, pair(a)));
    expect(numberOf(id)).toBe(2);
  });
});

describe('the counter and its creation (R3, R11)', () => {
  // Mutant: a counter created on first use, or by a different INSERT path.
  it('an entity created through poly_app has a counter row at 0 from the AFTER INSERT trigger', async () => {
    const e = await scratchEntity(f, O);
    expect(last(e)).toBe(0);
  });
  // Mutant: the entity trigger left ENABLE (origin): an entity created in replica mode has no counter (the e2e fixture does this).
  it('an entity inserted in replica mode still gets its counter: the entity trigger is ENABLE ALWAYS', () => {
    const r = psql(`BEGIN; SET LOCAL session_replication_role = replica;
      -- POLY-209: bare keeps this fixture's chart as before 0060
      INSERT INTO public.entity (type_id, name, tax_classification, founding_owner_user_id, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'replica-co', 'business_pass_through', '${O}', 'bare') RETURNING id; COMMIT;`, f.db);
    expect(r.ok, r.err).toBe(true);
    const id = must(`SELECT id FROM public.entity WHERE name = 'replica-co'`, f.db).rows[0][0];
    expect(last(id)).toBe(0);
    expect(must(`SELECT t.tgenabled FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.entity'::regclass AND p.proname = 'create_journal_counter'`, f.db).rows).toEqual([['A']]);
  });
  // Mutant: an entry for an entity with no counter row creates one, or numbers from nothing.
  it('a posting to an entity with no counter row fails closed: P0002 "no journal counter for entity <id>", and none is created', async () => {
    const { e } = await fresh();
    must(`DO $$ DECLARE a text[]; t text; BEGIN
      SELECT array_agg(tgname::text) INTO a FROM pg_trigger WHERE tgrelid = 'public.entity_journal_counter'::regclass AND tgenabled = 'A';
      ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER;
      DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}';
      ALTER TABLE public.entity_journal_counter ENABLE TRIGGER USER;
      FOREACH t IN ARRAY a LOOP EXECUTE format('ALTER TABLE public.entity_journal_counter ENABLE ALWAYS TRIGGER %I', t); END LOOP;
    END $$`, f.db);
    const r = await fail(f.tenant(O, (tx) => f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-03-01', 'n', 'manual')`, [e])));
    expect(r.code).toBe('P0002');
    expect(r.message).toBe(`no journal counter for entity ${e}`);
    expect(must(`SELECT count(*) FROM public.entity_journal_counter WHERE entity_id = '${e}'`, f.db).rows[0][0]).toBe('0');
    // the restore put every ALWAYS trigger back: the owner's DELETE is refused again
    expectRefused(runAs(f.db, 'poly_owner', 'DELETE FROM public.entity_journal_counter'), '42501', 'journal rows are append-only');
  });
  it('no login role can INSERT a counter row (no grant); poly_journal can only INSERT at 0 (WITH CHECK last_number = 0)', () => {
    for (const role of ['poly_app', 'poly_worker', 'poly_purge'])
      expectRefused(runAs(f.db, role, `INSERT INTO public.entity_journal_counter (entity_id, last_number) VALUES (gen_random_uuid(), 0)`), '42501', 'permission denied for table entity_journal_counter', role);
    const r = runAs(f.db, 'poly_journal', `INSERT INTO public.entity_journal_counter (entity_id, last_number) VALUES ('${f.S.entity}', 5)`);
    expectRefused(r, '42501', 'new row violates row-level security policy for table "entity_journal_counter"', 'poly_journal at 5');
  });
  it('the counter holds no negative number (CHECK last_number >= 0)', () => {
    const r = must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.entity_journal_counter'::regclass AND contype = 'c'`, f.db).rows.map((x) => x[0]);
    expect(r.some((d) => /last_number >= 0/.test(d))).toBe(true);
  });
});

describe('the poly_journal functions (security-conditions 0.2 and 0.3, section 5 catalog, arch-ruling assertion 19)', () => {
  const fns = () => must(`SELECT p.proname, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig @> ARRAY['search_path=""'], false)::text, has_function_privilege('public', p.oid, 'EXECUTE')
    FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND pg_get_userbyid(p.proowner) = 'poly_journal' ORDER BY 1`, f.db).rows;
  // Mutant: a definer owned by poly_owner, an open search_path, or EXECUTE left to PUBLIC.
  it('every function owned by poly_journal is SECURITY DEFINER with an empty search_path and no PUBLIC execute', () => {
    const r = fns();
    const names = r.map((x) => x[0]);
    for (const n of ['create_journal_counter', 'journal_entry_stamp', 'check_entry_balanced', 'check_reversal_mirror']) expect(names, n).toContain(n);
    for (const x of r) { if (!['posting_date_allowed', 'feed_start_at'].includes(x[0] as string)) expect(x[2], `${x[0]} secdef`).toBe('t'); // posting_date_allowed (X3, P6) and feed_start_at (POLY-220 ruling §3.2) are invoker SQL functions
       expect(x[3], `${x[0]} search_path`).toBe('true'); expect(x[4], `${x[0]} public execute`).toBe('f'); }
  });
  // POLY-220 (seceng-build-review §3 @ 6c146554): app.feed_start_at is the one invoker function besides posting_date_allowed; the exemption is by exact name and carries these pins.
  const feedReader = (db: string) => must(`SELECT count(*) OVER (), p.prosecdef, l.lanname, p.provolatile, coalesce(p.proconfig @> ARRAY['search_path=""'], false)::text,
      (SELECT string_agg(a.grantee::regrole::text, ',' ORDER BY a.grantee::regrole::text) FROM aclexplode(p.proacl) a),
      (p.prosrc ~* 'custodial_feed_current')::text, (p.prosrc ~* '\\m(insert|update|delete)\\M')::text
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('app.feed_start_at(uuid, uuid, date)') OR p.proname = 'feed_start_at'`, db).rows;
  it('feed_start_at: one overload, invoker, sql, STABLE, empty search_path, EXECUTE only poly_journal and poly_app, reads the view and writes nothing [red if: it becomes a definer, a second overload appears, PUBLIC gains EXECUTE]', () => {
    expect(feedReader(f.db)).toEqual([['1', 'f', 'sql', 's', 'true', 'poly_app,poly_journal', 'true', 'false']]);
    const planted = cloneMigrated();
    must('ALTER FUNCTION app.feed_start_at(uuid, uuid, date) SECURITY DEFINER', planted);
    expect(feedReader(planted)[0]![1], 'the plant is on').toBe('t');
    expect(feedReader(planted), 'the pin sees the definer').not.toEqual(feedReader(f.db));
    must('GRANT EXECUTE ON FUNCTION app.feed_start_at(uuid, uuid, date) TO PUBLIC', planted);
    expect(feedReader(planted)[0]![5]).not.toBe('poly_app,poly_journal');
  });
  // Mutant: a definer re-attached to another table to borrow its grants.
  it('each poly_journal trigger function is attached only to its intended table', () => {
    const r = must(`SELECT p.proname, t.tgrelid::regclass::text FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE NOT t.tgisinternal AND pg_get_userbyid(p.proowner) = 'poly_journal' ORDER BY 1, 2`, f.db).rows.map((x) => x.join('>'));
    const allowed: Record<string, string[]> = {
      create_journal_counter: ['entity'], journal_entry_stamp: ['journal_entry'], check_reversal_mirror: ['journal_entry'],
      check_entry_balanced: ['journal_entry', 'journal_line'], seed_chart: ['entity'],
      chain_entry: ['journal_entry'], // POLY-109 §4.1
      ledger_account_lifecycle: ['ledger_account'], // POLY-210 §4 (L1-L4)
      check_manual_entry: ['journal_entry'], check_manual_line: ['journal_line'], // POLY-211 0053 (ruling §3, Addendum 1)
      check_import_opening: ['journal_entry'], // POLY-216 0054 (R8): the deferred constraint trigger journal_entry_47_import_opening
      repoint_import_drafts: ['journal_entry'], check_draft_entry_live: ['draft', 'journal_entry'], // POLY-219 0056 (X5, X4)
      check_entry_original: ['journal_entry_original'], // POLY-223 0058 (_15_check and the deferred _49_count)
      ledger_account_contra: ['ledger_account'], // POLY-215 0059 (ruling §2.5: ledger_account_46_contra)
    };
    // POLY-191 addendum 6 and D60, seceng D2: these four sit on exactly these tables.
    const posting: Record<string, string[]> = { check_import_entry: ['draft', 'journal_entry', 'raw_transaction'], draft_link_own_entry: ['draft'], drop_posted_lines: ['draft'], flip_raw_posted: ['draft'] };
    for (const [fn, tables] of Object.entries(posting)) expect(r.filter((x) => x.startsWith(`${fn}>`)).map((x) => x.split('>')[1]!.replace(/^public\./, '')).sort(), fn).toEqual(tables);
    Object.assign(allowed, posting);
    // POLY-110 Addendum G3 (R4, D1, A3): bump_write_seq sits on the 14 exported tables (three triggers each) and nowhere else; create_write_seq on entity only
    const exported = ['custodial_account', 'custodial_feed_range', 'draft', 'draft_line', 'entity_import_settings', 'entity_journal_counter', 'import_batch', 'journal_chain', 'journal_entry', 'journal_entry_original', 'journal_line', 'ledger_account', 'provider_account', 'provider_category_map', 'provider_connection', 'raw_transaction', 'raw_transaction_payload', 'rule'];
    expect([...new Set(r.filter((x) => x.startsWith('bump_write_seq>')).map((x) => x.split('>')[1]!.replace(/^public\./, '')))].sort(), 'bump_write_seq').toEqual(exported);
    expect(r.filter((x) => x.startsWith('bump_write_seq>')), 'three triggers per table').toHaveLength(54); // 18 tables, three triggers each (POLY-220: custodial_feed_range; POLY-223: journal_entry_original; POLY-204: entity_import_settings)
    expect(r.filter((x) => x.startsWith('create_write_seq>')).map((x) => x.split('>')[1]!.replace(/^public\./, '')), 'create_write_seq').toEqual(['entity']);
    // POLY-220 (ruling §3.9): the feed triggers, each on its own table
    Object.assign(allowed, { guard_feed_range: ['custodial_feed_range'], audit_feed_range: ['custodial_feed_range'], end_connection_feeds: ['provider_connection'], check_import_feed: ['draft', 'journal_entry'] });
    Object.assign(allowed, { bump_write_seq: exported, create_write_seq: ['entity'] });
    expect(r.length).toBeGreaterThanOrEqual(5);
    for (const x of r) { const [fn, tbl] = x.split('>'); expect(allowed[fn!] ?? ['journal_line'], `${fn} on ${tbl}`).toContain(tbl); } // the open-entry function is unnamed in the rulings: it may sit on journal_line only
  });
  it('a direct call of a trigger function fails: 0A000 "trigger functions can only be called as triggers" for the superuser, permission denied for poly_app', () => {
    for (const fn of ['app.create_journal_counter', 'app.journal_entry_stamp']) {
      expectRefused(runAs(f.db, null, `SELECT ${fn}()`), '0A000', 'trigger functions can only be called as triggers', fn);
      expectRefused(runAs(f.db, 'poly_app', `SELECT ${fn}()`), '42501', `permission denied for function ${fn.slice(4)}`, `${fn} as poly_app`);
    }
  });
});
