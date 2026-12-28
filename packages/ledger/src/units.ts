// The reader of one stored amount for a correction, an ungroup, a combine and a pairing. The journal and the raw rows hold numeric(20,4);
// the database hands it over as text, and this turns that text into signed ten-thousandths, exactly. Strict: anything else is a fault to
// stop on, never a zero and never a cut-off decimal. Sums (custodial.ts, dashboard.ts, gl-reads.ts) may run past sixteen digits and keep
// their own readers.

const AMOUNT = /^(-?)([0-9]{1,16})(?:\.([0-9]{1,4}))?$/;

/** Signed ten-thousandths of a decimal text at the journal's scale; null when the text is not such a decimal. */
export function unitsOrNull(amount: string): bigint | null {
  const m = typeof amount === 'string' ? AMOUNT.exec(amount) : null;
  if (!m) return null;
  const v = BigInt(m[2]! + (m[3] ?? '').padEnd(4, '0'));
  return m[1] === '-' ? -v : v;
}

/** As `unitsOrNull`, for a text the database wrote: throws on anything else. The message never carries the text. */
export function units(amount: string): bigint {
  const v = unitsOrNull(amount);
  if (v === null) throw new Error('not a journal amount');
  return v;
}
