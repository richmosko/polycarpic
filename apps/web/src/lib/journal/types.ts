// The wire shapes of hand entries (POLY-211 ruling §2.2). Held here until the ledger and posting packages export them; the pages read only these.
import type { PostedBy, Side } from '../transactions/types';

export type EntryClass = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type EntryTakes = 'yes' | 'inactive' | 'custodial' | 'securities' | 'kept';

/** One account of the chart with the class its line sentence needs, and why it takes no hand entry when it does not. */
export type EntryAccount = { id: string; number: string; name: string; path: string; class: EntryClass; normalSide: Side; takes: EntryTakes };

/** A leg of a hand entry, with the account's stored normal side and whether the account is inactive now (ruling Addendum 2). */
export type ManualLeg = { accountId: string; side: Side; amount: string; memo: string | null; path: string; number: string; normalSide: Side; inactive: boolean };
export type TrailEntry = { journalNumber: string; role: 'original' | 'reversal'; postingDate: string; postedBy: PostedBy; postedAt: string; lines: ManualLeg[] };

/** A live hand entry on Posted: one row, however many lines. */
export type ManualRow = {
  kind: 'manual';
  entryId: string;
  journalNumber: string;
  postedDate: string;
  description: string;
  source: 'entry' | 'opening';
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
