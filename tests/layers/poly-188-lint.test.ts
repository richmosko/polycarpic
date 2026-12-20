// POLY-188 red tests (seceng ruling process/cairn/reviews/POLY-188/ruling.md @ ec820ce56), lint half, no container.
// F8: a dynamic EXECUTE is refused by poly/no-session-set in both modes, read at a statement start only (12 anchors); three permitted forms.
// F3: mode 'all' also tests the folded text of each outermost `+` expression, and every literal alone as before.
// F11: a template slot directly before SET no longer hides it.
// Exemption: layers.json dynamicExecuteExempt names two exact paths, lifted from the EXECUTE check alone.
// Every case goes through the real eslint config. Refusal plants carry no SET, so they fail only for the rule under test.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const RULE = 'poly/no-session-set';
const EXEC_MSG =
  "Dynamic EXECUTE is refused (SECURITY A-39): an EXECUTE must take one plain '…' literal followed by ;, so this lint can read the statement.";
const SET_MSG = 'Session-level SET is refused (ARCH §3.3, SECURITY A-39); use SET LOCAL inside the transaction.';
const SCS_MSG =
  'Session-level SET is refused (ARCH §3.3, SECURITY A-39): standard_conforming_strings must not be changed, it changes how this lint reads quotes.';
const EXEMPT = ['packages/db/src/migrations-check.ts', 'packages/db/src/migrations-check.test.ts'];

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: root });
});
async function messages(code: string, vpath: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath: join(root, vpath) });
  return res.messages.filter((m) => m.ruleId === RULE).map((m) => m.message);
}
// A template literal whose text is s; `${x}` in s stays a real slot (the rows below write slots on purpose).
const tpl = (s: string) => '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`';
const ALL = 'packages/db/src/q.ts'; // mode 'all'
const SQL = 'packages/ledger/src/q.ts'; // mode 'sql'
const PRE = 'const x = 1, s = 2, q = 3, v_sql = 4, tbl = 5, v = 6, r = 7;\ndeclare const sql: any;\n';
// Mode 'all' reads every string; mode 'sql' reads the sql tag and sql.raw's argument. Both shapes run in mode 'sql'.
const runners: [string, (s: string) => Promise<string[]>][] = [
  ['all, template', (s) => messages(`${PRE}export const a = ${tpl(s)};\n`, ALL)],
  ['sql, sql tag', (s) => messages(`${PRE}export const a = sql${tpl(s)};\n`, SQL)],
  ['sql, sql.raw', (s) => messages(`${PRE}export const a = sql.raw(${tpl(s)});\n`, SQL)],
];
// Refused for the EXECUTE rule alone: at least one report, and every report is the EXECUTE text (no SET report: the plant is clean).
const execOnly = (m: string[]) => {
  expect(m.length).toBeGreaterThan(0);
  for (const x of m) expect(x).toBe(EXEC_MSG);
};
const F = "format('SET search_path TO evil')";

describe.each(runners)('F8 (%s)', (_mode, run) => {
  const refused: [string, string][] = [
    ['1. format()', `DO $$ BEGIN EXECUTE ${F}; END $$`],
    ['1. pg_catalog.format()', `DO $$ BEGIN EXECUTE pg_catalog.${F}; END $$`],
    ['2. a string concatenated in the SQL', `DO $$ BEGIN EXECUTE 'SE' || 'T ROLE x'; END $$`],
    ['3. a parenthesised string', `DO $$ BEGIN EXECUTE ('SET ROLE x'); END $$`],
    ['4. a variable', `DO $$ BEGIN EXECUTE v_sql; END $$`],
    ['5. an escape-string literal', `DO $$ BEGIN EXECUTE E'\\x53ET ROLE x'; END $$`],
    ['5. a dollar-quoted literal', `DO $$ BEGIN EXECUTE $q$SELECT 1$q$; END $$`],
    ['6. a literal then USING', `DO $$ BEGIN EXECUTE 'SELECT $1' USING v; END $$`],
    ['6. a literal then INTO', `DO $$ BEGIN EXECUTE 'SELECT 1' INTO r; END $$`],
    ['6. a literal then || x', `DO $$ BEGIN EXECUTE 'SELECT ' || x; END $$`],
    ['7. two adjacent literals', `DO $$ BEGIN EXECUTE 'SE'\n'T ROLE x'; END $$`],
    ['8. a literal holding a template slot', "DO $$ BEGIN EXECUTE '${s}'; END $$"],
    ['9. nothing readable after EXECUTE (end of text)', 'DO $$ BEGIN EXECUTE '],
    ['lower case', `do $$ begin execute format('set search_path to evil'); end $$`],
    ['mixed case', `Do $$ Begin Execute Format('Set search_path To evil'); End $$`],
    ['a comment between the anchor and EXECUTE', `x BEGIN /* c */ EXECUTE ${F}`],
    ['a line comment between the anchor and EXECUTE', `x BEGIN -- c\nEXECUTE ${F}`],
  ];
  // One row per ruled anchor (12; the dollar tag as $$ and $tag$), each with form 1 directly after it.
  const anchors: [string, string][] = [
    ['start of text', `EXECUTE ${F}`],
    ['after ;', `SELECT 1; EXECUTE ${F}`],
    ['after a template slot', '${x}EXECUTE ' + F],
    ['BEGIN', `x BEGIN EXECUTE ${F}`],
    ['THEN', `IF a THEN EXECUTE ${F}`],
    ['ELSE', `x ELSE EXECUTE ${F}`],
    ['LOOP', `x LOOP EXECUTE ${F}`],
    ['DO', `x DO EXECUTE ${F}`],
    ['an opening $$', `x $$EXECUTE ${F}`],
    ['an opening $tag$', `x $body$ EXECUTE ${F}`],
    ['IN (FOR r IN EXECUTE)', `FOR r IN EXECUTE ${F} LOOP NULL; END LOOP`],
    ['QUERY (RETURN QUERY EXECUTE)', `x RETURN QUERY EXECUTE ${F}`],
    ['FOR (OPEN c FOR EXECUTE)', `x OPEN c FOR EXECUTE ${F}`],
  ];
  const pass: [string, string][] = [
    ['one plain literal then ;', `DO $$ BEGIN EXECUTE 'SELECT 1'; END $$`],
    ["one plain literal holding '' then ;", `DO $$ BEGIN EXECUTE 'SELECT ''x'''; END $$`],
    ['GRANT EXECUTE ON', 'GRANT EXECUTE ON FUNCTION f() TO r'],
    ['EXECUTE ON at a statement start (a GRANT built in parts)', 'EXECUTE ON FUNCTION f() TO r'],
    ['EXECUTE FUNCTION in a trigger', 'CREATE TRIGGER t AFTER INSERT ON x FOR EACH ROW EXECUTE FUNCTION f()'],
    ['EXECUTE PROCEDURE, qualified', 'EXECUTE PROCEDURE app.f()'],
    ['prose: failed to execute', 'the query failed to execute'],
    ['the check id dynamic-execute', 'dynamic-execute'],
    ['EXECUTE format() inside a line comment', `-- EXECUTE ${F}\nSELECT 1`],
    ['EXECUTE format() inside a block comment', `SELECT 1 /* BEGIN EXECUTE ${F} */`],
    ['EXECUTE not at a statement start', `SELECT 'a' AS execute_format, x.execute FROM t x`],
  ];
  it.each(refused)('refuses: %s', async (_n, s) => {
    execOnly(await run(s));
  });
  it.each(anchors)('refuses at the anchor: %s', async (_n, s) => {
    execOnly(await run(s));
  });
  it.each(pass)('passes: %s', async (_n, s) => {
    expect(await run(s)).toEqual([]);
  });
  it('is reported in addition to a SET report on the same text, not instead of it', async () => {
    const m = await run(`SET ROLE x; EXECUTE ${F}`);
    expect(m).toContain(EXEC_MSG);
    expect(m).toContain(SET_MSG);
  });
  it('the existing SET text is unchanged (positive control for the plants above)', async () => {
    expect(await run('SET search_path TO evil')).toEqual([SET_MSG]);
  });
});

describe('F8 mode boundaries', () => {
  it("mode 'sql' does not read a non-SQL string", async () => {
    expect(await messages(`export const s = 'EXECUTE ${F.replace(/'/g, "\\'")}';\n`, SQL)).toEqual([]);
  });
  it("mode 'all' reads the same string", async () => {
    execOnly(await messages(`export const s = 'EXECUTE ${F.replace(/'/g, "\\'")}';\n`, ALL));
  });
  it("mode 'all' reads a single-quoted literal that ends after EXECUTE (form 9, each literal read alone)", async () => {
    execOnly(await messages(`declare const q: string;\nexport const s = 'DO $$ BEGIN EXECUTE ' + q;\n`, ALL));
  });
  it("mode 'sql' refuses form 9 in sql.raw's folded argument", async () => {
    execOnly(await messages(`declare const sql: any, q: string;\nexport const s = sql.raw('DO $$ BEGIN EXECUTE ' + q);\n`, SQL));
  });
  it("mode 'all' covers packages/auth", async () => {
    execOnly(await messages(`export const s = ${tpl(`EXECUTE ${F}`)};\n`, 'packages/auth/src/q.ts'));
  });
});

describe("F3: mode 'all' folds an outermost + expression (packages/db)", () => {
  const run = (expr: string) => messages(`declare const x: string;\nexport const a = ${expr};\n`, ALL);
  it('refuses a SET hidden by a comment marker split across two literals', async () => {
    expect(await run(`"SELECT '" + "-- '; SET role x"`)).toContain(SET_MSG);
  });
  it('refuses SET split across two literals after ;', async () => {
    expect(await run(`'SELECT 1; SET ' + 'search_path TO x'`)).toContain(SET_MSG);
  });
  it('refuses SET split across three literals (nested + is folded at the outermost node)', async () => {
    expect(await run(`'SELECT 1; ' + 'SE' + 'T role x'`)).toContain(SET_MSG);
  });
  it('refuses EXECUTE split across two literals (the fold reaches the EXECUTE check too)', async () => {
    execOnly(await run(`'DO $$ BEGIN EXE' + 'CUTE format(1); END $$'`));
  });
  it('reports once, on the outermost + only (an inner + that would also refuse is not reported again)', async () => {
    expect(await run(`'SELECT 1; SET ' + 'role x' + ' -- tail'`)).toEqual([SET_MSG]);
  });
  it("passes a GRANT built from two literals, the second starting with EXECUTE ON (each literal is read alone)", async () => {
    expect(await run(`'GRANT ' + 'EXECUTE ON FUNCTION f() TO r'`)).toEqual([]);
  });
  it('passes a plain split statement', async () => {
    expect(await run(`'SELECT 1 ' + 'FROM t'`)).toEqual([]);
  });
  it('still tests each literal alone: a slot between parts cannot hide the last literal behind a comment', async () => {
    expect(await run(`'-- ' + x + 'SET role y'`)).toContain(SET_MSG);
  });
  it('refuses a three-part fold with a non-literal middle when the last literal holds a SET at a statement start', async () => {
    expect(await run(`'SELECT ' + x + '; SET role y'`)).toContain(SET_MSG);
  });
});

describe('F11: a template slot directly before SET no longer hides it', () => {
  const PLANT = '${x}SET search_path TO evil';
  it("mode 'sql': sql`${x}SET …`", async () => {
    expect(await messages(`${PRE}export const a = sql${tpl(PLANT)};\n`, SQL)).toEqual([SET_MSG]);
  });
  it("mode 'sql': sql.raw(`${x}SET …`)", async () => {
    expect(await messages(`${PRE}export const a = sql.raw(${tpl(PLANT)});\n`, SQL)).toEqual([SET_MSG]);
  });
  it("mode 'all': a plain template `${x}SET …`", async () => {
    expect(await messages(`${PRE}export const a = ${tpl(PLANT)};\n`, ALL)).toEqual([SET_MSG]);
  });
  it('passes a slot before SET LOCAL (positive)', async () => {
    expect(await messages(`${PRE}export const a = ${tpl('${x}SET LOCAL search_path TO app')};\n`, ALL)).toEqual([]);
  });
});

// Reissued ruling §3 @ 61434834d: after a slot only session-only forms are read; a slot then SET name = value is the stated limit.
describe.each(runners)('F11 rows (%s)', (_mode, run) => {
  const refused: [string, string][] = [
    ['a quoted name TO', '${x} SET "search_path" TO evil'],
    ['a dotted name TO', '${x} SET my.opt TO 1'],
    ['SET SCHEMA', "${x} SET SCHEMA 'e'"],
    ['SET TIME ZONE', "${x} SET TIME ZONE 'UTC'"],
    ['RESET ALL', '${x} RESET ALL'],
    ['SET LOCAL ROLE', '${x} SET LOCAL ROLE r'],
    ['SET ROLE', '${x} SET ROLE poly_owner'],
    ['SET SESSION AUTHORIZATION', '${x} SET SESSION AUTHORIZATION r'],
    ['SET NAMES', "${x} SET NAMES 'UTF8'"],
    ['SET SEED', '${x} SET SEED 0.5'],
    ['SET XML OPTION', '${x} SET XML OPTION DOCUMENT'],
    ['no space after the slot', '${x}SET search_path TO evil'],
  ];
  const pass: [string, string][] = [
    ["an UPDATE's SET clause", 'UPDATE ${tbl} SET x = 1, y = ${v}'],
    ['SET total = 1', '${x} SET total = 1'],
    ['SET (a, b) = (1, 2)', '${x} SET (a, b) = (1, 2)'],
    ['SET "to" = 1', '${x} SET "to" = 1'],
    ['names that start like TO', '${x} SET schema_name = 1, tozone = 2'],
    ['names that start like ROLE and SESSION', '${x} SET roles = 1, sessions = 2'],
    ['SET role = a slot (a column named role)', '${x} SET role = ${r}'],
    ['SET session = 1', '${x} SET session = 1'],
    ['SET LOCAL search_path TO (transaction-scoped)', '${x} SET LOCAL search_path TO a'],
  ];
  it.each(refused)('refuses after a slot: %s', async (_n, s) => {
    expect(await run(s)).toEqual([SET_MSG]);
  });
  it.each(pass)('passes after a slot: %s', async (_n, s) => {
    expect(await run(s)).toEqual([]);
  });
});

describe('dynamicExecuteExempt: two exact paths, EXECUTE check only', () => {
  const layers = JSON.parse(readFileSync(join(root, 'layers.json'), 'utf8'));
  let generateConfig: (l: unknown, o: { root: string }) => { name?: string; files?: string[]; rules?: Record<string, unknown> }[];
  beforeAll(async () => {
    ({ generateConfig } = await import(pathToFileURL(join(root, 'scripts/layers/generate.mjs')).href));
  });
  const withList = (list: string[]) => ({ ...layers, dynamicExecuteExempt: list });
  const ruleOpts = (b: { rules?: Record<string, unknown> }) => {
    const r = b.rules?.[RULE];
    return Array.isArray(r) ? (r[1] as Record<string, unknown> | undefined) : undefined;
  };

  it('layers.json lists exactly the two ruled paths (adding an entry is a SECURITY change)', () => {
    expect(layers.dynamicExecuteExempt).toEqual(EXEMPT);
  });
  it('each exempt path exists', () => {
    for (const p of EXEMPT) expect(existsSync(join(root, p)), p).toBe(true);
  });
  it("the generated config has exactly one block with dynamicExecute: false, named poly/dynamic-execute-exempt, mode 'all', files equal the list", () => {
    const cfg = generateConfig(layers, { root });
    const off = cfg.filter((b) => ruleOpts(b)?.dynamicExecute === false);
    expect(off).toHaveLength(1);
    const [b] = off;
    expect(b.name).toBe('poly/dynamic-execute-exempt');
    expect(b.files).toEqual(EXEMPT);
    expect(b.rules?.[RULE]).toEqual([2, { mode: 'all', dynamicExecute: false }]);
    const at = (n: string) => cfg.findIndex((x) => x.name === n);
    expect(at('poly/restrictions/db')).toBeGreaterThanOrEqual(0);
    expect(at('poly/dynamic-execute-exempt')).toBeGreaterThan(at('poly/restrictions/db'));
  });
  it('the exempt block comes after every restrictions block, so a later package block cannot override it', () => {
    const cfg = generateConfig(layers, { root });
    const ex = cfg.findIndex((x) => x.name === 'poly/dynamic-execute-exempt');
    const last = Math.max(...cfg.map((x, i) => (x.name?.startsWith('poly/restrictions/') ? i : -1)));
    expect(last).toBeGreaterThan(0);
    expect(ex).toBeGreaterThan(last);
  });
  it('an exact packages/auth entry is honoured: a dynamic EXECUTE there is admitted, and a SET still refused', async () => {
    const p = 'packages/auth/src/x.ts';
    const lint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: generateConfig(withList([...EXEMPT, p]), { root }) as never });
    const msgs = async (code: string) =>
      (await lint.lintText(code, { filePath: join(root, p) }))[0].messages.filter((m) => m.ruleId === RULE).map((m) => m.message);
    expect(await msgs(`export const a = ${tpl(`EXECUTE ${F}`)};\n`)).toEqual([]);
    expect(await msgs(`export const a = 'SET search_path TO evil';\n`)).toEqual([SET_MSG]);
  });
  it('no other block sets dynamicExecute at all', () => {
    const cfg = generateConfig(layers, { root });
    const named = cfg.filter((b) => ruleOpts(b) && 'dynamicExecute' in ruleOpts(b)!);
    expect(named.map((b) => b.name)).toEqual(['poly/dynamic-execute-exempt']);
  });
  describe.each(EXEMPT)('in %s', (p) => {
    it('a dynamic EXECUTE is admitted (positive: the exemption works)', async () => {
      expect(await messages(`export const a = ${tpl(`EXECUTE ${F}`)};\n`, p)).toEqual([]);
    });
    it('a session SET is still refused', async () => {
      expect(await messages(`export const a = 'SET search_path TO evil';\n`, p)).toEqual([SET_MSG]);
    });
    it('set_config(…, false) is still refused', async () => {
      expect(await messages(`export const a = "SELECT set_config('a', 'b', false)";\n`, p)).toEqual([SET_MSG]);
    });
    it('standard_conforming_strings is still refused', async () => {
      expect(await messages(`export const a = 'SET standard_conforming_strings = off';\n`, p)).toEqual([SCS_MSG]);
    });
  });
  it('a dynamic EXECUTE in another packages/db file is refused', async () => {
    execOnly(await messages(`export const a = ${tpl(`EXECUTE ${F}`)};\n`, 'packages/db/src/other.ts'));
  });
  it('a dynamic EXECUTE in a sibling with a similar name is refused', async () => {
    execOnly(await messages(`export const a = ${tpl(`EXECUTE ${F}`)};\n`, 'packages/db/src/migrations-check.extra.ts'));
  });

  // Ruling addendum 1: form first, then scope; <e> is JSON.stringify(entry).
  const formMsg = (e: unknown) =>
    `layers.json dynamicExecuteExempt: ${JSON.stringify(e)} is not an exact repo-relative path (no glob, no backslash, no leading /, no . or .. or empty segment).`;
  const scopeMsg = (e: unknown) => `layers.json dynamicExecuteExempt: ${JSON.stringify(e)} is outside packages/db/ and packages/auth/.`;
  const throwsWith = (entry: unknown, msg: string) => {
    let got: unknown;
    try {
      generateConfig(withList([...EXEMPT, entry as string]), { root });
    } catch (e) {
      got = e;
    }
    expect(got, 'generate did not throw').toBeInstanceOf(Error);
    expect((got as Error).message).toBe(msg);
  };
  it.each(['*', '?', '[', ']', '{', '}', '!'])('generate refuses an entry holding the glob character %s', (c) => {
    const e = `packages/db/src/a${c}b.ts`;
    throwsWith(e, formMsg(e));
  });
  it.each([
    ['a backslash', 'packages/db/src\\x.ts'],
    ['a leading /', '/packages/db/src/x.ts'],
    ['a .. segment', 'packages/db/../ledger/src/x.ts'],
    ['a . segment', 'packages/db/./src/x.ts'],
    ['a ./ prefix', './packages/db/src/x.ts'],
    ['an empty segment', 'packages/db//src/x.ts'],
    ['an empty string', ''],
    ['a glob outside the scope (form is checked first)', 'apps/**/x.ts'],
  ])('generate refuses the form: %s', (_n, e) => {
    throwsWith(e, formMsg(e));
  });
  it.each([[42], [null], [['packages/db/src/x.ts']]])('generate refuses a non-string entry %j', (e) => {
    throwsWith(e, formMsg(e));
  });
  it.each([
    ['another package', 'packages/ledger/src/x.ts'],
    ['an app', 'apps/web/src/x.ts'],
    ['a prefix without the slash', 'packages/dbx/src/x.ts'],
    ['the package dir itself, no trailing slash', 'packages/db'],
  ])('generate refuses an entry outside packages/db/ and packages/auth/: %s', (_n, e) => {
    throwsWith(e, scopeMsg(e));
  });
  it('generate admits an exact packages/auth/ path (positive)', () => {
    expect(() => generateConfig(withList([...EXEMPT, 'packages/auth/src/x.ts']), { root })).not.toThrow();
  });
});
