// POLY-196 (DESIGN 0.66.0 @ 832669183, Connections "A failed sync"): every recordable failure code maps to one of six reason groups; no
// recorded reason, or a code outside the 15, gives no sentence; the count appears only for a row refusal; the server-log line is for a
// manager or owner, and only for the groups a retry can't fix. Titles end [red if: <wrong build>].
import { describe, expect, it } from 'vitest';
import { FAILED_SYNC_LOG, FAILURE_GROUP, failedSync, failureReason } from './copy.ts';

const RECORDABLE = ['parser_unavailable', 'parser_timeout', 'parser_crashed', 'parse_failed', 'input_too_large', 'answer_too_large', 'too_many_rows', 'answer_invalid', 'row_shape', 'row_field', 'row_range', 'row_account', 'row_duplicate', 'run_timeout', 'internal'];
const ROWS = RECORDABLE.filter((c) => c.startsWith('row_'));
const AT = '2026-12-18T12:00:00Z';

describe('the code → group mapping', () => {
  it('maps exactly the 15 recordable codes [red if: a code has no group, or a group has a stray code]', () => expect(Object.keys(FAILURE_GROUP).sort()).toEqual([...RECORDABLE].sort()));
  it('uses six groups [red if: a group is merged or split]', () => expect(new Set(Object.values(FAILURE_GROUP)).size).toBe(6));
  for (const c of RECORDABLE) {
    it(`${c} has a sentence that never shows the code [red if: the raw code reaches the card]`, () => {
      const s = failureReason(c, c.startsWith('row_') ? 2 : null);
      expect(s).not.toBe('');
      expect(s).not.toContain(c);
    });
  }
  for (const c of [null, undefined, 'unrecorded', 'not_a_code', 'constructor', '__proto__']) {
    it(`${String(c)} gives no sentence [red if: an unknown or unrecorded code is worded]`, () => expect(failureReason(c, 3)).toBe(''));
  }
});

describe('the count', () => {
  it('names the count for a row refusal, singular for one, and "Transactions" with none', () => {
    for (const c of ROWS) {
      expect(failureReason(c, 4)).toMatch(/^4 transactions from one of this connection’s accounts/);
      expect(failureReason(c, 1)).toMatch(/^1 transaction from one/);
      expect(failureReason(c, null)).toMatch(/^Transactions from one/);
    }
  });
  it('never shows a count outside a row refusal [red if: failure_rows leaks into another group]', () => {
    for (const c of RECORDABLE.filter((x) => !x.startsWith('row_'))) expect(failureReason(c, 7)).not.toContain('7');
  });
});

describe('the server-log line', () => {
  it('ends the body for a manager on refused, read and size codes only [red if: a viewer sees it, or a retryable failure gets it]', () => {
    const fixable = new Set([...ROWS, 'parse_failed', 'answer_invalid', 'input_too_large', 'answer_too_large', 'too_many_rows']);
    for (const c of RECORDABLE) {
      const m = failedSync(AT, null, { failureCode: c, failureRows: c.startsWith('row_') ? 2 : null }, true).body;
      expect(m.endsWith(FAILED_SYNC_LOG), c).toBe(fixable.has(c));
      expect(failedSync(AT, null, { failureCode: c, failureRows: 2 }, false).body).not.toContain(FAILED_SYNC_LOG);
    }
  });
  it('a batch with no recorded reason keeps the old body exactly', () => {
    expect(failedSync(AT, null, { failureCode: 'unrecorded', failureRows: null }, true).body).toBe('Nothing from that sync was imported, and what was already imported is unchanged. The next import tries again on its own.');
  });
});
