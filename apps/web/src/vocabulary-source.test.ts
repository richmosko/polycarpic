// POLY-169 (DECISIONS 2026-11-30; the architect's scope): the product says "multi-factor authentication", never "second step", in anything a
// person reads. Code names (routes, files, identifiers, database objects) keep theirs. Read here: every .svelte file under apps/web/src with its
// comments removed, every string literal of packages/mail/src/templates.ts, and every string literal of the non-test .ts modules under
// apps/web/src/lib. Titles end [red if: ...].
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const TEMPLATES = join(SRC, '..', '..', '..', 'packages', 'mail', 'src', 'templates.ts');
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
/** The words, spelled with a space or a line break between them. "second-step" and "secondStep" are code names. */
const OLD = /\bsecond\s+steps?\b/i;

/** Comments are not read by a person using the product: HTML, block and whole-line or trailing line comments are removed. */
const uncommented = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/[^\n]*/g, '$1');
const hits = (text: string) => uncommented(text).split('\n').map((l) => l.trim()).filter((l) => OLD.test(l));
const literals = (text: string) => [...uncommented(text).matchAll(/'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

describe('POLY-169: no page and no mail says "second step"', () => {
  it('no .svelte file under apps/web/src says it outside a comment  [red if: a user-facing string keeps the old words]', () => {
    const files = walk(SRC).filter((f) => f.endsWith('.svelte'));
    expect(files.length, 'the walk reads the pages').toBeGreaterThan(10);
    expect(files.flatMap((f) => hits(readFileSync(f, 'utf8')).map((l) => `${relative(SRC, f)}: ${l}`))).toEqual([]);
  });
  it('no string in packages/mail/src/templates.ts says it  [red if: a mail subject or body keeps the old words]', () => {
    const all = literals(readFileSync(TEMPLATES, 'utf8'));
    expect(all.length, 'the scan reads the strings').toBeGreaterThan(10);
    expect(all.filter((s) => OLD.test(s))).toEqual([]);
  });
  it('no string in a non-test .ts module under apps/web/src/lib says it (messages.ts, notice.ts hold display strings)  [red if: a line a page shows from a module keeps the old words]', () => {
    const files = walk(join(SRC, 'lib')).filter((f) => f.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(f));
    expect(files.map((f) => relative(SRC, f)), 'the walk reads the display-string modules').toEqual(expect.arrayContaining(['lib/auth/messages.ts', 'lib/auth/notice.ts']));
    expect(files.flatMap((f) => literals(readFileSync(f, 'utf8')).filter((s) => OLD.test(s)).map((s) => `${relative(SRC, f)}: ${s}`))).toEqual([]);
  });
  it('planted: markup, an attribute, a script string and a template literal are each seen; a comment and a code name are not  [red if: the scan passes anything]', () => {
    for (const planted of ['<p>Set up a second step</p>', '<input aria-label="Second step code">', "const t = 'A second\\n step';".replace('\\n', ' '), 'const t = `your second step was reset`;']) expect(hits(planted), planted).toHaveLength(1);
    expect(hits('<!-- second step -->\n// the second step\n/* a second step */\nimport x from "$lib/second-step/auth-api"; let secondStep = 1;')).toEqual([]);
    expect(literals("subject: 'Your second step was reset', // second step").filter((s) => OLD.test(s))).toEqual(['Your second step was reset']);
  });
});
