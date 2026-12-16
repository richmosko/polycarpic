// POLY-225 SC2, SC8 and ruling §3's order, without a database: a counting fake transaction records each statement's text and parameters.
import type { Tx } from '@poly/db';
import { describe, expect, it } from 'vitest';
import { search, searchQuery, tsqueryOf } from './search.ts';

type Call = { text: string; params: unknown[] };

/** drizzle's SQL object as text with numbered placeholders: string chunks verbatim, nested SQL inlined, anything else one parameter. */
function render(q: unknown): Call {
  const params: unknown[] = [];
  const placeholder = (v: unknown): string => {
    params.push(v);
    return '$' + String(params.length);
  };
  const walk = (node: any): string => {
    if (node && Array.isArray(node.queryChunks)) return node.queryChunks.map(walk).join('');
    if (node && node.constructor?.name === 'StringChunk') return (node.value as string[]).join('');
    if (node && node.constructor?.name === 'Param') return placeholder(node.value);
    return placeholder(node);
  };
  return { text: walk(q), params };
}

/** A fake Tx: answers visible_entities with `visible` and the entity list with `entities`; every other statement with no rows. */
function fakeTx(visible: string[] | null, entities: { id: string; name: string }[] = []) {
  const calls: Call[] = [];
  const tx = {
    execute: async (q: unknown) => {
      const { text: sql, params } = render(q);
      calls.push({ text: sql, params });
      if (sql.includes('app.visible_entities()')) return { rows: [{ ids: visible }] };
      if (sql.includes('FROM public.entity WHERE')) return { rows: entities };
      return { rows: [] };
    },
  } as unknown as Tx;
  return { tx, calls };
}

const E = '00000000-0000-4000-8000-000000000001';

describe('search: statement order (ruling §3) and SC2', () => {
  it('the timeouts first, transaction-local; then the membership array; then the entity list with it bound', async () => {
    const { tx, calls } = fakeTx([E], [{ id: E, name: 'Mosko' }]);
    await search(tx, { q: 'bank' });
    expect(calls[0]!.text).toBe("SELECT pg_catalog.set_config('statement_timeout', '3000', true), pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)");
    expect(calls[0]!.text).not.toContain('transaction_timeout');
    expect(calls[0]!.text).not.toMatch(/\bSET\b/);
    expect(calls[1]!.text).toContain('SELECT app.visible_entities()');
    expect(calls[2]!.text).toMatch(/id = ANY\(\$1::uuid\[\]\) AND purged_at IS NULL/);
    expect(calls[2]!.params).toEqual([[E]]);
  });

  it('every match statement binds the array as one parameter and the query as one parameter', async () => {
    const { tx, calls } = fakeTx([E], [{ id: E, name: 'Mosko' }]);
    await search(tx, { q: 'co & | ! bank' });
    const matches = calls.slice(3);
    expect(matches.length).toBe(3);
    for (const c of matches) {
      expect(c.text).toMatch(/entity_id = ANY\(\$\d+::uuid\[\]\)/);
      expect(c.params).toContainEqual([E]);
      expect(c.params).toContain('co:* & bank:*');
      expect(c.text).not.toContain(E);
      expect(c.text).not.toContain('raw_transaction_payload');
      expect(c.text).not.toMatch(/r\.memo\b/);
    }
  });

  it.each([
    ['no seat at all', null],
    ['every seat locked', []],
  ])('SC2 %s: nothing after the membership read, entities []', async (_l, visible) => {
    const { tx, calls } = fakeTx(visible as string[] | null);
    const out = await search(tx, { q: 'bank' });
    expect(calls.length).toBe(2);
    expect(out).toEqual({ entities: [], accounts: [], posted: [], unposted: [], journalEntry: [], totals: { accounts: 0, posted: 0, unposted: 0 } });
  });

  it('SC2: visible but every entity purged: no match statement', async () => {
    const { tx, calls } = fakeTx([E], []);
    await search(tx, { q: 'bank' });
    expect(calls.length).toBe(3);
  });

  it('no token left: no statement at all', async () => {
    const { tx, calls } = fakeTx([E], [{ id: E, name: 'Mosko' }]);
    expect((await search(tx, { q: '&& !!' })).entities).toEqual([]);
    expect(calls.length).toBe(0);
  });

  it('group: that group alone, 50 rows', async () => {
    const { tx, calls } = fakeTx([E], [{ id: E, name: 'Mosko' }]);
    await search(tx, { q: 'bank', group: 'unposted' });
    expect(calls.length).toBe(4);
    expect(calls[3]!.text).toContain("r.status = 'unposted'");
    expect(calls[3]!.params).toContain(50);
  });

  it('a Journal ID runs the journal statement alone', async () => {
    const { tx, calls } = fakeTx([E], [{ id: E, name: 'Mosko' }]);
    await search(tx, { q: 'JE-000212' });
    expect(calls.length).toBe(4);
    expect(calls[3]!.text).toContain('j.journal_number = $');
    expect(calls[3]!.params).toContain('212');
  });
});

describe('searchQuery (SC8)', () => {
  it.each([
    ['JE-000212', { kind: 'journal', number: '212' }],
    ['je212', { kind: 'journal', number: '212' }],
    ['JE-0', { kind: 'journal', number: '0' }],
  ])('%s is a Journal ID', (q, want) => expect(searchQuery(q)).toEqual(want));

  it('tokens: letters and digits only, at most 8, each at most 32 characters', () => {
    const q = searchQuery(`a:*|b ${'x'.repeat(40)} 1 2 3 4 5 6 7`)!;
    expect(q.kind).toBe('words');
    if (q.kind !== 'words') return;
    expect(q.tokens).toEqual(['a', 'b', 'x'.repeat(32), '1', '2', '3', '4', '5']);
    expect(tsqueryOf(q.tokens)).toBe(`a:* & b:* & ${'x'.repeat(32)}:* & 1:* & 2:* & 3:* & 4:* & 5:*`);
  });

  it('<2> leaves the digit alone', () => expect(searchQuery('<2>')).toEqual({ kind: 'words', tokens: ['2'], prefix: '<2>' }));
  it.each(["'", '\\', '<->', '()', String.fromCharCode(0), String.fromCharCode(0x200f, 0x202e)])('only operators or controls %j: null', (q) => expect(searchQuery(q)).toBeNull());

  it('NFKC: U+FDFA expands to letters; full-width digits fold', () => {
    const q = searchQuery(String.fromCharCode(0xfdfa) + ' ' + String.fromCharCode(0xff11, 0xff12))!;
    expect(q.kind === 'words' && q.tokens.every((t) => /^[\p{L}\p{N}]+$/u.test(t))).toBe(true);
    expect(q.kind === 'words' && q.tokens.includes('12')).toBe(true);
  });
});

describe('the prefix parameter', () => {
  it('carries no NUL or other control character (Postgres text refuses NUL)', () => {
    const q = searchQuery('ab' + String.fromCharCode(0) + 'c' + String.fromCharCode(0x202e))!;
    expect(q.kind === 'words' && q.prefix).toBe('abc');
  });
});
