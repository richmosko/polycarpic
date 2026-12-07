// Money on the review screens: cents as BigInt, never a float.
import { formatMoney, formatSigned } from '../format/money';

/** Cents of a ledger decimal string ("-84.2000" → -8420n). */
export function cents(amount: string): bigint {
  const negative = amount.startsWith('-');
  const [whole = '0', frac = ''] = (negative ? amount.slice(1) : amount).split('.');
  const n = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0').slice(0, 2));
  return negative ? -n : n;
}

const abs = (n: bigint) => (n < 0n ? -n : n);
const plain = (n: bigint) => `${n < 0n ? '-' : ''}${abs(n) / 100n}.${String(abs(n) % 100n).padStart(2, '0')}`;

/** "$84.20": a side column carries the sign. */
export const money = (n: bigint) => formatMoney(plain(abs(n)));
/** "−$84.20" / "+$1,500.00": a bank amount. */
export const signed = (n: bigint) => formatSigned(plain(n));
/** What an amount field shows: "1,500.00". */
export const fieldText = (amount: string) => money(cents(amount)).slice(1);
/** What the routes take: "1500.00". */
export const decimal = (n: bigint) => plain(n);

// Dollars and cents above $0.00; thousands separators only where they belong; no exponent, sign or third place.
const TYPED = /^(\d{1,3}(,\d{3})*|\d+)(\.\d{0,2})?$|^\.\d{1,2}$/;
const MAX_DIGITS = 14;

/** Cents of what a person typed, or null when it is not an amount above $0.00. */
export function typedCents(text: string): bigint | null {
  const t = text.trim();
  if (!TYPED.test(t)) return null;
  const bare = t.replaceAll(',', '');
  const [whole = ''] = bare.split('.');
  if (whole.length > MAX_DIGITS) return null;
  const n = cents(bare.startsWith('.') ? `0${bare}` : bare);
  return n > 0n ? n : null;
}
