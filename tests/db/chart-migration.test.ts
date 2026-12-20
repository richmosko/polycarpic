// POLY-65f row 2: migrations 0049 and 0050 over rows that already exist (ruling §3, §10.1; S1-S4). The chain is migrated to 0048, a
// world is planted through the product's own tables (old chart from the old trigger, posted lines on the old roots 4 and 5, a rule
// pointing at a root, custodial sub-accounts 11-001 and 21-001, a tombstone), then 0049 and 0050 run in one invocation.
// Expected numbers come from the ruling's map (§3), never from the build. Each case names its mutant.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { expectRefused, ledgerFixture, openSuper, runAs, type LedgerFx } from './helpers/ledger';
import { BASE_NUMBERS } from './helpers/chart';
import { bankRow } from './helpers/locked';

const U = '00000000-0000-4000-8000-000000065001';
const P = '00000000-0000-4000-8000-000000065011'; // a Person: gets the person template
const B = '00000000-0000-4000-8000-000000065012'; // a Business: base only
const T = '00000000-0000-4000-8000-000000065013'; // a tombstone
/** Ruling §3's map of the old seeded numbers. 5 is Q1's row and is asserted apart. */
const MAP: Record<string, string> = { '1': '1000', '11': '1100', '12': '1200', '13': '1300', '14': '1400', '15': '1500', '19': '1900', '2': '2000', '21': '2100', '3': '3000', '31': '3100', '4': '4000', '41': '4100', '42': '4200' };
const SEED = `
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
  ('${P}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Plant Person', 'individual', '${U}'),
  ('${B}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Plant Business', 'business_pass_through', '${U}'),
  ('${T}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Gone', 'business_pass_through', '${U}');`;
const n = (db: string, sql: string) => Number(must(sql, db).rows[0]![0]);
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
const idOf = (db: string, e: string, no: string) => one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${no}'`);

type World = { db: string; dir: string; full: unknown; run: (env?: Record<string, string>) => ReturnType<typeof migrateCli>; ids: Record<string, string> };
/** A database at 0048 with the planted world; `after` is extra planted SQL (superuser, triggers on). */
async function at0048(after = ''): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), 'poly65-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  expect(tags.some((t) => t.startsWith('0049_')) && tags.some((t) => t.startsWith('0050_')), 'the chain has 0049 and 0050').toBe(true);
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0049') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0048_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner65@qa.test');
BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT;
BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');\n${SEED}\n${after}\nCOMMIT;`, db); // a real marker: entity triggers seat the owner, make the counter and seed the old chart
  const ids: Record<string, string> = {};
  const cust = (e: string, name: string, type: string) => one(db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e}', '${name}', 'Bank Y', '${type}') RETURNING id`);
  const c1 = cust(P, 'Checking', 'checking');
  const c2 = cust(P, 'Card', 'credit_card');
  ids.sub = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, nature_class, custodial_account_id)
    VALUES ('${P}', '11-001', 'Checking', 'asset', 'debit', 'USD', '${idOf(db, P, '11')}', 'cash', '${c1}') RETURNING id`);
  ids.card = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id)
    VALUES ('${P}', '21-001', 'Card', 'liability', 'credit', 'USD', '${idOf(db, P, '21')}', '${c2}') RETURNING id`);
  const conn = one(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${P}', 'fake', 'aggregator', '${U}') RETURNING id`);
  const src = bankRow(db, P, conn).raw;
  const rtx = await openSuper(db, U); // the rule trigger is ENABLE ALWAYS and wants a signed-in user
  ids.rule = (await rtx.q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'contains', 'acme', $2, $3) RETURNING id`, [P, idOf(db, P, '4'), src]))[0].id;
  await rtx.commit(); await rtx.end();
  // posted lines on the old roots 4 (income) and 5 (expenses), through the journal's own tables with a session marker
  const post = async (e: string, root: string, amt: string, desc: string) => {
    const cash = idOf(db, e, '11');
    const legs = root === '4' ? [[cash, amt], [idOf(db, e, '4'), `-${amt}`]] : [[idOf(db, e, '5'), amt], [cash, `-${amt}`]];
    // replica mode: the journal's marker, chain and balance triggers are skipped, so the planted entry is a bare old-style row (the lines are what the migration must leave alone)
    const entry = must(`BEGIN;
      INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
      WITH en AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${e}', '2026-01-15', '${desc}', 'manual') RETURNING id),
      l1 AS (INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) SELECT id, '${e}', 1, '${legs[0]![0]}', 'USD', ${legs[0]![1]}, ${legs[0]![1]} FROM en),
      l2 AS (INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) SELECT id, '${e}', 2, '${legs[1]![0]}', 'USD', ${legs[1]![1]}, ${legs[1]![1]} FROM en)
      SELECT id FROM en; COMMIT;`, db).rows[0]![0]!;
    return entry as string;
  };
  ids.entryIncome = await post(P, '4', '100.00', 'qa on old 4');
  ids.entryExpense = await post(P, '5', '40.00', 'qa on old 5');
  must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${T}'`, db);
  // POLY-243 SC16 (security-ruling @ 330f1e1fb): a tombstone as the purge leaves it, its rows deleted by poly_purge. 0067 refuses a tombstone that
  // still holds accounts (that refusal is chart-reshape-migration.test.ts's SC16 plant).
  must(`SET ROLE poly_purge; DELETE FROM public.ledger_account WHERE entity_id = '${T}'; RESET ROLE;`, db);
  setJournal(dir, full);
  return { db, dir, full, ids, run: (env = {}) => migrateCli(db, dir, [], env) };
}
const numbers = (db: string, e: string) => must(`SELECT id, number FROM public.ledger_account WHERE entity_id = '${e}' ORDER BY number COLLATE "C"`, db).rows.map((r) => [r[0]!, r[1]!]);

describe('0049 + 0050 over planted rows', () => {
  let w: World;
  let r: ReturnType<typeof migrateCli>;
  let before: string[][];
  let beforeSeq = 0;
  beforeAll(async () => {
    w = await at0048();
    before = numbers(w.db, P);
    beforeSeq = n(w.db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${P}'`);
    r = w.run();
  }, 120_000);

  it('the run succeeds', () => { expect(r.code, r.err + r.out).toBe(0); });
  // Mutants: a wrong target in the map; a seeded row missed; the id changed (lines and the rule point by uuid).
  it('every old seeded number moves to the ruled one, by the same account id (S: map of §3)', () => {
    for (const [old, now] of Object.entries(MAP)) {
      const was = before.find((x) => x[1] === old)![0]!;
      expect(one(w.db, `SELECT number FROM public.ledger_account WHERE id = '${was}'`), `old ${old}`).toBe(now);
    }
  });
  // Mutant: children renumbered by position, or only depth 1 handled.
  it('custodial children keep their suffix under the new parent number: 11-001 -> 1100-001, 21-001 -> 2100-001', () => {
    expect(one(w.db, `SELECT number FROM public.ledger_account WHERE id = '${w.ids.sub}'`)).toBe('1100-001');
    expect(one(w.db, `SELECT number FROM public.ledger_account WHERE id = '${w.ids.card}'`)).toBe('2100-001');
    expect(one(w.db, `SELECT parent_id FROM public.ledger_account WHERE id = '${w.ids.sub}'`)).toBe(idOf(w.db, P, '1100'));
  });
  // Mutant: system_key not set in the same statement; a key set twice.
  it('every base key is present once per live entity with the ruled number, in both entities', () => {
    for (const e of [P, B]) for (const [key, [num]] of Object.entries(BASE_NUMBERS)) {
      expect(one(w.db, `SELECT number FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${key}'`), `${e} ${key}`).toBe(num);
    }
  });
  // Mutant (Q1-B default): the old 5 becomes the 5000 root, so every old expense lands in the investment group; or no legacy row.
  it('Q1-B: the old Expenses root is 7990 legacy_expenses under 7000, and 5000 is a fresh root', () => {
    const was = before.find((x) => x[1] === '5')![0]!;
    expect(must(`SELECT number, system_key, parent_id FROM public.ledger_account WHERE id = '${was}'`, w.db).rows[0]).toEqual(['7990', 'legacy_expenses', idOf(w.db, P, '7000')]);
    expect(one(w.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${P}' AND system_key = 'investment_expense' AND id <> '${was}'`)).toBe('1');
  });
  // Mutant: lines moved with the account, or the legacy row made postable by a product path (refusal itself is in chart-postable).
  it('posted lines stay on the same account ids: the entry on old 4 is on 4000, the entry on old 5 on 7990', () => {
    const acc = (entry: string) => must(`SELECT a.number FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = '${entry}' AND a.number IN ('4000','7990')`, w.db).rows.map((x) => x[0]);
    expect(acc(w.ids.entryIncome)).toEqual(['4000']);
    expect(acc(w.ids.entryExpense)).toEqual(['7990']);
  });
  // Mutant: the rule dropped or re-pointed. It still points at the root (now 4000); it stops suggesting because roots are unpostable (chart-postable).
  it('the rule keeps pointing at the same account, now numbered 4000', () => {
    expect(one(w.db, `SELECT a.number FROM public.rule r JOIN public.ledger_account a ON a.id = r.offset_account_id WHERE r.id = '${w.ids.rule}'`)).toBe('4000');
  });
  // S4 count (ruling §3 step 5): + 3 under Q1-B (5000, 6000, 7000; the old 5 is reused as 7990), + the template rows for a person.
  it('account counts: Business gains exactly the three new roots; Person gains them plus the person template (base only otherwise)', () => {
    const tmpl = n(w.db, `SELECT count(*) FROM public.chart_template_account a JOIN public.chart_template t ON t.key = a.template_key WHERE t.key = 'person'`);
    expect(tmpl).toBeGreaterThan(0);
    expect(n(w.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${B}'`)).toBe(15 + 1 /* 3200, POLY-216 */ + 3 + 1 /* 5000 Expenses, POLY-243 0067 */);
    expect(n(w.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${P}'`)).toBe(15 + 1 /* 3200, POLY-216 */ + 2 /* the two custodial sub-accounts */ + 3 + 1 /* 5000 Expenses, POLY-243 0067 */ + tmpl);
  });
  // Mutant: the tombstone is renumbered or seeded.
  it('the tombstone gains nothing (no live-entity template, no chart)', () => {
    expect(n(w.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${T}'`)).toBe(0);
  });
  // S2 / ruling §3 step 6: planted-red when FORCE is left off.
  it('FORCE and ENABLE row security are on for ledger_account, entity and every table the loop creates (S2)', () => {
    const bad = must(`SELECT relname FROM pg_class WHERE relname IN ('ledger_account','entity','entity_type','entity_write_seq','tax_tag','chart_template','chart_template_account','chart_template_for_type','provider_category_map')
      AND NOT (relrowsecurity AND relforcerowsecurity)`, w.db).rows;
    expect(bad).toEqual([]);
    expect(n(w.db, `SELECT count(*) FROM pg_class WHERE relname IN ('tax_tag','chart_template','chart_template_account','chart_template_for_type','provider_category_map')`)).toBe(5);
  });
  // ruling §3 step 3: one UPDATE bumps write_seq once; the migration changed this entity's rows so the seq moved.
  it('write_seq moved for the entity whose rows changed (S4)', () => {
    expect(n(w.db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${P}'`)).toBeGreaterThan(beforeSeq);
  });
  // §1: the number CHECK is validated and refuses the old forms from now on.
  it('the number CHECK is validated and every number matches it', () => {
    expect(n(w.db, `SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.ledger_account'::regclass AND conname = 'ledger_account_number_form_check' AND convalidated`)).toBe(1);
    expect(n(w.db, `SELECT count(*) FROM public.ledger_account WHERE number !~ '^[1-7][0-9]{3}(-[0-9]{3})*$'`)).toBe(0);
  });
  // §1: needs_category is dropped.
  it('import_batch.needs_category is gone', () => {
    expect(n(w.db, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'import_batch' AND column_name = 'needs_category'`)).toBe(0);
  });
});

describe('S3: the guard counts every row, including a tombstone, and names the count', () => {
  // Mutant: the guard filters on live entities, so VALIDATE later fails opaquely or the foreign number survives.
  it('a foreign number on a tombstoned entity refuses the run with P0001 and nothing changes (S1 rollback)', async () => {
    const w = await at0048();
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ('${T}', '9911', 'foreign', 'asset', 'debit', 'USD')`, w.db);
    const before = numbers(w.db, P);
    const journal = n(w.db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain('P0001');
    expect(r.err + r.out).toContain('chart renumbering: 1 accounts hold a number outside the old chart');
    expect(numbers(w.db, P)).toEqual(before);
    expect(n(w.db, `SELECT count(*) FROM drizzle.__drizzle_migrations`)).toBe(journal);
    expect(n(w.db, `SELECT count(*) FROM pg_class WHERE relname = 'tax_tag'`)).toBe(0);
    expect(must(`SELECT relname FROM pg_class WHERE relname IN ('ledger_account','entity') AND NOT relforcerowsecurity`, w.db).rows).toEqual([]);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------- S1, S34, S35, S36 (conditions 2fecd870 §12)
const FORCED = ['public.ledger_account', 'public.entity', 'public.entity_type', 'app.entity_write_seq', 'public.tax_tag', 'public.chart_template', 'public.chart_template_account', 'public.chart_template_for_type', 'public.provider_category_map'];
const forcedBad = (db: string) => must(`SELECT t FROM unnest(ARRAY['${FORCED.join("','")}']) t WHERE to_regclass(t) IS NULL OR NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = to_regclass(t))`, db).rows.map((r) => r[0]);
const file0050 = (dir: string) => join(dir, readdirSync(dir).find((x) => /^0050_.*\.sql$/.test(x))!);

describe('S1 + S36 (Addendum 11): a missing base row rolls everything back', () => {
  const rolledBack = (w: Awaited<ReturnType<typeof at0048>>, before: string[][], journal: number) => {
    expect(numbers(w.db, P)).toEqual(before);
    expect(n(w.db, `SELECT count(*) FROM drizzle.__drizzle_migrations`)).toBe(journal);
    expect(n(w.db, `SELECT count(*) FROM pg_class WHERE relname = 'tax_tag'`)).toBe(0);
    expect(must(`SELECT relname FROM pg_class WHERE relname IN ('ledger_account','entity','entity_type','entity_write_seq') AND NOT relforcerowsecurity`, w.db).rows).toEqual([]);
  };
  const del = (db: string, numbers: string[]) => must(`ALTER TABLE public.ledger_account DISABLE TRIGGER USER; DELETE FROM public.ledger_account WHERE entity_id = '${B}' AND number IN ('${numbers.join("','")}'); ALTER TABLE public.ledger_account ENABLE TRIGGER USER;`, db);
  // Mutant: the shape guard stops failing closed on a parent it cannot see (the re-added child would then commit under a wrong parent); a half-applied 0049/0050.
  it.each([['Suspense', '19'], ['Opening balance equity', '31']])('%s (old %s) deleted from the Business: the run fails 23514 "ledger account % parent is not visible", nothing is renumbered, FORCE is on, neither tag is recorded', async (_name, old) => {
    const w = await at0048();
    del(w.db, [old]);
    const before = numbers(w.db, P);
    const journal = n(w.db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toMatch(/cause: error: ledger account [0-9a-f-]{36} parent is not visible/);
    expect(r.err + r.out).toContain("code: '23514'");
    rolledBack(w, before, journal);
  }, 120_000);
  // Mutant: the S4 count check not raising over a short chart. Old 3 (Equity) and 31 are deleted together: apply re-adds both, so the run reaches the postcondition.
  it('the pair old 3 and 31 deleted: the run reaches S4 and fails P0001 "chart renumbering: 1 live entities hold an account count other than before plus the seeded rows"; nothing changes', async () => {
    const w = await at0048();
    del(w.db, ['3', '31']);
    const before = numbers(w.db, P);
    const journal = n(w.db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toMatch(/cause: error: chart renumbering: 1 live entities hold an account count other than before plus the seeded rows/);
    expect(r.err + r.out).toContain("code: 'P0001'");
    rolledBack(w, before, journal);
  }, 120_000);
});

describe('S34: a missing FORCE line fails the migration', () => {
  // Mutant: the last check absent, so a dropped FORCE statement ships. Planted by deleting one FORCE line from a copy of 0050.
  it.each(['public.entity_type', 'app.entity_write_seq', 'public.provider_category_map'])('0050 without the FORCE line for %s fails P0001 "N tables are not forced"', async (table) => {
    const w = await at0048();
    const path = file0050(w.dir);
    const sql = readFileSync(path, 'utf8');
    const re = new RegExp(`ALTER TABLE (ONLY )?${table.replace('.', '\\.')} FORCE ROW LEVEL SECURITY;(--> statement-breakpoint)?`, 'gi');
    expect((sql.match(re) ?? []).length, `0050 holds a FORCE line for ${table} (the plant needs one to remove)`).toBeGreaterThan(0);
    writeFileSync(path, sql.replace(re, ''));
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain('P0001');
    expect(r.err + r.out).toMatch(/chart rules: \d+ tables are not forced/);
  }, 120_000);
});

describe('S33 + S35 + S36 on a migrated database', () => {
  let f: LedgerFx;
  beforeAll(async () => { f = await ledgerFixture(); });
  afterAll(async () => { await f?.close(); });
  // S5 / seceng pin review item 7: poly_journal's reads of the template tables and of entity_type are exactly these, and no other login role reads the templates.
  it('poly_journal reads the three template tables and entity_type (id, system_key) only; no other login role reads a template table', () => {
    for (const t of ['chart_template', 'chart_template_account', 'chart_template_for_type'])
      expect(must(`SELECT has_table_privilege('poly_journal', 'public.${t}', 'SELECT'), has_table_privilege('poly_journal', 'public.${t}', 'INSERT')`, f.db).rows[0], t).toEqual(['t', 'f']);
    expect(must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.entity_type'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_journal', 'public.entity_type', a.attname, 'SELECT') ORDER BY 1`, f.db).rows.map((r) => r[0])).toEqual(['id', 'system_key']);
    // POLY-209 ruling §1.5: 0060 grants poly_app SELECT on the three template tables (system data); the other login roles still read none.
    for (const role of ['poly_worker', 'poly_auth', 'poly_operator'])
      for (const t of ['chart_template', 'chart_template_account', 'chart_template_for_type'])
        expect(must(`SELECT has_table_privilege('${role}', 'public.${t}', 'SELECT')`, f.db).rows[0]![0], `${role} ${t}`).toBe('f');
  });
  it('all nine tables are RLS-enabled and forced', () => { expect(forcedBad(f.db)).toEqual([]); });
  // Mutant: apply_chart_template reachable by a login role or by the owner after 0050 (S36 EXECUTE), or not a definer with an empty search_path.
  // POLY-209 ruling §1.6: 0060 replaced the two-argument signature.
  it('app.apply_chart_template(uuid,text,text): owner poly_journal, definer, search_path empty, EXECUTE held by no role', () => {
    expect(must(`SELECT pg_get_userbyid(proowner), prosecdef, proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'app.apply_chart_template(uuid,text,text)'::regprocedure`, f.db).rows[0])
      .toEqual(['poly_journal', 't', 't']);
    for (const role of ['poly_owner', 'poly_app', 'poly_worker', 'poly_govern', 'poly_auth', 'poly_operator', 'poly_backup', 'poly_migrator'])
      expect(must(`SELECT has_function_privilege('${role}', 'app.apply_chart_template(uuid,text,text)', 'EXECUTE')`, f.db).rows[0]![0], role).toBe('f');
  });
  it('definers.json records apply_chart_template with owner poly_journal and execute []', () => {
    const j = JSON.parse(readFileSync(join(__dirname, '../../packages/db/sql/definers.json'), 'utf8')) as { function: string; owner: string; execute: string[] }[];
    expect(j.find((d) => d.function.startsWith('app.apply_chart_template('))).toMatchObject({ owner: 'poly_journal', execute: [] });
  });
  it('gate-check.sql lists the nine forced tables and the five new definers', () => {
    const g = readFileSync(join(__dirname, '../../infra/postgres/gate-check.sql'), 'utf8');
    for (const t of FORCED) expect(g, t).toContain(t);
    for (const d of ['app.apply_chart_template(uuid,text,text)', 'app.seed_chart()', 'app.journal_line_postable()', 'app.audit_provider_category_map()', 'app.audit_account_change()']) expect(g.replace(/\s/g, ''), d).toContain(d);
  });
  // Mutant: an unknown template inserts nothing silently; an unresolved parent_number inserts a stray root (S36).
  it('an unknown template raises 22023 "chart template nope does not exist"', () => {
    expectRefused(runAs(f.db, null, `SELECT app.apply_chart_template('${f.S.entity}', 'nope');`), '22023', 'chart template nope does not exist');
  });
  it('a template row whose parent resolves to nothing raises 23514 "chart template % row % has no parent" and inserts nothing', () => {
    const e = must(`SELECT id FROM public.entity WHERE id <> '${f.S.entity}' AND purged_at IS NULL LIMIT 1`, f.db).rows[0]![0]!;
    const before = n(f.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);
    const r = runAs(f.db, null, `BEGIN;
      INSERT INTO public.chart_template (key) VALUES ('qa_orphan');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES ('qa_orphan', '6050', 'Orphan', '6999', 'expense', 'debit', 'charitable');
      SELECT app.apply_chart_template('${e}', 'qa_orphan');
      ROLLBACK;`);
    expectRefused(r, '23514', /^chart template qa_orphan row .+ has no parent$/);
    expect(n(f.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`)).toBe(before);
  });
});
