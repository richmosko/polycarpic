// The format parsers (POLY-196 ruling §5, Addendum 3). Run in the sandbox's child only. A parser shapes bytes into rows in bounded pieces whose
// size does not depend on the input's size; it validates nothing the worker's writer checks, and the writer trusts nothing it returns.
import type { ParsedRow, ParserFormat } from './contract.ts';
import { PARSER_LINE_MAX_BYTES } from './limits.ts';

export class ParseError extends Error {
  constructor(message = 'parse failed') {
    super(message);
    this.name = 'ParseError';
  }
}

/** The format is not one this parser knows: answered `unknown_format`, raised before the body is read. Not a ParseError. */
export class UnknownFormat extends Error {
  constructor() {
    super('unknown format');
    this.name = 'UnknownFormat';
  }
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const NL = 0x0a;

/** One NDJSON line as a row object; blank lines are skipped by the caller. */
function lineRow(line: Uint8Array): ParsedRow {
  let v: unknown;
  try {
    v = JSON.parse(UTF8.decode(line));
  } catch {
    throw new ParseError('fake-rows/1: a line is not UTF-8 JSON');
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new ParseError('fake-rows/1: a line is not an object');
  // The pre-Addendum-3 whole-document form ({format, rows}) is refused, never read as one row.
  if (Object.hasOwn(v, 'format') && Object.hasOwn(v, 'rows')) throw new ParseError('fake-rows/1: the old whole-document form');
  return v as ParsedRow;
}

const blank = (b: Uint8Array): boolean => b.every((x) => x === 0x20 || x === 0x09 || x === 0x0d);

/**
 * `fake-rows/1`: NDJSON, one row object per line, UTF-8. The line buffer holds one line at most; a line over PARSER_LINE_MAX_BYTES is a
 * ParseError. Rows are yielded one at a time, so memory does not grow with the input.
 */
async function* fakeRows(source: AsyncIterable<Uint8Array>): AsyncGenerator<ParsedRow> {
  let parts: Uint8Array[] = [];
  let held = 0;
  const take = (): Uint8Array => {
    const line = new Uint8Array(held);
    let off = 0;
    for (const p of parts) {
      line.set(p, off);
      off += p.length;
    }
    parts = [];
    held = 0;
    return line;
  };
  for await (const chunk of source) {
    let start = 0;
    for (let i = chunk.indexOf(NL); i !== -1; i = chunk.indexOf(NL, start)) {
      const piece = chunk.subarray(start, i);
      if (held + piece.length > PARSER_LINE_MAX_BYTES) throw new ParseError('fake-rows/1: a line is too long');
      parts.push(piece);
      held += piece.length;
      const line = take();
      if (!blank(line)) yield lineRow(line);
      start = i + 1;
    }
    const rest = chunk.subarray(start);
    if (held + rest.length > PARSER_LINE_MAX_BYTES) throw new ParseError('fake-rows/1: a line is too long');
    if (rest.length > 0) {
      // Copied: the chunk's buffer may be reused by the stream.
      parts.push(rest.slice());
      held += rest.length;
    }
  }
  if (held > 0) {
    const line = take();
    if (!blank(line)) yield lineRow(line);
  }
}

/** The rows of a byte stream in `format`, one at a time. UnknownFormat before any byte is read. */
export function parseStream(format: ParserFormat | string, source: AsyncIterable<Uint8Array>): AsyncGenerator<ParsedRow> {
  if (format === 'fake-rows/1') return fakeRows(source);
  throw new UnknownFormat();
}

/** The whole-buffer form, for tests and tools: the same line parser over one buffer. */
export function parseInput(format: ParserFormat | string, bytes: Uint8Array): ParsedRow[] {
  if (format !== 'fake-rows/1') throw new UnknownFormat();
  const out: ParsedRow[] = [];
  let start = 0;
  while (start <= bytes.length) {
    let end = bytes.indexOf(NL, start);
    if (end === -1) end = bytes.length;
    if (end - start > PARSER_LINE_MAX_BYTES) throw new ParseError('fake-rows/1: a line is too long');
    const line = bytes.subarray(start, end);
    if (line.length > 0 && !blank(line)) out.push(lineRow(line));
    start = end + 1;
  }
  return out;
}

/** The worker's side of `fake-rows/1`: a fake or persona adapter's rows as NDJSON bytes, one row per line. */
export function encodeFakeRows(rows: readonly unknown[]): Uint8Array {
  return new TextEncoder().encode(rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
}
