// Bank text and rule patterns (D31, D49), in one module so that display, the entry's text and a rule's pattern are cleaned alike.
// POLY-196 Addendum 2 (lead, T-109): also the line and paragraph separators, the zero-width characters and the tag characters.
const CONTROLS = /[\p{Cc}\u061C\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

const cut = (s: string, max: number): string => [...s].slice(0, max).join('');

/** Control and bidirectional characters removed, NFC, cut to `max` characters. A formula prefix stays: escaping it is an export's job. */
export function cleanBankText(s: string, max: number): string {
  return cut(s.normalize('NFC').replace(CONTROLS, ''), max);
}

/** The payee as rules compare it: cleaned, trimmed, whitespace collapsed, lower case. */
export function normalizeForRule(payee: string): string {
  return payee.normalize('NFC').replace(CONTROLS, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** A new rule's pattern. Empty when the payee has nothing to match. */
export function rulePattern(payee: string): string {
  return cut(normalizeForRule(payee), 100);
}

/** Whether `s` holds a control or bidirectional character. */
export const hasControl = (s: string): boolean => new RegExp(CONTROLS.source, 'u').test(s);
