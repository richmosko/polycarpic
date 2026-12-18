// The format parsers (POLY-196 ruling §5). Runs in the sandbox's child only. A parser shapes bytes into rows; it validates nothing the
// worker's writer checks, and the writer trusts nothing it returns.
import type { ParsedRow, ParserFormat } from './contract.ts';
import { decodeJson, encodeJson, FrameInvalid } from './frame.ts';

export class ParseError extends Error {
  constructor(message = 'parse failed') {
    super(message);
    this.name = 'ParseError';
  }
}

/** The format is not one this parser knows: answered `unknown_format`. A ParseError, raised before the body is read. */
export class UnknownFormat extends ParseError {
  constructor() {
    super('unknown format');
    this.name = 'UnknownFormat';
  }
}

/** `fake-rows/1`: `{"format":"fake-rows/1","rows":[...]}`. Rows pass through as read; the writer checks them. */
function parseFakeRows(bytes: Uint8Array): ParsedRow[] {
  let doc: unknown;
  try {
    doc = decodeJson(bytes);
  } catch (e) {
    if (e instanceof FrameInvalid) throw new ParseError('fake-rows/1: not UTF-8 JSON');
    throw e;
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new ParseError('fake-rows/1: not an object');
  const o = doc as Record<string, unknown>;
  if (o.format !== 'fake-rows/1' || !Array.isArray(o.rows)) throw new ParseError('fake-rows/1: no rows');
  return o.rows as ParsedRow[];
}

export function parseInput(format: ParserFormat | string, bytes: Uint8Array): ParsedRow[] {
  if (format === 'fake-rows/1') return parseFakeRows(bytes);
  throw new UnknownFormat();
}

/** The worker's side of `fake-rows/1`: a fake or persona adapter's rows as the bytes it hands the sandbox. */
export const encodeFakeRows = (rows: readonly unknown[]): Uint8Array => encodeJson({ format: 'fake-rows/1', rows });
