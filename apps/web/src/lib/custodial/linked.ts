// What the Custodial Accounts card needs to offer Adjust balance and Set opening balance on a linked account (POLY-216 ruling §4). The page receives this beside
// the strict account shape, never inside it; a viewer's copy holds only what the details row reads.
import { signed, cents } from '../transactions/money';
import { shortDate } from '../transactions/format';
import type { EntryAccount, LinkedTarget } from '../journal/types';
import type { FeedFacts } from './feed';

/** The ledger's per-custodial read, as the page load serialises it. */
export type LinkedInfoIn = {
  custodialId: string;
  canAdjust: boolean;
  lockedAccountId: string | null;
  opening: { entryId: string; journalNumber: string } | null;
  feed: FeedFacts;
  adjustments: { count: number; net: string; last: { date: string; reason: string } | null };
  staged: { count: number; first: { date: string; payee: string; amount: string } | null };
};

export type LinkedCard = {
  canAdjust: boolean;
  opening: { entryId: string; journalNumber: string } | null;
  feed: FeedFacts;
  adjustments: LinkedInfoIn['adjustments'];
  staged: LinkedInfoIn['staged'] | null;
  /** The locked ledger account the entry's line 1 sits on; null when the account has none or the viewer reads no accounts. */
  account: LinkedTarget['account'] | null;
};

/** Per custodial id: the card's linked read. A viewer's copy never carries staged rows and offers nothing; it reads the ranges, the moves and the held count (POLY-220 PC8). */
export function linkedCards(infos: readonly LinkedInfoIn[], accounts: readonly EntryAccount[], manager: boolean): Record<string, LinkedCard> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return Object.fromEntries(
    infos.map((i) => {
      const a = manager && i.lockedAccountId ? byId.get(i.lockedAccountId) : undefined;
      const account = a && (a.class === 'asset' || a.class === 'liability') ? { id: a.id, number: a.number, name: a.name, path: a.path, class: a.class, normalSide: a.normalSide } : null;
      const card: LinkedCard = {
        canAdjust: manager && i.canAdjust && account !== null,
        opening: i.opening,
        feed: manager ? i.feed : { ...i.feed, canMove: false },
        adjustments: i.adjustments,
        staged: manager ? i.staged : null,
        account,
      };
      return [i.custodialId, card];
    }),
  );
}

/** "2 this year, net −$52.18 · the last on Aug 2, “Interest the feed rounded down.”", or null when there is none. */
export function adjustmentsLine(a: LinkedInfoIn['adjustments']): string | null {
  if (a.count === 0) return null;
  const last = a.last ? ` · the last on ${shortDate(a.last.date)}, “${a.last.reason}”` : '';
  return `${a.count} this year, net ${signed(cents(a.net))}${last}`;
}
