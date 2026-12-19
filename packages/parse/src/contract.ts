// The parser sandbox's wire contract (POLY-196 ruling §5; ARCH §2.3). Plain JSON both ways; nothing here trusts what it reads.

/** One parsed transaction: exactly the fields an adapter reported before the sandbox. The worker's writer checks every one. */
export interface ParsedRow {
  providerAccountRef: string;
  postedDate: string;
  amount: string;
  currency: string;
  payee: string;
  memo: string;
  providerTxnId: string | null;
  providerCategory?: string;
  payload: Record<string, unknown>;
}

/** The formats a parser knows. POLY-77 adds the real ones. */
export type ParserFormat = 'fake-rows/1';
export const PARSER_FORMATS: readonly ParserFormat[] = ['fake-rows/1'];
export const isParserFormat = (v: unknown): v is ParserFormat => typeof v === 'string' && (PARSER_FORMATS as readonly string[]).includes(v);

/** `'accounts'` is reserved for POLY-77 and refused today. */
export type ParseKind = 'transactions' | 'ping';

export interface ParseHeader {
  v: 1;
  id: string;
  kind: ParseKind;
  format?: ParserFormat;
}

/** The parser's own refusals; the worker maps each to an import failure code. */
export type ParserRefusal = 'parse_failed' | 'unknown_format' | 'input_too_large' | 'frame_invalid' | 'parser_busy' | 'parser_crashed' | 'parser_timeout';
export const PARSER_REFUSALS: readonly ParserRefusal[] = ['parse_failed', 'unknown_format', 'input_too_large', 'frame_invalid', 'parser_busy', 'parser_crashed', 'parser_timeout'];

/**
 * Addendum 3: an answer is a stream of frames. A head first: `ok: true`, or `ok: false` with a code, which ends the answer. Then one frame per
 * row. Then the end, carrying the count of row frames. A refusal head after some rows ends the answer and the rows are dropped.
 */
export type ParseAnswerHead = { v: 1; id: string; ok: true } | { v: 1; id: string; ok: false; code: ParserRefusal };
export type ParseAnswerEnd = { v: 1; id: string; end: true; rows: number };
export type ParseAnswer = ParseAnswerHead | ParsedRow | ParseAnswerEnd;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A header as the parser reads it: exactly these keys, or null. A `ping` carries no format; a `transactions` request must. */
export function readHeader(value: unknown): ParseHeader | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.some((k) => k !== 'v' && k !== 'id' && k !== 'kind' && k !== 'format')) return null;
  if (o.v !== 1 || typeof o.id !== 'string' || !UUID.test(o.id)) return null;
  if (o.kind === 'ping') return keys.includes('format') ? null : { v: 1, id: o.id, kind: 'ping' };
  if (o.kind !== 'transactions' || typeof o.format !== 'string') return null;
  // An unknown format is answered `unknown_format`, not `frame_invalid`: the header is still well-formed.
  return { v: 1, id: o.id, kind: 'transactions', format: o.format as ParserFormat };
}
