// The parser sandbox's limits (POLY-196 ruling §2; ARCH §2.3). Tests inject small values; they never race these constants.

/** The request's header frame: JSON only. */
export const PARSER_HEADER_MAX_BYTES = 4_096;
/** The request's body frame. 19.9x the largest persona's two years (421,153 B). Also the cap on an import-file upload (POLY-77). */
export const PARSER_INPUT_MAX_BYTES = 8_388_608;
/** The answer frame; the worker refuses a longer one from its length prefix, before reading it. */
export const PARSER_ANSWER_MAX_BYTES = 16_777_216;
/** Rows in one answer. 19.8x the largest account (1,010). */
export const PARSER_ROWS_MAX = 20_000;
/** The server SIGKILLs a child that has not answered by then. */
export const PARSER_CHILD_DEADLINE_MS = 8_000;
/** The worker's total from connect to the answer's last byte: a deadline, never an idle timer. */
export const PARSER_REQUEST_DEADLINE_MS = 10_000;
/** The worker's total across every request of one import run. */
export const IMPORT_RUN_DEADLINE_MS = 60_000;
/** The child's --max-old-space-size (Addendum 3: every parser works in bounded pieces). */
export const PARSER_CHILD_HEAP_MB = 32;
/** One frame of a streamed answer (a head, one row, or the end); the server kills a child that sends a longer one. */
export const PARSER_ROW_MAX_BYTES = 65_536;
/** One NDJSON line of `fake-rows/1`; a longer line is parse_failed. */
export const PARSER_LINE_MAX_BYTES = 65_536;

/** Field caps in code points, each equal to its DB CHECK. */
export const PAYEE_MAX = 200;
export const MEMO_MAX = 500;
export const CATEGORY_MAX = 100;
export const TXN_ID_MAX = 200;
export const ACCOUNT_REF_MAX = 200;

/** A row's payload: serialized UTF-8 bytes (half the DB's pg_column_size 65,536) and nesting depth. */
export const PAYLOAD_MAX_BYTES = 32_768;
export const PAYLOAD_MAX_DEPTH = 32;
