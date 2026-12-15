// POLY-223: the catalog of 0058 (ruling §2.1–§2.5, §2.7, A1.1, A1.5, A1.7; seceng SC1, SC2, SC3, SC9). Read as the superuser. The writer's body is
// read against 0042's (SC1: only E1, the originals block and the inserted constant change). Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { one, rowsOf } from './helpers/posting';

let db: string;
beforeAll(() => { db = cloneMigrated(); });

const T = 'public.journal_entry_original';
const mig = (f: string) => readFileSync(new URL(`../../packages/db/migrations/${f}`, import.meta.url), 'utf8');

describe('the link table (ruling §2.1)', () => {
  it('columns entity_id, entry_id, original_id, all uuid NOT NULL, nothing else  [red if: a column added or nullable]', () => {
    expect(rowsOf(db, `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'journal_entry_original' ORDER BY ordinal_position`))
      .toEqual([['entity_id', 'uuid', 'NO'], ['entry_id', 'uuid', 'NO'], ['original_id', 'uuid', 'NO']]);
  });
  it('PK (entry_id, original_id), UNIQUE (original_id), CHECK journal_entry_original_not_self, two FKs to journal_entry (entity_id, id)  [red if: UNIQUE (original_id) missing (an original combined twice), or an FK on id alone]', () => {
    const cons = rowsOf(db, `SELECT conname, contype::text, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = '${T}'::regclass AND contype IN ('c', 'f', 'p', 'u') ORDER BY conname`); // 't' is the deferred _49_count trigger's constraint, read with the triggers
    expect(cons.map((c) => [c[1], c[2]]).sort()).toEqual([
      ['c', 'CHECK ((entry_id <> original_id))'],
      ['f', 'FOREIGN KEY (entity_id, entry_id) REFERENCES journal_entry(entity_id, id)'],
      ['f', 'FOREIGN KEY (entity_id, original_id) REFERENCES journal_entry(entity_id, id)'],
      ['p', 'PRIMARY KEY (entry_id, original_id)'],
      ['u', 'UNIQUE (original_id)'],
    ].sort());
    expect(cons.find((c) => c[1] === 'c')![0]).toBe('journal_entry_original_not_self');
    expect(cons.find((c) => c[1] === 'u')![0]).toBe('journal_entry_original_original_id_key');
  });
  it('RLS enabled and forced; owner poly_owner  [red if: FORCE missing]', () => {
    expect(rowsOf(db, `SELECT relrowsecurity::text, relforcerowsecurity::text, pg_get_userbyid(relowner) FROM pg_class WHERE oid = '${T}'::regclass`)).toEqual([['true', 'true', 'poly_owner']]);
  });
  it('grants: poly_app SELECT, INSERT; poly_journal, poly_verify SELECT; poly_purge SELECT, DELETE; no UPDATE for anyone  [red if: poly_app may UPDATE or DELETE]', () => {
    expect(rowsOf(db, `SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'journal_entry_original' AND grantee <> 'poly_owner' GROUP BY grantee ORDER BY grantee`))
      .toEqual([['poly_app', 'INSERT,SELECT'], ['poly_journal', 'SELECT'], ['poly_purge', 'DELETE,SELECT'], ['poly_verify', 'SELECT']]);
  });
  it('the policies: poly_app SELECT visible_entities and INSERT has_role manager; poly_journal, poly_verify, poly_purge SELECT true; poly_purge DELETE true  [red if: the INSERT check is not the manager role]', () => {
    const p = rowsOf(db, `SELECT array_to_string(roles, ','), cmd, coalesce(qual, ''), coalesce(with_check, '') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'journal_entry_original' ORDER BY 1, 2`);
    expect(p.map((r) => `${r[0]} ${r[1]}`)).toEqual(['poly_app INSERT', 'poly_app SELECT', 'poly_journal SELECT', 'poly_purge DELETE', 'poly_purge SELECT', 'poly_verify SELECT']);
    const by = (role: string, cmd: string) => p.filter((r) => r[0] === role && r[1] === cmd);
    expect(by('poly_app', 'SELECT')[0]?.[2]).toMatch(/entity_id = ANY \(\(?\s*(SELECT )?app\.visible_entities\(\)/);
    expect(by('poly_app', 'INSERT')[0]?.[3]).toMatch(/app\.has_role\(entity_id, 'manager'/);
    for (const r of ['poly_journal', 'poly_verify', 'poly_purge']) expect(by(r, 'SELECT')[0]?.[2], r).toBe('true');
    expect(by('poly_purge', 'DELETE')[0]?.[2]).toBe('true');
  });
});

describe('the link table\'s triggers and check function (ruling §2.2; A1.5; SC9)', () => {
  it('its eight triggers, every one ENABLE ALWAYS  [red if: a trigger missing or ENABLE (skipped in replica mode)]', () => {
    expect(rowsOf(db, `SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = '${T}'::regclass AND NOT tgisinternal ORDER BY tgname`)).toEqual([
      ['journal_entry_original_05_refuse', 'A'], ['journal_entry_original_15_check', 'A'], ['journal_entry_original_49_count', 'A'],
      ['journal_entry_original_90_append_only', 'A'], ['journal_entry_original_91_no_truncate', 'A'],
      ['journal_entry_original_95_write_seq_del', 'A'], ['journal_entry_original_95_write_seq_ins', 'A'], ['journal_entry_original_95_write_seq_upd', 'A'],
    ]);
  });
  it('_49_count is a constraint trigger, DEFERRABLE INITIALLY DEFERRED; _15_check is BEFORE INSERT; both call app.check_entry_original()  [red if: the count checked at insert]', () => {
    expect(rowsOf(db, `SELECT t.tgname, t.tgconstraint <> 0, t.tgdeferrable::text, t.tginitdeferred::text, p.proname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = '${T}'::regclass AND t.tgname IN ('journal_entry_original_15_check', 'journal_entry_original_49_count') ORDER BY 1`))
      .toEqual([['journal_entry_original_15_check', 'f', 'false', 'false', 'check_entry_original'], ['journal_entry_original_49_count', 't', 'true', 'true', 'check_entry_original']]);
  });
  it('app.check_entry_original(): poly_journal definer, search_path="", EXECUTE for no one (not PUBLIC)  [red if: callable by poly_app]', () => {
    expect(rowsOf(db, `SELECT pg_get_userbyid(proowner), prosecdef::text, array_to_string(proconfig, ',') FROM pg_proc WHERE oid = 'app.check_entry_original()'::regprocedure`))
      .toEqual([['poly_journal', 'true', 'search_path=""']]);
    expect(rowsOf(db, `SELECT r.rolname FROM pg_roles r WHERE has_function_privilege(r.oid, 'app.check_entry_original()', 'EXECUTE') AND r.rolname IN ('poly_app', 'poly_worker', 'poly_verify', 'poly_purge', 'public')`)).toEqual([]);
    expect(one(db, `SELECT coalesce(array_to_string(proacl, ','), '') FROM pg_proc WHERE oid = 'app.check_entry_original()'::regprocedure`)).not.toMatch(/(^|,)=X/);
  });
  it('A1.5: its source refuses an original written in this transaction', () => {
    expect(one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.check_entry_original()'::regprocedure`)).toContain('was written in this transaction and cannot be combined');
  });
});

describe('X2 and the mover widened (ruling §2.3, §2.4)', () => {
  it('refuse_posted_draft: 0056\'s body with only the replaces clause widened to the link row  [red if: X2 widened to any import entry]', () => {
    const src = one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.refuse_posted_draft()'::regprocedure`).replace(/\s+/g, ' ');
    expect(src).toMatch(/r\.replaces_entry_id = OLD\.entry_id ?OR EXISTS \(SELECT 1 FROM public\.journal_entry_original o WHERE o\.entity_id = OLD\.entity_id AND o\.entry_id = r\.id AND o\.original_id = OLD\.entry_id\)/);
    expect(src).toContain('a posted draft is frozen');
  });
  it('exactly one poly_journal definer holds UPDATE on public.draft, and it is route_import_drafts (0057, kept)', () => {
    expect(rowsOf(db, `SELECT p.proname FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = 'poly_journal' AND p.prosecdef AND p.prosrc ~* 'UPDATE\\s+public\\.draft' ORDER BY 1`)).toEqual([['route_import_drafts']]);
  });
  it('the mover\'s combine text is present; its signature, owner and poly_app EXECUTE are 0057\'s', () => {
    expect(rowsOf(db, `SELECT pg_get_function_result(oid), pg_get_userbyid(proowner), prosecdef::text, has_function_privilege('poly_app', oid, 'EXECUTE')::text FROM pg_proc WHERE oid = 'app.route_import_drafts(uuid, uuid[])'::regprocedure`))
      .toEqual([['integer', 'poly_journal', 'true', 'true']]);
    expect(one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.route_import_drafts(uuid, uuid[])'::regprocedure`)).toContain('a draft named is not a draft of an entry journal entry % combines');
  });
});

describe('chain version 2 (ruling §2.5; SC1, SC2, SC3)', () => {
  const writer = () => one(db, `SELECT prosrc FROM pg_proc WHERE oid = 'app.chain_entry()'::regprocedure`);
  it('chain_entry: poly_journal definer, search_path=""; it inserts version 2 and never 1  [red if: the insert constant left at 1]', () => {
    expect(rowsOf(db, `SELECT pg_get_userbyid(proowner), prosecdef::text, (array_to_string(proconfig, ',') LIKE 'search_path=""%')::text FROM pg_proc WHERE oid = 'app.chain_entry()'::regprocedure`))
      .toEqual([['poly_journal', 'true', 'true']]);
    const src = writer();
    expect(src).toMatch(/VALUES \(v_entry\.entity_id, v_entry\.journal_number, v_entry\.id, v_head_hash, v_hash, 2\)/);
    expect(src).not.toMatch(/v_hash, 1\)/);
  });
  it('SC1: every line of 0042\'s writer body, but E1, the hash and the insert, is in the new body in the same order  [red if: a v1 field reworded in the rewrite]', () => {
    const m42 = mig('0042_ledger_chain_rules.sql');
    const start = m42.indexOf('CREATE FUNCTION app.chain_entry()');
    const body = m42.slice(m42.indexOf('AS $fn$', start) + 7, m42.indexOf('$fn$;', start + 10));
    const changed = (l: string) => l === "'1'," || l.startsWith('v_hash := ') || l.startsWith('VALUES (v_entry.entity_id') || l === 'DECLARE';
    const want = body.split('\n').map((l) => l.trim()).filter((l) => l && !changed(l) && !l.startsWith('--'));
    const have = writer().split('\n').map((l) => l.trim());
    let at = 0;
    for (const l of want) {
      const k = have.indexOf(l, at);
      expect(k, `0042 line kept in order: ${l}`).toBeGreaterThanOrEqual(0);
      at = k + 1;
    }
    expect(writer()).toMatch(/'2',/);
  });
  it('SC2, A1.1: the writer reads the originals from the link table by the entry\'s entity, ordered by original_id (uuid) or COLLATE "C"  [red if: ORDER BY removed or text under the default collation]', () => {
    const src = writer();
    expect(src).toMatch(/public\.journal_entry_original/);
    expect(src).toMatch(/entity_id = v_entry\.entity_id/);
    const orders = [...src.matchAll(/ORDER BY\s+([^,)\n]*original_id[^,)\n]*)/gi)].map((m) => m[1]!.trim());
    expect(orders.length).toBeGreaterThanOrEqual(1);
    for (const o of orders) expect(o).toMatch(/^([a-z_0-9]+\.)?original_id(\s+ASC)?$|COLLATE\s+"C"/i);
  });
  it('SC3: journal_chain_10_version BEFORE INSERT, ENABLE ALWAYS, on app.chain_version_guard() (invoker, poly_owner, search_path="")  [red if: the guard missing or skipped in replica mode]', () => {
    expect(rowsOf(db, `SELECT t.tgenabled, p.proname, pg_get_userbyid(p.proowner), p.prosecdef::text, array_to_string(p.proconfig, ',') FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.journal_chain'::regclass AND t.tgname = 'journal_chain_10_version'`)).toEqual([['A', 'chain_version_guard', 'poly_owner', 'false', 'search_path=""']]);
    expect(one(db, `SELECT (tgtype & 2 = 2 AND tgtype & 4 = 4)::text FROM pg_trigger WHERE tgname = 'journal_chain_10_version'`), 'BEFORE INSERT').toBe('true');
  });
});

describe('verify_chain and recheck_export re-created, owners and grants unchanged (ruling §2.6)', () => {
  it('owners, definer flags and settings as before; poly_worker EXECUTE on verify_chain', () => {
    expect(rowsOf(db, `SELECT p.proname, pg_get_userbyid(p.proowner), p.prosecdef::text FROM pg_proc p WHERE p.oid IN ('app.verify_chain(uuid)'::regprocedure, 'app.recheck_export(uuid,bigint,text)'::regprocedure) ORDER BY 1`))
      .toEqual([['recheck_export', 'poly_verify', 'true'], ['verify_chain', 'poly_verify', 'true']]);
    expect(one(db, `SELECT has_function_privilege('poly_worker', 'app.verify_chain(uuid)', 'EXECUTE')::text`)).toBe('true');
  });
});
