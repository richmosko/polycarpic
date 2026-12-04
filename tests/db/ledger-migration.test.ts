// POLY-107c slice 5: migrations 0033 and 0034 over entities that already exist (security-conditions R3 and R11, arch-ruling Q2 and Q3).
// The chain is migrated to 0032, entities are planted as superuser with triggers off (a live Business twice, a tombstone), then 0033 and 0034 run
// through the real runner. The R11 end state is checked on the real files, and shown red against two mutants (the REVOKE removed, the DROP POLICY
// removed) by running the same check on a copy of 0034 with that statement cut out.
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';

const U = '00000000-0000-4000-8000-000000107001';
const L1 = '00000000-0000-4000-8000-000000107011';
const L2 = '00000000-0000-4000-8000-000000107012';
const T = '00000000-0000-4000-8000-000000107013';
const SEED = `
INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner@qa.test');
INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
  ('${L1}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Live One', 'business_pass_through', '${U}'),
  ('${L2}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Live Two', 'business_pass_through', '${U}'),
  ('${T}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Gone', 'business_pass_through', '${U}');
UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${T}';`;

/** A database at 0032 holding SEED; `mutate` rewrites a copy of 0034 before the last two migrations run. */
function at0032(mutate?: (sql: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), 'poly107-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  const rules = tags.find((t) => t.startsWith('0034_'));
  expect(tags.some((t) => t.startsWith('0033_')) && rules, 'the chain has 0033 and 0034').toBeTruthy();
  const upTo = { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0033') };
  expect(upTo.entries.at(-1).tag).toMatch(/^0032_/);
  const db = freshDb();
  setJournal(dir, upTo);
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  must(`BEGIN; SET LOCAL session_replication_role = replica;\n${SEED}\nCOMMIT;`, db);
  if (mutate) {
    const f = join(dir, `${rules}.sql`);
    const before = readFileSync(f, 'utf8');
    const after = mutate(before);
    expect(after, 'the mutant must change 0034').not.toBe(before);
    writeFileSync(f, after);
  }
  setJournal(dir, full);
  return { db, run: () => migrateCli(db, dir) };
}

/** The R11 end state: every violation, empty when the migration cleaned up after the backfill. */
function violations(db: string): string[] {
  const out: string[] = [];
  const cols = must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.entity'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    AND has_column_privilege('poly_journal', 'public.entity', a.attname, 'SELECT')`, db).rows;
  for (const [c] of cols) out.push(`poly_journal can SELECT entity.${c}`);
  if (must(`SELECT has_table_privilege('poly_journal', 'public.entity', 'SELECT')`, db).rows[0][0] === 't') out.push('poly_journal can SELECT entity');
  for (const [p] of must(`SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity' AND 'poly_journal' = ANY(roles)`, db).rows) out.push(`policy ${p} on entity names poly_journal`);
  if (must(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE')`, db).rows[0][0] === 't') out.push('poly_journal holds CREATE on app');
  return out;
}

describe('0033 and 0034 over entities that already exist (R3, R11)', () => {
  let m: ReturnType<typeof at0032>;
  let ran: ReturnType<ReturnType<typeof at0032>['run']>;
  beforeAll(() => { m = at0032(); ran = m.run(); });
  it('the run succeeds', () => { expect(ran.code, ran.err + ran.out).toBe(0); });
  // Mutant: no backfill (a fresh-DB-only test passes without it); a backfill that includes tombstones.
  it('exactly one counter row, at 0, per live entity, and none for the tombstone', () => {
    const rows = must(`SELECT entity_id, last_number FROM public.entity_journal_counter ORDER BY 1`, m.db).rows;
    expect(rows).toEqual([[L1, '0'], [L2, '0']]);
  });
  it('the R11 end state holds on the real files: poly_journal has no read on entity, no policy names it, no CREATE on app', () => {
    expect(violations(m.db)).toEqual([]);
  });
  it('the migration ends as poly_owner: the new tables belong to poly_owner and poly_journal owns none', () => {
    const owners = must(`SELECT DISTINCT pg_get_userbyid(relowner) FROM pg_class WHERE relname IN ('journal_entry', 'journal_line', 'ledger_account', 'entity_journal_counter') AND relkind = 'r'`, m.db).rows;
    expect(owners).toEqual([['poly_owner']]);
    expect(must(`SELECT count(*) FROM pg_class WHERE relowner = 'poly_journal'::regrole`, m.db).rows[0][0]).toBe('0');
  });
});

describe('R11 mutants: the end-state check is red when the cleanup is cut from 0034', () => {
  // Mutant: the REVOKE of the temporary entity read removed.
  it('REVOKE of the entity grant removed -> poly_journal can still SELECT entity columns', () => {
    const m = at0032((sql) => sql.replace(/^[ \t]*REVOKE\b[^;]*\bpublic\.entity\b[^;]*poly_journal[^;]*;/gm, '-- cut'));
    const r = m.run();
    expect(r.code, r.err + r.out).toBe(0);
    expect(violations(m.db).some((v) => /can SELECT entity/.test(v)), JSON.stringify(violations(m.db))).toBe(true);
  });
  // Mutant: the DROP POLICY removed.
  it('DROP POLICY on entity removed -> a policy on entity still names poly_journal', () => {
    const m = at0032((sql) => sql.replace(/^[ \t]*DROP POLICY\b[^;]*\bON public\.entity\b[^;]*;/gm, '-- cut'));
    const r = m.run();
    expect(r.code, r.err + r.out).toBe(0);
    expect(violations(m.db).some((v) => /policy .* on entity names poly_journal/.test(v)), JSON.stringify(violations(m.db))).toBe(true);
  });
  // Mutant: ON CONFLICT added would hide a wrong row; the real file must not carry it (R11: no ON CONFLICT).
  it('the backfill carries no ON CONFLICT', () => {
    const rules = readdirSync(REAL_MIGRATIONS).find((n) => /^0034_.*\.sql$/.test(n));
    expect(rules).toBeTruthy();
    expect(readFileSync(join(REAL_MIGRATIONS, rules!), 'utf8')).not.toMatch(/ON\s+CONFLICT/i);
  });
});
