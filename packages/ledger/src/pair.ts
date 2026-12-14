// The one pairing of an imported entry's locked bank lines with its raw rows (POLY-222 ruling §3.1). Pure: the Posted read (`ungroupable`) and the
// ungroup route call this same function with the same cleaned payee, so what the page offers and what the server does cannot differ.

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
 * Row id to line index, only when the pairing is a bijection on the key (custodial id, currency, amount in cents, memo as stored): equal counts
 * overall and per key. Within a key, lines in line order go to rows in id order. A null line memo pairs with nothing. Otherwise null.
 */
export function pairBankLines(lines: readonly PairLine[], rows: readonly PairRow[]): Map<string, number> | null {
  void lines;
  void rows;
  throw new Error('pairBankLines: not built');
}
