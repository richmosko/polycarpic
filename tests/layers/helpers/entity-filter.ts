// The entity-filter scan shared by the search check (poly-225-search-array.test.ts) and the page check (poly-238-page-filter.test.ts):
// every FROM/JOIN of a public table in every sql`…` / sql.raw(`…`) template of a source, with whether its alias carries an accepted
// entity filter. An accepted filter is `<alias>.entity_id <form>` (for public.entity, `<alias>.id <form>`), each form a regex source.

/** The bound array as the search sources write it: ledger's ids(entityIds), posting's sql.param([...entityIds]) or sql.param(visible). */
export const ARRAY = String.raw`\$\{\s*(?:ids\(\s*entityIds\s*\)|sql\.param\(\s*(?:\[\s*\.\.\.\s*entityIds\s*\]|visible)\s*\))\s*\}`;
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
export function reads(file: string, src: string, forms: readonly string[] = [String.raw`=\s*ANY\(\s*${ARRAY}`]): Read[] {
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
      for (const p of t.body.matchAll(new RegExp(String.raw`${ref}\s*(?:${forms.join('|')})`, 'gi'))) {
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

export type Call = { file: string; fn: string; line: number; name: string };
/** Every `app.<function>(` call in every template: a function reads tables the scan above cannot see, so each one a page calls is named. */
export function calls(file: string, src: string): Call[] {
  const s = strip(src);
  const seen = new Map<number, Call>();
  for (const t of templates(s)) for (const m of t.body.matchAll(/\bapp\s*\.\s*([a-z_][a-z0-9_]*)\s*\(/gi)) {
    const at = t.start + m.index!;
    seen.set(at, { file, fn: fnAt(s, t.start), line: s.slice(0, at).split('\n').length, name: m[1]!.toLowerCase() });
  }
  return [...seen.values()].sort((a, b) => a.line - b.line);
}
