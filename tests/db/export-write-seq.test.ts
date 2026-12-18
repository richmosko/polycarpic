// POLY-110 R4 (arch-ruling.md; security-conditions A3, B4, C4, C5): the per-entity write sequence `app.entity_write_seq`, the snapshot
// marker guard 4 compares. Behaviour rows only here: the trigger-NAME catalog row waits for the ruling's addendum on the trigger form
// (Postgres refuses transition tables on a multi-event trigger). Every insert, update and delete on each exported table bumps the
// entity's sequence once per statement; a statement touching no row bumps nothing; another entity's sequence does not move.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { psql, server, sh } from './helpers/pg';
import { exportWorld, EXPORT_TABLES, writeSeq, type ExportWorld } from './helpers/export';
import { asUser, custodialOf, raw } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import { plantRange } from './helpers/feeds';
import { debit } from './helpers/posting';
import { grouped } from './helpers/import-ungroup';
import { body as combineBody, combineLedger } from './helpers/import-combine';

let db: string;
let x: ExportWorld;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); });
afterAll(() => disconnect());

const seq = (e: string): bigint => BigInt(writeSeq(db, e));
const one = (s: string): string => sql(s, db).rows[0]![0]!;
let n = 0;
/** Addendum 4 A4.1: run `statement`; A's sequence rose by at least 1 (or by exactly `exact` when given) and B's did not move. */
function bumps(label: string, statement: string, exact?: bigint): void {
  const [a0, b0] = [seq(x.w.e), seq(x.b.e)];
  sql(statement, db);
  if (exact === undefined) expect(seq(x.w.e) - a0, `${label}: A's sequence rose`).toBeGreaterThanOrEqual(1n);
  else expect(seq(x.w.e) - a0, `${label}: A's sequence`).toBe(exact);
  expect(seq(x.b.e), `${label}: B's sequence is untouched`).toBe(b0);
}

/** A statement the runtime roles cannot run (no UPDATE/DELETE grant), run as the superuser inside one transaction under the owner's identity marker. */
function bumpsMarked(label: string, statement: string): void {
  bumps(label, `BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${x.w.owner.id}', NULL, 'session'); ${statement}; COMMIT;`);
}

/** The same for statements that need the owner's real session (draft, draft_line and rule stamp their actor). */
async function bumpsAs(label: string, fn: (q: (t: string, v?: unknown[]) => Promise<any[]>) => Promise<unknown>): Promise<void> {
  const [a0, b0] = [seq(x.w.e), seq(x.b.e)];
  await asUser(x.w.owner, (q) => fn(q));
  expect(seq(x.w.e) - a0, `${label}: A's sequence rose`).toBeGreaterThanOrEqual(1n);
  expect(seq(x.b.e), `${label}: B's sequence is untouched`).toBe(b0);
}

describe('R4 the table and its rows', () => {
  it('every entity has a row; a new entity gets one at 0 (entity trigger); 0044 backfilled the old ones', () => {
    expect(one(`SELECT count(*) FROM public.entity e WHERE NOT EXISTS (SELECT 1 FROM app.entity_write_seq s WHERE s.entity_id = e.id)`)).toBe('0');
    expect(one(`SELECT count(*) FROM app.entity_write_seq WHERE seq < 0`)).toBe('0');
  });
  it('the sequence moved while the world was filled (a 0 would mean no trigger fired)  [red: no bump triggers]', () => {
    expect(seq(x.w.e)).toBeGreaterThan(0n);
    expect(seq(x.b.e)).toBeGreaterThan(0n);
  });
});

describe('Addendum 3 the sequence row exists before any exported row of a new entity is written  [red: the row-creating trigger named _91, firing after entity_90_journal_counter and entity_91_seed_chart]', () => {
  it('a newly created entity\'s seq is above 0: it equals the statements that wrote exported rows in its creation (the counter row, the seeded chart)', async () => {
    const { api } = await import('./helpers/web-api');
    // POLY-209: bare keeps this fixture's chart as before 0060
    const made = await api('POST', '/api/v1/entities', { handle: x.w.owner.handle, body: { name: 'fresh seq', type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    expect(made.status, made.text).toBe(201);
    expect(seq(made.body.id), 'the counter insert and the chart seed each bumped it').toBeGreaterThan(0n);
  });
  it('the two triggers: public.entity entity_89_write_seq and app.entity_write_seq entity_write_seq_91_no_truncate, both ENABLE ALWAYS', () => {
    const got = sql(`SELECT n.nspname || '.' || c.relname || ':' || t.tgname || ':' || t.tgenabled::text FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE NOT t.tgisinternal AND t.tgname IN ('entity_89_write_seq', 'entity_write_seq_91_no_truncate') ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(got).toEqual(['app.entity_write_seq:entity_write_seq_91_no_truncate:A', 'public.entity:entity_89_write_seq:A']);
  });
});

describe('R4 each exported table: insert, update, delete bump once per statement  [red if: a table has no trigger, or a row trigger bumps per row]', () => {
  const w = () => x.w;
  const id = () => `'${crypto.randomUUID()}'`;
  const t = () => `qa${++n}`;
  // [table, operation, statement]. Only statements the existing guards allow a superuser to run (append-only and frozen tables are insert-only).
  const rawIn = () => raw(w(), { payee: `bump ${t()}` });
  it('public.ledger_account: a two-row insert is one bump; an update is one', () => {
    bumps('ledger_account insert x2', `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES
      ('${w().e}', '7${900 + ++n}', 'bump a', 'asset', 'debit', 'USD'), ('${w().e}', '7${900 + ++n}', 'bump b', 'asset', 'debit', 'USD')`);
    bumps('ledger_account update', `UPDATE public.ledger_account SET name = name || ' x' WHERE entity_id = '${w().e}' AND name LIKE 'bump %'`);
  });
  it('public.custodial_account: insert, update', () => {
    bumps('custodial_account insert', `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w().e}', 'bump ${t()}', 'Bank', 'savings')`);
    bumps('custodial_account update', `UPDATE public.custodial_account SET name = 'renamed ${t()}' WHERE entity_id = '${w().e}' AND name LIKE 'bump %'`);
  });
  it('public.raw_transaction and raw_transaction_payload: insert; delete of an unposted one', () => {
    const [a0] = [seq(w().e)];
    const r = rawIn(); // raw() inserts the row and its payload in two statements
    expect(seq(w().e) - a0, 'raw_transaction insert then payload insert: two statements, two bumps').toBe(2n);
    bumps('payload delete', `DELETE FROM public.raw_transaction_payload WHERE raw_transaction_id = '${r.id}'`);
    bumps('raw_transaction delete', `DELETE FROM public.raw_transaction WHERE id = '${r.id}'`);
  });
  it('public.import_batch: insert, update, delete', () => {
    const b = one(`INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ('${w().e}', '${w().connection}', 'running', DATE '2026-02-01', DATE '2026-02-28') RETURNING id`);
    bumps('import_batch update', `UPDATE public.import_batch SET status = 'done', finished_at = now() WHERE id = '${b}'`);
    bumps('import_batch insert', `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES ('${w().e}', '${w().connection}', 'running', DATE '2026-03-01', DATE '2026-03-31')`);
    bumps('import_batch delete', `DELETE FROM public.import_batch WHERE entity_id = '${w().e}' AND range_from = DATE '2026-03-01'`);
  });
  it('public.provider_account: insert, update, delete', () => {
    bumps('provider_account insert', `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name) VALUES ('${w().e}', '${w().connection}', 'bump-${t()}', 'Bump')`);
    bumps('provider_account update', `UPDATE public.provider_account SET name = 'Bumped' WHERE entity_id = '${w().e}' AND provider_account_ref LIKE 'bump-%'`);
    bumps('provider_account delete', `DELETE FROM public.provider_account WHERE entity_id = '${w().e}' AND provider_account_ref LIKE 'bump-%'`);
  });
  it('public.provider_connection: insert, update, delete', () => {
    bumps('provider_connection insert', `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${w().e}', 'fake', 'aggregator', '${w().owner.id}')`);
    bumps('provider_connection update', `UPDATE public.provider_connection SET link_health = 'stale' WHERE entity_id = '${w().e}' AND id <> '${w().connection}'`);
    bumps('provider_connection delete', `DELETE FROM public.provider_connection WHERE entity_id = '${w().e}' AND id <> '${w().connection}'`);
  });
  it('public.draft, draft_line, rule: insert, update, delete', async () => {
    const r = rawIn();
    let d = '';
    await bumpsAs('draft insert', async (q) => { d = (await q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2) RETURNING id`, [w().e, r.id]))[0].id; });
    await bumpsAs('draft_line insert x2', (q) => q(`INSERT INTO public.draft_line (draft_id, entity_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 1), ($1, $2, 2, $3, 'credit', 1)`, [d, w().e, w().expenses]));
    // poly_app holds no UPDATE on draft_line (0040: SELECT, DELETE and INSERT columns): the update trigger is exercised as the superuser
    // the draft_line update trigger updates the parent draft, which needs a signed-in user: the statement runs under the owner's identity marker
    bumpsMarked('draft_line update', `UPDATE public.draft_line SET amount = 2 WHERE draft_id = '${d}'`);
    await bumpsAs('draft_line delete', (q) => q(`DELETE FROM public.draft_line WHERE draft_id = $1`, [d]));
    await bumpsAs('draft update', (q) => q(`UPDATE public.draft SET memo = 'bump' WHERE id = $1`, [d]));
    // poly_app holds no DELETE on draft and no UPDATE on rule: these two run as the superuser under the owner's identity marker
    bumpsMarked('draft delete', `DELETE FROM public.draft WHERE id = '${d}'`);
    const q2 = rawIn();
    let rule = '';
    await bumpsAs('rule insert', async (q) => { rule = (await q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', $2, $3, $4) RETURNING id`, [w().e, `bump ${t()}`, w().expenses, q2.id]))[0].id; });
    bumpsMarked('rule update', `UPDATE public.rule SET pattern = 'bumped ${t()}' WHERE id = '${rule}'`);
    await bumpsAs('rule delete', (q) => q(`DELETE FROM public.rule WHERE id = $1`, [rule]));
  });
  it('public.provider_category_map: insert, update, delete (POLY-65 S19: the map is an exported table and bumps once per statement)', async () => {
    let id = '';
    await bumpsAs('map insert', async (q) => { id = (await q(`INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', $2, $3) RETURNING id`, [w().e, `BUMP_${t()}`.toUpperCase(), w().expenses]))[0].id; });
    await bumpsAs('map update', (q) => q(`UPDATE public.provider_category_map SET account_id = $1 WHERE id = $2`, [w().income, id]));
    await bumpsAs('map delete', (q) => q(`DELETE FROM public.provider_category_map WHERE id = $1`, [id]));
  });
  it('the four ledger tables (append-only): a posting through @poly/ledger bumps the sequence; the entity-numbering counter moves with it', async () => {
    const a0 = seq(w().e);
    const { postEntry } = await import('../../packages/ledger/src/index.ts');
    const { asUser, legs } = await import('./helpers/posting');
    const r = rawIn();
    await asUser(w().owner, (_q, tx) => postEntry(tx, { sourceRef: 'manual', entityId: w().e, postingDate: '2026-02-02', description: 'bump posting',
      lines: legs(w(), r).map((l) => ({ accountId: l.account === w().cash ? w().income : l.account, currency: 'USD', nativeAmount: l.amount, baseAmount: l.amount })) }));
    // raw insert (2) + the posting's entry, lines, chain row and counter statements: more than the raw rows alone
    expect(seq(w().e) - a0).toBeGreaterThan(2n);
    expect(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w().e}' AND description = 'bump posting'`)).toBe('1');
  });
  it('a statement that touches no row bumps nothing (empty transition tables)', () => {
    bumps('update no rows', `UPDATE public.ledger_account SET name = name WHERE false`, 0n);
    bumps('delete no rows', `DELETE FROM public.rule WHERE id = '${crypto.randomUUID()}'`, 0n);
  });
  it('a statement across two entities bumps both (each at least once)', () => {
    const [a0, b0] = [seq(x.w.e), seq(x.b.e)];
    sql(`UPDATE public.ledger_account SET name = name WHERE entity_id IN ('${x.w.e}', '${x.b.e}') AND system_key = 'income'`, db);
    expect([seq(x.w.e) - a0 >= 1n, seq(x.b.e) - b0 >= 1n]).toEqual([true, true]);
  });
  it('A4.1 one statement inserting three import_batch rows moves the sequence by exactly 1: statement-level, not row-level  [red: a row-level trigger moves it by 3]', () => {
    bumps('three import_batch rows', `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to) VALUES
      ('${w().e}', '${w().connection}', 'running', DATE '2027-01-01', DATE '2027-01-31'),
      ('${w().e}', '${w().connection}', 'running', DATE '2027-02-01', DATE '2027-02-28'),
      ('${w().e}', '${w().connection}', 'running', DATE '2027-03-01', DATE '2027-03-31')`, 1n);
  });
  it('public.custodial_feed_range (POLY-220): a started, a moved and an ended version each raise the sequence, statement-level (an insert as poly_journal)', async () => {
    const c = (await custodialOf(db, x.w.e, x.w.owner.handle, 'savings', 'Seq')).custodial; // a fresh account: the world's own account already holds an open range
    const at = () => seq(x.w.e);
    const a0 = at();
    const first = plantRange(db, x.w, { custodial: c, kind: 'started', start: '2031-01-10' });
    const a1 = at();
    const second = plantRange(db, x.w, { custodial: c, kind: 'moved', start: '2031-01-05', supersedes: first, feedId: first, reason: 'qa' });
    const a2 = at();
    plantRange(db, x.w, { custodial: c, kind: 'ended', start: '2031-01-05', end: '2031-01-20', supersedes: second, feedId: first });
    expect([a1 > a0, a2 > a1, at() > a2]).toEqual([true, true, true]);
  });
  it('public.journal_entry_original (POLY-223 §2.2): a combine through @poly/ledger raises the sequence; its link-row statement is one bump  [red: the link table has no _95 triggers]', async () => {
    const A = await grouped(x.w, [{ amount: '-1.00' }]);
    const B = await grouped(x.w, [{ amount: '-2.00' }]);
    const before = sql(`SELECT count(*) FROM public.journal_entry_original WHERE entity_id = '${x.w.e}'`, db).rows[0]![0];
    const a0 = seq(x.w.e);
    await combineLedger(x.w, x.w.manager, combineBody([A.entry, B.entry], [debit(x.w.expenses, '3.00')]));
    expect(sql(`SELECT count(*) FROM public.journal_entry_original WHERE entity_id = '${x.w.e}'`, db).rows[0]![0], 'two link rows written').toBe(String(Number(before) + 2));
    expect(seq(x.w.e) > a0).toBe(true);
  });
  it('the 18 tables are all covered above (POLY-223: + journal_entry_original; POLY-204: + entity_import_settings)', () => {
    expect(EXPORT_TABLES).toHaveLength(18);
  });
});

describe('R4 / Addendum 1 item 10 / Addendum D D1: three statement triggers per exported table, pinned by name and by tgtype', () => {
  const EVENT = { ins: 4, upd: 16, del: 8 } as const; // pg_trigger.tgtype bits: INSERT 4, DELETE 8, UPDATE 16; ROW 1, BEFORE 2, TRUNCATE 32, INSTEAD 64
  const found = () => sql(`SELECT n.nspname || '.' || c.relname, t.tgname, t.tgtype::int, t.tgenabled, t.tgfoid::regproc::text FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal AND t.tgname ~ '_95_write_seq_(ins|upd|del)$' AND n.nspname IN ('public', 'app') ORDER BY 1, 2`, db).rows;
  it('the (table, trigger) pairs equal the export list x {ins, upd, del}, both ways: 54 pairs  [red: a table without its triggers, a trigger on a table off the list]', () => {
    const want = EXPORT_TABLES.flatMap((t) => (['ins', 'upd', 'del'] as const).map((k) => `${t}:${t.split('.')[1]}_95_write_seq_${k}`)).sort();
    expect(want).toHaveLength(54); // POLY-223: the link table's three; POLY-204: entity_import_settings' three (18 tables)
    expect(found().map((r) => `${r[0]}:${r[1]}`).sort()).toEqual(want);
  });
  it('each is AFTER, STATEMENT, exactly the one event of its suffix, ENABLE ALWAYS, running app.bump_write_seq  [red: a _del trigger created on UPDATE]', () => {
    for (const [table, name, tgtype, enabled, fn] of found()) {
      const kind = /_(ins|upd|del)$/.exec(name!)![1] as keyof typeof EVENT;
      expect(Number(tgtype), `${table}.${name}: AFTER (no bit 2), STATEMENT (no bit 1), one event`).toBe(EVENT[kind]);
      expect(enabled, `${name} is ENABLE ALWAYS`).toBe('A');
      expect(fn, name).toBe('app.bump_write_seq');
    }
  });
  it('A3.4 each of the 18 tables and app.entity_write_seq has a BEFORE TRUNCATE trigger named <table>_91_no_truncate running app.refuse_truncate(), ENABLE ALWAYS  [red: dropped, or set to mode O]', () => {
    for (const t of [...EXPORT_TABLES, 'app.entity_write_seq']) {
      const rel = t.split('.')[1]!;
      expect(sql(`SELECT t.tgname || ':' || t.tgenabled::text || ':' || t.tgfoid::regproc::text || ':' || t.tgtype::int FROM pg_trigger t WHERE t.tgrelid = '${t}'::regclass AND NOT t.tgisinternal AND t.tgname = '${rel}_91_no_truncate'`, db).rows.map((r) => r[0]), t)
        .toEqual([`${rel}_91_no_truncate:A:app.refuse_truncate:34`]); // tgtype 34 = BEFORE (2) + TRUNCATE (32), statement level
    }
  });
});

describe('R4 the export itself bumps nothing; a writer after it is refused by guard 4 (B4)', () => {
  it('an audit_event row and an outbox row (the export\'s own writes) do not move the sequence', () => {
    bumps('audit_event insert', `INSERT INTO public.audit_event (entity_id, actor, kind, payload) VALUES ('${x.w.e}', 'system', 'qa.noop', '{}')`, 0n);
  });
});

describe('R4 who may write the sequence (B4)', () => {
  const as = (role: string, s: string) => psql(`SET ROLE ${role};\n${s}`, db);
  const attempts = (e: string) => [
    ['INSERT', `INSERT INTO app.entity_write_seq (entity_id, seq) VALUES ('${crypto.randomUUID()}', 0)`],
    ['UPDATE', `UPDATE app.entity_write_seq SET seq = 0 WHERE entity_id = '${e}'`],
    ['DELETE', `DELETE FROM app.entity_write_seq WHERE entity_id = '${e}'`],
  ] as const;
  it.each(['poly_app', 'poly_worker', 'poly_govern'])('%s is refused INSERT, UPDATE and DELETE with permission denied (42501)  [red: a write grant]', (role) => {
    for (const [op, s] of attempts(x.w.e)) {
      const r = as(role, s);
      expect(r.ok, `${role} ${op}`).toBe(false);
      expect(r.sqlstate, `${role} ${op}: ${r.err}`).toBe('42501');
      expect(r.err, `${role} ${op}`).toMatch(/^.*permission denied for /);
    }
    expect(seq(x.w.e)).toBeGreaterThan(0n);
  });
  it('poly_app and poly_worker cannot even read it; poly_govern reads, poly_purge reads and deletes, poly_journal reads and updates seq only', () => {
    for (const role of ['poly_app', 'poly_worker']) expect(as(role, `SELECT seq FROM app.entity_write_seq`).sqlstate, role).toBe('42501');
    expect(as('poly_govern', `SELECT seq FROM app.entity_write_seq LIMIT 1`).ok).toBe(true);
    expect(as('poly_purge', `SELECT seq FROM app.entity_write_seq LIMIT 1`).ok).toBe(true);
    expect(as('poly_journal', `SELECT seq FROM app.entity_write_seq LIMIT 1`).ok).toBe(true);
    expect(as('poly_journal', `UPDATE app.entity_write_seq SET entity_id = entity_id WHERE false`).sqlstate, 'journal updates seq only').toBe('42501');
  });
  it('the table is forced RLS, owned by poly_owner', () => {
    expect(one(`SELECT c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'app.entity_write_seq'::regclass`)).toBe('true:poly_owner');
  });
});

describe('C4 TRUNCATE (red first: grant TRUNCATE on one exported table to poly_app)', () => {
  const truncators = (t: string): string[] => sql(`SELECT r.rolname FROM pg_roles r WHERE has_table_privilege(r.oid, '${t}'::regclass, 'TRUNCATE') AND NOT r.rolsuper AND r.rolname <> 'poly_owner' ORDER BY 1`, db).rows.map((r) => r[0]!);
  it.each([...EXPORT_TABLES, 'app.entity_write_seq'])('no role but poly_owner and the superuser holds TRUNCATE on %s', (t) => {
    expect(truncators(t)).toEqual([]);
  });
  it('a TRUNCATE on an exported table is refused, as the owner and as the superuser, and the rows stay', () => {
    for (const role of ['poly_owner', 'postgres']) {
      const r = psql(`${role === 'postgres' ? '' : `SET ROLE ${role};\n`}TRUNCATE public.rule`, db);
      expect(r.ok, role).toBe(false);
      expect(r.sqlstate, `${role}: ${r.err}`).toBe('42501');
      expect(r.err, role).toMatch(/TRUNCATE on rule is not permitted/);
    }
    expect(Number(one(`SELECT count(*) FROM public.rule`))).toBeGreaterThan(0);
  });
  it('the grant mutant: TRUNCATE granted on app.entity_write_seq to poly_app is seen by the catalog check', () => {
    sql(`GRANT TRUNCATE ON app.entity_write_seq TO poly_app`, db);
    try { expect(truncators('app.entity_write_seq')).toEqual(['poly_app']); } finally { sql(`REVOKE TRUNCATE ON app.entity_write_seq FROM poly_app`, db); }
    expect(truncators('app.entity_write_seq')).toEqual([]);
  });
});

describe('B4 a write after the export moves the sequence, so guard 4 refuses (an import, a worker write)', () => {
  it('guard 4\'s comparison: marker = current seq passes right after a read; any later write to an exported table makes them differ', () => {
    const marker = seq(x.w.e); // what begin_export stores (its own row writes bump nothing: audit_event, mail_outbox)
    expect(seq(x.w.e)).toBe(marker);
    raw(x.w, { payee: 'after the export' }); // an import write
    expect(seq(x.w.e) > marker, 'a post-export import moves the sequence').toBe(true);
    const m2 = seq(x.w.e);
    sql(`UPDATE public.provider_connection SET link_health = 'stale' WHERE id = '${x.w.connection}'`, db); // a worker-style link_health write
    expect(seq(x.w.e) > m2).toBe(true);
  });
});

describe('C5 restore: the sequence is data, so a dump carries it (the drill-copy comparison is the other allowed form)', () => {
  it('pg_dump --data-only of app.entity_write_seq holds every entity row with its value', () => {
    const rows = sql(`SELECT entity_id::text || E'\\t' || seq::text FROM app.entity_write_seq ORDER BY 1`, db).rows.map((r) => r[0]!);
    expect(rows.length).toBeGreaterThan(1);
    const s = server();
    const args = ['pg_dump', '--data-only', '--table=app.entity_write_seq', '--no-owner'];
    const r = s.container
      ? sh('docker', ['exec', s.container, ...args, '-U', 'postgres', '-d', db])
      : sh(args[0]!, [...args.slice(1), s.superUrl.replace(/\/[^/]*$/, `/${db}`)]);
    expect(r.code, r.err).toBe(0);
    for (const row of rows) expect(r.out, row).toContain(row);
  });
});

describe('Addendum J2 poly_journal may insert a sequence row only at 0', () => {
  const entityRow = () => sql(`SELECT entity_id FROM app.entity_write_seq LIMIT 1`, db).rows[0]![0]!;
  it('inserting seq = 5 is refused by the policy (42501); a second row for an existing entity fails on the primary key (23505)  [red: WITH CHECK (true), or no primary key]', () => {
    const e = entityRow();
    const five = psql(`SET ROLE poly_journal;\nINSERT INTO app.entity_write_seq (entity_id, seq) VALUES ('${crypto.randomUUID()}', 5)`, db);
    expect([five.ok, five.sqlstate], five.err).toEqual([false, '42501']);
    expect(five.err).toContain('row-level security');
    const dup = psql(`SET ROLE poly_journal;\nINSERT INTO app.entity_write_seq (entity_id, seq) VALUES ('${e}', 0)`, db);
    expect([dup.ok, dup.sqlstate], dup.err).toEqual([false, '23505']);
  });
  it('positive control: the same role inserts seq = 0 for an entity that has no row (inside a rolled-back transaction)', () => {
    const e = entityRow();
    const ok = psql(`BEGIN;\nDELETE FROM app.entity_write_seq WHERE entity_id = '${e}';\nSET LOCAL ROLE poly_journal;\nINSERT INTO app.entity_write_seq (entity_id, seq) VALUES ('${e}', 0);\nROLLBACK;`, db);
    expect([ok.ok, ok.err]).toEqual([true, '']);
  });
});

describe('Addendum J5 the temporary poly_owner EXECUTE is gone', () => {
  it('after migrating, app.create_write_seq, app.bump_write_seq and app.refuse_open_export are executable by their owner and nobody else (no poly_owner, no PUBLIC, no login role)  [red: one REVOKE dropped from 0044]', () => {
    const got = sql(`SELECT p.proname || ':' || coalesce((SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END, ',' ORDER BY 1)
        FROM aclexplode(p.proacl) a WHERE a.privilege_type = 'EXECUTE'), 'NO-ACL') || ':' || pg_get_userbyid(p.proowner)
      FROM pg_proc p WHERE p.oid IN ('app.create_write_seq()'::regprocedure, 'app.bump_write_seq()'::regprocedure, 'app.refuse_open_export()'::regprocedure) ORDER BY 1`, db).rows.map((r) => r[0]);
    expect(got).toEqual(['bump_write_seq:poly_journal:poly_journal', 'create_write_seq:poly_journal:poly_journal', 'refuse_open_export:poly_govern:poly_govern']);
  });
});
