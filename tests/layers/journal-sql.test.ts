// POLY-108 U5 (arch-ruling.md 6, 9.1 item 14, addendum 1 item 4): rule poly/journal-sql-in-ledger. No non-test source outside
// packages/ledger/src and packages/db/src/schema/ledger.ts may name journal_entry, journal_line or entity_journal_counter in a string,
// template or sql tag. Every case goes through the real eslint config. The message text is not ruled, so only the rule id is asserted.
// Red today: the rule does not exist (a missing rule reports "Definition for rule ... not found", which the filter below drops).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RULE = 'poly/journal-sql-in-ledger';
let on: ESLint;
let off: ESLint;
beforeAll(() => {
  on = new ESLint({ cwd: root });
  off = new ESLint({ cwd: root, overrideConfig: { rules: { [RULE]: 'off' } } });
});
async function hits(e: ESLint, code: string, vpath: string): Promise<number> {
  const [res] = await e.lintText(code, { filePath: join(root, vpath) });
  return res.messages.filter((m) => m.ruleId === RULE && !/Definition for rule/.test(m.message)).length;
}
const WEB = 'apps/web/src/routes/api/v1/x/+server.ts';

// [label, vpath, code]: each must be reported once or more
const refused: [string, string, string][] = [
  ['sql tag, public-qualified journal_line, in an apps/web route', WEB, 'const sql = (s: TemplateStringsArray) => s;\nexport const q = sql`SELECT * FROM public.journal_line`;\n'],
  ['plain string, double-quoted journal_entry', WEB, 'export const q = \'SELECT * FROM "journal_entry"\';\n'],
  ['a template literal, bare journal_entry', WEB, 'export const q = `SELECT * FROM journal_entry WHERE id = 1`;\n'],
  ['a concatenated string whose literal names the table', WEB, 'export const q = \'SELECT * FROM public.journal_line \' + \'WHERE 1=1\';\n'],
  ['public-qualified and double-quoted: public."journal_entry"', WEB, 'export const q = \'INSERT INTO public."journal_entry" (id) VALUES (1)\';\n'],
  ['entity_journal_counter', 'apps/web/src/lib/x.ts', 'export const q = \'UPDATE public.entity_journal_counter SET next = 1\';\n'],
  ['a package other than ledger (tenancy)', 'packages/tenancy/src/x.ts', 'export const q = \'SELECT * FROM journal_line\';\n'],
  ['the worker', 'apps/worker/src/x.ts', 'export const q = \'DELETE FROM public.journal_entry\';\n'],
  ['a .svelte module script (addendum 1, A3)', 'apps/web/src/routes/x/+page.svelte', '<script context="module" lang="ts">\n  export const q = \'SELECT 1 FROM public.journal_entry\';\n</script>\n<p>x</p>\n'],
  ['a .svelte server-side block', 'apps/web/src/routes/x/+page.svelte', '<script lang="ts">\n  const q = `SELECT 1 FROM public.journal_line`;\n</script>\n<p>{q}</p>\n'],
  ['a .mjs source', 'scripts/x.mjs', 'export const q = \'SELECT * FROM public.journal_entry\';\n'],
  ['a .js source', 'apps/web/src/lib/x.js', 'export const q = \'SELECT * FROM public.journal_entry\';\n'],
  ['a .cjs source', 'apps/web/src/lib/x.cjs', 'module.exports = \'SELECT * FROM public.journal_entry\';\n'],
];
// each must report nothing, beside its refused twin (every guard has a positive case)
const allowed: [string, string, string][] = [
  ['packages/ledger/src', 'packages/ledger/src/x.ts', 'export const q = \'SELECT * FROM public.journal_line\';\n'],
  ['packages/ledger/src, an sql tag', 'packages/ledger/src/x.ts', 'const sql = (s: TemplateStringsArray) => s;\nexport const q = sql`INSERT INTO public.journal_entry (id) VALUES (1)`;\n'],
  ['a test file under apps/web', 'apps/web/src/lib/x.test.ts', 'export const q = \'SELECT * FROM public.journal_line\';\n'],
  ['a test file in tests/', 'tests/db/x.test.ts', 'export const q = \'SELECT * FROM public.journal_entry\';\n'],
  ['the schema file', 'packages/db/src/schema/ledger.ts', 'export const q = \'journal_entry\';\n'],
  ['another table (ledger_account)', WEB, 'export const q = \'SELECT * FROM public.ledger_account\';\n'],
  ['a column that merely starts with the table name', WEB, 'export const q = \'SELECT journal_entry_id FROM public.something\';\n'],
  ['a code comment, not a string', WEB, '// SELECT * FROM public.journal_line\nexport const q = 1;\n'],
  ['an SQL comment inside a template (comments are stripped)', WEB, 'export const q = `SELECT 1 -- public.journal_line\n`;\n'],
];

describe('poly/journal-sql-in-ledger reports', () => {
  it.each(refused)('%s', async (_l, vpath, code) => {
    expect(await hits(on, code, vpath)).toBeGreaterThanOrEqual(1);
  });
});
describe('poly/journal-sql-in-ledger stays quiet (positive cases)', () => {
  it.each(allowed)('%s', async (_l, vpath, code) => {
    expect(await hits(on, code, vpath)).toBe(0);
  });
});
describe('the rule is what reports (the mutant: rule off)', () => {
  // Mutant: a case that reports for another reason passes the table above; with the rule off every refused case must go quiet.
  it('every refused case reports nothing with the rule switched off', async () => {
    for (const [l, vpath, code] of refused) expect(await hits(off, code, vpath), l).toBe(0);
  });
  it('the rule is registered in the plugin and configured in layers.json with the ruled tables and allow list', async () => {
    const plugin: any = (await import(join(root, 'scripts/layers/plugin.mjs'))).default;
    expect(Object.keys(plugin.rules)).toContain('journal-sql-in-ledger');
    const layers = JSON.parse((await import('node:fs')).readFileSync(join(root, 'layers.json'), 'utf8'));
    expect(layers.journalSql).toEqual({
      tables: ['journal_entry', 'journal_line', 'entity_journal_counter'],
      allow: ['packages/ledger/src/', 'packages/db/src/schema/ledger.ts'],
    });
  });
});
