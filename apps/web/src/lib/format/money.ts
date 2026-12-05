// Display money from a 4-decimal string (the ledger's form), never through a float (POLY-108 ruling §5).
// Two places, half away from zero, a U+2212 minus before the dollar sign, thousands grouped.
const AMOUNT = /^(-?)(\d{1,16})(?:\.(\d{1,4}))?$/;

export function formatMoney(amount: string): string {
  const m = AMOUNT.exec(amount);
  if (!m) throw new TypeError('formatMoney: not a decimal string');
  const [, sign, whole, frac = ''] = m;
  const padded = frac.padEnd(4, '0');
  let cents = BigInt(whole! + padded.slice(0, 2));
  if (padded.charCodeAt(2) >= 53) cents += 1n; // the third place is 5 or more: round the magnitude up
  const digits = cents.toString().padStart(3, '0');
  const dollars = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
  const negative = sign === '-' && cents !== 0n;
  return `${negative ? '−' : ''}$${dollars}.${digits.slice(-2)}`;
}

/** A signed figure for Unrealized: '+' on a gain. Zero carries no sign. */
export function formatSigned(amount: string): string {
  const text = formatMoney(amount);
  return text.startsWith('−') || text === '$0.00' ? text : `+${text}`;
}
