// A persona profile (kickoff §2.11): the data a seeded generator turns into a household's rows. Amounts are integer cents;
// a negative amount leaves the account (a liability account, the card, is negative when it owes). Masks are four characters.

export type AccountKind = 'checking' | 'savings' | 'card' | 'brokerage';

export interface PersonaAccount {
  ref: string;
  name: string;
  /** The last four characters only; a persona never carries a number (SECURITY A-9). */
  numberMask: string;
  kind: AccountKind;
  /** The balance before the first day of history, in cents (negative for a card that owes). */
  openingCents: number;
  /** True when the account's rows carry provider transaction ids, so both de-dup paths run across a persona. */
  txnIds: boolean;
}

/** When a row falls. Dates are UTC calendar days. A day past a month's end lands on its last day. */
export type Schedule =
  | { every: 'month'; day: number }
  | { every: 'semimonthly'; days: readonly [number, number] }
  | { every: 'biweekly'; /** Any date the cadence lands on, ISO yyyy-mm-dd. */ anchor: string }
  | { every: 'week'; /** 0 = Sunday. */ weekday: number };

/** A bill, a subscription or a small recurring credit. `amountCents` is signed; the row varies by up to `amountJitterCents` either way. */
export interface RecurringPayee {
  id: string;
  accountRef: string;
  payee: string;
  memo?: string;
  /** The bank's category the adapter reports for it (POLY-65); outside the de-dup hash. */
  providerCategory?: string;
  schedule: Schedule;
  amountCents: number;
  /** The posting day moves by up to this many days either way, fixed per month (monthly schedules). */
  jitterDays: number;
  amountJitterCents: number;
}

export interface Salary {
  accountRef: string;
  payee: string;
  memo?: string;
  providerCategory?: string;
  cadence: Schedule;
  amountCents: number;
}

/** Day-to-day spending on one account: on each day a draw under `perDay` makes one purchase, its payee and size drawn from the category. */
export interface SpendCategory {
  id: string;
  accountRef: string;
  payees: readonly string[];
  providerCategory?: string;
  /** The chance of a purchase on a given day, 0 to 1. */
  perDay: number;
  minCents: number;
  maxCents: number;
}

export interface OneOff {
  id: string;
  date: string;
  accountRef: string;
  payee: string;
  memo?: string;
  providerCategory?: string;
  amountCents: number;
}

/** A fixed movement between two of the persona's accounts: out of `from`, into `to`, the same amount on the same day. */
export interface Transfer {
  id: string;
  from: string;
  to: string;
  schedule: Schedule;
  amountCents: number;
  payeeOut: string;
  payeeIn: string;
}

/** The card's payment: on its day each month, the previous month's card purchases, out of `from` and into `card`. */
export interface CardPayment {
  from: string;
  card: string;
  day: number;
  payeeOut: string;
  payeeIn: string;
}

export interface PersonaProfile {
  /** The provider id a connection names to be served by this persona. */
  id: string;
  seed: string;
  /** Rows exist only from this day through `historyTo`, inclusive. */
  historyFrom: string;
  historyTo: string;
  /** The day the balance an account reports is as of. */
  balanceAsOf: string;
  accounts: readonly PersonaAccount[];
  salary: Salary;
  recurring: readonly RecurringPayee[];
  spend: readonly SpendCategory[];
  oneOffs: readonly OneOff[];
  transfers: readonly Transfer[];
  cardPayment: CardPayment;
}
