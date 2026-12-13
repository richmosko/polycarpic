// What a custodial card says about where its entries come from (DESIGN § Custodial accounts and their feeds; POLY-220 ruling §4's card read).
// A feed is a half-open range [start, end): `end` is the first day kept by hand again, null while the feed is open.
import { longDate } from '../transactions/format';
import { journalId } from '../transactions/requests';

export type FeedProvider = { name: string; mask: string | null; institution: string | null; unlinkedAt: string | null };
export type FeedRange = { id: string; start: string; end: string | null; provider: FeedProvider | null };
export type FeedMove = { from: string; to: string; by: string; at: string; reason: string };

/** The ledger's feed facts for one custodial account, as the card read carries them (ruling §4). */
export type FeedFacts = {
  ranges: FeedRange[];
  latestHand: { date: string; journalNumber: string } | null;
  handCount: number;
  firstPostedImport: string | null;
  held: { count: number };
  moves: FeedMove[];
  canMove: boolean;
};

export type FeedState = 'new' | 'unfed' | 'fed' | 'ended';

const dayBefore = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
export const dayAfter = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export { dayBefore };

export const openRange = (f: FeedFacts): FeedRange | null => f.ranges.find((r) => r.end === null) ?? null;
export const lastRange = (f: FeedFacts): FeedRange | null => f.ranges.at(-1) ?? null;

/** new: nothing posted and no feed; unfed: hand entries, no feed ever; fed: an open range; ended: ranges, none open. */
export function feedState(f: FeedFacts): FeedState {
  if (openRange(f)) return 'fed';
  if (f.ranges.length > 0) return 'ended';
  return f.handCount === 0 ? 'new' : 'unfed';
}

/** The muted line under the card's name. */
export function sourceLine(f: FeedFacts): string {
  const open = openRange(f);
  if (open) return f.ranges.length === 1 ? `Feed from ${longDate(open.start)} · by hand before it` : `Feed from ${longDate(open.start)} · by hand before it and between feeds`;
  const last = lastRange(f);
  if (!last || last.end === null) return 'By hand · no feed';
  return `By hand from ${longDate(last.end)} · feed ${longDate(last.start)} to ${longDate(dayBefore(last.end))}`;
}

export const providerLabel = (p: FeedProvider | null): string => (p ? `${p.name}${p.mask ? ` ··${p.mask}` : ''}${p.institution ? ` at ${p.institution}` : ''}` : 'a provider account');

export type Span = { kind: 'hand' | 'feed'; text: string };

/** The ordered list of "Where its entries come from", oldest first. */
export function spans(f: FeedFacts): Span[] {
  const out: Span[] = [];
  const hand = (to: string | null, first: boolean): Span => {
    const upTo = to ? `to ${longDate(dayBefore(to))}` : 'since the feed ended';
    const detail = first && f.latestHand ? ` · ${f.handCount} ${f.handCount === 1 ? 'entry' : 'entries'}, the latest ${journalId(f.latestHand.journalNumber)} (${longDate(f.latestHand.date)})` : '';
    return { kind: 'hand', text: `By hand ${upTo}${detail}` };
  };
  if (f.ranges.length === 0) return f.handCount > 0 ? [{ kind: 'hand', text: `By hand · ${f.handCount} ${f.handCount === 1 ? 'entry' : 'entries'}${f.latestHand ? `, the latest ${journalId(f.latestHand.journalNumber)} (${longDate(f.latestHand.date)})` : ''}` }] : [];
  f.ranges.forEach((r, i) => {
    if (i === 0) out.push(hand(r.start, true));
    const days = r.end ? `${longDate(r.start)} to ${longDate(dayBefore(r.end))}` : `from ${longDate(r.start)}`;
    const un = r.provider?.unlinkedAt ? `, unlinked ${longDate(r.provider.unlinkedAt.slice(0, 10))}` : '';
    out.push({ kind: 'feed', text: `Feed ${days} · ${providerLabel(r.provider)}${un}` });
    const next = f.ranges[i + 1];
    if (r.end && (!next || next.start !== r.end)) out.push({ kind: 'hand', text: `By hand from ${longDate(r.end)}${next ? ` to ${longDate(dayBefore(next.start))}` : ''}` });
  });
  return out;
}

export const FEED_COPY = {
  heading: 'Where its entries come from',
  gloss:
    'Its feed start (the bank feed’s start date) is the first day its imports count from. Before it, and after a feed ends, its entries are kept by hand (manual journal entries). No day is both.',
  noFeed: 'No feed. To import its transactions, choose it for an account in a connection on Connections; its feed then starts after its latest entry by hand.',
  nothingPosted: 'Nothing posted yet. Set its opening balance, then enter its transactions by hand, or choose it in a connection on Connections to import them.',
  keptBadge: 'Kept by hand',
  keptTip: 'No feed: its entries are entered by hand (manual entries).',
  movesHint: 'Every move, newest first. A move is kept for good; a later move never edits an earlier one.',
  heldHeading: (n: number) => `Not offered for posting · ${n}`,
  heldBody: (source: string, before: string | null) =>
    `${source} sent these for days kept by hand${before ? `, before ${longDate(before)}, its feed start` : ''}. They are kept as sent, read-only, and never count in the books. They are also listed in For review with why.`,
  heldShow: (n: number) => `Show the ${n} transactions`,
  heldMore: 'Show 25 more',
  heldCount: (shown: number, total: number) => `${shown} of ${total}, newest first.`,
  movesHeading: (n: number) => `Feed start moves · ${n}`,
} as const;

/** The menu's notes under its items, by feed state. */
export function menuNotes(f: FeedFacts): { entry: string | null; adjust: string | null; move: string | null } {
  const open = openRange(f);
  const last = lastRange(f);
  if (open) return { entry: `Dated before ${longDate(open.start)}, its feed start.`, adjust: null, move: `Now ${longDate(open.start)}.` };
  if (last && last.end) return { entry: `Dated before ${longDate(f.ranges[0]!.start)} or from ${longDate(last.end)}: the feed covered the days between.`, adjust: `Dated ${longDate(last.start)} to ${longDate(dayBefore(last.end))}, the days its feed covered.`, move: null };
  return { entry: null, adjust: null, move: null };
}
