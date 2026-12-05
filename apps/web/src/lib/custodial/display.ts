// How the Custodial Accounts page words its figures (DESIGN styled-screens/custodial-accounts.html; POLY-108 ruling §5).
import { formatMoney, formatSigned } from '../format/money';

export type Figure = { text: string; label?: string; tone?: 'gain' | 'loss' };
/** Why a figure has no value: no price feed yet, or the figure does not apply (a card has no cash). */
export type Absent = 'No price yet' | 'Not applicable';

/** A figure from a ledger decimal: money, or a dash that says why it is a dash. */
export function figure(value: string | null, absent: Absent, signed = false): Figure {
  if (value === null) return { text: '—', label: absent };
  if (!signed) return { text: formatMoney(value) };
  const text = formatSigned(value);
  return text.startsWith('+') ? { text, tone: 'gain' } : text.startsWith('−') ? { text, tone: 'loss' } : { text };
}

export const countOf = (n: number): string => `${n} ${n === 1 ? 'account' : 'accounts'}`;

/** The mask after the name whenever one is on file, for every role. */
export const maskOf = (last4: string | null): string | null => (last4 === null ? null : `··${last4}`);

/** The owed line of the totals card: the net is of book value while market value is a dash. */
export function owedLine(owed: string, net: string | null, netOf: 'market' | 'book'): { owed: string; net: string | null; netWord: string } {
  return { owed: formatMoney(owed), net: net === null ? null : formatMoney(net), netWord: netOf === 'book' ? 'net book value' : 'net' };
}
