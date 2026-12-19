// Why an import run failed (POLY-196 ruling §3). Stored on import_batch.failure_code; the DB's CHECK lists the same values (pin test).

export type ImportFailureCode =
  | 'parser_unavailable'
  | 'parser_timeout'
  | 'parser_crashed'
  | 'parse_failed'
  | 'input_too_large'
  | 'answer_too_large'
  | 'too_many_rows'
  | 'answer_invalid'
  | 'row_shape'
  | 'row_field'
  | 'row_range'
  | 'row_account'
  | 'row_duplicate'
  | 'run_timeout'
  | 'internal'
  | 'unrecorded';

export const IMPORT_FAILURE_CODES: readonly ImportFailureCode[] = [
  'parser_unavailable', 'parser_timeout', 'parser_crashed', 'parse_failed', 'input_too_large', 'answer_too_large', 'too_many_rows',
  'answer_invalid', 'row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate', 'run_timeout', 'internal', 'unrecorded',
];

/** The writer's refusals: the only codes that carry a row count. */
export type RowRefusal = 'row_shape' | 'row_field' | 'row_range' | 'row_account' | 'row_duplicate';
export const ROW_REFUSALS: readonly RowRefusal[] = ['row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate'];

/** A failed run's record: the code, and for a row refusal the rows refused (else null). */
export interface FailureRecord {
  code: ImportFailureCode;
  rows: number | null;
}

/** Thrown out of `ingest`. `first` names the first refused row's index and field for the log line, never its value. */
export class ImportFailure extends Error {
  code: ImportFailureCode;
  rows: number | null;
  first: { index: number; field: string | null } | null;
  constructor(code: ImportFailureCode, rows: number | null = null, first: { index: number; field: string | null } | null = null) {
    // SC9: the message is the code, a fixed string; never text from a parser, a ParseError or JSON.parse.
    super(code);
    this.name = 'ImportFailure';
    this.code = code;
    this.rows = rows;
    this.first = first;
  }
}
