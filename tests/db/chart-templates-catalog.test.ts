// POLY-209d: the catalog of migration 0060 (ruling §1.1, §1.4 to §1.6, §1.8; seceng-209-read.md W2, W3, W4; T6). Every refusal asserts its
// SQLSTATE and message, and each guard has a case it admits. Titles end [red if: <mutation>].
// Red before the build: entity.chart_template, the new tags and the three-argument apply_chart_template do not exist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROOT, must } from './helpers/pg';
import { ID, fail, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { definerGaps, loadAllow } from './helpers/definers';
import { NEW_TAGS, TPL_COUNT, createAs, tplName } from './helpers/chart-templates';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const rows = (sql: string) => must(sql, f.db).rows;
const val = (sql: string) => rows(sql)[0]![0]!;
const TABLES = ['chart_template', 'chart_template_account', 'chart_template_for_type'] as const;
const NON_OWNER_LOGINS = ['poly_app', 'poly_worker', 'poly_backup', 'poly_operator', 'poly_auth'];
const APPLY3 = 'app.apply_chart_template(uuid,text,text)';
/** A raw entity INSERT as poly_app in the owner's session (the product's own grant path), with `extra` columns. */
const insertEntity = (name: string, extra: Record<string, string>) => f.tenant(O, (tx) => f.q(tx,
  `INSERT INTO public.entity (type_id, name, tax_classification${Object.keys(extra).map((k) => `, ${k}`).join('')})
   VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), $1, 'trust_grantor'${Object.keys(extra).map((_, i) => `, $${i + 2}`).join('')})`,
  [name, ...Object.values(extra)]));

describe('§1.1: the 17 new tax tags', () => {
  it('every new code is in tax_tag with its group: 16 in investment_expense, section_1231 in income [red if: a code is missing or in another group]', () => {
    const got = Object.fromEntries(rows(`SELECT code, chart_group FROM public.tax_tag WHERE code IN (${Object.keys(NEW_TAGS).map((c) => `'${c}'`).join(', ')})`).map((r) => [r[0]!, r[1]!]));
    expect(got).toEqual(NEW_TAGS);
  });
});

describe('T6 / W2: entity.chart_template (§1.4)', () => {
  it('the column is text NULL with a foreign key to chart_template(key) and CHECK chart_template_not_base [red if: the column, the FK or the CHECK is missing]', () => {
    expect(rows(`SELECT data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'entity' AND column_name = 'chart_template'`)).toEqual([['text', 'YES']]);
    expect(rows(`SELECT confrelid::regclass::text, (SELECT attname FROM pg_attribute WHERE attrelid = c.confrelid AND attnum = c.confkey[1]) FROM pg_constraint c
      WHERE c.conrelid = 'public.entity'::regclass AND c.contype = 'f' AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.entity'::regclass AND attname = 'chart_template')]`)).toEqual([['chart_template', 'key']]);
    expect(val(`SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.entity'::regclass AND contype = 'c' AND conname = 'chart_template_not_base'`)).toBe('1');
  });
  it('positive: as poly_app, INSERT … chart_template = \'trust\' passes and seeds the Trust template [red if: the INSERT grant on the column is missing]', async () => {
    const name = tplName('qa-raw-trust');
    await insertEntity(name, { chart_template: 'trust' });
    const e = val(`SELECT id FROM public.entity WHERE name = '${name}'`);
    expect(val(`SELECT chart_template FROM public.entity WHERE id = '${e}'`)).toBe('trust');
    expect(Number(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL`))).toBe(TPL_COUNT.trust);
  });
  it('as poly_app, INSERT … chart_template = \'base\' is refused 23514 on chart_template_not_base, nothing written [red if: the CHECK is dropped]', async () => {
    const name = tplName('qa-raw-base');
    const r = await fail(insertEntity(name, { chart_template: 'base' }));
    expect([r.code, r.message, r.constraint]).toEqual(['23514', 'new row for relation "entity" violates check constraint "chart_template_not_base"', 'chart_template_not_base']);
    expect(val(`SELECT count(*) FROM public.entity WHERE name = '${name}'`)).toBe('0');
  });
  it('as poly_app, INSERT … chart_template = \'nope\' is refused 23503 by the foreign key, nothing written [red if: the FK is dropped]', async () => {
    const name = tplName('qa-raw-nope');
    const r = await fail(insertEntity(name, { chart_template: 'nope' }));
    expect(r.code).toBe('23503');
    expect(r.message).toMatch(/^insert or update on table "entity" violates foreign key constraint "[a-z0-9_]+"$/);
    expect(val(`SELECT count(*) FROM public.entity WHERE name = '${name}'`)).toBe('0');
  });
  it('as poly_app, UPDATE entity SET chart_template on its own entity is refused 42501, the value unchanged [red if: UPDATE is granted on the column]', async () => {
    const e = await createAs(f, O, 'trust', { template: 'trust' });
    const r = await fail(f.tenant(O, (tx) => f.q(tx, `UPDATE public.entity SET chart_template = 'corporation' WHERE id = $1`, [e])));
    expect([r.code, r.message]).toEqual(['42501', 'permission denied for table entity']);
    expect(val(`SELECT chart_template FROM public.entity WHERE id = '${e}'`)).toBe('trust');
  });
  it('catalog: no role but the table owner holds UPDATE on entity.chart_template; poly_app holds INSERT on it [red if: any login role, or PUBLIC, gets UPDATE]', () => {
    for (const role of NON_OWNER_LOGINS) expect(val(`SELECT has_column_privilege('${role}', 'public.entity', 'chart_template', 'UPDATE')`), role).toBe('f');
    expect(val(`SELECT has_column_privilege('poly_app', 'public.entity', 'chart_template', 'INSERT')`)).toBe('t');
    const holders = rows(`SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END
      FROM pg_attribute t, aclexplode(t.attacl) a WHERE t.attrelid = 'public.entity'::regclass AND t.attname = 'chart_template' AND a.privilege_type = 'UPDATE'
      UNION SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END
      FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = 'public.entity'::regclass AND a.privilege_type = 'UPDATE' AND a.grantee <> c.relowner`).map((r) => r[0]);
    expect(holders).toEqual([]);
  });
});

describe('W3: the three template tables are read-only system data for every login role (§1.5)', () => {
  it.each(TABLES)('%s: poly_app holds SELECT and nothing else; no login role holds INSERT, UPDATE, DELETE or TRUNCATE [red if: a write grant]', (t) => {
    expect(val(`SELECT has_table_privilege('poly_app', 'public.${t}', 'SELECT')`)).toBe('t');
    for (const role of NON_OWNER_LOGINS) for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      expect(val(`SELECT has_table_privilege('${role}', 'public.${t}', '${p}')`), `${role} ${p}`).toBe('f');
    }
    expect(rows(`SELECT DISTINCT a.privilege_type FROM pg_attribute x, aclexplode(x.attacl) a WHERE x.attrelid = 'public.${t}'::regclass AND a.grantee = 'poly_app'::regrole`)).toEqual([]);
  });
  it.each(TABLES)('%s: every poly_app policy is FOR SELECT, and at least one exists [red if: an ALL, INSERT, UPDATE or DELETE policy]', (t) => {
    const cmds = rows(`SELECT cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = '${t}' AND (roles @> ARRAY['poly_app']::name[] OR roles @> ARRAY['public']::name[])`).map((r) => r[0]);
    expect(cmds.length).toBeGreaterThan(0);
    expect(cmds.every((c) => c === 'SELECT'), cmds.join()).toBe(true);
  });
  it('positive: poly_app in a session reads every row of the three tables [red if: the SELECT grant or policy is missing]', async () => {
    for (const t of TABLES) {
      const all = Number(val(`SELECT count(*) FROM public.${t}`));
      const got = await f.tenant(O, (tx) => f.q(tx, `SELECT count(*)::int AS n FROM public.${t}`));
      expect(got[0].n, t).toBe(all);
    }
  });
  it('as poly_app, INSERT into chart_template_account is refused 42501 [red if: the write path is open]', async () => {
    const r = await fail(f.tenant(O, (tx) => f.q(tx, `INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES ('trust', '6070', 'x', '6000', 'expense', 'debit', 'charitable')`)));
    expect([r.code, r.message]).toEqual(['42501', 'permission denied for table chart_template_account']);
  });
});

describe('W4: app.apply_chart_template(uuid, text, text) (§1.6, §1.8)', () => {
  it('definer, owner poly_journal, search_path \'\', EXECUTE held by its owner only (poly_app, poly_owner and PUBLIC by name) [red if: EXECUTE is left with poly_app or poly_owner, or the path is not pinned]', () => {
    expect(rows(`SELECT p.prosecdef, pg_get_userbyid(p.proowner), ('search_path=""' = ANY (coalesce(p.proconfig, '{}'))) FROM pg_proc p WHERE p.oid = to_regprocedure('${APPLY3}')`)).toEqual([['t', 'poly_journal', 't']]);
    for (const role of ['poly_app', 'poly_owner']) expect(val(`SELECT has_function_privilege('${role}', '${APPLY3}', 'EXECUTE')`), role).toBe('f');
    expect(val(`SELECT count(*) FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('${APPLY3}') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner`)).toBe('0');
  });
  it('the two-argument signature is gone [red if: the old function is left beside the new one]', () => {
    expect(val(`SELECT to_regprocedure('app.apply_chart_template(uuid,text)') IS NULL`)).toBe('t');
  });
  it('as poly_app, SELECT app.apply_chart_template(<own entity>, \'trust\') is refused 42501 [red if: poly_app can run the definer]', async () => {
    const e = await createAs(f, O, 'holding');
    const r = await fail(f.tenant(O, (tx) => f.q(tx, `SELECT app.apply_chart_template($1, 'trust')`, [e])));
    expect([r.code, r.message]).toEqual(['42501', 'permission denied for function apply_chart_template']);
    expect(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL`)).toBe('0');
  });
  it('gate-check.sql and definers.json name the new signature, not the old [red if: a standing list keeps the two-argument form]', () => {
    const gate = readFileSync(join(ROOT, 'infra/postgres/gate-check.sql'), 'utf8');
    expect(gate).toContain(`('${APPLY3}', 'poly_journal')`);
    expect(gate).not.toContain(`'app.apply_chart_template(uuid,text)'`);
    const allow = loadAllow().filter((a) => a.function.startsWith('app.apply_chart_template('));
    expect(allow).toEqual([{ function: 'app.apply_chart_template(p_entity uuid, p_template text, p_names text)', owner: 'poly_journal', execute: [] }]);
    expect(definerGaps(f.db).filter((g) => g.includes('apply_chart_template'))).toEqual([]);
  });
});
