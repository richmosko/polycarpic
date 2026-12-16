// POLY-225 SC8 (security.md @ 8a1782172; ruling.md §1 "Query to tsquery" @ c5a0a87f5): hostile query text never reaches the tsquery
// parser as an operator. The server NFKC-normalises, splits on /[^\p{L}\p{N}]+/u, keeps at most 8 tokens of at most 32 characters, and
// binds `tok1:* & tok2:*` as one parameter. A fixed corpus goes through the route (never a 5xx, never a database error); 2,000 seeded
// random strings go through the composer (no rate limit there). Fixture identity: one fedWorld ("Tsq" rows). Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, lastThrown } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { type World } from './helpers/posting';
import { composerAs, composerStatements, postedBank, recordStatements, searchRoute, waiting } from './helpers/search';

let db: string;
let w: World;
type Tok = { searchTokens: (q: string) => string[]; tsqueryOf: (t: string[]) => string | null };
let tok: Tok;

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  await postedBank(w, 'Tsq Costco');
  waiting(w, 'Tsq Waiting');
  tok = (await import('../../packages/posting/src/index.ts')) as unknown as Tok;
});
afterAll(async () => { await disconnect(); });

/** The fixed corpus (SC8): tsquery operators, quotes, NUL, combining marks, NFKC expanders, bidi marks, long and many tokens, other digits, only punctuation. */
const CORPUS: [string, string][] = [
  ['operators', 'co & | ! ( ) : * \' \\ <-> <2>'],
  ['operator only', '<->'],
  ['and-not', 'costco & !costco'],
  ['phrase', 'tsq <-> costco'],
  ['weight', 'costco:A'],
  ['prefix star', 'cost:*'],
  ['quotes', '"costco" \'costco\' `costco`'],
  ['backslash', 'cost\\co \\\\'],
  ['NUL', 'cost\u0000co'],
  ['combining marks', 'é́́ cö'],
  ['lone combining', '́́'],
  ['NFKC expander U+FDFA', 'ﷺ'],
  ['NFKC ligature', 'ﬃce co'],
  ['RTL marks', '\u202Ecostco\u202C \u200F\u200E'],
  ['33-character token', 'c'.repeat(33)],
  ['9 tokens', 'a1 b2 c3 d4 e5 f6 g7 h8 i9'],
  ['Arabic-Indic digits', '٣٤٥'],
  ['only punctuation', '!!&&||(())'],
  ['emoji', '\u{1F600}\u{1F600} co'],
  ['surrogate half', 'co\uD800x'],
  ['sql', "'; DROP TABLE raw_transaction; --"],
  ['dollar quote', '$$ co $$'],
  ['tsquery function text', "to_tsquery('x')"],
  ['100 characters', 'co '.repeat(33) + 'c'],
];

describe('tokens (ruling §1 SC8): searchTokens and tsqueryOf', () => {
  it('splits on anything not a letter or digit, keeps letters and digits only  [red if: an operator survives]', () => {
    expect(tok.searchTokens('co & | ! ( ) : * \' \\ <-> <2>')).toEqual(['co', '2']);
    expect(tok.searchTokens('coffee-roasters')).toEqual(['coffee', 'roasters']);
    for (const [, q] of CORPUS) for (const t of tok.searchTokens(q)) expect(t, JSON.stringify(q)).toMatch(/^[\p{L}\p{N}]+$/u);
  });
  it('NFKC first: e + combining acute is one letter é; U+FB03 ligature becomes ffi; U+FDFA expands to words', () => {
    expect(tok.searchTokens('été')).toEqual(['été']);
    expect(tok.searchTokens('ﬃce')).toEqual(['ffice']);
    expect(tok.searchTokens('ﷺ').length).toBeGreaterThan(1);
  });
  it('at most 8 tokens, each at most 32 characters  [red if: 9 tokens or 33 characters pass]', () => {
    expect(tok.searchTokens('a1 b2 c3 d4 e5 f6 g7 h8 i9')).toEqual(['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8']);
    expect(tok.searchTokens('c'.repeat(33))).toEqual(['c'.repeat(32)]);
  });
  it('Arabic-Indic digits are digits (kept); only punctuation is no token', () => {
    expect(tok.searchTokens('٣٤٥')).toEqual(['٣٤٥']);
    expect(tok.searchTokens('!!&&||(())')).toEqual([]);
  });
  it('tsqueryOf joins as tok:* & tok:*; no token is null', () => {
    expect(tok.tsqueryOf(['costco', 'run'])).toBe('costco:* & run:*');
    expect(tok.tsqueryOf([])).toBeNull();
  });
});

describe('the corpus through the route: 200 or 422, never 5xx, never a database error', () => {
  it.each(CORPUS)('%s  [red if: the raw text reaches to_tsquery]', async (_label, q) => {
    const r = await searchRoute(w.manager, { q });
    expect([200, 422], `${r.status} ${r.text}`).toContain(r.status);
    expect(lastThrown(), 'nothing thrown out of the route').toBeUndefined();
    if (r.status === 422) expect(r.body).toEqual({ code: 'bad_query' });
  });
  it('"costco & !costco" still finds Tsq Costco: & and ! are separators, not operators  [red if: passed through as a tsquery]', async () => {
    const r = await searchRoute(w.manager, { q: 'costco & !costco' });
    expect(r.status, r.text).toBe(200);
    expect(r.body.totals.posted).toBe(1);
  });
  it('only punctuation: 200 with entities [] and every group empty; no statement runs, app.visible_entities() included (§1; §6 clarification @ b27425256)  [red if: the membership or a match is read]', async () => {
    const { answer, sent } = await composerStatements(w.manager, { q: '!!&&||(())' });
    expect(answer).toEqual({ entities: [], accounts: [], posted: [], unposted: [], journalEntry: [], totals: { accounts: 0, posted: 0, unposted: 0 } });
    expect(sent.map((s) => s.text), 'the composer sent nothing').toEqual([]);
    const rec = recordStatements();
    let r;
    try { r = await searchRoute(w.manager, { q: '!!&&||(())' }); } finally { rec.stop(); }
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual(answer);
    for (const s of rec.sent) expect(s.text).not.toMatch(/visible_entities|to_tsquery|raw_transaction|journal_entry|journal_line|ledger_account/);
  });
  it('the query text is never in SQL text, only in a bound value  [red if: interpolated]', async () => {
    const { sent } = await composerStatements(w.manager, { q: 'tsq costco' });
    const tsq = sent.filter((s) => /to_tsquery/.test(s.text));
    expect(tsq.length).toBeGreaterThan(0);
    for (const s of sent) { expect(s.text).not.toMatch(/costco/i); expect(s.text).not.toMatch(/'simple'\s*,\s*'/); }
    expect(tsq.some((s) => (s.values ?? []).includes('tsq:* & costco:*'))).toBe(true);
  });
});

/** mulberry32: the same 2,000 strings on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ALPHABET = [...'&|!():*\'\\<->"` \t\n%_$;-/', '\u0000', '́', 'ﷺ', '\u202E', '\u200F', '٣', 'é', 'ß', '\u{1F600}', ...'abcdeco0123456789'];
function randomStrings(n: number, seed = 225): string[] {
  const r = rng(seed);
  return Array.from({ length: n }, () => {
    const len = 2 + Math.floor(r() * 99);
    let s = '';
    while ([...s].length < len) s += r() < 0.3 ? String.fromCodePoint(Math.floor(r() * 0x2fff) + 1) : ALPHABET[Math.floor(r() * ALPHABET.length)]!;
    return [...s].slice(0, len).join('');
  });
}

describe('2,000 seeded random strings through the composer', () => {
  it('none raises a database error (a SQLSTATE or pg severity); a length refusal after NFKC is the route\'s 422, not a failure  [red if: the raw text reaches to_tsquery]', async () => {
    const failures: string[] = [];
    for (const q of randomStrings(2000)) {
      try { await composerAs(w.manager, { q }); } catch (e) {
        const x = e as { code?: unknown; severity?: unknown; message?: string; cause?: { code?: unknown } };
        const sqlstate = [x.code, x.cause?.code].some((c) => typeof c === 'string' && /^[0-9A-Z]{5}$/.test(c));
        if (sqlstate || x.severity !== undefined || /tsquery|syntax/i.test(x.message ?? '')) failures.push(`${JSON.stringify(q)}: ${x.message}`);
        if (failures.length > 5) break;
      }
    }
    expect(failures).toEqual([]);
  }, 300_000);
});
