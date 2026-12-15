// Combining posted imported entries (POLY-223 ruling §4–§5, DESIGN § Combining entries): what a selection on Posted allows and why not, what the
// dialog opens with, the body it sends, and the refusals in the drawn words. The page never sends a bank field: the server copies the bank lines.
import { entryDescription } from '@poly/posting/checks';
import type { ManualRow } from '../journal/types';
import type { JournalAnswer, SentLine } from '../journal/requests';
import { manualView } from '../journal/posted';
import { clockTime, shortDate } from './format';
import { cents, decimal, money, signed } from './money';
import { journalId } from './requests';
import type { PostedRow, Side } from './types';

/** D8: the most bank transactions one combine takes. */
export const COMBINE_MAX_BANK = 200;

type Row = PostedRow | ManualRow;
const isManual = (r: Row): r is ManualRow => r.kind === 'manual';

/** "1", "1 and 3", "1, 2 and 3". */
export const joinList = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const countWord = (n: number) => WORDS[n - 1] ?? String(n);

/** One entry on Posted, as a selection sees it: its first row stands for it. */
export type Pick = {
  entryId: string;
  journalNumber: string;
  postedDate: string;
  /** An entry by hand can't be combined (#select-hand). */
  manual: boolean;
  /** Bank transactions it holds; 0 for an entry by hand. */
  bankCount: number;
};

export const pickOf = (r: Row): Pick => ({
  entryId: r.entryId,
  journalNumber: r.journalNumber,
  postedDate: r.postedDate,
  manual: isManual(r),
  bankCount: isManual(r) ? 0 : r.bankLines.length,
});

/** The first row of each entry, in list order: the row that carries the tick box. */
export const firstRows = (rows: readonly Row[]): Row[] => {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.entryId) && (seen.add(r.entryId), true));
};

const byNumber = (a: { journalNumber: string }, b: { journalNumber: string }) => Number(a.journalNumber) - Number(b.journalNumber);

/** The tick box's accessible name: "Select JE-000240, Sep 12, Blue Bottle Coffee, −$6.50"; grouped "…, 3 bank transactions, −$16.50". */
export function selectLabel(r: Row): string {
  const head = `Select ${journalId(r.journalNumber)}, ${shortDate(r.postedDate)}`;
  if (isManual(r)) {
    const v = manualView(r);
    return `${head}, ${v.name}, ${v.signedCents !== null ? signed(v.signedCents) : money(cents(r.amount))}`;
  }
  const sum = r.bankLines.reduce((s, l) => s + (l.side === 'debit' ? cents(l.amount) : -cents(l.amount)), 0n);
  if (r.bankLines.length > 1) return `${head}, ${r.description}, ${r.bankLines.length} bank transactions, ${signed(sum)}`;
  return `${head}, ${r.description}, ${signed(sum)}`;
}

export type Blocked = { state: 'select-one' | 'select-dates' | 'select-hand' | 'select-cap'; text: string };

/** Why the selection can't be combined, one reason at a time in the drawn order; null when it can. */
export function blockedReason(picks: readonly Pick[]): Blocked | null {
  if (picks.length < 2) return { state: 'select-one', text: 'Select at least two entries of one date to combine them.' };
  const dates = [...new Set(picks.map((p) => p.postedDate))].sort();
  if (dates.length === 2)
    return { state: 'select-dates', text: `Only entries of the same date can be combined. These are from ${shortDate(dates[0]!)} and ${shortDate(dates[1]!)}: clear the ones from the other date.` };
  if (dates.length > 2) return { state: 'select-dates', text: `Only entries of the same date can be combined. These are from ${dates.length} dates: clear all but one.` };
  const hand = [...picks].sort(byNumber).filter((p) => p.manual);
  if (hand.length === 1)
    return { state: 'select-hand', text: `${journalId(hand[0]!.journalNumber)} is an entry by hand, not from a bank transaction, so it can’t be combined. Clear it to combine the others.` };
  if (hand.length > 1) {
    const named = hand.length === 2 ? joinList(hand.map((p) => journalId(p.journalNumber))) : `${journalId(hand[0]!.journalNumber)} and ${hand.length - 1} more`;
    return { state: 'select-hand', text: `${named} are entries by hand, not from bank transactions, so they can’t be combined. Clear them to combine the others.` };
  }
  const bank = picks.reduce((s, p) => s + p.bankCount, 0);
  if (bank > COMBINE_MAX_BANK) return { state: 'select-cap', text: `These hold ${bank} bank transactions; up to ${COMBINE_MAX_BANK} combine at once. Clear some entries.` };
  return null;
}

/** The help line while Combine can be pressed: "JE-000240 and JE-000241 become one entry dated Sep 12, holding both bank transactions; …". */
export function combineHelp(picks: readonly Pick[]): string {
  const ids = [...picks].sort(byNumber).map((p) => journalId(p.journalNumber));
  const bank = picks.reduce((s, p) => s + p.bankCount, 0);
  const holding = bank === 2 ? 'both bank transactions' : `their ${countWord(bank)} bank transactions`;
  return `${joinList(ids)} become one entry dated ${shortDate(picks[0]!.postedDate)}, holding ${holding}; you review it before it posts.`;
}

// ---- The dialog ---------------------------------------------------------------------------------------------------------------------------

/** One locked bank line, labelled with the entry it came from. */
export type CbBankLine = { path: string; side: Side; amount: string; memo: string | null; from: string };

const signedOf = (side: Side, amount: string) => (side === 'debit' ? cents(amount) : -cents(amount));

/** The selected entries, one row each, oldest Journal ID first (D9). */
export const originalsOf = (selected: readonly PostedRow[]): PostedRow[] => [...firstRows(selected)].filter((r): r is PostedRow => !isManual(r)).sort(byNumber);

/** D9: every original's bank lines, by original in Journal ID order, each original's in its own order. */
export const bankLinesOf = (originals: readonly PostedRow[]): CbBankLine[] =>
  originals.flatMap((o) => o.bankLines.map((l) => ({ path: l.path, side: l.side, amount: l.amount, memo: l.memo, from: journalId(o.journalNumber) })));

/** The bank lines' signed sum, debit positive: the subtitle's figure. */
export const bankSum = (lines: readonly { side: Side; amount: string }[]): bigint => lines.reduce((s, l) => s + signedOf(l.side, l.amount), 0n);

/** What the manager's lines must add up to, debit positive: the bank lines' sum, negated. */
export const targetOf = (lines: readonly { side: Side; amount: string }[]): bigint => -bankSum(lines);

/** The originals' own lines netted per category, one line per category in first-seen order; a sum of zero is dropped and every memo is empty. */
export function carriedLines(originals: readonly PostedRow[]): SentLine[] {
  const sums = new Map<string, bigint>();
  for (const o of originals)
    for (const l of o.lines) {
      if (!l.accountId) continue;
      sums.set(l.accountId, (sums.get(l.accountId) ?? 0n) + signedOf(l.side, l.amount));
    }
  return [...sums]
    .filter(([, n]) => n !== 0n)
    .map(([accountId, n]) => ({ accountId, side: n > 0n ? ('debit' as const) : ('credit' as const), amount: decimal(n < 0n ? -n : n), memo: null }));
}

/** The posting rule's description over every bank transaction of the selection (Q4-A). */
export const startDescription = (selected: readonly PostedRow[], postedDate: string): string => {
  const originals = originalsOf(selected);
  const payees = originals.flatMap((o) => selected.filter((r) => r.entryId === o.entryId).map((r) => r.payee));
  return entryDescription(payees, postedDate);
};

/** The subtitle's parts around the amount: "Imported · Sep 12 · 3 entries · 3 bank transactions" and "Primary Checking" (each custodial account once). */
export const subtitleParts = (originals: readonly PostedRow[], bank: readonly CbBankLine[]): { head: string; accounts: string } => ({
  head: `Imported · ${shortDate(originals[0]!.postedDate)} · ${originals.length} entries · ${bank.length} bank transaction${bank.length === 1 ? '' : 's'}`,
  accounts: ((names) => (names.length > 2 ? `${names.length} accounts` : joinList(names)))([...new Set(originals.map((o) => o.source.accountName))]),
});

/** The about text's lead: "Both entries stay in the books." / "The 3 entries stay in the books." */
export const aboutLead = (n: number) => (n === 2 ? 'Both entries stay in the books.' : `The ${n} entries stay in the books.`);

/** Posting adds: the reversals, the combined entry and where the bank transactions go. */
export function addsText(ids: readonly string[], date: string, bankCount: number, zero: boolean): [string, string, string] {
  const holding = bankCount === 2 ? 'both bank transactions' : `the ${countWord(bankCount)} bank transactions`;
  return [
    `Reversals of ${joinList(ids)}, dated ${shortDate(date)}: each one’s lines with debit and credit swapped.`,
    `This combined entry, dated the same, holding ${holding}.${zero ? ' It adds up to $0.00, and that is allowed.' : ''}`,
    `Each bank transaction moves to the combined entry and stays posted; ${bankCount === 2 ? 'neither returns' : 'none returns'} to For review.`,
  ];
}

export const ZERO_NOTE = 'These bank transactions add up to $0.00, so the combined entry needs no line of yours: its bank lines balance each other. Add a line only to record something more.';

export type CombineBody = { entryIds: string[]; description: string; lines: SentLine[] };

/** The body the route takes (§4): the originals' ids, oldest first, the description and the manager's lines. Nothing about a bank line. */
export const combineBody = (originals: readonly PostedRow[], description: string, lines: readonly SentLine[]): CombineBody => ({
  entryIds: originals.map((o) => o.entryId),
  description,
  lines: lines.map((l) => ({ accountId: l.accountId, side: l.side, amount: l.amount, memo: l.memo })),
});

// ---- Refusals -----------------------------------------------------------------------------------------------------------------------------

export type CombineRefusal = {
  lead: string;
  text: string;
  closeOnly: boolean;
  /** Closing reads the page again. */
  reloads: boolean;
  /** The dialog line (bank lines first) whose category is marked, the words under it, and the footer hint. */
  line?: number;
  lineHelp?: string;
  hint?: string;
  /** No answer: the list behind is read again. */
  unknown?: boolean;
  /** 429: Combine comes back after a minute. */
  cool?: boolean;
};

export type CombineContext = {
  /** Bank lines ahead of the manager's in the dialog: a 422's `line` (into the request's lines) is shown as this plus it. */
  bankCount: number;
  /** "7260 Restaurants" for a request line (1-based). */
  account: (requestLine: number) => string;
};

const NOT_SAVED = 'Not saved.';
const GENERIC = 'This couldn’t be saved, so nothing changed. Close and select the entries again to see them as they are now.';
const UNEXPECTED = 'Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again.';

/** Ruling §4's table, each code to its drawn state (DESIGN § Combining entries, Refusals). */
export function combineRefusal(a: JournalAnswer, c: CombineContext): CombineRefusal {
  const live = (text: string, more: Partial<CombineRefusal> = {}): CombineRefusal => ({ lead: NOT_SAVED, text, closeOnly: false, reloads: false, ...more });
  const dead = (text: string): CombineRefusal => ({ lead: NOT_SAVED, text, closeOnly: true, reloads: true });
  const { status, code } = a;

  if (status === 0) return { lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether the entries were combined. Check them on Posted before you try again.', closeOnly: false, reloads: false, unknown: true };
  if (status === 429) return live('Too many requests in the last minute. Wait a minute, then try again.', { cool: true });
  if (status === 409 && code === 'already_corrected') {
    const jid = a.journalNumber ? journalId(a.journalNumber) : 'One of these entries';
    if (!a.at) return dead(`${jid} has already been changed, so these entries can’t be combined now. Close to see the entries as they are now.`);
    const by = a.by?.kind === 'member' ? a.by.name : 'Another manager';
    return dead(`${by} changed ${jid} at ${clockTime(a.at)} (corrected, ungrouped or combined it), so these entries can’t be combined now. Close to see the entries as they are now.`);
  }
  if (status === 422 && (code === 'inactive_account' || code === 'not_postable')) {
    const req = a.line ?? 1;
    const line = c.bankCount + req;
    const named = c.account(req);
    const inactive = code === 'inactive_account';
    return live(
      inactive
        ? `Line ${line}’s category, ${named}, was made inactive after you opened this, so nothing changed. Choose another category and post again.`
        : `Line ${line}’s category, ${named}, can no longer take entries (it was changed after you opened this), so nothing changed. Choose another category and post again.`,
      {
        line,
        lineHelp: inactive ? `Inactive: ${named} takes no new entries. Choose another category.` : 'This category no longer takes entries. Choose another category.',
        hint: `Choose another category for line ${line} to post.`,
      },
    );
  }
  if (status === 422 && code === 'unbalanced') return live(UNEXPECTED);
  if ([400, 403, 404, 409, 413, 422].includes(status)) return dead(GENERIC);
  return live(UNEXPECTED);
}

// ---- Posted: what a combine left behind ---------------------------------------------------------------------------------------------------

type Trail = { role: 'original' | 'reversal'; depth?: number; journalNumber: string };
/** §3.3: the entry's immediate trail (depth 1; a trail read before depth existed is all depth 1). */
export const depthOne = <T extends Trail>(trail: readonly T[]): T[] => trail.filter((t) => (t.depth ?? 1) === 1);
/** §3.3: Combined when the live entry has two or more originals at depth 1. */
export const wasCombined = (trail: readonly Trail[]): boolean => depthOne(trail).filter((t) => t.role === 'original').length > 1;

/** Each depth-1 original with the reversal of it: the read orders a reversal just before the original it reverses (§3.3). */
export function originalsWithReversals<T extends Trail>(trail: readonly T[]): { original: T; reversal: T | null }[] {
  const one = depthOne(trail);
  return one.flatMap((t, i) => (t.role === 'original' ? [{ original: t, reversal: one[i - 1]?.role === 'reversal' ? one[i - 1]! : null }] : [])).sort((a, b) => byNumber(a.original, b.original));
}
