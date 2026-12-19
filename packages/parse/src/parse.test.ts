// POLY-196 (ruling.md §5 parse.ts; Addendum 3): `fake-rows/1` is NDJSON, one row per line, UTF-8. parseStream(format, chunks) yields the rows
// one by one and holds at most one line (PARSER_LINE_MAX_BYTES); parseInput(format, bytes) is the whole-buffer form on the same line parser.
// Neither validates a row (the worker's writer does); they refuse what they cannot read. Titles end [red if: <wrong build>].
// ASSUMED (to backend-196): a line's cap counts its bytes without the newline; a final newline is optional; an empty input is no rows.
import { describe, expect, it } from 'vitest';
import { PARSER_LINE_MAX_BYTES } from './limits.ts';
import { encodeFakeRows, ParseError, parseInput, parseStream, UnknownFormat } from './parse.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const ROW = { providerAccountRef: 'a-1', postedDate: '2026-01-15', amount: '-1.00', currency: 'USD', payee: 'P', memo: '', providerTxnId: null, payload: { k: 1 } };
const nd = (rows: unknown[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');
async function* chunks(bytes: Uint8Array, size: number) { for (let i = 0; i < bytes.length; i += size) yield bytes.subarray(i, i + size); }
async function all(format: string, src: AsyncIterable<Uint8Array>) { const out: unknown[] = []; for await (const r of parseStream(format as never, src)) out.push(r); return out; }

describe('encodeFakeRows', () => {
  it('is one JSON row per line, each line ending in a newline [red if: it still writes the {format, rows} document]', () => {
    expect(new TextDecoder().decode(encodeFakeRows([ROW, { x: 1 }]))).toBe(nd([ROW, { x: 1 }]));
  });
  it('round-trips through parseInput and parseStream', async () => {
    const b = encodeFakeRows([ROW, { ...ROW, providerTxnId: 'x1' }]);
    expect(parseInput('fake-rows/1', b)).toEqual([ROW, { ...ROW, providerTxnId: 'x1' }]);
    expect(await all('fake-rows/1', chunks(b, 7))).toEqual([ROW, { ...ROW, providerTxnId: 'x1' }]);
  });
});

describe('parseInput fake-rows/1 (NDJSON)', () => {
  it('returns the rows, unchanged [red if: the parser drops, adds or rewrites a field]', () => {
    expect(parseInput('fake-rows/1', enc(nd([ROW, { ...ROW, providerTxnId: 'x1' }])))).toEqual([ROW, { ...ROW, providerTxnId: 'x1' }]);
  });
  it('an empty input is no rows, and a last line without a newline is read', () => {
    expect(parseInput('fake-rows/1', enc(''))).toEqual([]);
    expect(parseInput('fake-rows/1', enc(JSON.stringify(ROW)))).toEqual([ROW]);
  });
  it(`a line of exactly PARSER_LINE_MAX_BYTES is read; one byte more is ParseError [red if: the line cap moves or is exclusive]`, () => {
    const at = { m: 'x'.repeat(PARSER_LINE_MAX_BYTES - '{"m":""}'.length) };
    expect(JSON.stringify(at).length).toBe(PARSER_LINE_MAX_BYTES);
    expect(parseInput('fake-rows/1', enc(JSON.stringify(at) + '\n'))).toEqual([at]);
    expect(() => parseInput('fake-rows/1', enc(JSON.stringify({ m: at.m + 'x' }) + '\n'))).toThrow(ParseError);
  });
  const BAD: [string, Uint8Array][] = [
    ['a line that is not JSON', enc(`${JSON.stringify(ROW)}\n{"a":\n`)],
    ['invalid UTF-8 (0xC3 0x28)', Uint8Array.from([...enc('{"m":"'), 0xc3, 0x28, ...enc('"}\n')])],
    ['an overlong encoding of "/" (0xC0 0xAF)', Uint8Array.from([...enc('{"m":"'), 0xc0, 0xaf, ...enc('"}\n')])],
    ['a line that is not an object (an array)', enc('[1,2]\n')],
    ['a line that is not an object (a number)', enc('42\n')],
  ];
  for (const [name, bytes] of BAD) {
    it(`refuses ${name} with ParseError [red if: it is admitted, or fails with another error type]`, () => {
      expect(() => parseInput('fake-rows/1', bytes)).toThrow(ParseError);
    });
  }
  it('an unknown format id is UnknownFormat, not a ParseError [red if: an unknown format falls through to the fake parser]', () => {
    expect(() => parseInput('ofx/2' as never, enc(nd([ROW])))).toThrow(UnknownFormat);
    expect(() => parseInput('ofx/2' as never, enc(nd([ROW])))).not.toThrow(ParseError);
  });
});

describe('parseStream fake-rows/1', () => {
  it('yields each row as its line completes, across chunk boundaries and a multi-byte character split between chunks [red if: a split line or character is lost]', async () => {
    const rows = [ROW, { ...ROW, payee: 'Café ☕ 𝄞' }, { x: 1 }];
    for (const size of [1, 2, 3, 5, 64]) expect(await all('fake-rows/1', chunks(enc(nd(rows)), size)), `chunks of ${size}`).toEqual(rows);
  });
  it('yields the first row before the source ends [red if: it reads the whole input first]', async () => {
    let released!: () => void;
    const gate = new Promise<void>((r) => { released = r; });
    async function* src() { yield enc(JSON.stringify(ROW) + '\n'); await gate; yield enc(JSON.stringify(ROW) + '\n'); }
    const it = parseStream('fake-rows/1', src())[Symbol.asyncIterator]();
    const first = await Promise.race([it.next(), new Promise((r) => setTimeout(() => r('blocked'), 1_000))]);
    expect(first).toEqual({ done: false, value: ROW });
    released();
    expect(await it.next()).toEqual({ done: false, value: ROW });
  });
  it('one 8 MiB line with no newline is ParseError once the line passes the cap, without reading the rest [red if: no line cap (the child would grow to the input)]', async () => {
    let read = 0;
    async function* src() { const c = enc('x'.repeat(16_384)); for (let i = 0; i < 512; i++) { read += c.length; yield c; } }
    await expect(all('fake-rows/1', src())).rejects.toThrow(ParseError);
    expect(read, 'stops within a chunk or two of the cap').toBeLessThanOrEqual(PARSER_LINE_MAX_BYTES + 2 * 16_384);
  });
  it('a bad line after good ones is ParseError (the rows before it were yielded; the server ends the answer with the refusal)', async () => {
    await expect(all('fake-rows/1', chunks(enc(`${JSON.stringify(ROW)}\nnot json\n`), 4))).rejects.toThrow(ParseError);
  });
  it('an unknown format is UnknownFormat before any chunk is read', async () => {
    let pulled = false;
    async function* src() { pulled = true; yield enc(nd([ROW])); }
    await expect(all('ofx/2', src())).rejects.toThrow(UnknownFormat);
    expect(pulled).toBe(false);
  });
});
