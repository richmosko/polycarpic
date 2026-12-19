// POLY-196 (ruling.md @ 954a64fd §2, Addendum 3): the parser limits are exported constants with the ruled values. Titles end [red if: <wrong build>].
// Red today: packages/parse does not exist.
import { describe, expect, it } from 'vitest';
import * as L from './limits.ts';

describe('the ruled limits (§2)', () => {
  it('each constant has the ruled value [red if: a limit moves without a ruling]', () => {
    expect({
      PARSER_HEADER_MAX_BYTES: L.PARSER_HEADER_MAX_BYTES,
      PARSER_INPUT_MAX_BYTES: L.PARSER_INPUT_MAX_BYTES,
      PARSER_ANSWER_MAX_BYTES: L.PARSER_ANSWER_MAX_BYTES,
      PARSER_ROWS_MAX: L.PARSER_ROWS_MAX,
      PARSER_CHILD_DEADLINE_MS: L.PARSER_CHILD_DEADLINE_MS,
      PARSER_REQUEST_DEADLINE_MS: L.PARSER_REQUEST_DEADLINE_MS,
      IMPORT_RUN_DEADLINE_MS: L.IMPORT_RUN_DEADLINE_MS,
      PARSER_CHILD_HEAP_MB: L.PARSER_CHILD_HEAP_MB,
      PARSER_ROW_MAX_BYTES: L.PARSER_ROW_MAX_BYTES,
      PARSER_LINE_MAX_BYTES: L.PARSER_LINE_MAX_BYTES,
      PAYEE_MAX: L.PAYEE_MAX, MEMO_MAX: L.MEMO_MAX, CATEGORY_MAX: L.CATEGORY_MAX, TXN_ID_MAX: L.TXN_ID_MAX, ACCOUNT_REF_MAX: L.ACCOUNT_REF_MAX,
      PAYLOAD_MAX_BYTES: L.PAYLOAD_MAX_BYTES, PAYLOAD_MAX_DEPTH: L.PAYLOAD_MAX_DEPTH,
    }).toEqual({
      PARSER_HEADER_MAX_BYTES: 4_096,
      PARSER_INPUT_MAX_BYTES: 8_388_608,
      PARSER_ANSWER_MAX_BYTES: 16_777_216,
      PARSER_ROWS_MAX: 20_000,
      PARSER_CHILD_DEADLINE_MS: 8_000,
      PARSER_REQUEST_DEADLINE_MS: 10_000,
      IMPORT_RUN_DEADLINE_MS: 60_000,
      PARSER_CHILD_HEAP_MB: 32, // Addendum 3
      PARSER_ROW_MAX_BYTES: 65_536, // Addendum 3: one answer frame
      PARSER_LINE_MAX_BYTES: 65_536, // Addendum 3: one fake-rows/1 line
      PAYEE_MAX: 200, MEMO_MAX: 500, CATEGORY_MAX: 100, TXN_ID_MAX: 200, ACCOUNT_REF_MAX: 200,
      PAYLOAD_MAX_BYTES: 32_768, PAYLOAD_MAX_DEPTH: 32,
    });
  });

  it('the child deadline is inside the worker\'s request deadline, which is inside the run deadline [red if: the worker can give up before the server kills the child]', () => {
    expect(L.PARSER_CHILD_DEADLINE_MS).toBeLessThan(L.PARSER_REQUEST_DEADLINE_MS);
    expect(L.PARSER_REQUEST_DEADLINE_MS).toBeLessThan(L.IMPORT_RUN_DEADLINE_MS);
  });
});
