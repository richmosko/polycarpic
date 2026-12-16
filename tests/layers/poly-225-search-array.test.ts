// POLY-225 ruling §3 ("every searched read carries the bound array") and SC1/SC6 (security.md), after verdict.md @ 6d0815d7e: three reads
// in searchPosted (draft d, the final journal_entry j, rv in live()) ran under the policy alone and were missed by reading. This check is
// static, so it covers tables added later: in the search sources, every base table a statement names (FROM or JOIN public.<table> <alias>)
// carries its own `<alias>.entity_id = ANY(<the bound array>)` (for public.entity, `<alias>.id = ANY(…)`), or is a named exception below
// with its reason. A statement is any sql`…` or sql.raw(`…`) template. Titles end [red if: <wrong build>].
//
// linkedLegs (packages/ledger/src/manual-reads.ts, one entity per statement, seceng-225's SC1 ruling) is outside the search sources and so
// outside this scan; it needs no entry here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCES = ['packages/ledger/src/search.ts', 'packages/posting/src/search.ts'];

/** `<file>:<function>:<alias>` → the reason it may read without the array. Every entry must match a read (no stale exceptions). */
export const EXCEPTIONS: Record<string, string> = {};

/** The bound array as the search sources write it: ledger's ids(entityIds), posting's sql.param([...entityIds]) or sql.param(visible). */
const ARRAY = String.raw`\$\{\s*(?:ids\(\s*entityIds\s*\)|sql\.param\(\s*(?:\[\s*\.\.\.\s*entityIds\s*\]|visible)\s*\))\s*\}`;
const KEYWORDS = new Set(['where', 'on', 'join', 'left', 'inner', 'right', 'full', 'cross', 'using', 'group', 'order', 'limit', 'and', 'or', 'union', 'lateral']);

export type Read = { file: string; fn: string; line: number; table: string; alias: string | null; ok: boolean };

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/.*$/gm, (m, p: string) => p + ' '.repeat(m.length - p.length));

/** From just after an opening backtick, the index of its closing backtick; `${…}` holes are read as code (strings, braces, nested templates). */
function templateEnd(s: string, i: number): number {
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { i++; continue; }
    if (c === '`') return i;
    if (c === '$' && s[i + 1] === '{') i = exprEnd(s, i + 2);
  }
  return s.length;
}
/** From just after `${`, the index of its closing brace. */
function exprEnd(s: string, i: number): number {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '`') i = templateEnd(s, i + 1);
    else if (c === '\'' || c === '"') { const q = c; for (i++; i < s.length && s[i] !== q; i++) if (s[i] === '\\') i++; }
    else if (c === '{') depth++;
    else if (c === '}') { if (depth === 0) return i; depth--; }
  }
  return s.length;
}
/** Each sql`…` / sql.raw(`…`) template, whole (nested templates inside its holes are also listed on their own; reads are de-duplicated). */
function templates(s: string): { start: number; body: string }[] {
  return [...s.matchAll(/sql(?:\.raw\()?`/g)].map((m) => {
    const start = m.index! + m[0].length;
    return { start, body: s.slice(start, templateEnd(s, start)) };
  });
}

/** The nearest enclosing named function (a declaration, or a const bound to an arrow) before an offset. */
function fnAt(s: string, at: number): string {
  let name = '?';
  for (const m of s.slice(0, at).matchAll(/(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\([^()]*\)\s*(?::[^=;]*)?=>)/g)) name = m[1] ?? m[2]!;
  return name;
}

/**
 * Every FROM/JOIN of a public table in every template. An alias read n times in one template needs n array predicates on it there (an
 * alias reused by a correlated subquery cannot borrow the outer read's array); short of that, every read of that alias is a miss.
 */
export function reads(file: string, src: string): Read[] {
  const s = strip(src);
  const seen = new Map<string, Read>();
  for (const t of templates(s)) {
    if (!/\bpublic\./.test(t.body)) continue;
    const found = [...t.body.matchAll(/\b(?:FROM|JOIN)\s+public\.("?)([a-z_][a-z0-9_]*)\1(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?/gi)].map((m) => {
      const table = m[2]!.toLowerCase();
      const raw = m[3]?.toLowerCase();
      return { table, alias: raw && !KEYWORDS.has(raw) ? raw : null, at: t.start + m.index! };
    });
    // each array predicate belongs to the nearest read of its alias before it (the first read, when none is before)
    const held = new Set<number>();
    for (const r of found) {
      const col = r.table === 'entity' ? '(?:entity_)?id' : 'entity_id';
      const ref = r.alias ? String.raw`\b${r.alias}\s*\.\s*${col}` : String.raw`(?<![\w.])${col}`;
      const same = found.filter((o) => o.alias === r.alias && (r.alias !== null || o.table === r.table));
      for (const p of t.body.matchAll(new RegExp(String.raw`${ref}\s*=\s*ANY\(\s*${ARRAY}`, 'gi'))) {
        const at = t.start + p.index!;
        held.add((same.filter((o) => o.at <= at).at(-1) ?? same[0]!).at);
      }
    }
    for (const r of found) {
      const line = s.slice(0, r.at).split('\n').length;
      const read: Read = { file, fn: fnAt(s, t.start), line, table: r.table, alias: r.alias, ok: held.has(r.at) };
      const k = String(r.at);
      // a nested template is listed alone and inside its parent: the parent's verdict, which sees more text, is not taken over a miss
      if (!seen.has(k) || !read.ok) seen.set(k, read);
    }
  }
  return [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

const key = (r: Read) => `${r.file}:${r.fn}:${r.alias ?? r.table}`;
const all = SOURCES.flatMap((f) => reads(f, readFileSync(join(root, f), 'utf8')));

describe('§3: every base table a search statement names carries the bound entity array, or is a named exception', () => {
  it('the scan finds the search statements (at least the three groups, the Journal ID and the entity list)', () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    for (const fn of ['searchAccounts', 'searchPosted', 'searchJournal', 'searchUnposted', 'search']) expect(all.some((r) => r.fn === fn), fn).toBe(true);
  });
  it.each(all.map((r) => [`${r.file}:${r.line} ${r.fn}: public.${r.table}${r.alias ? ` ${r.alias}` : ''}`, r] as const))(
    '%s  [red if: read under the policy alone]', (_t, r) => {
      if (EXCEPTIONS[key(r)]) return;
      expect(r.ok, `${key(r)} needs ${r.alias ?? ''}${r.alias ? '.' : ''}${r.table === 'entity' ? 'id' : 'entity_id'} = ANY(<bound array>), or an entry in EXCEPTIONS with its reason`).toBe(true);
    });
  it('no stale exception: each names a read the scan finds  [red if: an exception outlives its read]', () => {
    const keys = new Set(all.map(key));
    for (const k of Object.keys(EXCEPTIONS)) expect(keys.has(k), k).toBe(true);
  });
});

describe('the check bites on planted text', () => {
  const plant = (body: string) => reads('plant.ts', `async function p(tx, entityIds) { await tx.execute(sql\`${body}\`); }`);
  it('a join without the array is a miss; with it, a pass', () => {
    expect(plant('SELECT 1 FROM public.raw_transaction r JOIN public.draft d ON d.entity_id = r.entity_id WHERE r.entity_id = ANY(${ids(entityIds)})').map((r) => [r.alias, r.ok])).toEqual([['r', true], ['d', false]]);
    expect(plant('SELECT 1 FROM public.draft d WHERE d.entity_id = ANY(${ids(entityIds)})')[0]!.ok).toBe(true);
  });
  it('another alias\'s array does not count; a literal list does not count; an EXISTS inside sql.raw is scanned', () => {
    expect(plant('SELECT 1 FROM public.journal_entry j WHERE x.entity_id = ANY(${ids(entityIds)})')[0]!.ok).toBe(false);
    expect(plant("SELECT 1 FROM public.journal_entry j WHERE j.entity_id = ANY('{}')")[0]!.ok).toBe(false);
    const raw = reads('plant.ts', 'const live = (e) => sql.raw(`NOT EXISTS (SELECT 1 FROM public.journal_entry rv WHERE rv.entity_id = ${e}.entity_id)`);');
    expect(raw.map((r) => [r.fn, r.alias, r.ok])).toEqual([['live', 'rv', false]]);
  });
  it('an alias reused by a correlated subquery does not borrow the outer read\'s array; an alias reused for another table neither', () => {
    expect(plant('SELECT 1 FROM public.journal_line l WHERE l.entity_id = ANY(${ids(entityIds)}) AND (SELECT 1 FROM public.journal_line l WHERE l.entry_id = x.id)').map((r) => r.ok)).toEqual([true, false]);
    expect(plant('SELECT 1 FROM public.ledger_account c WHERE c.entity_id = ANY(${ids(entityIds)}) UNION SELECT 1 FROM public.custodial_account c WHERE c.id = $1').map((r) => [r.table, r.ok])).toEqual([['ledger_account', true], ['custodial_account', false]]);
  });
  it('the entity table counts its id; an unaliased read counts the bare column', () => {
    expect(plant('SELECT id FROM public.entity WHERE id = ANY(${sql.param(visible)}::uuid[])')[0]!.ok).toBe(true);
    expect(plant('SELECT 1 FROM public.entity en WHERE en.name = $1')[0]!.ok).toBe(false);
  });
});
