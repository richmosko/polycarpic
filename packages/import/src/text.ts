// Bank text and rule patterns (D31, D49), in one module so that display, the entry's text and a rule's pattern are cleaned alike.
const CONTROLS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;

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

/** Control and bidirectional characters removed, NFC; never cut (POLY-196 L6: a cut would change a row's identity). */
export function cleanText(s: string): string {
  return s.normalize('NFC').replace(CONTROLS, '');
}

/** Whether `s` holds a control or bidirectional character. */
export const hasControl = (s: string): boolean => new RegExp(CONTROLS.source, 'u').test(s);
