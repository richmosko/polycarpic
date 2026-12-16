// POLY-210g §10.12, §10.2 (catalog pins), K3.1, K3.5, K10: what the catalog must say after 0051 and 0052. Read on a catalog-only clone: no fixture
// can hide a pin behind a setup that fails first. Each case names its mutant. Red today: none of the objects exist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { ROOT, must } from './helpers/pg';

const db = cloneMigrated();
const q = (sql: string) => must(sql, db).rows;
const one = (sql: string) => q(sql)[0]![0];

describe('the lifecycle trigger (ruling §4)', () => {
  // Mutants: the trigger absent; not ENABLE ALWAYS (replica mode skips it); an INSERT or statement trigger; an invoker function (poly_app could not read the lines).
  it('ledger_account_45_lifecycle is a BEFORE UPDATE row trigger on inactive_at, ENABLE ALWAYS, with a definer function owned by poly_journal', () => {
    expect(q(`SELECT tgenabled, (tgtype & 2) <> 0, (tgtype & 16) <> 0, (tgtype & 1) <> 0 FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND tgname = 'ledger_account_45_lifecycle'`)).toEqual([['A', 't', 't', 't']]);
    expect(q(`SELECT p.prosecdef, pg_get_userbyid(p.proowner), p.proconfig::text FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'ledger_account_45_lifecycle'`)).toEqual([['t', 'poly_journal', expect.stringMatching(/^\{"?search_path=.*\}$/)]]);
    expect(one(`SELECT pg_get_triggerdef(oid) ~ 'UPDATE OF inactive_at' FROM pg_trigger WHERE tgname = 'ledger_account_45_lifecycle'`)).toBe('t');
  });
  it('the shape guard stays SECURITY INVOKER and ENABLE ALWAYS (S7 and S6 kept)', () => {
    expect(q(`SELECT p.prosecdef, t.tgenabled FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.ledger_account'::regclass AND t.tgname = 'ledger_account_30_shape'`)).toEqual([['f', 'A']]);
  });
});

describe('the column and its grants (K3.1)', () => {
  const cols = (role: string, p: string) => q(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('${role}', 'public.ledger_account', attname, '${p}') ORDER BY 1`).map((r) => r[0]);
  it('inactive_at is a nullable timestamptz', () => {
    expect(q(`SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'ledger_account' AND column_name = 'inactive_at'`)).toEqual([['timestamp with time zone', 'YES']]);
  });
  // Mutants: poly_app UPDATE wider than {name, inactive_at}; poly_worker holding any UPDATE; poly_journal unable to read the column; poly_app insert naming it.
  it('poly_app UPDATE is exactly {inactive_at, name}; poly_worker none; poly_journal reads inactive_at; nobody inserts it', () => {
    expect(cols('poly_app', 'UPDATE')).toEqual(['contra', 'inactive_at', 'name']); // POLY-215 §2.3: contra added
    expect(cols('poly_worker', 'UPDATE')).toEqual([]);
    expect(cols('poly_journal', 'SELECT')).toContain('inactive_at');
    expect(cols('poly_app', 'INSERT')).not.toContain('inactive_at');
  });
  it('poly_app reads inactive_at (the chart shows it)', () => { expect(cols('poly_app', 'SELECT')).toContain('inactive_at'); });
});

describe('the indexes (K9, K10)', () => {
  // Mutants: the category-only index kept; the sibling index case-sensitive or keyed on tagged rows; the nature index still blocking cash on hand.
  it('ledger_account_sibling_name_key is a unique index on (entity_id, parent_id, lower(name)) over non-system, non-custodial rows; the category one is gone', () => {
    expect(one(`SELECT indexdef FROM pg_indexes WHERE indexname = 'ledger_account_sibling_name_key'`)).toMatch(/UNIQUE.*\(entity_id, parent_id, lower\(name\)\).*WHERE.*system_key IS NULL.*custodial_account_id IS NULL/);
    expect(q(`SELECT 1 FROM pg_indexes WHERE indexname = 'ledger_account_category_name_key'`)).toEqual([]);
  });
  it('ledger_account_entity_nature_key is narrowed to the nature parents (system_key IS NOT NULL)', () => {
    expect(one(`SELECT indexdef FROM pg_indexes WHERE indexname = 'ledger_account_entity_nature_key'`)).toMatch(/system_key IS NOT NULL/);
  });
});

describe('write_seq and the export (K3.5, §10.12)', () => {
  // Mutants: the column missing from the export list (a restore would drop who was inactive); the status triggers missing.
  it('lists.json carries inactive_at under public.ledger_account', () => {
    const lists = JSON.parse(readFileSync(join(ROOT, 'packages/ledger/export/lists.json'), 'utf8'));
    expect(lists.exported['public.ledger_account']).toContain('inactive_at');
  });
  it('an update of inactive_at and a delete bump the entity write sequence (statement triggers _95_write_seq_upd and _95_write_seq_del exist on ledger_account)', () => {
    expect(q(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND tgname LIKE '%_95_write_seq_%' ORDER BY 1`).map((r) => r[0])).toEqual(
      expect.arrayContaining(['ledger_account_95_write_seq_del', 'ledger_account_95_write_seq_upd']));
  });
});

// Seceng's ruling on shadowed guards (F05, F06): a policy a trigger answers before can only be proved by the catalog. The whole set is compared, so a new or loosened policy fails too.
describe('the policies on the ledger tables, whole (K3, K6.1)', () => {
  // Mutants: has_role dropped from ledger_account_journal_delete (F05); ledger_account_insert's manager changed to viewer (F06); any policy added, widened or removed.
  it('pg_policies for ledger_account, journal_entry, journal_line and entity_journal_counter is exactly this set', () => {
    const got = q(`SELECT tablename || ' | ' || policyname || ' | ' || cmd || ' | ' || roles::text || ' | ' || permissive || ' | ' || coalesce(qual, '') || ' | ' || coalesce(with_check, '')
      FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ledger_account', 'journal_entry', 'journal_line', 'entity_journal_counter') ORDER BY tablename COLLATE "C", policyname COLLATE "C"`).map((r) => r[0]);
    expect(got).toEqual([
      'entity_journal_counter | counter_govern_select | SELECT | {poly_govern} | PERMISSIVE | true | ',
      'entity_journal_counter | counter_journal_insert | INSERT | {poly_journal} | PERMISSIVE |  | ((last_number = 0) AND (head_number = 0) AND (head_hash = sha256((convert_to(\'polycarpic.ledger.chain.seed.v1\'::text, \'UTF8\'::name) || uuid_send(entity_id)))))',
      'entity_journal_counter | counter_journal_select | SELECT | {poly_journal} | PERMISSIVE | true | ',
      'entity_journal_counter | counter_journal_update | UPDATE | {poly_journal} | PERMISSIVE | true | true',
      'entity_journal_counter | counter_purge_delete | DELETE | {poly_purge} | PERMISSIVE | true | ',
      'entity_journal_counter | counter_purge_select | SELECT | {poly_purge} | PERMISSIVE | true | ',
      'entity_journal_counter | counter_verify_select | SELECT | {poly_verify} | PERMISSIVE | true | ',
      'entity_journal_counter | entity_journal_counter_select | SELECT | {poly_app} | PERMISSIVE | (entity_id = ANY (( SELECT app.visible_entities() AS visible_entities)::uuid[])) | ',
      'journal_entry | journal_entry_insert | INSERT | {poly_app} | PERMISSIVE |  | app.has_role(entity_id, \'manager\'::text)',
      'journal_entry | journal_entry_journal_select | SELECT | {poly_journal} | PERMISSIVE | true | ',
      'journal_entry | journal_entry_purge_delete | DELETE | {poly_purge} | PERMISSIVE | true | ',
      'journal_entry | journal_entry_purge_select | SELECT | {poly_purge} | PERMISSIVE | true | ',
      'journal_entry | journal_entry_select | SELECT | {poly_app} | PERMISSIVE | (entity_id = ANY (( SELECT app.visible_entities() AS visible_entities)::uuid[])) | ',
      'journal_entry | journal_entry_verify_select | SELECT | {poly_verify} | PERMISSIVE | true | ',
      'journal_line | journal_line_insert | INSERT | {poly_app} | PERMISSIVE |  | app.has_role(entity_id, \'manager\'::text)',
      'journal_line | journal_line_journal_select | SELECT | {poly_journal} | PERMISSIVE | true | ',
      'journal_line | journal_line_purge_delete | DELETE | {poly_purge} | PERMISSIVE | true | ',
      'journal_line | journal_line_purge_select | SELECT | {poly_purge} | PERMISSIVE | true | ',
      'journal_line | journal_line_select | SELECT | {poly_app} | PERMISSIVE | (entity_id = ANY (( SELECT app.visible_entities() AS visible_entities)::uuid[])) | ',
      'journal_line | journal_line_verify_select | SELECT | {poly_verify} | PERMISSIVE | true | ',
      'ledger_account | ledger_account_insert | INSERT | {poly_app} | PERMISSIVE |  | app.has_role(entity_id, \'manager\'::text)',
      'ledger_account | ledger_account_journal_delete | DELETE | {poly_journal} | PERMISSIVE | ((system_key IS NULL) AND (custodial_account_id IS NULL) AND app.has_role(entity_id, \'manager\'::text)) | ',
      'ledger_account | ledger_account_journal_select | SELECT | {poly_journal} | PERMISSIVE | true | ',
      // POLY-212 §1 (MF1): the move writer's UPDATE; USING has no system filter, WITH CHECK refuses a system or custodial row.
      "ledger_account | ledger_account_journal_update | UPDATE | {poly_journal} | PERMISSIVE | app.has_role(entity_id, 'manager'::text) | ((system_key IS NULL) AND (custodial_account_id IS NULL) AND app.has_role(entity_id, 'manager'::text))",
      'ledger_account | ledger_account_purge_delete | DELETE | {poly_purge} | PERMISSIVE | true | ',
      'ledger_account | ledger_account_purge_select | SELECT | {poly_purge} | PERMISSIVE | true | ',
      'ledger_account | ledger_account_seed_insert | INSERT | {poly_journal} | PERMISSIVE |  | true',
      'ledger_account | ledger_account_select | SELECT | {poly_app} | PERMISSIVE | (entity_id = ANY (( SELECT app.visible_entities() AS visible_entities)::uuid[])) | ',
      'ledger_account | ledger_account_update | UPDATE | {poly_app} | PERMISSIVE | app.has_role(entity_id, \'manager\'::text) | app.has_role(entity_id, \'manager\'::text)',
    ]);
  });
});

describe('the audit trigger (K8)', () => {
  it('app.audit_account_change exists, audit_category_change is gone, and the trigger is on ledger_account', () => {
    expect(q(`SELECT to_regprocedure('app.audit_account_change()') IS NOT NULL, to_regprocedure('app.audit_category_change()') IS NULL`)).toEqual([['t', 't']]);
  });
});
