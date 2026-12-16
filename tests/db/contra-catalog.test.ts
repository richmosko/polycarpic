// POLY-215d: what the catalog must say after 0059 (ruling §2, §9; seceng S2, S7, S8, S12 @ f48c8a16). Read on a catalog-only clone, so no fixture
// can hide a pin behind a setup that fails first. Each case names its mutant. Red until migration 0059 exists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { ROOT, must } from './helpers/pg';

const db = cloneMigrated();
const q = (sql: string) => must(sql, db).rows;
const cols = (role: string, p: string, table = 'public.ledger_account') => q(`SELECT attname FROM pg_attribute WHERE attrelid = '${table}'::regclass AND attnum > 0 AND NOT attisdropped
  AND has_column_privilege('${role}', '${table}', attname, '${p}') ORDER BY 1`).map((r) => r[0]);
const FN = 'app.ledger_account_contra()';

describe('the columns and CHECKs (§2.1, §2.2, S8)', () => {
  // Mutants: contra nullable (the CHECK passes any side when it is NULL); no default (existing inserts that do not name it break).
  it.each(['ledger_account', 'chart_template_account'])('%s.contra is boolean NOT NULL DEFAULT false', (t) => {
    expect(q(`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${t}' AND column_name = 'contra'`)).toEqual([['boolean', 'NO', 'false']]);
    expect(q(`SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.${t}'::regclass AND attname = 'contra'`)).toEqual([['t']]);
  });
  // Mutants: the CHECK missing on either table; a CHECK on class alone; a CHECK that is NOT VALID (existing rows never read).
  it.each([['ledger_account', 'ledger_account_side_check'], ['chart_template_account', 'chart_template_account_side_check']])('%s carries %s, validated, tying normal_side to class and contra', (t, name) => {
    const r = q(`SELECT convalidated, regexp_replace(pg_get_constraintdef(oid), '[[:space:]]+', ' ', 'g') FROM pg_constraint WHERE conrelid = 'public.${t}'::regclass AND conname = '${name}' AND contype = 'c'`);
    expect(r).toHaveLength(1);
    expect(r[0]![0]).toBe('t');
    for (const part of ['normal_side', 'class', 'contra', "'asset'", "'expense'", "'debit'", "'credit'"]) expect(r[0]![1], part).toContain(part);
  });
});

describe('grants (§2.3, §9 counts)', () => {
  // Mutants: UPDATE (normal_side) granted; poly_app INSERT without contra; poly_journal unable to insert or read the flag.
  it('poly_app INSERT on ledger_account is 11 columns with contra; UPDATE is exactly [contra, inactive_at, name]', () => {
    const ins = cols('poly_app', 'INSERT');
    expect(ins).toContain('contra');
    expect(ins).toHaveLength(11);
    expect(cols('poly_app', 'UPDATE')).toEqual(['contra', 'inactive_at', 'name']);
  });
  it('poly_journal INSERT is 12 columns with contra, SELECT includes contra; no role holds UPDATE (normal_side)', () => {
    const ins = cols('poly_journal', 'INSERT');
    expect(ins).toContain('contra');
    expect(ins).toHaveLength(12);
    expect(cols('poly_journal', 'SELECT')).toContain('contra');
    for (const r of ['poly_app', 'poly_journal', 'poly_worker', 'poly_govern']) {
      expect(q(`SELECT has_column_privilege('${r}', 'public.ledger_account', 'normal_side', 'UPDATE')`)[0]![0], r).toBe('f');
    }
    // poly_owner owns the table, so has_column_privilege is true by ownership; what the ruling forbids is a grant. No grantee holds UPDATE on
    // normal_side by a column grant, and table-level UPDATE is held by the owner alone.
    expect(q(`SELECT a.grantee::regrole::text FROM pg_attribute t, aclexplode(t.attacl) a WHERE t.attrelid = 'public.ledger_account'::regclass AND t.attname = 'normal_side' AND a.privilege_type = 'UPDATE'`)).toEqual([]);
    expect(q(`SELECT a.grantee::regrole::text FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'public.ledger_account'::regclass AND a.privilege_type = 'UPDATE' AND a.grantee <> c.relowner`)).toEqual([]);
  });
  // Mutant: GRANT CREATE ON SCHEMA app left behind (ruling §2.7: the migration ends with its REVOKE).
  it('poly_journal and poly_govern hold no CREATE on schema app after the migration', () => {
    expect(q(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE'), has_schema_privilege('poly_govern', 'app', 'CREATE')`)).toEqual([['f', 'f']]);
  });
});

describe('S2: the contra definer', () => {
  // Mutants: an invoker function; another owner; a search_path left open; poly_owner's EXECUTE left after the trigger was made.
  it('app.ledger_account_contra() is SECURITY DEFINER, owned by poly_journal, search_path empty', () => {
    // proconfig is exactly one setting, search_path="" (read element-wise: the array's text form escapes the quotes).
    expect(q(`SELECT prosecdef, pg_get_userbyid(proowner), array_length(proconfig, 1)::text, proconfig[1] FROM pg_proc WHERE oid = '${FN}'::regprocedure`)).toEqual([['t', 'poly_journal', '1', 'search_path=""']]);
  });
  it.each(['poly_app', 'poly_owner', 'poly_worker', 'poly_govern'])('%s cannot EXECUTE it', (r) => {
    expect(q(`SELECT has_function_privilege('${r}', '${FN}', 'EXECUTE')`)[0]![0]).toBe('f');
  });
  it('PUBLIC holds no EXECUTE (the proacl names its owner only)', () => {
    const acl = q(`SELECT coalesce(proacl::text, '') FROM pg_proc WHERE oid = '${FN}'::regprocedure`)[0]![0]!;
    expect(acl.replace(/[{}]/g, '').split(',').filter(Boolean).map((a) => a.split('=')[0])).toEqual(['poly_journal']);
  });
  it('gate-check.sql lists it with owner poly_journal', () => {
    expect(readFileSync(join(ROOT, 'infra/postgres/gate-check.sql'), 'utf8')).toContain(`('${FN}', 'poly_journal')`);
  });
});

describe('S7: the trigger catalog on ledger_account', () => {
  // Mutant: any BEFORE UPDATE trigger added beside these (a later one that writes NEW.contra or NEW.normal_side skips C1-C5); _46 on all columns.
  it('BEFORE UPDATE row triggers are exactly _30_shape (POLY-212: UPDATE OF parent_id, number, nature_class), _40_parent_lock, _45_lifecycle, _46_contra, all ENABLE ALWAYS', () => {
    expect(q(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND NOT tgisinternal
      AND (tgtype & 2) <> 0 AND (tgtype & 16) <> 0 AND (tgtype & 1) <> 0 ORDER BY tgname`)).toEqual([
      ['ledger_account_30_shape', 'A'], ['ledger_account_40_parent_lock', 'A'], ['ledger_account_45_lifecycle', 'A'], ['ledger_account_46_contra', 'A']]);
  });
  it('_46_contra is BEFORE UPDATE OF contra only, FOR EACH ROW, on app.ledger_account_contra()', () => {
    const def = q(`SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = 'ledger_account_46_contra'`)[0]![0]!;
    expect(def).toMatch(/BEFORE UPDATE OF contra ON public\.ledger_account FOR EACH ROW EXECUTE FUNCTION app\.ledger_account_contra\(\)$/);
  });
  // Mutant (S1): OF widened but WHEN left on name and inactive_at.
  it('_50_audit_account_upd is AFTER UPDATE OF name, inactive_at, contra (POLY-212: then parent_id, number, nature_class) with the ruled WHEN, ENABLE ALWAYS', () => {
    const r = q(`SELECT tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = 'ledger_account_50_audit_account_upd'`);
    expect(r[0]![0]).toBe('A');
    const def = r[0]![1]!;
    expect(def).toMatch(/AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class ON public\.ledger_account FOR EACH ROW WHEN/);
    expect(def).toMatch(/new\.contra IS DISTINCT FROM old\.contra/i);
    expect(def).toMatch(/old\.system_key IS NULL/i);
    expect(def).toMatch(/old\.custodial_account_id IS NULL/i);
  });
  it('the shape guard stays SECURITY INVOKER and ENABLE ALWAYS', () => {
    expect(q(`SELECT p.prosecdef, t.tgenabled FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'ledger_account_30_shape'`)).toEqual([['f', 'A']]);
  });
});

describe('S12: standing lists', () => {
  // Mutant: the trigger missing from DR9's list, or untagged (an older restore would then fail DR9).
  it('restore-lib.sh LEDGER_TRIGGERS holds public.ledger_account:ledger_account_46_contra@60', () => {
    const sh = readFileSync(join(ROOT, 'infra/backup/restore-lib.sh'), 'utf8');
    const list = [...sh.matchAll(/^LEDGER_TRIGGERS='([^']*)'/gm)][0]![1]!.split(/\s+/);
    expect(list).toContain('public.ledger_account:ledger_account_46_contra@60');
  });
  // Mutant: the column missing from the export (a restore from an export drops which accounts are contra).
  it('lists.json carries contra under public.ledger_account', () => {
    const lists = JSON.parse(readFileSync(join(ROOT, 'packages/ledger/export/lists.json'), 'utf8'));
    expect(lists.exported['public.ledger_account']).toContain('contra');
  });
  it('the migration is the 60th: 0059_contra_accounts in the journal', () => {
    const j = JSON.parse(readFileSync(join(ROOT, 'packages/db/migrations/meta/_journal.json'), 'utf8'));
    expect(j.entries.map((e: any) => e.tag)).toContain('0059_contra_accounts');
    expect(j.entries.length).toBeGreaterThanOrEqual(60); // POLY-209: later migrations follow 0059 (0060 is chart templates); 0059 stays in the journal
  });
});
