// POLY-210g §10.4 and K2.4: migrations 0051 and 0052 over rows that already exist. The chain is migrated to 0050, rows the old guard admitted are
// planted as the superuser, then 0051 and 0052 run. A clash or an untagged account under a category group makes 0052 abort and roll back (the safe
// outcome the ruling wants); a clean chain migrates. Each case names its mutant.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';

const U = '00000000-0000-4000-8000-000000210001';
const E = '00000000-0000-4000-8000-000000210011';
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
const idOf = (db: string, key: string) => one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND system_key = '${key}'`);

type World = { db: string; run: () => ReturnType<typeof migrateCli> };
/** A database at 0050 with one business entity, and `plant(db)` run over it as the superuser (the old guard admits what it plants). */
function at0050(plant: (db: string) => void): World {
  const dir = mkdtempSync(join(tmpdir(), 'poly210-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  expect(tags.some((t) => t.startsWith('0051_')) && tags.some((t) => t.startsWith('0052_')), 'the chain has 0051 and 0052').toBe(true);
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0051') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0050_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner210@qa.test');
BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT;
BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES ('${E}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Plant Business', 'business_pass_through', '${U}');
COMMIT;`, db);
  plant(db);
  setJournal(dir, full);
  return { db, run: () => migrateCli(db, dir) };
}
const asSuper = (db: string, sql: string) => must(`BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');\n${sql}\nCOMMIT;`, db);
const hasColumn = (db: string) => one(db, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'ledger_account' AND column_name = 'inactive_at'`) === '1';
const migrationCount = (db: string) => one(db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);

describe('0051 + 0052 over a clean chain', () => {
  // The passing case beside both aborts below.
  it('migrate: exit 0, the column exists, the sibling index replaces the category one, the nature index is narrowed', () => {
    const w = at0050(() => {});
    const r = w.run();
    expect(r.code, r.err + r.out).toBe(0);
    expect(hasColumn(w.db)).toBe(true);
    expect(one(w.db, `SELECT count(*) FROM pg_indexes WHERE indexname = 'ledger_account_sibling_name_key'`)).toBe('1');
    expect(one(w.db, `SELECT count(*) FROM pg_indexes WHERE indexname = 'ledger_account_category_name_key'`)).toBe('0');
    expect(one(w.db, `SELECT indexdef FROM pg_indexes WHERE indexname = 'ledger_account_entity_nature_key'`)).toMatch(/system_key IS NOT NULL/);
  }, 180_000);
});

describe('0052 aborts and rolls back on rows the new rules refuse', () => {
  // Mutants: the unique index created without the clash check (a duplicate kept); the migration swallowing the failure; a partial apply (column left behind).
  it('two hand-made assets with the same name under one parent (the old index covered tagged rows only): the run fails, naming the index, and 0051 and 0052 leave no trace', () => {
    const w = at0050((db) => asSuper(db, `
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES
        ('${E}', '1000-001', 'Boat', 'asset', 'debit', 'USD', '${idOf(db, 'assets')}'),
        ('${E}', '1000-002', 'boat', 'asset', 'debit', 'USD', '${idOf(db, 'assets')}');`));
    const before = migrationCount(w.db);
    const r = w.run();
    expect(r.code, 'the run must fail').not.toBe(0);
    expect(r.err + r.out).toMatch(/ledger_account_sibling_name_key|could not create unique index/);
    expect(hasColumn(w.db), 'rolled back: no inactive_at').toBe(false);
    expect(migrationCount(w.db)).toBe(before);
    expect(one(w.db, `SELECT count(*) FROM pg_indexes WHERE indexname = 'ledger_account_category_name_key'`)).toBe('1');
  }, 180_000);
  // K2.4. Mutants: the count absent; it runs as a role under row-level security and reads 0 silently; it counts only tagged or only direct children.
  it('an untagged account under a category group, two levels down (the old guard admits it for the superuser): P0001, and nothing is applied', () => {
    const w = at0050((db) => asSuper(db, `
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
        VALUES ('${E}', '6050', 'Tagged', 'expense', 'debit', 'USD', '${idOf(db, 'deductible_expense')}', 'charitable');
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
        SELECT '${E}', '6050-001', 'Untagged below', 'expense', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${E}' AND number = '6050';`));
    const r = w.run();
    expect(r.code, 'the run must fail').not.toBe(0);
    expect(r.err + r.out).toMatch(/P0001|under a category group|untagged/i);
    expect(hasColumn(w.db)).toBe(false);
  }, 180_000);
  it('the same chain with that child tagged migrates', () => {
    const w = at0050((db) => asSuper(db, `
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
        VALUES ('${E}', '6050', 'Tagged', 'expense', 'debit', 'USD', '${idOf(db, 'deductible_expense')}', 'charitable');
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
        SELECT '${E}', '6050-001', 'Tagged below', 'expense', 'debit', 'USD', id, 'charitable' FROM public.ledger_account WHERE entity_id = '${E}' AND number = '6050';`));
    const r = w.run();
    expect(r.code, r.err + r.out).toBe(0);
    expect(hasColumn(w.db)).toBe(true);
  }, 180_000);
});
