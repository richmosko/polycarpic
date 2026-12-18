// POLY-196 (ruling.md @ 954a64fd §5 parse.ts): parseInput(format, bytes) reads `fake-rows/1` and throws ParseError on anything else.
// It is not the validator (the worker's writer is); it refuses what it cannot read. Titles end [red if: <wrong build>].
// Red today: packages/parse does not exist. Seam @ 6bb8dc495: an unknown format throws UnknownFormat (answered unknown_format).
import { describe, expect, it } from 'vitest';
import { ParseError, parseInput, UnknownFormat } from './parse.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const ROW = { providerAccountRef: 'a-1', postedDate: '2026-01-15', amount: '-1.00', currency: 'USD', payee: 'P', memo: '', providerTxnId: null, payload: { k: 1 } };

describe('parseInput fake-rows/1', () => {
  it('returns the rows of a well-formed input, unchanged [red if: the parser drops, adds or rewrites a field]', () => {
    const rows = parseInput('fake-rows/1', enc(JSON.stringify({ format: 'fake-rows/1', rows: [ROW, { ...ROW, providerTxnId: 'x1' }] })));
    expect(rows).toEqual([ROW, { ...ROW, providerTxnId: 'x1' }]);
  });

  it('an empty rows array is no rows, not an error', () => expect(parseInput('fake-rows/1', enc('{"format":"fake-rows/1","rows":[]}'))).toEqual([]));

  const BAD: [string, Uint8Array][] = [
    ['not JSON', enc('{"format":"fake-rows/1","rows":[')],
    ['invalid UTF-8 (0xC3 0x28)', Uint8Array.from([...enc('{"format":"fake-rows/1","rows":["'), 0xc3, 0x28, ...enc('"]}')])],
    ['an overlong encoding of "/" (0xC0 0xAF)', Uint8Array.from([...enc('{"format":"fake-rows/1","rows":["'), 0xc0, 0xaf, ...enc('"]}')])],
    ['a body naming another format', enc('{"format":"ofx/2","rows":[]}')],
    ['rows that are not an array', enc('{"format":"fake-rows/1","rows":{"0":{}}}')],
    ['a top level that is an array', enc('[]')],
    ['a top level that is null', enc('null')],
  ];
  for (const [name, bytes] of BAD) {
    it(`refuses ${name} with ParseError [red if: it is admitted, or fails with another error type]`, () => {
      expect(() => parseInput('fake-rows/1', bytes)).toThrow(ParseError);
    });
  }

  it('an unknown format id is UnknownFormat, not a ParseError, before the body is read [red if: an unknown format falls through to the fake parser]', () => {
    expect(() => parseInput('ofx/2' as never, enc('{"format":"fake-rows/1","rows":[]}'))).toThrow(UnknownFormat);
    expect(() => parseInput('ofx/2' as never, enc('{"format":"fake-rows/1","rows":[]}'))).not.toThrow(ParseError);
  });
});
