// POLY-219: the catalog of 0056 (ruling §2.1–§2.6; seceng preconditions X5b, T15; conditions SC3, SC4, SC10). Read as the superuser.
// Titles end [red if: <wrong build>]. The planted fault of SC3 (a second poly_journal definer that updates draft) is a rolled-back
// transaction inside the test, so the pin is shown to catch it on every run.
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { psql } from './helpers/pg';
import { rowsOf } from './helpers/posting';
import { DEFINERS_BEFORE, NEW_DEFINERS } from './helpers/import-correct';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

const DEFINERS = `SELECT p.proname, p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), ''), p.prosrc
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proowner = 'poly_journal'::regrole AND p.prosecdef ORDER BY 1`;

// The body predicates run in SQL: a multi-line prosrc does not survive psql's row split (backend's run, da98e471).
const BODIES = `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proowner = 'poly_journal'::regrole AND p.prosecdef`;
const MOVERS = `${BODIES} AND p.prosrc ~* 'UPDATE\\s+public\\.draft\\M' ORDER BY 1`;

describe('the poly_journal definers (T15, SC3)', () => {
  it('are exactly the 25 before 0056 plus repoint_import_drafts and check_draft_entry_live, plus 0057\'s route_import_drafts, 0058\'s check_entry_original and 0059\'s ledger_account_contra (30, POLY-215 §2.5) and 0061\'s move_ledger_account (31, POLY-212 §2) and 0068\'s template_treatments (32, POLY-259), each search_path pinned to empty  [red if: a definer added or dropped]', () => {
    const got = rowsOf(db, DEFINERS);
    expect(got.map((r) => r[0]).sort()).toEqual([...DEFINERS_BEFORE, ...NEW_DEFINERS, 'route_import_drafts', 'check_entry_original', 'ledger_account_contra', 'move_ledger_account', 'template_treatments'].sort());
    expect(got).toHaveLength(32);
    for (const [name, , config] of got) expect(config.split(','), name).toContain('search_path=""');
  });
  it('only route_import_drafts has an UPDATE of public.draft in its body (POLY-222 SC3; repoint_import_drafts lost its own); none runs EXECUTE of a string or format()  [red if: a second definer that moves drafts, or repoint kept its UPDATE]', () => {
    expect(rowsOf(db, MOVERS).map((r) => r[0])).toEqual(['route_import_drafts']);
    expect(rowsOf(db, `${BODIES} AND p.prosrc ~* '\\mEXECUTE\\s+(format\\s*\\(|''|\\$|[a-z_]+\\s*(;|\\|\\||USING))' ORDER BY 1`)).toEqual([]);
  });
  it('the planted fault: a second poly_journal definer that updates draft, created and rolled back here, is caught by the same predicate  [shows the pin can fail]', () => {
    const r = psql(`BEGIN;
      CREATE FUNCTION app.qa_planted_mover() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$ BEGIN UPDATE public.draft SET entry_id = entry_id WHERE false; END $f$;
      ALTER FUNCTION app.qa_planted_mover() OWNER TO poly_journal;
      ${MOVERS};
      ROLLBACK;`, db);
    expect(r.ok, r.err).toBe(true);
    expect(r.rows.map((x) => x[0])).toEqual(['qa_planted_mover', 'route_import_drafts']);
  });
  it('poly_journal is NOLOGIN; the one login role that is a member is poly_migrator, by SET ROLE only (INHERIT FALSE, roles.sql C-85), so no login role holds its draft grant by inheritance  [red if: a login role inherits poly_journal]', () => {
    expect(rowsOf(db, `SELECT rolcanlogin::text FROM pg_roles WHERE rolname = 'poly_journal'`)).toEqual([['false']]);
    expect(rowsOf(db, `SELECT pg_get_userbyid(am.member), am.inherit_option::text, am.set_option::text, am.admin_option::text FROM pg_auth_members am
      JOIN pg_roles r ON r.oid = am.member WHERE am.roleid = 'poly_journal'::regrole AND r.rolcanlogin ORDER BY 1`)).toEqual([['poly_migrator', 'false', 'true', 'false']]);
    expect(rowsOf(db, `SELECT rolname FROM pg_roles WHERE rolcanlogin AND NOT rolsuper AND pg_has_role(oid, 'poly_journal', 'USAGE') ORDER BY 1`), 'no login role uses its privileges without SET ROLE').toEqual([]);
    // seceng (SC3 ruling): recursively, no other login role is a member at all, so a nested grant fails too
    expect(rowsOf(db, `SELECT rolname FROM pg_roles WHERE rolcanlogin AND NOT rolsuper AND rolname <> 'poly_migrator' AND pg_has_role(oid, 'poly_journal', 'MEMBER') ORDER BY 1`)).toEqual([]);
  });
});

describe('the triggers of 0056 (§2.2, §2.4, SC11)', () => {
  it('journal_entry_41_import_repoint is a plain (immediate) AFTER INSERT row trigger, ENABLE ALWAYS, calling repoint_import_drafts  [red if: deferred, or set ENABLE (origin only)]', () => {
    expect(rowsOf(db, `SELECT t.tgenabled, (t.tgconstraint <> 0)::text, p.proname, (t.tgtype & 1)::text, (t.tgtype & 2)::text, (t.tgtype & 4)::text
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.journal_entry'::regclass AND t.tgname = 'journal_entry_41_import_repoint'`))
      .toEqual([['A', 'false', 'repoint_import_drafts', '1', '0', '4']]);
    expect(rowsOf(db, `SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = 'journal_entry_41_import_repoint'`)[0]![0])
      .toMatch(/WHEN \(\(\(new\.source_ref = 'import'::text\) AND \(new\.replaces_entry_id IS NOT NULL\)\)\)/);
  });
  it('journal_entry_49_reversed_drafts and draft_49_entry_live are DEFERRABLE INITIALLY DEFERRED constraint triggers, ENABLE ALWAYS, calling check_draft_entry_live  [red if: immediate, or ENABLE]', () => {
    expect(rowsOf(db, `SELECT c.relname, t.tgname, t.tgenabled, t.tgdeferrable::text, t.tginitdeferred::text, p.proname FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname IN ('journal_entry_49_reversed_drafts', 'draft_49_entry_live') ORDER BY 2`))
      .toEqual([['draft', 'draft_49_entry_live', 'A', 'true', 'true', 'check_draft_entry_live'], ['journal_entry', 'journal_entry_49_reversed_drafts', 'A', 'true', 'true', 'check_draft_entry_live']]);
  });
  it('journal_entry_90_append_only stays ENABLE ALWAYS (SC4, the "no third event" premise)  [red if: append-only relaxed]', () => {
    expect(rowsOf(db, `SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'public.journal_entry'::regclass AND tgname = 'journal_entry_90_append_only'`)).toEqual([['A']]);
  });
  it('draft_90_frozen still calls refuse_posted_draft, owned by poly_owner, invoker  [red if: the exception moved into a definer]', () => {
    expect(rowsOf(db, `SELECT p.proname, pg_get_userbyid(p.proowner), p.prosecdef::text FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'draft_90_frozen'`))
      .toEqual([['refuse_posted_draft', 'poly_owner', 'false']]);
  });
});

describe('grants and policies on draft (X5b, SC4, SC10)', () => {
  it('poly_journal holds UPDATE on draft.entry_id only, and no INSERT or DELETE on draft  [red if: a wider grant]', () => {
    expect(rowsOf(db, `SELECT has_column_privilege('poly_journal', 'public.draft', 'entry_id', 'UPDATE')::text, has_column_privilege('poly_journal', 'public.draft', 'memo', 'UPDATE')::text,
      has_table_privilege('poly_journal', 'public.draft', 'INSERT')::text, has_table_privilege('poly_journal', 'public.draft', 'DELETE')::text, has_table_privilege('poly_journal', 'public.draft', 'UPDATE')::text`))
      .toEqual([['true', 'false', 'false', 'false', 'false']]);
    expect(rowsOf(db, `SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.draft'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_journal', 'public.draft', a.attname, 'UPDATE') ORDER BY 1`)).toEqual([['entry_id']]);
  });
  it('poly_app\'s draft grants are unchanged: INSERT (entity_id, raw_transaction_id, memo), UPDATE (memo, entry_id)  [red if: poly_app gains a column]', () => {
    const cols = (priv: string) => rowsOf(db, `SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.draft'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_app', 'public.draft', a.attname, '${priv}') ORDER BY 1`).map((r) => r[0]);
    expect(cols('INSERT')).toEqual(['entity_id', 'memo', 'raw_transaction_id']);
    expect(cols('UPDATE')).toEqual(['entry_id', 'memo']);
  });
  it('draft_journal_update is the only poly_journal UPDATE policy on draft, USING and WITH CHECK true  [red if: a second policy, or one for another role]', () => {
    expect(rowsOf(db, `SELECT policyname, cmd, array_to_string(roles, ','), qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'draft' AND 'poly_journal' = ANY (roles) ORDER BY 1`))
      .toEqual([['draft_journal_select', 'SELECT', 'poly_journal', 'true', ''], ['draft_journal_update', 'UPDATE', 'poly_journal', 'true', 'true']]);
  });
});
