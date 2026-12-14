// What a custodial card says about where its entries come from (DESIGN § Custodial accounts and their feeds; POLY-220 ruling §4's card read).
// A feed is a half-open range [start, end): `end` is the first day kept by hand again, null while the feed is open.
import { longDate } from '../transactions/format';
import { journalId } from '../transactions/requests';

export type FeedProvider = { name: string; mask: string | null; institution: string | null; unlinkedAt: string | null };
export type FeedRange = { id: string; start: string; end: string | null; provider: FeedProvider | null };
/** Addendum 6: a By hand gap around the ranges, half-open like them; `count` leaves out the opening, adjustments and reversed lines. */
export type HandSpan = { start: string | null; end: string | null; count: number; latest: { date: string; journalNumber: string } | null };
export type FeedMove = { from: string; to: string; by: string; at: string; reason: string };

/** The ledger's feed facts for one custodial account, as the card read carries them (ruling §4). */
export type FeedFacts = {
  ranges: FeedRange[];
  latestHand: { date: string; journalNumber: string } | null;
  handCount: number;
  handSpans: HandSpan[];
  /** The opening balance entry, shown apart on the first span. */
  opening: { journalNumber: string; date: string } | null;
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

/** The ordered list of "Where its entries come from", oldest first: the ranges and the By hand spans between them, each span with its own count and latest entry. */
export function spans(f: FeedFacts): Span[] {
  const feed = (r: FeedRange): Span => {
    const days = r.end ? `${longDate(r.start)} to ${longDate(dayBefore(r.end))}` : `from ${longDate(r.start)}`;
    const un = r.provider?.unlinkedAt ? `, unlinked ${longDate(r.provider.unlinkedAt.slice(0, 10))}` : '';
    return { kind: 'feed', text: `Feed ${days} · ${providerLabel(r.provider)}${un}` };
  };
  const hand = (h: HandSpan, first: boolean): Span => {
    const where = h.start === null && h.end === null ? '' : h.start === null ? ` to ${longDate(dayBefore(h.end!))}` : h.end === null ? ` from ${longDate(h.start)}` : ` from ${longDate(h.start)} to ${longDate(dayBefore(h.end))}`;
    const open = first && f.opening ? `opening balance ${journalId(f.opening.journalNumber)} (${longDate(f.opening.date)})` : '';
    const n = h.count > 0 && h.latest ? `${h.count} ${h.count === 1 ? 'entry' : 'entries'}, the latest ${journalId(h.latest.journalNumber)} (${longDate(h.latest.date)})` : '';
    const detail = open && n ? ` · ${open} and ${n}` : open || n ? ` · ${open || n}` : '';
    return { kind: 'hand', text: `By hand${where}${detail}` };
  };
  const items: { key: string; span: Span }[] = [
    ...f.ranges.map((r) => ({ key: r.start, span: feed(r) })),
    ...f.handSpans.map((h, i) => ({ key: h.start ?? '', span: hand(h, i === 0) })),
  ];
  return items.sort((x, y) => x.key.localeCompare(y.key)).map((i) => i.span);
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
