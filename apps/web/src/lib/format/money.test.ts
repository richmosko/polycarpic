// POLY-108e: the display formatter. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { formatMoney, formatSigned } from './money.ts';

describe('formatMoney', () => {
  it('formats the drawn #no-prices figures exactly  [red if: grouping or places differ]', () => {
    expect(formatMoney('229644.7500')).toBe('$229,644.75');
    expect(formatMoney('36139.7300')).toBe('$36,139.73');
    expect(formatMoney('17430.7500')).toBe('$17,430.75');
    expect(formatMoney('0.0000')).toBe('$0.00');
    expect(formatMoney('1000')).toBe('$1,000.00');
  });
  it('writes a negative with U+2212 before the dollar sign  [red if: a hyphen or a trailing sign is used]', () => {
    expect(formatMoney('-1204.0000')).toBe('−$1,204.00');
    expect(formatMoney('-228440.7500')).toBe('−$228,440.75');
  });
  it('rounds half away from zero on the third place  [red if: it rounds half to even, truncates, or goes through a float]', () => {
    expect(formatMoney('0.0050')).toBe('$0.01');
    expect(formatMoney('0.0049')).toBe('$0.00');
    expect(formatMoney('2.0050')).toBe('$2.01');
    expect(formatMoney('-0.0050')).toBe('−$0.01');
    expect(formatMoney('1.9950')).toBe('$2.00');
    expect(formatMoney('0.1450')).toBe('$0.15');
  });
  it('shows a rounded-to-zero negative with no sign  [red if: minus zero is drawn]', () => {
    expect(formatMoney('-0.0049')).toBe('$0.00');
  });
  it('keeps sixteen whole digits exact  [red if: a Number is used]', () => {
    expect(formatMoney('9999999999999999.9999')).toBe('$10,000,000,000,000,000.00');
    expect(formatMoney('1234567890123456.0100')).toBe('$1,234,567,890,123,456.01');
  });
  it('refuses text that is not a decimal  [red if: it formats anything]', () => {
    for (const bad of ['', 'abc', '1e5', '1,000.00', '1.23456', '$5']) expect(() => formatMoney(bad), bad).toThrow(TypeError);
  });
});

describe('formatSigned', () => {
  it('puts + on a gain, nothing on zero, and keeps the minus  [red if: zero gets a sign]', () => {
    expect(formatSigned('5620.1000')).toBe('+$5,620.10');
    expect(formatSigned('0.0000')).toBe('$0.00');
    expect(formatSigned('-2250.0000')).toBe('−$2,250.00');
  });
});
