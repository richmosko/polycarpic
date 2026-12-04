import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { checkFolder, checkSql } from './migrations-check.ts';

// Built from pieces so the repo's own session-SET lint does not read these fixtures as statements.
const S = 'SE' + 'T ';
const checks = (sql: string) => checkSql('f.sql', sql).map((p) => p.check);
// Refusal inputs the layer lint would read as session SQL live in .sql files outside packages/db/migrations (POLY-131, seceng ruling).
// A missing or emptied file fails here; the tests assert the check name and the message.
const FIXTURES = fileURLToPath(new URL('../fixtures/refused/', import.meta.url));
const fixture = (name: string): string => {
  const text = fs.readFileSync(path.join(FIXTURES, name), 'utf8');
  expect(text.trim().length, `${name} is empty`).toBeGreaterThan(0);
  return text;
};
const problems = (name: string) => checkSql(name, fixture(name));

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
  expect(problems('comments-only.sql')).toEqual([]);
  expect(problems('do-reset-role.sql')).toEqual([{ file: 'do-reset-role.sql', check: 'reset', detail: 'banned statement: RESET ROLE' }]);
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
const ROLE_VIA_FUNCTION = 'a role set through the settings function is banned';
const UNREADABLE_CALL = 'a call or qualifier named by a Unicode escape cannot be read and is banned';
test.each([
  ['quoted-name.sql', ROLE_VIA_FUNCTION],
  ['qualified-name.sql', ROLE_VIA_FUNCTION],
  ['both-quoted.sql', ROLE_VIA_FUNCTION],
  ['spaced-upper.sql', ROLE_VIA_FUNCTION],
  ['computed-name.sql', 'a setting name that is not a plain literal is banned'],
  ['uescape-name.sql', UNREADABLE_CALL],
  ['uescape-clause.sql', UNREADABLE_CALL],
])('AD7: refused: %s', (name, detail) => {
  expect(problems(name)).toEqual([{ file: name, check: 'set-config-role', detail }]);
});

test('AD7: still passes: a Unicode-escaped string that is not a call or a qualifier', () => {
  expect(checks(`SELECT 1 AS U&"d!0061ta" UESCAPE '!' FROM t;`)).toEqual([]);
});

test.each([`SELECT pg_catalog.${CFG}('${USER_SETTING}', $1, true);`, `SELECT ${CFG}('${USER_SETTING}', $1, true);`])('AD7: still passes: %s', (sql) => {
  expect(checks(sql)).toEqual([]);
});

// POLY-134 B5 (91 AD7): an EXECUTE of a built string can name a role switch the scan cannot read. One plain literal passes; one
// applied statement of 0019 is pinned by its exact text. Each case asserts the check id, never "has a problem".
const EX = 'EXE' + 'CUTE';
const dyn = (file: string, sql: string) => checkSql(file, sql).map((p) => p.check) as string[];
const PINNED_STMT = `${EX} pg_catalog.format('ALTER TABLE app.sign_in_record DROP CONSTRAINT %I', c.conname);`;
const in0019 = (body: string) => `DO $do$ BEGIN FOR c IN SELECT 1 LOOP ${body} END LOOP; END $do$;`;

test.each([
  ['a concatenation', `DO $$ BEGIN ${EX} 'SE' || 'T ROLE x'; END $$;`],
  ['a format call', `DO $$ BEGIN ${EX} format('SELECT %I(%L)', 'f', 'x'); END $$;`],
  ['a variable', `DO $$ BEGIN ${EX} v_sql; END $$;`],
  ['a literal with USING', `DO $$ BEGIN ${EX} 'SELECT $1' USING 1; END $$;`],
  ['a literal with INTO', `DO $$ BEGIN ${EX} 'SELECT 1' INTO v; END $$;`],
  ['two literals joined across a line', `DO $$ BEGIN ${EX} 'SE'\n'T ROLE x'; END $$;`],
  ['an E-prefixed literal', `DO $$ BEGIN ${EX} E'SELECT 1'; END $$;`],
  ['a dollar-quoted literal', `DO $$ BEGIN ${EX} $q$SELECT 1$q$; END $$;`],
  ['lower case', `DO $$ BEGIN ${EX.toLowerCase()} 'a' || 'b'; END $$;`],
  ['plain SQL outside a body', `${EX} 'a' || 'b';`],
  ['a literal not closed by a semicolon', `DO $$ BEGIN ${EX} 'SELECT 1' || x; END $$;`],
])('B5: a dynamic EXECUTE is refused as dynamic-execute: %s  [red if: a built EXECUTE passes the scan]', (_n, sql) => {
  expect(dyn('f.sql', sql)).toContain('dynamic-execute');
});

test.each([
  ['a plain literal in a DO body', `DO $$ BEGIN ${EX} 'SELECT 1'; END $$;`],
  ['a literal with a doubled quote', `DO $$ BEGIN ${EX} 'SELECT ''x'''; END $$;`],
  ['GRANT ... EXECUTE ON', `GRANT ${EX} ON FUNCTION f() TO poly_app;`],
  ['a trigger EXECUTE FUNCTION', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} FUNCTION f();`],
  ['EXECUTE PROCEDURE', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} PROCEDURE f();`],
  ['the word in a comment', `-- ${EX} 'a' || 'b'\n/* ${EX} v */ SELECT 1;`],
])('B5: still passes: %s  [red if: a permitted form is refused]', (_n, sql) => {
  expect(dyn('f.sql', sql)).not.toContain('dynamic-execute');
});

test('B5: a literal holding a role switch is still read by the role checks  [red if: the literal is skipped]', () => {
  const c = dyn('f.sql', `DO $$ BEGIN ${EX} '${S}ROLE evil'; END $$;`);
  expect(c).toContain('role-target');
  expect(c).not.toContain('dynamic-execute');
});

test('B5: the pinned statement passes in 0019_step_up.sql only  [red if: the pin is not exact]', () => {
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT))).not.toContain('dynamic-execute');
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT.replace(/ /g, '\n   ')))).not.toContain('dynamic-execute');
  expect(dyn('0020_other.sql', in0019(PINNED_STMT))).toContain('dynamic-execute');
});

test.each([
  ['another table', PINNED_STMT.replace('sign_in_record DROP', 'other DROP')],
  ['another argument', PINNED_STMT.replace('c.conname', 'c.other')],
  ['one more character', PINNED_STMT.replace('%I', '%I ')],
  ['a case change', PINNED_STMT.replace('DROP', 'drop')],
  ['a second expression before the semicolon', PINNED_STMT.replace(');', ') || x;')],
  ['no schema on the call', PINNED_STMT.replace('pg_catalog.format', 'format')],
])('B5: a variant of the pinned statement inside 0019 is refused: %s  [red if: the pin is a prefix or pattern match]', (_n, stmt) => {
  expect(dyn('0019_step_up.sql', in0019(stmt))).toContain('dynamic-execute');
});

// seceng Addendum 1 (E1, E2): the pin is spent once per file, and compares case, quoting and qualifier exactly.
test('B5 E1: the pinned statement twice in 0019 is refused, once  [red if: the pin exempts every copy]', () => {
  const twice = dyn('0019_step_up.sql', in0019(`${PINNED_STMT}\n    ${PINNED_STMT}`));
  expect(twice.filter((c) => c === 'dynamic-execute')).toHaveLength(1);
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT)).filter((c) => c === 'dynamic-execute')).toHaveLength(0);
});

test('B5 E2: the pinned text in another case is refused  [red if: the pin compare ignores case]', () => {
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT.toLowerCase()))).toContain('dynamic-execute');
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT.replace('pg_catalog', 'PG_CATALOG')))).toContain('dynamic-execute');
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT.replace('pg_catalog', '"pg_catalog"')))).toContain('dynamic-execute');
});

test('B5 E2: a comment inside the pinned statement is removed before the compare  [red if: comments are compared]', () => {
  expect(dyn('0019_step_up.sql', in0019(PINNED_STMT.replace('EXECUTE pg_catalog', 'EXECUTE /* x */ pg_catalog')))).not.toContain('dynamic-execute');
});

// POLY-134 verdict V1: FUNCTION and PROCEDURE are unreserved, so `EXECUTE function;` can run a variable of that name.
test.each([
  ['a variable named function', `DO $$ DECLARE function text := 'SE' || 'T ROLE x'; BEGIN ${EX} function; END $$;`],
  ['a variable named procedure', `DO $$ DECLARE procedure text := 'SE' || 'T ROLE x'; BEGIN ${EX} procedure; END $$;`],
  ['function in a concatenation', `DO $$ BEGIN ${EX} function || ''; END $$;`],
  ['FUNCTION in upper case, no name', `DO $$ BEGIN ${EX} FUNCTION; END $$;`],
])('V1: %s is refused as dynamic-execute  [red if: the trigger exemption needs no name and (]', (_n, sql) => {
  expect(dyn('f.sql', sql)).toContain('dynamic-execute');
});

test.each([
  ['a plain name', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} FUNCTION f();`],
  ['a schema-qualified name', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} FUNCTION app.f();`],
  ['a quoted name', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} FUNCTION "app"."f g"();`],
  ['a name before a space and (', `CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW ${EX} PROCEDURE app.f ('a');`],
])('V1: the trigger form still passes: %s  [red if: a real trigger is refused]', (_n, sql) => {
  expect(dyn('f.sql', sql)).not.toContain('dynamic-execute');
});

test('the migration folder has no problems', () => {
  expect(checkFolder(fileURLToPath(new URL('../migrations', import.meta.url)))).toEqual([]);
});
