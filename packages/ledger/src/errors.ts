// The package's error classes and the decimal type, apart from index.ts so that custodial.ts can use them without a cycle.

/** A decimal as text: `^-?\d{1,16}(\.\d{1,4})?$`. Never a JS number. */
export type Decimal = string;

export type LedgerInputCode = 'bad_id' | 'too_few_lines' | 'unbalanced' | 'bad_amount' | 'bad_date' | 'too_many_lines' | 'already_corrected' | 'is_reversal' | 'bad_custodial';
export class LedgerInputError extends Error {
  code: LedgerInputCode;
  constructor(code: LedgerInputCode, message: string) {
    super(message);
    this.name = 'LedgerInputError';
    this.code = code;
  }
}

/** The database refused the caller (a 42501) or a row the caller needs is not visible to it. The route answers 404, never 500. */
export class LedgerRefused extends Error {
  code: 'not_found' = 'not_found';
  constructor() {
    super('not found');
    this.name = 'LedgerRefused';
  }
}
