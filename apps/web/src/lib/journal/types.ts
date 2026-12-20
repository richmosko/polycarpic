// The wire shapes of hand entries (POLY-211 ruling §2.2). Held here until the ledger and posting packages export them; the pages read only these.
import type { PostedBy, Side } from '../transactions/types';

export type EntryClass = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type EntryTakes = 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';

/** One account of the chart with the class its line sentence needs, and why it takes no hand entry when it does not. */
export type EntryAccount = { id: string; number: string; name: string; path: string; class: EntryClass; normalSide: Side; /** POLY-215: a contra account; its normal side is the opposite of its class's. */ contra: boolean; takes: EntryTakes; systemKey?: string | null; /** POLY-220 addendum 5 §7: a locked custodial account (kept by hand where no feed covers). */ lockedAccount: boolean; /** POLY-220: the feed ranges of a locked account; empty for every other. */ feedRanges: { start: string; end: string | null }[]; /** POLY-209 §2 picker data: the root row's number and stored name, and the depth below it (a root's child is 1). */ groupNumber: string; groupName: string; depth: number; /** POLY-262 K3: the stored parent; the picker's tree is built from ids. */ parentId: string | null };

/** The one account Adjust balance leads its Other side list with (ruling R2). */
export const ADJUSTMENTS_KEY = 'reconciliation_adjustments';

/** A leg of a hand entry, with the account's stored normal side and whether the account is inactive now (ruling Addendum 2). */
export type ManualLeg = { accountId: string; side: Side; amount: string; memo: string | null; path: string; number: string; normalSide: Side; /** POLY-215 Addendum 2 §6: the account's class and contra flag, read beside its stored side. */ class: EntryClass; contra: boolean; inactive: boolean; /** POLY-206: the account's tax treatment, on income and expense legs. */ taxTag: string | null };
/** `replacedBy`: on an original, the entries that replaced it (POLY-222 D10); empty on a reversal. */
export type TrailEntry = {
  journalNumber: string;
  role: 'original' | 'reversal';
  postingDate: string;
  postedBy: PostedBy;
  postedAt: string;
  lines: ManualLeg[];
  replacedBy: { entryId: string; journalNumber: string; rawTransactionId: string | null }[];
};

/** A live hand entry on Posted: one row, however many lines. */
export type ManualRow = {
  kind: 'manual';
  entryId: string;
  journalNumber: string;
  postedDate: string;
  description: string;
  source: 'entry' | 'opening' | 'adjustment';
  /** An adjustment, or an opening balance on a linked account: the custodial account, and its linked line signed like a bank row (debit plus). */
  custodial: { id: string; name: string; institution: string; last4: string | null; accountType: LinkedTarget['accountType'] } | null;
  signedAmount: string | null;
  amount: string;
  currency: string;
  postedAt: string;
  postedBy: PostedBy;
  lines: ManualLeg[];
  trail: TrailEntry[];
  corrected: boolean;
};

/** The live opening balance an account carries, from the chart read. */
export type OpeningRef = { entryId: string; journalNumber: string } | null;

/** What Adjust balance and Set opening balance need to know of one linked account, from the Custodial Accounts card or the chart row (ruling §4). */
export type LinkedTarget = {
  /** The custodial account: the id the duplicates route takes. */
  custodialId: string;
  custodialName: string;
  institution: string;
  /** The last four digits of the number, or null. */
  last4: string | null;
  accountType: 'checking' | 'savings' | 'brokerage' | 'credit_card';
  /** The locked ledger account the entry's line 1 sits on. */
  account: { id: string; number: string; name: string; path: string; class: 'asset' | 'liability'; normalSide: Side };
  /** The first day of its earliest feed: an opening balance is dated before it. Null with no feed. */
  feedStart: string | null;
  /** The first and last day an adjustment may be dated on: the open feed's start (else the latest ended feed's) and, once ended, its last covered day. Null with no feed. */
  adjustFrom: string | null;
  adjustTo: string | null;
  /** Raw rows with no posted draft: how many, and the first. */
  staged: { count: number; first: { date: string; payee: string; amount: string } | null } | null;
};

/** One imported row that looks like the adjustment about to post (ruling §4, R10). */
export type DuplicateCandidate = {
  rawTransactionId: string;
  date: string;
  payee: string;
  amount: string;
  status: 'review' | 'posted';
  entryId: string | null;
  journalNumber: string | null;
};
