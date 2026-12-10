// POLY-191f: cleaning bank text and deriving a rule's pattern (seceng D31, D49, tests 12 and 41).
import { describe, expect, it } from 'vitest';
import { cleanBankText, rulePattern } from './text.ts';

// one point from each of D31's ranges, and the ends of each
const HIDDEN = [0x01, 0x09, 0x1f, 0x7f, 0x85, 0x9f, 0x061c, 0x200e, 0x200f, 0x202a, 0x202e, 0x2066, 0x2069].map((n) => String.fromCodePoint(n));

describe('cleanBankText', () => {
  it('removes every control and bidirectional character  [red if: one range survives]', () => {
    for (const c of HIDDEN) expect(cleanBankText(`a${c}b`, 500), `U+${c.codePointAt(0)!.toString(16)}`).toBe('ab');
  });
  it('keeps ordinary text, a formula prefix and spacing; normalises to NFC', () => {
    expect(cleanBankText('=1+1 Café  — ›', 500)).toBe('=1+1 Café  — ›');
  });
  it('cuts to the bound in characters, never splitting a surrogate pair', () => {
    expect(cleanBankText('\u{1f600}\u{1f600}\u{1f600}', 2)).toBe('\u{1f600}\u{1f600}');
    expect(cleanBankText('x'.repeat(501), 500)).toHaveLength(500);
  });
});

describe('rulePattern', () => {
  it('cleans, trims, collapses whitespace and lower-cases  [red if: the payee is stored as sent]', () => {
    expect(rulePattern('  Blue \t  Bottle\u202e\u00a0COFFEE\u0007 ')).toBe('blue bottle coffee');
  });
  it('is cut to 100 characters', () => {
    expect(rulePattern('A'.repeat(101))).toBe('a'.repeat(100));
  });
  it('is empty when there is nothing to match', () => {
    for (const p of ['', '   ', HIDDEN.join(''), '\u202e \u2066']) expect(rulePattern(p)).toBe('');
  });
});
