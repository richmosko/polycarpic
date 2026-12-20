// POLY-131 (S4 lexer, S6, L-1), LX-T: two implementations of one SQL lexer, one case table.
//   lint copy:       scripts/layers/sql-text.mjs   exports stripComments(text)   (used by poly/no-session-set)
//   file-check copy: packages/db/src/migrations-check.ts   exports stripComments(sql) and checkSql(file, sql)
// Every row of fixtures/sql-lexer-cases.json is run through both strippers (byte-for-byte equal output), through the lint
// (refused or not, with the message) and through checkSql (the check names and the detail text). The table is the only home
// of lexer cases. Red on c7314bc7: the two strippers disagree with the table, sql-text.mjs does not exist.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import * as check from '../../packages/db/src/migrations-check.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
interface Row { name: string; tags: string[]; input: string; stripped: string; lint: boolean; file: string[] }
const fileRows: Row[] = JSON.parse(readFileSync(join(here, 'fixtures', 'sql-lexer-cases.json'), 'utf8')).rows;
// POLY-131 B1 (architect build review): a dollar tag of any length ends the body at its first closing tag. Both copies once looked for
// the tag in a fixed 4096-character window, so a longer tag was missed and the body's `--` hid a SET after the closing tag.
// Generated here, not a 5000-character literal in the table. `total` counts the two dollar signs; the edge is the old window.
const longTag = (total: number) => '$' + 'a'.repeat(total - 2) + '$';
const longRows: Row[] = [4094, 4095, 4096, 4097, 5000, 20000].map((total) => {
  const t = longTag(total);
  return {
    name: `a dollar tag of ${total} characters hides dash dash`,
    tags: ['LX-4', 'B1'],
    input: `SELECT ${t}--${t}; SET ROLE evil;`,
    stripped: `SELECT ${t} ${t}; SET ROLE evil;`,
    lint: true,
    file: ['last-role-not-owner', 'role-target'],
  };
});
const rows: Row[] = [...fileRows, ...longRows];

const lintStripper = async (): Promise<(s: string) => string> =>
  (await import(pathToFileURL(join(root, 'scripts/layers/sql-text.mjs')).href)).stripComments;
const strip = (check as unknown as { stripComments?: (s: string) => string }).stripComments;

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: root });
});
const asTemplate = (s: string) => '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/\u0000/g, '${a}') + '`';
async function sessionSetMessages(code: string, vpath: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath: join(root, vpath) });
  return res.messages.filter((m) => m.ruleId === 'poly/no-session-set').map((m) => m.message);
}
const REFUSED = /Session-level SET is refused/;
// LX-3 (seceng ruling R6): the lint refuses the setting's name only where it is set; any message naming it will do
// POLY-188 F8: a row the file check refuses for dynamic-execute alone is refused by the lint's Dynamic EXECUTE text alone.
const EXEC_REFUSED = /^Dynamic EXECUTE is refused \(SECURITY A-39\)/;
const lintMessage = (r: Row) =>
  r.tags.includes('LX-3') ? /standard_conforming_strings/ : r.file.length === 1 && r.file[0] === 'dynamic-execute' ? EXEC_REFUSED : REFUSED;

describe('the table', () => {
  it('has a row for each of LX-1 to LX-9, and for W3, and a positive', () => {
    const tags = new Set(rows.flatMap((r) => r.tags));
    for (let i = 1; i <= 9; i++) expect(tags.has(`LX-${i}`), `LX-${i}`).toBe(true);
    expect(tags.has('positive')).toBe(true);
    expect(rows.length).toBeGreaterThanOrEqual(40);
  });
});

describe('the file check copy (packages/db migrations-check.ts)', () => {
  it('exports stripComments', () => {
    expect(typeof strip).toBe('function');
  });
  it.each(rows.map((r) => [r.name, r] as const))('strips: %s', (_n, r) => {
    expect(strip!(r.input)).toBe(r.stripped);
  });
  it.each(rows.map((r) => [r.name, r] as const))('checks: %s', (_n, r) => {
    const found = check.checkSql('t.sql', r.input);
    expect([...new Set(found.map((p) => p.check))].sort()).toEqual(r.file);
    const detail = (c: string) => found.find((p) => p.check === c)?.detail;
    if (r.file.includes('role-target')) expect(detail('role-target')).toBe('switching to evil is not poly_owner or a definer-owner role');
    if (r.file.includes('last-role-not-owner')) expect(detail('last-role-not-owner')).toBe('the last role switch is evil, not poly_owner');
    if (r.file.includes('local-role')) expect(detail('local-role')).toBe('a transaction-local role switch is banned');
    if (r.file.includes('reset')) expect(detail('reset')).toBe('banned statement: RESET ROLE');
    if (r.file.includes('set-config-role')) expect(detail('set-config-role')).toBe('a role set through the settings function is banned');
    if (r.file.includes('dynamic-execute')) expect(detail('dynamic-execute')).toBe('an EXECUTE whose argument is not one plain literal is banned');
    if (r.file.includes('standard-conforming-strings')) expect(detail('standard-conforming-strings')).toMatch(/standard_conforming_strings/);
  });
});

describe('the lint copy (scripts/layers/sql-text.mjs)', () => {
  it.each(rows.map((r) => [r.name, r] as const))('strips: %s', async (_n, r) => {
    expect((await lintStripper())(r.input)).toBe(r.stripped);
  });
  // mode 'all' (packages/db, packages/auth): a plain literal where there is no slot, and a template with a hole
  it.each(rows.filter((r) => !r.input.includes('\u0000')).map((r) => [r.name, r] as const))('string literal, mode all: %s', async (_n, r) => {
    const msgs = await sessionSetMessages(`export const q = ${JSON.stringify(r.input)};\n`, 'packages/db/src/q.ts');
    if (r.lint) {
      expect(msgs.length, 'refused').toBeGreaterThan(0);
      if (r.tags.includes('LX-3')) expect(msgs.some((m) => lintMessage(r).test(m)), msgs.join(' | ')).toBe(true);
      else for (const m of msgs) expect(m).toMatch(lintMessage(r));
    } else expect(msgs).toEqual([]);
  });
  it.each(rows.map((r) => [r.name, r] as const))('template literal, mode all: %s', async (_n, r) => {
    const msgs = await sessionSetMessages(`const a = 1;\nexport const q = ${asTemplate(r.input)};\n`, 'packages/db/src/q.ts');
    if (r.lint) {
      expect(msgs.length, 'refused').toBeGreaterThan(0);
      if (r.tags.includes('LX-3')) expect(msgs.some((m) => lintMessage(r).test(m)), msgs.join(' | ')).toBe(true);
      else for (const m of msgs) expect(m).toMatch(lintMessage(r));
    } else expect(msgs).toEqual([]);
  });
  // mode 'sql' (every other package): the same rows inside a sql-tagged template
  it.each(rows.map((r) => [r.name, r] as const))('sql-tagged template, mode sql: %s', async (_n, r) => {
    const msgs = await sessionSetMessages(`import { sql } from 'drizzle-orm';\nconst a = 1;\nexport const q = sql${asTemplate(r.input)};\n`, 'packages/ledger/src/q.ts');
    if (r.lint) {
      expect(msgs.length, 'refused').toBeGreaterThan(0);
      if (r.tags.includes('LX-3')) expect(msgs.some((m) => lintMessage(r).test(m)), msgs.join(' | ')).toBe(true);
      else for (const m of msgs) expect(m).toMatch(lintMessage(r));
    } else expect(msgs).toEqual([]);
  });
});

describe('both copies agree and the real tree stays clean', () => {
  it('the two strippers return the same text for every row', async () => {
    const lintStrip = await lintStripper();
    for (const r of rows) expect(lintStrip(r.input), r.name).toBe(strip!(r.input));
  });
  it('every migration file passes the file check (positive)', () => {
    expect(check.checkFolder(join(root, 'packages/db/migrations'))).toEqual([]);
  });
  it('the real db sources are clean under the tightened lint (positive)', async () => {
    for (const f of ['packages/db/src/context.ts', 'packages/db/src/migrate.ts', 'packages/db/src/migrations-check.ts', 'packages/db/src/startup.ts', 'packages/db/src/migrations-check.test.ts']) {
      const src = readFileSync(join(root, f), 'utf8');
      expect(await sessionSetMessages(src, f), f).toEqual([]);
    }
  });
});
