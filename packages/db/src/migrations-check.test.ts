import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { checkFolder, checkSql } from './migrations-check.ts';

// Built from pieces so the repo's own session-SET lint does not read these fixtures as statements.
const S = 'SE' + 'T ';
const checks = (sql: string) => checkSql('f.sql', sql).map((p) => p.check);

test('accepts a definer file that ends on poly_owner', () => {
  expect(checks(`${S}ROLE poly_authz;\nCREATE TABLE t();\n${S}ROLE poly_owner;`)).toEqual([]);
});

test('single-quoted and SESSION targets are read, not skipped', () => {
  expect(checks(`${S}ROLE 'poly_purge';`)).toContain('last-role-not-owner');
  expect(checks(`${S}SESSION ROLE 'evil';`)).toContain('role-target');
  expect(checks(`${S}ROLE "evil";`)).toContain('role-target');
});

test('a target that does not parse is a problem', () => {
  expect(checks(`${S}ROLE (select 1);`)).toContain('role-target');
  expect(checks(`${S}ROLE NONE;`)).toContain('role-target');
});

test("'--' inside a string does not hide a later role switch", () => {
  expect(checks(`SELECT '--'; ${S}ROLE poly_authz;`)).toContain('last-role-not-owner');
});

test('comments are ignored, dollar-quoted bodies are not', () => {
  expect(checks(`-- ${S}ROLE evil\n/* RESET ROLE */ SELECT 1;`)).toEqual([]);
  expect(checks('DO $$ BEGIN RESET ROLE; END $$;')).toContain('reset');
});

// POLY-91 seceng AD4: one column update is not a role switch. The span the scan ignores ends at '='.
const COL = `UPDATE public.membership m ${S}role = r.role WHERE m.user_id = v_uid;`;

test.each([
  ['with an alias', COL],
  ['with AS alias', `UPDATE public.membership AS m ${S}role = r.role;`],
  ['with no alias', `UPDATE public.membership ${S}role = 'viewer';`],
  ['in lower case', `update public.membership m ${S.toLowerCase()}role = r.role;`],
  ['in upper case', `UPDATE PUBLIC.MEMBERSHIP M ${S}ROLE = R.ROLE;`],
  ['across line breaks', `UPDATE\n  public.membership\n  AS\n  m\n  ${S}\n  role\n  = r.role;`],
  ['inside a function body', `CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $fn$ BEGIN ${COL} END $fn$;`],
])('AD4: an update of membership.role passes %s', (_name, sql) => {
  expect(checks(sql)).toEqual([]);
});

test.each([
  ['a bare role setting', `${S}role = 'poly_app';`, 'function-role-clause'],
  ['a role setting with TO', `${S}role TO poly_app;`, 'function-role-clause'],
  ['a function role clause', `CREATE FUNCTION f() RETURNS void LANGUAGE sql ${S}role = poly_app AS $$ SELECT 1 $$;`, 'function-role-clause'],
  ["another table's role column", `UPDATE public.invitation ${S}role = 'viewer';`, 'function-role-clause'],
  ['the TO form on membership', `UPDATE public.membership ${S}role TO 'viewer';`, 'function-role-clause'],
  ['a switch after the equals sign', `UPDATE public.membership ${S}role = (${S}ROLE poly_app);`, 'role-target'],
])('AD4: still refused: %s', (_name, sql, check) => {
  expect(checks(sql)).toContain(check);
});

test('AD4: a switch in the statement after the exempt update is still read', () => {
  const found = checks(`UPDATE public.membership ${S}role = 'x'; ${S}ROLE poly_app;`);
  expect(found).toContain('role-target');
  expect(found).toContain('last-role-not-owner');
});

// POLY-91 seceng AD5: Postgres reads a setting name in any case and quoted, and set_config takes a computed name.
const CFG = 'set_' + 'config';
const USER_SETTING = ['app', 'user_id'].join('.');
test.each([
  `${S}"role" TO poly_app;`,
  `${S}"ROLE" = poly_app;`,
  `${S}SESSION "role" poly_app;`,
  `${S}LOCAL "Role" TO x;`,
  `${S}U&"\\0072ole" TO x;`,
  `${S}SESSION U&"\\0072ole" TO x;`,
  `${S}LOCAL u&"\\0072ole" TO x;`,
  `CREATE FUNCTION f() RETURNS void LANGUAGE sql ${S}"role" = poly_app AS $$ SELECT 1 $$;`,
  `UPDATE public.membership ${S}"role" = 'viewer';`,
  `SELECT ${CFG}('ro' || 'le', 'x', false);`,
  `SELECT ${CFG}(E'role', 'x', false);`,
  `SELECT pg_catalog.${CFG}(v_name, 'x', false);`,
])('AD5: refused: %s', (sql) => {
  expect(checks(sql)).not.toEqual([]);
});

test.each([`UPDATE t ${S}"col" = 1;`, `SELECT pg_catalog.${CFG}('${USER_SETTING}', $1::pg_catalog.text, true);`])('AD5: still passes: %s', (sql) => {
  expect(checks(sql)).toEqual([]);
});

// POLY-91 seceng AD7: the same call under its quoted and qualified names.
test.each([
  `SELECT "${CFG}"('role', 'poly_app', false);`,
  `SELECT pg_catalog.${CFG}('role', 'poly_app', false);`,
  `SELECT "pg_catalog"."${CFG}"('ROLE', 'poly_app', false);`,
  `SELECT pg_catalog . "${CFG.toUpperCase()}" ('role', 'poly_app', false);`,
  `SELECT "${CFG}"(v_name, 'poly_app', false);`,
  `SELECT U&"set\\005fconfig"('role', 'poly_app', false);`,
])('AD7: refused: %s', (sql) => {
  expect(checks(sql)).not.toEqual([]);
});

// The escape character can be chosen by a clause that stands between the name and the parenthesis.
test('AD7: refused: a Unicode-escaped name with its UESCAPE clause', () => {
  expect(checks(`SELECT U&"set!005fconfig" UESCAPE '!' ('role', 'poly_app', false);`)).toContain('set-config-role');
});

test('AD7: still passes: a Unicode-escaped string that is not a call or a qualifier', () => {
  expect(checks(`SELECT 1 AS U&"d!0061ta" UESCAPE '!' FROM t;`)).toEqual([]);
});

test.each([`SELECT pg_catalog.${CFG}('${USER_SETTING}', $1, true);`, `SELECT ${CFG}('${USER_SETTING}', $1, true);`])('AD7: still passes: %s', (sql) => {
  expect(checks(sql)).toEqual([]);
});

test('the migration folder has no problems', () => {
  expect(checkFolder(fileURLToPath(new URL('../migrations', import.meta.url)))).toEqual([]);
});
