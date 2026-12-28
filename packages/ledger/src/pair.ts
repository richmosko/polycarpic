// The one pairing of an imported entry's locked bank lines with its raw rows (POLY-222 ruling §3.1). Pure: the Posted read (`ungroupable`) and the
// ungroup route call this same function with the same cleaned payee, so what the page offers and what the server does cannot differ.
import { unitsOrNull } from './units.ts';

/** One of E's locked bank lines, in line order. `native` is signed. */
export interface PairLine {
  custodialAccountId: string;
  currency: string;
  native: string;
  memo: string | null;
}

/** One of E's raw rows. `amount` is signed; `memo` is the caller's cleaned payee (`cleanBankText(payee, BANK_TEXT_MAX)`). */
export interface PairRow {
  id: string;
  custodialAccountId: string | null;
  currency: string;
  amount: string;
  memo: string;
}

/**
 * Row id to line index, only when the pairing is a bijection on the key (custodial id, currency, amount at the journal's scale, memo as stored): equal counts
 * overall and per key. Within a key, lines in line order go to rows in id order. A null line memo pairs with nothing. Otherwise null.
 */

/** The pairing key. JSON keeps the four parts apart whatever text a memo holds. */
const keyOf = (custodialAccountId: string, currency: string, units: bigint, memo: string): string => JSON.stringify([custodialAccountId.toLowerCase(), currency, units.toString(), memo]);

export function pairBankLines(lines: readonly PairLine[], rows: readonly PairRow[]): Map<string, number> | null {
  if (lines.length !== rows.length) return null;
  const byKey = new Map<string, number[]>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const c = unitsOrNull(l.native);
    // A null memo, or an amount that is not a decimal, pairs with nothing.
    if (l.memo === null || c === null) return null;
    const k = keyOf(l.custodialAccountId, l.currency, c, l.memo);
    byKey.set(k, [...(byKey.get(k) ?? []), i]);
  }
  const rowsByKey = new Map<string, PairRow[]>();
  for (const r of rows) {
    const c = unitsOrNull(r.amount);
    if (r.custodialAccountId === null || c === null) return null;
    const k = keyOf(r.custodialAccountId, r.currency, c, r.memo);
    rowsByKey.set(k, [...(rowsByKey.get(k) ?? []), r]);
  }
  if (rowsByKey.size !== byKey.size) return null;
  const out = new Map<string, number>();
  for (const [k, idx] of byKey) {
    const rs = rowsByKey.get(k);
    if (!rs || rs.length !== idx.length) return null;
    // Within a key the lines are byte-identical, so the order cannot change a bank line; ids give one answer every time.
    const sorted = [...rs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sorted.forEach((r, j) => out.set(r.id, idx[j]!));
  }
  // A row id given twice would collapse in the map: not a bijection.
  return out.size === rows.length ? out : null;
}
