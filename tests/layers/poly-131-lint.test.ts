// POLY-131 red tests, lint half (no container): S4 (set_config argument split), W1 (SET after a PL/pgSQL keyword), W2 (sql.raw
// with a concatenation), W3 (set_config of role / session_authorization), and the HTML-injection rule poly/no-html-sink
// (SECURITY C-41, H-1 to H-7). Every case goes through the real eslint config. Refusals assert the rule id and the message.
// The lexer cases (S6) live in sql-lexer.test.ts, fed by fixtures/sql-lexer-cases.json; nothing lexical is repeated here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: root });
});
async function messages(code: string, vpath: string, rule: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath: join(root, vpath) });
  // an inline directive naming a rule that does not exist is reported under that rule id ("Definition for rule ... not found"): not the rule firing
  return res.messages.filter((m) => m.ruleId === rule && !/Definition for rule/.test(m.message)).map((m) => m.message);
}
const tpl = (s: string) => '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
const SET_MSG = /Session-level SET is refused/;
const EXEC_MSG =
  "Dynamic EXECUTE is refused (SECURITY A-39): an EXECUTE must take one plain '…' literal followed by ;, so this lint can read the statement.";

describe('S4: set_config arguments are split at the top level (mode all, packages/db)', () => {
  const run = (sqlText: string) => messages(`const a = 1, b = 2;\nexport const q = ${tpl(sqlText)};\n`, 'packages/db/src/q.ts', 'poly/no-session-set');
  const pass: [string, string][] = [
    ['a call in the third-argument position', `SELECT set_config('a', coalesce(x, ''), true)`],
    ['context.ts text, two calls', `SELECT set_config($1, $2, true), set_config($3, $4, true)`],
    ['qualified', `SELECT pg_catalog.set_config('a', 'b', true)`],
    ['a comma inside a string', `SELECT set_config('a', 'x,y', true)`],
    ['a close parenthesis inside a string', `SELECT set_config('a', ')', true)`],
    ['nested parentheses in the second argument', `SELECT set_config('a', f(x, (y)), true)`],
    ['quoted true', `SELECT set_config('a', 'b', 'TRUE')`],
    ['comments around the third argument', `SELECT set_config('a', 'b', /* c */ true /* d */)`],
    ['a hole in the second argument', 'SELECT set_config(\'a\', ${b}, true)'],
    ['an escape string with a comma and paren', `SELECT set_config('a', E'x\\',)', true)`],
    ['a dollar-quoted second argument', `SELECT set_config('a', $q$x,)$q$, true)`],
  ];
  const fail: [string, string][] = [
    ['false after a nested call', `SELECT set_config('a', coalesce(x, ''), false)`],
    ['a comma inside a string, third is false', `SELECT set_config('a', 'x,y', false)`],
    ['the true is inside a nested call (two top-level arguments)', `SELECT set_config('a', f(x, y, true))`],
    ['a hole as the third argument', 'SELECT set_config(\'a\', \'b\', ${b})'],
    ['a parameter', `SELECT set_config('a', 'b', $3)`],
    ['a column', `SELECT set_config('a', 'b', t.c)`],
    ['true cast', `SELECT set_config('a', 'b', true::bool)`],
    ['NOT false', `SELECT set_config('a', 'b', NOT false)`],
    ['dollar-quoted true', `SELECT set_config('a', 'b', $$true$$)`],
    ['a missing argument', `SELECT set_config('a', 'b')`],
    ['a fourth argument', `SELECT set_config('a', 'b', true, 1)`],
    ['an unbalanced call', `SELECT set_config('a', 'b', true`],
    ['the inner call of a nested pair is false', `SELECT set_config('a', set_config('b', 'x', false), true)`],
    ['schema-qualified, false', `SELECT pg_catalog.set_config('a', 'b', false)`],
    ['quoted name, false', `SELECT "set_config"('a', 'b', false)`],
    ['qualified and quoted name, false', `SELECT pg_catalog."set_config"('a', 'b', false)`],
    ['a unicode-escape function name is refused outright', `SELECT U&"set_config"('a', 'b', true)`],
    ['the call follows a hidden comment marker in a dollar string', `SELECT $x$--$x$, set_config('a', 'b', false)`],
  ];
  it.each(pass)('passes: %s', async (_n, s) => {
    expect(await run(s)).toEqual([]);
  });
  it.each(fail)('refuses: %s', async (_n, s) => {
    const m = await run(s);
    expect(m.length).toBeGreaterThan(0);
    for (const x of m) expect(x).toMatch(SET_MSG);
  });
  // POLY-131 B1 / seceng: a dollar tag longer than the old 4096-character window, inside set_config's arguments. A bounded tag search
  // misses it and splits the arguments inside the body, so a real false third argument can read as true (and a real true as false).
  const longTag = (total: number) => '$' + 'a'.repeat(total - 2) + '$';
  describe.each([4094, 4095, 4096, 4097, 5000, 20000])('a dollar tag of %i characters in the second argument', (total) => {
    const t = longTag(total);
    it('a false third argument is refused whatever the tag length', async () => {
      const m = await run(`SELECT set_config('a', ${t}x, true)${t}, false)`);
      expect(m.length).toBeGreaterThan(0);
      for (const x of m) expect(x).toMatch(SET_MSG);
    });
    it('a true third argument still passes (positive)', async () => {
      expect(await run(`SELECT set_config('a', ${t}x, false)${t}, true)`)).toEqual([]);
    });
  });
  it('mode sql: the same two forms behave the same inside a sql tag', async () => {
    const f = (s: string) => messages(`import { sql } from 'drizzle-orm';\nexport const q = sql${tpl(s)};\n`, 'packages/ledger/src/q.ts', 'poly/no-session-set');
    expect(await f(`SELECT set_config('a', coalesce(x, ''), true)`)).toEqual([]);
    expect((await f(`SELECT set_config('a', f(x, y, true))`)).length).toBeGreaterThan(0);
  });
  it('positive: context.ts and the operator actor line are still clean', async () => {
    for (const f of ['packages/db/src/context.ts']) expect(await messages(readFileSync(join(root, f), 'utf8'), f, 'poly/no-session-set'), f).toEqual([]);
  });
});

describe('W1: a session-level SET after BEGIN, THEN, ELSE, LOOP or DO inside a body', () => {
  const run = (s: string) => messages(`export const q = ${tpl(s)};\n`, 'packages/db/src/q.ts', 'poly/no-session-set');
  it.each([
    ['BEGIN', `DO $$ BEGIN SET search_path TO evil; END $$`],
    ['BEGIN with a role', `DO $$ BEGIN SET ROLE evil; END $$`],
    ['THEN', `DO $$ BEGIN IF a THEN SET search_path TO evil; END IF; END $$`],
    ['ELSE', `DO $$ BEGIN IF a THEN NULL; ELSE RESET ALL; END IF; END $$`],
    ['LOOP', `DO $$ BEGIN LOOP SET search_path TO evil; END LOOP; END $$`],
    ['lowercase', `do $$ begin set search_path to evil; end $$`],
    ['F2: EXECUTE of a quoted SET', `DO $$ BEGIN EXECUTE 'SET search_path TO evil'; END $$`],
    ['F2: EXECUTE of an E string SET', `DO $$ BEGIN EXECUTE E'SET search_path TO evil'; END $$`],
    ['F2: EXECUTE of a dollar-quoted SET', `DO $$ BEGIN EXECUTE $q$SET search_path TO evil$q$; END $$`],
    ['F2: lowercase execute', `do $$ begin execute 'reset all'; end $$`],
    ['F2: a function body that starts with SET', `CREATE FUNCTION f() RETURNS void AS $$ SET search_path TO evil $$ LANGUAGE sql`],
    ['F2: a tagged function body that starts with SET', `CREATE FUNCTION f() RETURNS void AS $b$ SET ROLE evil $b$ LANGUAGE sql`],
  ])('refuses after %s', async (_n, s) => {
    const m = await run(s);
    // POLY-188 F8: an EXECUTE of an E or dollar-quoted string also carries the Dynamic EXECUTE report; the SET report must be there.
    expect(m.some((x) => SET_MSG.test(x)), m.join(' | ')).toBe(true);
    for (const x of m) expect(SET_MSG.test(x) || x === EXEC_MSG, x).toBe(true);
  });
  it('refuses F2: EXECUTE of a prepared name (POLY-188 F8 form 4, a variable), with the Dynamic EXECUTE text alone', async () => {
    expect(await run('EXECUTE stmt')).toEqual([EXEC_MSG]);
  });
  it.each([
    ['ON CONFLICT DO UPDATE SET', `INSERT INTO t VALUES (1) ON CONFLICT (a) DO UPDATE SET x = 1`],
    ['CASE THEN/ELSE without a SET statement', `UPDATE t SET x = CASE WHEN a THEN 1 ELSE 2 END`],
    ['an identifier that starts like a keyword', `SELECT begin_date, then_set FROM t`],
    ['SET LOCAL after BEGIN', `DO $$ BEGIN SET LOCAL search_path TO x; END $$`],
    ['F2: EXECUTE of a string that is not a SET', `DO $$ BEGIN EXECUTE 'SELECT 1'; END $$`],
    ['F2: EXECUTE of an UPDATE with SET inside', `DO $$ BEGIN EXECUTE 'UPDATE t SET x = 1'; END $$`],
    ['F2: a function body that does not start with SET', `CREATE FUNCTION f() RETURNS void AS $$ SELECT 1 $$ LANGUAGE sql`],
    ['a table named like a keyword', `UPDATE t_loop SET x = 1`],
    ['a table that ends in do', `UPDATE ledger_do SET x = 1`],
  ])('passes: %s', async (_n, s) => {
    expect(await run(s)).toEqual([]);
  });
});

describe('W2: sql.raw and its siblings with a concatenation of literals (mode sql)', () => {
  const run = (code: string) => messages(`export const q = ${code};\n`, 'packages/ledger/src/q.ts', 'poly/no-session-set');
  it.each([
    [`sql.raw('SET ' + 'search_path TO evil')`],
    [`db.execute('RE' + 'SET ALL')`],
    [`db.query('SET ' + 'ROLE evil')`],
    [`sql.raw('SET search_path TO ' + schema)`],
    [`sql.unsafe('SE' + 'T ' + 'ROLE evil')`],
  ])('refuses %s', async (c) => {
    const m = await run(c);
    expect(m.length).toBeGreaterThan(0);
    for (const x of m) expect(x).toMatch(SET_MSG);
  });
  it.each([[`sql.raw('SELECT 1' + ' FROM t')`], [`sql.raw('UPDATE t ' + 'SET x = 1')`], [`db.query('SELECT ' + name)`], [`db.query(prefix + ' SET x = 1')`]])('passes %s', async (c) => {
    expect(await run(c)).toEqual([]);
  });
});

describe('W3: set_config of role or session_authorization', () => {
  const run = (s: string) => messages(`export const q = ${tpl(s)};\n`, 'packages/db/src/q.ts', 'poly/no-session-set');
  it.each([
    [`SELECT set_config('role', $1, true)`],
    [`SELECT set_config('ROLE', $1, true)`],
    [`SELECT set_config('session_authorization', $1, true)`],
    [`SELECT pg_catalog.set_config('role', 'x', true)`],
  ])('refuses %s', async (s) => {
    const m = await run(s);
    expect(m.length).toBeGreaterThan(0);
    for (const x of m) expect(x).toMatch(SET_MSG);
  });
  it.each([[`SELECT set_config('app.role', $1, true)`], [`SELECT set_config('poly.client_ip', $1, true)`]])('passes %s', async (s) => {
    expect(await run(s)).toEqual([]);
  });
});

describe('poly/no-html-sink (C-41): every form, in .ts, .js, .mjs and .svelte, not liftable', () => {
  const RULE = 'poly/no-html-sink';
  const MSG = /C-41/;
  const forms: [string, string][] = [
    ['assign innerHTML', `el.innerHTML = x;`],
    ['assign outerHTML', `el.outerHTML = x;`],
    ['assign a string key', `el['innerHTML'] = x;`],
    ['computed concatenation key', `el['inner' + 'HTML'] = x;`],
    ['computed concat() key', `el['inner'.concat('HTML')] = x;`],
    ['template-literal key', 'el[`innerHTML`] = x;'],
    ['Object.assign with innerHTML', `Object.assign(el, { innerHTML: x });`],
    ['Object.assign with shorthand innerHTML', `const innerHTML = x; Object.assign(el, { innerHTML });`],
    ['Object.assign with a computed folded key', `Object.assign(el, { ['inner' + 'HTML']: x });`],
    ['Object.assign with outerHTML', `Object.assign(el, { outerHTML: x });`],
    ['Object.defineProperty innerHTML', `Object.defineProperty(el, 'innerHTML', { value: x });`],
    ['Reflect.set innerHTML', `Reflect.set(el, 'innerHTML', x);`],
    ['srcdoc property', `el.srcdoc = x;`],
    ['srcdoc attribute', `el.setAttribute('srcdoc', x);`],
    ['insertAdjacentHTML', `el.insertAdjacentHTML('beforeend', x);`],
    ['createContextualFragment', `range.createContextualFragment(x);`],
    ['setHTMLUnsafe', `el.setHTMLUnsafe(x);`],
    ['document.write', `document.write(x);`],
    ['document.writeln', `document.writeln(x);`],
    ['window.document.write', `window.document.write(x);`],
    ['globalThis.document.write', `globalThis.document.write(x);`],
    ['self.document.writeln', `self.document.writeln(x);`],
    ['self.document["write"]', `self.document['write'](x);`],
    ['alias of document', `const d = document; d.write(x);`],
    ['destructured write', `const { write } = document; write(x);`],
    ['F4: document taken from window by destructuring', `const { document: d } = window; d.write(x);`],
    ['F4: a sink name destructured with a rename', `const { insertAdjacentHTML: f } = el; f.call(el, 'beforeend', x);`],
    ['F4: a sink name destructured plainly', `const { setHTMLUnsafe } = el; setHTMLUnsafe.call(el, x);`],
    ['F4: writeln destructured', `const { writeln } = document; writeln(x);`],
    ['F7: ownerDocument destructured with a rename', `const { ownerDocument: d } = el; d.write(x);`],
    ['F7: contentDocument destructured', `const { contentDocument } = frame; void contentDocument;`],
    ['F4: ownerDocument.write', `el.ownerDocument.write(x);`],
    ['F4: contentDocument.write', `frame.contentDocument.write(x);`],
    ['F4: document.open().write', `document.open().write(x);`],
  ];
  const body = (snippet: string, ext: string) =>
    ext === 'svelte' ? `<script lang="ts">\n  declare const el: any, x: string, range: any, frame: any;\n  function f() { ${snippet} }\n</script>\n` : `declare const el: any, x: string, range: any, frame: any;\nexport function f() { ${snippet} }\n`;
  const jsBody = (snippet: string) => `export function f(el, x, range) { ${snippet} }\n`;
  const places: [string, string][] = [
    ['.ts in apps/web/src/lib', 'apps/web/src/lib/x.ts'],
    ['.ts in a library package', 'packages/ledger/src/x.ts'],
    ['.svelte in apps/web routes', 'apps/web/src/routes/x.svelte'],
    ['.svelte in packages/ui', 'packages/ui/src/X.svelte'],
  ];
  describe.each(places)('%s', (_label, vpath) => {
    it.each(forms)('refuses: %s', async (_n, snippet) => {
      const m = await messages(body(snippet, vpath.endsWith('.svelte') ? 'svelte' : 'ts'), vpath, RULE);
      expect(m.length, snippet).toBeGreaterThan(0);
      for (const x of m) expect(x).toMatch(MSG);
    });
  });
  it.each([['.js', 'apps/web/src/lib/x.js'], ['.mjs', 'apps/web/src/lib/x.mjs']])('refuses the folded-key and Object.assign forms in %s', async (_e, vpath) => {
    for (const snippet of [`el['inner' + 'HTML'] = x;`, `Object.assign(el, { innerHTML: x });`, `window.document.write(x);`]) {
      const m = await messages(jsBody(snippet), vpath, RULE);
      expect(m.length, `${vpath}: ${snippet}`).toBeGreaterThan(0);
    }
  });

  it.each([
    ['disable-next-line of the rule', `// eslint-disable-next-line poly/no-html-sink\nel.innerHTML = x;`],
    ['disable-next-line no-restricted-syntax', `// eslint-disable-next-line no-restricted-syntax\nel.innerHTML = x;`],
    ['a block disable of everything', `/* eslint-disable */\nel['inner' + 'HTML'] = x;`],
    ['a line disable on the same line', `Object.assign(el, { innerHTML: x }); // eslint-disable-line`],
    ['an inline config turning the rule off', `/* eslint poly/no-html-sink: 0 */\nwindow.document.write(x);`],
  ])('a disable comment does not lift it: %s', async (_n, snippet) => {
    for (const [vpath, ext] of [['apps/web/src/lib/x.ts', 'ts'], ['apps/web/src/routes/x.svelte', 'svelte']] as const) {
      const code = ext === 'svelte' ? `<script lang="ts">\n  declare const el: any, x: string;\n  function f() {\n${snippet}\n  }\n</script>\n` : `declare const el: any, x: string;\nexport function f() {\n${snippet}\n}\n`;
      const m = await messages(code, vpath, RULE);
      expect(m.length, vpath).toBeGreaterThan(0);
    }
  });
  it.each([
    ['document', `const { document: d } = window; d.write(x);`],
    ['insertAdjacentHTML', `const { insertAdjacentHTML: f } = el; f.call(el, 'beforeend', x);`],
    ['setHTMLUnsafe', `const { setHTMLUnsafe } = el; setHTMLUnsafe.call(el, x);`],
    ['writeln', `const { writeln } = el; writeln.call(el, x);`],
    ['ownerDocument', `const { ownerDocument: d } = el; d.write(x);`],
    ['contentDocument', `const { contentDocument } = frame; void contentDocument;`],
  ])('F10: the destructuring refusal names the key %s', async (key, snippet) => {
    const m = await messages(body(snippet, 'ts'), 'apps/web/src/lib/x.ts', RULE);
    expect(m.length).toBeGreaterThan(0);
    expect(m.some((x) => x.includes(key)), m.join(' | ')).toBe(true);
    const s = await messages(body(snippet, 'svelte'), 'apps/web/src/routes/x.svelte', RULE);
    expect(s.some((x) => x.includes(key)), s.join(' | ')).toBe(true);
  });
  it('bind:innerHTML in a .svelte file stays refused (the svelte block keeps its selector)', async () => {
    const [res] = await eslint.lintText(`<script lang="ts">\n  let h = '';\n</script>\n<div bind:innerHTML={h}></div>\n`, { filePath: join(root, 'apps/web/src/routes/x.svelte') });
    expect(res.messages.some((m) => m.ruleId === 'no-restricted-syntax' && /bind:innerHTML/.test(m.message))).toBe(true);
  });

  it.each([
    ['reading innerHTML', `const h = el.innerHTML;`],
    ['reading outerHTML', `const h = el.outerHTML;`],
    ['textContent', `el.textContent = x;`],
    ['Object.assign on an error', `Object.assign(new Error('m'), { code: 'x' });`],
    ['a map write with a variable key', `const m: Record<string, string> = {}; const k = x; m[k] = x;`],
    ['a stream write', `const res: any = el; res.write(x);`],
    ['an object with an ordinary key', `const o = { html: x, doc: 1 };`],
    ['F4: destructuring an unrelated name', `const { id, className } = el; void id; void className;`],
    ['F4: destructuring a renamed unrelated name', `const { title: t } = el; void t;`],
    ['F4: reading ownerDocument without write', `const t = el.ownerDocument.title;`],
    ['F4: reading contentDocument without write', `const b = frame.contentDocument.body;`],
    ['a computed folded key that is not a sink', `el['text' + 'Content'] = x;`],
  ])('positive: %s', async (_n, snippet) => {
    expect(await messages(body(snippet, 'ts'), 'apps/web/src/lib/x.ts', RULE)).toEqual([]);
    expect(await messages(body(snippet, 'svelte'), 'apps/web/src/routes/x.svelte', RULE)).toEqual([]);
  });
  it('positive: the real files that name an HTML property or use Object.assign are clean', async () => {
    for (const f of ['apps/web/tests/e2e/second-step-held-page.spec.ts', 'apps/auth/src/main.ts', 'apps/web/src/main.ts']) {
      expect(await messages(readFileSync(join(root, f), 'utf8'), f, RULE), f).toEqual([]);
    }
  });
});
