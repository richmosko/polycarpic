// POLY-216f, D1 (the Principal's pick: 3200 Reconciliation adjustments, equity) and Addendum 1 SC13; ruling §1 R2, §3.3, §10.11 and §10.12.
// Migration 0054 over rows that already exist: the chain is migrated to 0053, a world is planted through the product's own tables, then 0054 runs.
// Expected values come from the ruling (number 3200, class equity, normal_side credit, parent = the entity's equity account, system_key
// 'reconciliation_adjustments', one per live entity, none on a tombstone), never from the build. Red before 0054: nothing is seeded.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { T216 } from './helpers/adjust';
import { BASE_COUNT, BASE_NUMBERS } from './helpers/chart';

const U = '00000000-0000-4000-8000-000000216001';
const P = '00000000-0000-4000-8000-000000216011'; // a Person: the person template
const B = '00000000-0000-4000-8000-000000216012'; // a Business: base only
const X = '00000000-0000-4000-8000-000000216013'; // a Business that already holds a user account numbered 3200 (the refusal case)
const T = '00000000-0000-4000-8000-000000216014'; // a tombstone
const n = (db: string, sql: string) => Number(must(sql, db).rows[0]![0]);
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
const KEY = 'reconciliation_adjustments';

/** A database at 0053 holding a planted world; run() applies 0054. `taken` plants a user account numbered 3200 on X first. */
function at0053(taken: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'poly216-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  expect(tags.some((t) => t.startsWith('0054_')), 'the chain has 0054').toBe(true);
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0054') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0053_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner216@qa.test');
BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT;
BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
  ('${P}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Plant Person', 'individual', '${U}'),
  ('${B}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Plant Business', 'business_pass_through', '${U}'),
  ('${X}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Plant Taken', 'business_pass_through', '${U}'),
  ('${T}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Gone', 'business_pass_through', '${U}');
COMMIT;`, db);
  if (taken) {
    must(`BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '3200', 'My own 3200', 'equity', 'credit', 'USD', id FROM public.ledger_account WHERE entity_id = '${X}' AND system_key = 'equity'; COMMIT;`, db);
  }
  must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${T}'`, db);
  // POLY-243 SC16(a) (architect ruling on ci-triage a′): the tombstone as the purge leaves it, its accounts deleted by poly_purge. A 0054 that
  // misses the purged filter seeds a 3200 on it, and 0067's SC16 refuses that.
  must(`SET ROLE poly_purge; DELETE FROM public.ledger_account WHERE entity_id = '${T}'; RESET ROLE;`, db);
  setJournal(dir, full);
  return { db, run: () => migrateCli(db, dir) };
}
const applied = (db: string) => n(db, `SELECT count(*) FROM drizzle.__drizzle_migrations`);
const recon = (db: string, e: string) => must(`SELECT a.number, a.class, a.normal_side, a.name, a.currency, p.system_key, a.inactive_at IS NULL, a.custodial_account_id IS NULL
  FROM public.ledger_account a LEFT JOIN public.ledger_account p ON p.id = a.parent_id WHERE a.entity_id = '${e}' AND a.system_key = '${KEY}'`, db).rows;

describe('0054 seeds 3200 over existing entities (D1, ruling §3.3)', () => {
  let m: ReturnType<typeof at0053>;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => {
    m = at0053(false);
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE system_key = '${KEY}'`), 'nothing is seeded before 0054').toBe(0);
    r = m.run();
  }, 120_000);

  it('the run succeeds', () => { expect(r.code, r.err + r.out).toBe(0); });
  // Mutant: the seed loops over entities without the purged_at filter, or misses the entity types without a template.
  it('every live entity holds exactly one 3200: number 3200, equity, credit, USD, parent its equity account, active', () => {
    for (const e of [P, B, X]) {
      const rows = recon(m.db, e);
      expect(rows.length, e).toBe(1);
      expect(rows[0]!.slice(0, 3), e).toEqual(['3200', 'equity', 'credit']);
      expect([rows[0]![4], rows[0]![5], rows[0]![6], rows[0]![7]], e).toEqual(['USD', 'equity', 't', 't']);
    }
  });
  it('a tombstone gets none', () => { expect(recon(m.db, T)).toEqual([]); });
  // Mutant: the key written to the template but not to the live rows, or the reverse (a new entity would then lack 3200, or old ones would).
  it('the base template carries it once, and a new entity born after the migration holds it too (SC13)', () => {
    expect(n(m.db, `SELECT count(*) FROM public.chart_template_account WHERE template_key = 'base' AND system_key = '${KEY}' AND number = '3200'`)).toBe(1);
    must(`BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
      INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
      ('00000000-0000-4000-8000-000000216099', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Born After', 'business_pass_through', '${U}'); COMMIT;`, m.db);
    expect(recon(m.db, '00000000-0000-4000-8000-000000216099').length).toBe(1);
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '00000000-0000-4000-8000-000000216099' AND system_key IS NOT NULL`)).toBe(BASE_COUNT);
  });
  // Mutant: the NO FORCE block of the seed is not closed (0052's pattern); the owner would then read the ledger without a policy.
  it('FORCE ROW LEVEL SECURITY is back on every table the seed touched (SC13)', () => {
    const bad = must(`SELECT relname FROM pg_class WHERE relname IN ('ledger_account', 'chart_template_account', 'entity') AND relnamespace = 'public'::regnamespace
      AND NOT (relrowsecurity AND relforcerowsecurity) ORDER BY 1`, m.db).rows;
    expect(bad).toEqual([]);
  });
  // §10.12: the count alone would pass a row with the wrong number, side or parent.
  it('the base map carries 3200 under equity and the count is 19 (§10.12; POLY-243 adds Expenses)', () => {
    expect(BASE_NUMBERS[KEY]).toEqual(['3200', 'equity']);
    expect(BASE_COUNT).toBe(19);
  });
});

describe('0054 refuses when a live entity already holds the number 3200 (§3.3, §10.11)', () => {
  // Mutant: ON CONFLICT DO NOTHING, or a number picked around the taken one. The refusal is loud, whole, and names how many entities hold it.
  it('the run fails 23514 with the ruled text, and nothing of 0054 lands anywhere', () => {
    const m = at0053(true);
    const before = applied(m.db);
    const r = m.run();
    expect(r.code, 'the migration must fail').not.toBe(0);
    expect(r.err + r.out).toContain('23514');
    expect(r.err + r.out).toContain(T216.SEED_TAKEN(1));
    expect(applied(m.db)).toBe(before);
    expect(n(m.db, `SELECT count(*) FROM public.ledger_account WHERE system_key = '${KEY}'`), 'no entity was seeded').toBe(0);
    expect(n(m.db, `SELECT count(*) FROM pg_constraint WHERE conname = '${T216.CHECK_NAME}'`), 'the CHECK of the same file did not land').toBe(0);
    expect(one(m.db, `SELECT name FROM public.ledger_account WHERE entity_id = '${X}' AND number = '3200'`), 'the planted account is untouched').toBe('My own 3200');
  }, 120_000);
});
