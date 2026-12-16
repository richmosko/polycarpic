// POLY-225 SC7 (security.md @ 8a1782172; ruling.md §5 @ c5a0a87f5): search reads no bank payload and no bank memo. No statement in the
// search sources names raw_transaction_payload or selects raw_transaction.memo (the bank's memo is shown by no page, C-34). A grep over
// the sources with comments stripped, and shown to bite on planted text. Titles end [red if: <wrong build>].
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCES = ['packages/ledger/src/search.ts', 'packages/posting/src/search.ts', 'apps/web/src/routes/api/v1/me/search/+server.ts'];
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** What a source does wrong: names the payload table, or reads raw_transaction's memo by name or through any alias it gives the table. */
export function faults(src: string): string[] {
  const s = strip(src);
  const out: string[] = [];
  if (/raw_transaction_payload/i.test(s)) out.push('names raw_transaction_payload');
  if (/raw_transaction\s*\.\s*"?memo"?\b/i.test(s)) out.push('selects raw_transaction.memo');
  const aliases = new Set<string>();
  for (const m of s.matchAll(/raw_transaction"?\s+(?:AS\s+)?"?([a-z_][a-z0-9_]*)"?/gi)) {
    const a = m[1]!.toLowerCase();
    if (!['where', 'on', 'join', 'left', 'inner', 'using', 'group', 'order', 'limit', 'set', 'and', 'or', 'cross', 'union'].includes(a)) aliases.add(a);
  }
  for (const a of aliases) if (new RegExp(`\\b${a}\\s*\\.\\s*"?memo"?\\b`, 'i').test(s)) out.push(`selects raw_transaction.memo as ${a}.memo`);
  return out;
}

describe('SC7: search reads no payload and no bank memo', () => {
  it.each(SOURCES)('%s exists and has no fault  [red if: a statement names the payload or selects raw_transaction.memo]', (f) => {
    const p = join(root, f);
    expect(existsSync(p), `${f} is the ruling §6 path`).toBe(true);
    expect(faults(readFileSync(p, 'utf8'))).toEqual([]);
  });
  it('the not-posted statement source (packages/posting/src/search.ts) uses no memo column at all', () => {
    const p = join(root, 'packages/posting/src/search.ts');
    expect(existsSync(p)).toBe(true);
    expect(strip(readFileSync(p, 'utf8'))).not.toMatch(/\bmemo\b(?!_search)/);
  });
  it.each([
    ['the payload table', 'sql`SELECT payload FROM public.raw_transaction_payload p WHERE p.entity_id = ANY(${ids})`'],
    ['the qualified column', 'sql`SELECT raw_transaction.memo FROM public.raw_transaction`'],
    ['an alias', 'sql`SELECT r.payee, r.memo FROM public.raw_transaction r WHERE r.status = \'unposted\'`'],
    ['an AS alias', 'sql`SELECT rt.memo FROM public.raw_transaction AS rt`'],
  ])('the check bites on %s', (_l, planted) => {
    expect(faults(planted).length).toBeGreaterThan(0);
  });
  it('the check admits a line memo and memo_search, and a comment naming the payload', () => {
    expect(faults('// not raw_transaction_payload\nsql`SELECT l.memo, l.memo_search FROM public.journal_line l JOIN public.raw_transaction r ON r.id = x`')).toEqual([]);
  });
});
