// POLY-108d slice 3: migration 0036's backfill over entities that already exist (arch-ruling.md 1.3 and 9.1 items 2 and 17, S4.5, S4.6,
// addendum 1 M1). The chain is migrated to 0034, entities and accounts are planted as superuser with triggers off, then 0035 and 0036 run
// through the real runner in one invocation. Planted clashes catch a backfill with ON CONFLICT DO NOTHING; a fresh-database test cannot.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { OLD_CHART, chartOf, chartWant } from './helpers/custodial';

const U = '00000000-0000-4000-8000-000000108001';
const L1 = '00000000-0000-4000-8000-000000108011';
const L2 = '00000000-0000-4000-8000-000000108012';
const T = '00000000-0000-4000-8000-000000108013';
const CLASH = 'chart seed: %N% live entities already hold an account numbered as the seeded chart (1, 11, 12, 13, 14, 15, 19, 2, 21, 3, 31, 4, 41, 42, 5); renumber them and migrate again';
const acct = (entity: string, no: string) => `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency) VALUES ('${entity}', '${no}', 'planted ${no}', 'asset', 'debit', 'USD');`;
const SEED = `
INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner108@qa.test');
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
  ('${L1}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Live One', 'business_pass_through', '${U}'),
  ('${L2}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Live Two', 'business_pass_through', '${U}'),
  ('${T}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Gone', 'business_pass_through', '${U}');
UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${T}';
-- POLY-209: the founder holds owner, as the product seats them (the replica plant skips the creator trigger); 0060 re-checks it on every live Business
INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${L1}', '${U}', 'owner'), ('${L2}', '${U}', 'owner');`;

/** A database at 0034 holding SEED plus `plant`; run() applies 0035 and 0036 in one invocation. */
function at0034(plant: string, wholeChain = false) {
  const dir = mkdtempSync(join(tmpdir(), 'poly108-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  expect(tags.some((t) => t.startsWith('0035_')) && tags.some((t) => t.startsWith('0036_')), 'the chain has 0035 and 0036').toBe(true);
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0035') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0034_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`BEGIN; SET LOCAL session_replication_role = replica;\n${SEED}\n${plant}\nCOMMIT;`, db);
  // POLY-65: this file tests 0035/0036 only; later migrations (the renumbering of 0049/0050) are tested in chart-migration
  setJournal(dir, wholeChain ? full : { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0037') });
  return { db, run: () => migrateCli(db, dir) };
}
const n = (db: string, sql: string) => Number(must(sql, db).rows[0]![0]);
const journalRows = (db: string) => n(db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);
const accounts = (db: string, e: string) => n(db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);

describe('17a: a live entity already holds an account numbered 19', () => {
  let m: ReturnType<typeof at0034>;
  let before = 0;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0034(acct(L1, '19')); before = journalRows(m.db); r = m.run(); });
  // Mutant: ON CONFLICT DO NOTHING (the run succeeds and L1 has no Suspense, but 14 other rows).
  it('the run fails with the ruled P0001 text and n = 1', () => {
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain('P0001');
    expect(r.err + r.out).toContain(CLASH.replace('%N%', '1'));
  });
  it('nothing is left behind: no seeded row in any entity, no table, no 0035 or 0036 in the journal', () => {
    expect(accounts(m.db, L1)).toBe(1);
    expect(accounts(m.db, L2)).toBe(0);
    expect(accounts(m.db, T)).toBe(0);
    expect(n(m.db, `SELECT count(*) FROM pg_class WHERE relname = 'custodial_account'`)).toBe(0);
    expect(journalRows(m.db)).toBe(before);
    expect(n(m.db, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'ledger_account' AND column_name = 'nature_class'`)).toBe(0);
  });
});

describe('17a: n counts live entities, not accounts', () => {
  // Mutant: counting accounts (L1 holds three clashing ones), or counting the tombstone.
  it('two live entities clash (one with three clashing accounts) and a tombstone clashes too: n = 2', () => {
    const m = at0034([acct(L1, '1'), acct(L1, '11'), acct(L1, '5'), acct(L2, '42'), acct(T, '19')].join('\n'));
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(CLASH.replace('%N%', '2'));
  });
});

describe('17b: the same account on a tombstoned entity', () => {
  let m: ReturnType<typeof at0034>;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0034(acct(T, '19')); r = m.run(); });
  // Mutant: a pre-check that counts tombstoned entities refuses a database that has nothing to renumber.
  it('the run succeeds, the live entities are seeded and the tombstone gets nothing new', () => {
    expect(r.code, r.err + r.out).toBe(0);
    expect(accounts(m.db, L1)).toBe(15);
    expect(accounts(m.db, L2)).toBe(15);
    expect(accounts(m.db, T)).toBe(1);
  });
});

describe('17c: a live entity holding 1000', () => {
  let m: ReturnType<typeof at0034>;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0034(acct(L1, '1000')); r = m.run(); });
  // Mutant: a pre-check that refuses any existing account instead of the seed numbers.
  it('the run succeeds and the entity has 16 accounts, the planted one untouched', () => {
    expect(r.code, r.err + r.out).toBe(0);
    expect(accounts(m.db, L1)).toBe(16);
    expect(accounts(m.db, L2)).toBe(15);
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${L1}' AND number = '1000' AND name = 'planted 1000' AND parent_id IS NULL`)).toBe(1);
  });
});

describe('the backfill equals the trigger, and the migration cleans up (item 2, S4.5, M1)', () => {
  let m: ReturnType<typeof at0034>;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0034(''); r = m.run(); });
  it('the run succeeds; a backfilled entity has the chart row for row, and so has an entity created after', () => {
    expect(r.code, r.err + r.out).toBe(0);
    expect(chartOf(m.db, L1, OLD_CHART)).toEqual(chartWant(OLD_CHART));
    expect(chartOf(m.db, L2, OLD_CHART)).toEqual(chartWant(OLD_CHART));
    // replica mode skips the creator trigger (it needs a user in context); the seed trigger is ENABLE ALWAYS and still fires
    must(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO public.entity (type_id, name, tax_classification, founding_owner_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'business'), 'After', 'business_pass_through', '${U}'); COMMIT;`, m.db);
    const after = must(`SELECT id FROM public.entity WHERE name = 'After'`, m.db).rows[0]![0]!;
    expect(chartOf(m.db, after, OLD_CHART)).toEqual(chartOf(m.db, L1, OLD_CHART));
  });
  // Mutant: a backfill that seeds a tombstone (the 0034 counter test's twin).
  it('the tombstone has no chart', () => { expect(accounts(m.db, T)).toBe(0); });
  it('every backfilled row carries its own entity id: 15 rows per live entity, 30 for the two, none anywhere else but the entity made after', () => {
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id IN ('${L1}', '${L2}')`)).toBe(30);
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id NOT IN ('${L1}', '${L2}') AND entity_id <> coalesce((SELECT id FROM public.entity WHERE name = 'After'), '${L1}')`)).toBe(0);
  });
});

// The grants and ownership of the finished chain (0034 to 0050 over the same planted entities): later migrations widen poly_journal on purpose.
describe('what the migrated chain leaves behind (M1, POLY-191 D1, POLY-65 P4)', () => {
  let m: ReturnType<typeof at0034>;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0034('', true); r = m.run(); });
  it('the whole chain runs over the planted entities', () => { expect(r.code, r.err + r.out).toBe(0); });
  // Mutants: the temporary policies or grants left behind (M1: no SELECT on ledger_account, no *_backfill policy anywhere on entity or ledger_account).
  it('poly_journal holds no SELECT of any kind on entity, on ledger_account exactly the eight columns of POLY-191 plus POLY-65 P4 (parent_id, system_key, tax_tag) plus POLY-210 inactive_at plus POLY-211 currency, no *_backfill policy remains, no CREATE on app', () => {
    // POLY-191 addendum 2, seceng D1: a column read for the import check, never the table, never `number` (what 0036's backfill borrowed).
    expect(must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
      AND has_column_privilege('poly_journal', 'public.ledger_account', attname, 'SELECT') ORDER BY 1`, m.db).rows.map((r) => r[0])).toEqual(['class', 'contra', 'currency', 'custodial_account_id', 'entity_id', 'id', 'inactive_at', 'nature_class', 'number', 'parent_id', 'system_key', 'tax_tag']); /* POLY-215 §2.6: poly_journal SELECT gains contra; POLY-212 §2a: and number, for the move writer and the guard */
    expect(must(`SELECT has_table_privilege('poly_journal', 'public.ledger_account', 'SELECT')`, m.db).rows[0]![0]).toBe('f');
    for (const t of ['entity']) {
      expect(must(`SELECT has_table_privilege('poly_journal', 'public.${t}', 'SELECT')`, m.db).rows[0]![0], t).toBe('f');
      expect(n(m.db, `SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.${t}'::regclass AND attnum > 0 AND NOT attisdropped
        AND has_column_privilege('poly_journal', 'public.${t}', attname, 'SELECT')`), `${t} columns`).toBe(0);
    }
    expect(must(`SELECT polname FROM pg_policy WHERE polrelid IN ('public.entity'::regclass, 'public.ledger_account'::regclass) AND polname LIKE '%\\_backfill'`, m.db).rows).toEqual([]);
    expect(must(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE')`, m.db).rows[0]![0]).toBe('f');
  });
  it('the new tables belong to poly_owner and poly_journal owns none', () => {
    expect(must(`SELECT pg_get_userbyid(relowner) FROM pg_class WHERE relname = 'custodial_account'`, m.db).rows).toEqual([['poly_owner']]);
    expect(n(m.db, `SELECT count(*) FROM pg_class WHERE relowner = 'poly_journal'::regrole`)).toBe(0);
  });
});
