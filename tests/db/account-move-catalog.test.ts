// POLY-212d: what the catalog must say after 0061 (ruling.md §1, §2, §4, §5, §8, §10 Catalog; Addendum 1 MF1, MF2, item 6; seceng-212-read.md SC8).
// Read on a catalog-only clone, so no fixture can hide a pin behind a setup that fails first. Each pin names its mutant, and each SC8 pin has a
// planted twin: the plant is created inside a transaction that is rolled back, and the same predicate must find it (a pin that cannot fail is no pin).
// This file is apart from account-move-guard.test.ts (seceng SC11): the guard file plants a test-only poly_journal writer and drops it in `finally`.
// Red until migration 0061: neither function, the policy nor the grants exist, and the trigger event lists are 0059's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { ROOT, must, psql } from './helpers/pg';

const db = cloneMigrated();
const q = (sql: string) => must(sql, db).rows;
const cols = (role: string, p: string) => q(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.ledger_account'::regclass AND attnum > 0 AND NOT attisdropped
  AND has_column_privilege('${role}', 'public.ledger_account', attname, '${p}') ORDER BY 1`).map((r) => r[0]);
/** Grantees of a privilege on a function other than its owner, PUBLIC named as such. */
const execOf = (sig: string) => q(`SELECT coalesce(string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END, ',' ORDER BY 1), '')
  FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = '${sig}'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner`)[0]![0];
const flat = (s: string) => s.replace(/\s+/g, ' ');

const MOVE = 'app.move_ledger_account(uuid,uuid,uuid,text[])';
const PLAN = 'app.ledger_account_move_plan(uuid,uuid,uuid)';

describe('the writer app.move_ledger_account (§2)', () => {
  // Mutants: an invoker; another owner; an open search_path; EXECUTE left to PUBLIC or given to poly_worker.
  it('is SECURITY DEFINER, owned by poly_journal, search_path empty, EXECUTE held by poly_app alone', () => {
    expect(q(`SELECT prosecdef, pg_get_userbyid(proowner), array_length(proconfig, 1)::text, proconfig[1] FROM pg_proc WHERE oid = '${MOVE}'::regprocedure`))
      .toEqual([['t', 'poly_journal', '1', 'search_path=""']]);
    expect(execOf(MOVE)).toBe('poly_app');
  });
  // Mutant: a different result shape (the route and the preview read these four columns).
  it('returns TABLE (id uuid, depth integer, from_number text, to_number text)', () => {
    expect(q(`SELECT pg_get_function_result('${MOVE}'::regprocedure)`)[0]![0]).toBe('TABLE(id uuid, depth integer, from_number text, to_number text)');
  });
  it('is on the definer allowlist (definers.json) as poly_journal, executed by poly_app', () => {
    const allow = JSON.parse(readFileSync(join(ROOT, 'packages/db/sql/definers.json'), 'utf8')) as { function: string; owner: string; execute: string[] }[];
    const e = allow.filter((a) => a.function.startsWith('app.move_ledger_account('));
    expect(e.map((a) => [a.owner, a.execute])).toEqual([['poly_journal', ['poly_app']]]);
  });
  // Mutant: the deploy gate not told (a restore that lost the function, or its grant, would pass the gate).
  it('gate-check.sql names it in the definer list and in app_execute; the plan in app_execute', () => {
    const g = readFileSync(join(ROOT, 'infra/postgres/gate-check.sql'), 'utf8');
    expect(g).toContain(`('${MOVE}', 'poly_journal', 'poly_app')`);
    const exec = g.slice(g.indexOf('app_execute(sig) AS ('));
    expect(exec).toContain(`('${MOVE}')`);
    expect(exec).toContain(`('${PLAN}')`);
  });
});

describe('the plan app.ledger_account_move_plan (§4)', () => {
  // Mutants: a definer plan (the preview would read past row-level security); VOLATILE; another owner; a grant to PUBLIC.
  it('is SECURITY INVOKER, STABLE, owned by poly_owner, search_path empty, EXECUTE held by poly_app and poly_journal', () => {
    expect(q(`SELECT prosecdef, provolatile, pg_get_userbyid(proowner), array_length(proconfig, 1)::text, proconfig[1] FROM pg_proc WHERE oid = '${PLAN}'::regprocedure`))
      .toEqual([['f', 's', 'poly_owner', '1', 'search_path=""']]);
    expect(execOf(PLAN)).toBe('poly_app,poly_journal');
  });
  it('returns TABLE (id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)', () => {
    expect(q(`SELECT pg_get_function_result('${PLAN}'::regprocedure)`)[0]![0]).toBe('TABLE(id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)');
  });
});

describe('grants (§2 Grants)', () => {
  // Mutants: poly_app gains parent_id, number or nature_class; poly_journal gains a fourth column (class, tax_tag, system_key …).
  it('poly_app UPDATE stays exactly [contra, inactive_at, name]', () => {
    expect(cols('poly_app', 'UPDATE')).toEqual(['contra', 'inactive_at', 'name']);
  });
  it('poly_journal UPDATE is exactly [nature_class, number, parent_id], and it SELECTs number', () => {
    expect(cols('poly_journal', 'UPDATE')).toEqual(['nature_class', 'number', 'parent_id']);
    expect(cols('poly_journal', 'SELECT')).toContain('number');
  });
  // Mutant (seceng F-A): SELECT (name) granted to poly_journal, whose SELECT policy reads every tenant.
  it('poly_journal holds no SELECT on ledger_account.name', () => {
    expect(cols('poly_journal', 'SELECT')).not.toContain('name');
  });
  // Mutant: a table-level UPDATE grant to anyone but the owner (column grants are the whole of it).
  it('no grantee but the owner holds a table-level UPDATE on ledger_account; poly_worker and poly_govern hold no UPDATE column', () => {
    expect(q(`SELECT a.grantee::regrole::text FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'public.ledger_account'::regclass AND a.privilege_type = 'UPDATE' AND a.grantee <> c.relowner`)).toEqual([]);
    expect(cols('poly_worker', 'UPDATE')).toEqual([]);
    expect(cols('poly_govern', 'UPDATE')).toEqual([]);
  });
  it('poly_journal and poly_govern hold no CREATE on schema app after the migration', () => {
    expect(q(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE'), has_schema_privilege('poly_govern', 'app', 'CREATE')`)).toEqual([['f', 'f']]);
  });
});

describe('the policy ledger_account_journal_update (Addendum 1 MF1)', () => {
  const pol = () => q(`SELECT cmd, roles::text, permissive, coalesce(qual, ''), coalesce(with_check, '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ledger_account' AND policyname = 'ledger_account_journal_update'`);
  it('is a permissive FOR UPDATE policy to poly_journal', () => {
    const r = pol();
    expect(r).toHaveLength(1);
    expect(r[0]!.slice(0, 3)).toEqual(['UPDATE', '{poly_journal}', 'PERMISSIVE']);
  });
  // Mutant (MF1): the system filter in USING. FOR UPDATE locks and UPDATEs then skip system targets and descendants silently instead of refusing.
  it('USING is the manager check alone: no system_key or custodial_account_id filter', () => {
    const using = flat(pol()[0]![3]!);
    expect(using).toMatch(/has_role\(entity_id, 'manager'::text\)/);
    expect(using).not.toMatch(/system_key|custodial_account_id/);
  });
  // Mutant: WITH CHECK without the system filter (a write to a system row through the policy would then pass it).
  it('WITH CHECK holds system_key IS NULL, custodial_account_id IS NULL and the manager check', () => {
    const chk = flat(pol()[0]![4]!);
    expect(chk).toMatch(/system_key IS NULL/);
    expect(chk).toMatch(/custodial_account_id IS NULL/);
    expect(chk).toMatch(/has_role\(entity_id, 'manager'::text\)/);
  });
  // Mutant: a second UPDATE policy for poly_journal (permissive policies OR together, so a wider one opens the table).
  it('it is the only UPDATE policy on ledger_account that names poly_journal', () => {
    expect(q(`SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ledger_account' AND cmd IN ('UPDATE', 'ALL') AND 'poly_journal' = ANY (roles)`))
      .toEqual([['ledger_account_journal_update']]);
  });
});

describe('the triggers (§1, §5, §8)', () => {
  const def = (name: string) => q(`SELECT tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND tgname = '${name}' AND NOT tgisinternal`);
  // Mutants: the guard left on INSERT only (a move meets no guard); widened to every column; no longer ENABLE ALWAYS; made a definer.
  it('_30_shape is BEFORE INSERT OR UPDATE OF parent_id, number, nature_class, FOR EACH ROW, ENABLE ALWAYS, on the invoker app.ledger_account_shape()', () => {
    const r = def('ledger_account_30_shape');
    expect(r).toHaveLength(1);
    expect(r[0]![0]).toBe('A');
    expect(r[0]![1]).toMatch(/BEFORE INSERT OR UPDATE OF parent_id, number, nature_class ON public\.ledger_account FOR EACH ROW EXECUTE FUNCTION app\.ledger_account_shape\(\)$/);
    expect(q(`SELECT p.prosecdef FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'ledger_account_30_shape'`)).toEqual([['f']]);
  });
  // Mutant: the audit OF list widened but its WHEN left at 0059's three columns (a move writes no audit row).
  it('_50_audit_account_upd is AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class, ENABLE ALWAYS, and its WHEN names the three new columns', () => {
    const r = def('ledger_account_50_audit_account_upd');
    expect(r[0]![0]).toBe('A');
    const d = r[0]![1]!;
    expect(d).toMatch(/AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class ON public\.ledger_account FOR EACH ROW WHEN/);
    for (const c of ['parent_id', 'number', 'nature_class', 'contra']) expect(d, c).toMatch(new RegExp(`new\\.${c} IS DISTINCT FROM old\\.${c}`, 'i'));
  });
  // Mutant: a new BEFORE UPDATE trigger beside the guards (it could assign a moved column after 30_shape has read it).
  it('the BEFORE UPDATE row triggers are exactly _30_shape, _40_parent_lock, _45_lifecycle, _46_contra, all ENABLE ALWAYS', () => {
    expect(q(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.ledger_account'::regclass AND NOT tgisinternal
      AND (tgtype & 2) <> 0 AND (tgtype & 16) <> 0 AND (tgtype & 1) <> 0 ORDER BY tgname`)).toEqual([
      ['ledger_account_30_shape', 'A'], ['ledger_account_40_parent_lock', 'A'], ['ledger_account_45_lifecycle', 'A'], ['ledger_account_46_contra', 'A']]);
  });
  // Mutants (MF2): F2 built from 0036's body (the system-and-root refusal lost); the nature or tag branch kept (a hand asset under a nature parent stays fixed).
  it('_40_parent_lock\'s body keeps the custodian test on custodial_account_id and the system-and-root refusal, and drops nature_class and tax_tag', () => {
    const src = q(`SELECT replace(prosrc, E'\n', ' ') FROM pg_proc WHERE oid = 'app.refuse_custodial_reparent()'::regprocedure`)[0]![0]!;
    expect(src).toContain('is a custodian sub-account; its parent cannot change');
    expect(src).toMatch(/OLD\.custodial_account_id IS NOT NULL/);
    expect(src).toContain('is a system account; its parent cannot change');
    expect(src).toMatch(/OLD\.system_key IS NOT NULL OR OLD\.parent_id IS NULL/);
    expect(src).not.toMatch(/nature_class/);
    expect(src).not.toMatch(/tax_tag|carries a tax tag/);
    expect(q(`SELECT prosecdef FROM pg_proc WHERE oid = 'app.refuse_custodial_reparent()'::regprocedure`)).toEqual([['f']]);
  });
  // Mutant (§1): a trigger renamed or added, so the drill's DR9 list drifts. The ledger_account entries are 0059's, unchanged.
  it('the drill list LEDGER_TRIGGERS keeps exactly its ledger_account entries', () => {
    const sh = readFileSync(join(ROOT, 'infra/backup/restore-lib.sh'), 'utf8');
    const list = [...sh.matchAll(/^LEDGER_TRIGGERS='([^']*)'/gm)][0]![1]!.split(/\s+/).filter((t) => t.startsWith('public.ledger_account:')).sort();
    expect(list).toEqual([
      'public.ledger_account:ledger_account_05_refuse', 'public.ledger_account:ledger_account_30_shape', 'public.ledger_account:ledger_account_40_parent_lock',
      'public.ledger_account:ledger_account_45_lifecycle', 'public.ledger_account:ledger_account_46_contra@60', 'public.ledger_account:ledger_account_50_audit_account_del',
      'public.ledger_account:ledger_account_50_audit_account_ins', 'public.ledger_account:ledger_account_50_audit_account_upd', 'public.ledger_account:ledger_account_90_append_only',
      'public.ledger_account:ledger_account_91_no_truncate', 'public.ledger_account:ledger_account_95_write_seq_del', 'public.ledger_account:ledger_account_95_write_seq_ins',
      'public.ledger_account:ledger_account_95_write_seq_upd']);
  });
  it('the migration is in the journal: 0061_account_move', () => {
    const j = JSON.parse(readFileSync(join(ROOT, 'packages/db/migrations/meta/_journal.json'), 'utf8'));
    expect(j.entries.map((e: any) => e.tag)).toContain('0061_account_move');
  });
});

// ---------------------------------------------------------------------------------------------------------------------- SC8
// Each predicate is run twice: on the catalog as migrated (must find nothing), and inside BEGIN … ROLLBACK after a plant (must find the plant).
const JOURNAL_FNS = `FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = 'poly_journal'`;
const UPDATE_LA = `p.prosrc ~* 'update[[:space:]]+(only[[:space:]]+)?(public[.])?ledger_account([^_a-z0-9]|$)'`;
const DELETE_LA = `p.prosrc ~* 'delete[[:space:]]+from[[:space:]]+(only[[:space:]]+)?(public[.])?ledger_account([^_a-z0-9]|$)'`;
const DYNAMIC = `p.prosrc ~* '(^|[^_a-z0-9])execute([^_a-z0-9]|$)'`;
const PIN_UPDATE = `SELECT p.proname ${JOURNAL_FNS} AND ${UPDATE_LA} AND p.proname <> 'move_ledger_account' ORDER BY 1`;
const PIN_DELETE = `SELECT p.proname ${JOURNAL_FNS} AND ${DELETE_LA} AND p.proname <> 'remove_ledger_account' ORDER BY 1`;
const PIN_DYNAMIC = `SELECT p.proname ${JOURNAL_FNS} AND ${DYNAMIC} ORDER BY 1`;
const PIN_MEMBERS = `SELECT r.rolname FROM pg_roles r WHERE r.rolcanlogin AND NOT r.rolsuper AND pg_has_role(r.oid, 'poly_journal', 'MEMBER') ORDER BY 1`;
const PIN_ASSIGN = `SELECT DISTINCT p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal AND (t.tgtype & 2) <> 0 AND (t.tgtype & 16) <> 0
    AND p.prosrc ~* '(^|;|begin|then|else|loop)[[:space:]]*new[.](parent_id|number|nature_class)[[:space:]]*:?='
  ORDER BY 1`;
/** The pin's rows after `plant`, inside a transaction that is rolled back. */
const planted = (plant: string, pin: string) => {
  const r = psql(`BEGIN;\n${plant}\n${pin};\nROLLBACK;`, db);
  expect(r.ok, r.err).toBe(true);
  return r.rows;
};
const journalFn = (name: string, body: string) => `CREATE FUNCTION app.${name}(p uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $q$ BEGIN ${body} END $q$;
  ALTER FUNCTION app.${name}(uuid) OWNER TO poly_journal;`;

describe('SC8: the guard\'s reliance on current_user holds', () => {
  it('only move_ledger_account holds an UPDATE of ledger_account among poly_journal functions, and the writer itself is found by the same predicate', () => {
    expect(q(PIN_UPDATE)).toEqual([]);
    expect(q(`SELECT p.proname ${JOURNAL_FNS} AND ${UPDATE_LA} ORDER BY 1`)).toEqual([['move_ledger_account']]);
  });
  // Plants: the forms the pin must see: lower case, ONLY, with and without the schema.
  it.each([
    ['UPDATE public.ledger_account SET number = number WHERE id = p;'],
    ['update ONLY public.ledger_account set number = number where id = p;'],
    ['UPDATE ledger_account SET number = number WHERE id = p;'],
  ])('planted: a poly_journal function holding `%s` is found', (body) => {
    expect(planted(journalFn('qa212_upd', body), PIN_UPDATE)).toEqual([['qa212_upd']]);
  });
  it('only remove_ledger_account holds a DELETE from ledger_account; a planted second one is found', () => {
    expect(q(PIN_DELETE)).toEqual([]);
    expect(planted(journalFn('qa212_del', 'DELETE FROM public.ledger_account WHERE id = p;'), PIN_DELETE)).toEqual([['qa212_del']]);
  });
  // Mutant: a dynamic statement, which no text pin can read.
  it('no poly_journal function holds a dynamic EXECUTE; a planted one is found', () => {
    expect(q(PIN_DYNAMIC)).toEqual([]);
    expect(planted(journalFn('qa212_dyn', `EXECUTE format('UPDATE public.ledger_account SET number = number WHERE id = %L', p);`), PIN_DYNAMIC)).toEqual([['qa212_dyn']]);
  });
  // Mutant: a login role made a member of poly_journal (it could then SET ROLE and pass the guard's current_user test).
  // The twin plants no GRANT: role membership is cluster-wide, and this file runs in the parallel project (membership plants are SERIAL files only).
  // Instead the same predicate, aimed at each login role itself (every role is its own member), must find every login role.
  // poly_migrator holds poly_journal by design (gate-check pins it: 'membership: poly_migrator does not hold poly_journal'); it is the DDL role,
  // which can drop the guard outright. Any other login member is the fault.
  it('no login role but poly_migrator is a member of poly_journal; the predicate finds a member where one exists', () => {
    expect(q(PIN_MEMBERS)).toEqual([['poly_migrator']]);
    const self = q(PIN_MEMBERS.replace(`'poly_journal'`, 'r.oid')).map((r) => r[0]);
    expect(self).toContain('poly_app');
    expect(self).toContain('poly_worker');
  });
  // Mutant: a BEFORE UPDATE trigger that assigns a moved column. UPDATE OF fires on the statement's target list, so the assignment passes 30_shape and the audit.
  it('no BEFORE UPDATE trigger function on ledger_account assigns NEW.parent_id, NEW.number or NEW.nature_class; a planted one is found', () => {
    expect(q(PIN_ASSIGN)).toEqual([]);
    expect(planted(`CREATE FUNCTION app.qa212_assign() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $q$ BEGIN NEW.number := NEW.number || ''; RETURN NEW; END $q$;
      CREATE TRIGGER ledger_account_47_qa212 BEFORE UPDATE OF name ON public.ledger_account FOR EACH ROW EXECUTE FUNCTION app.qa212_assign();`, PIN_ASSIGN)).toEqual([['qa212_assign']]);
  });
});
