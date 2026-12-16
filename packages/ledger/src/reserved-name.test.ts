// POLY-212 (the Principal's, seceng-212's key): the reserved equity names and the key they are compared on.
import { describe, expect, it } from 'vitest';
import { isReservedEquityName, reservedNameKey } from './chart-types.ts';

describe('reservedNameKey and isReservedEquityName', () => {
  it.each([
    ['Retained earnings'],
    ['RETAINED EARNINGS'],
    ['retained   earnings'],
    ['Retained\u200B earnings'],
    ['Retained\u00A0earnings'],
    ['\uFF32etained earnings'],
    ['Net in\u00ADcome'],
    ['Net\u2060 income'],
    ['\uFEFFNet income'],
    ['Net\tincome'],
  ])('%j is reserved', (name) => {
    expect(isReservedEquityName(name)).toBe(true);
  });

  it.each([['Other income'], ['Net income tax'], ['Retained earnings 2'], ['Earnings retained'], ['Net incom\u0435']])('%j is not reserved', (name) => {
    expect(isReservedEquityName(name)).toBe(false);
  });

  it('the key folds width, case, invisibles and white space, and keeps everything else', () => {
    expect(reservedNameKey('  \uFF2Eet\u200D\u00A0\u00A0Income ')).toBe('net income');
    expect(reservedNameKey('Caf\u00E9')).toBe('caf\u00E9');
  });
});
