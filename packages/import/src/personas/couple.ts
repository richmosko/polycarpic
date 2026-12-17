// The couple (persona 2, kickoff §2.11): its three profiles, its hard cases by name, and the expected answer for transfer matching
// (POLY-71). The answer is read from the declarations in couple-book.ts, not from any matcher, so a matcher is tested against it.
// Test-facing: no index re-exports this module, so no service's module graph reaches `coupleExpected`; the profiles and the book reach
// services through personas/index.ts, which imports them from their own files.
import type { Range } from '../adapter.ts';
import { addDays } from './calendar.ts';
import { COUPLE_TRANSFERS } from './couple-book.ts';
import { arrivalOf, sendsOn } from './cross.ts';
import { persona2a } from './persona-2a.ts';
import { persona2b } from './persona-2b.ts';
import { persona2h } from './persona-2h.ts';
import type { CrossLeg, CrossTransfer } from './profile.ts';

export { COUPLE_TRANSFERS, persona2a, persona2b, persona2h };

export const COUPLE = [persona2a, persona2b, persona2h] as const;

/** One leg of a cross-profile transfer. amountCents is signed: negative out, positive in. */
export interface CoupleLeg {
  provider: string;
  accountRef: string;
  date: string;
  amountCents: number;
}
export interface CouplePair {
  transferId: string;
  out: CoupleLeg;
  in: CoupleLeg;
}
export interface CoupleUnmatched {
  transferId: string;
  out: CoupleLeg;
}

const byHardCase = (c: CrossTransfer['hardCase']): string[] => COUPLE_TRANSFERS.transfers.filter((t) => t.hardCase === c).map((t) => t.id);
const two = (ids: string[]): readonly [string, string] => {
  if (ids.length !== 2) throw new Error(`couple: a two-transfer hard case has ${ids.length}`);
  return [ids[0]!, ids[1]!] as const;
};
const one = (ids: string[]): string => {
  if (ids.length !== 1) throw new Error(`couple: a one-transfer hard case has ${ids.length}`);
  return ids[0]!;
};

/** The hard cases, by transfer id in the couple's transfer book. */
export const COUPLE_HARD_CASES: {
  readonly sameAmountOneWeek: readonly [string, string];
  readonly neverArrives: string;
  readonly betweenPeople: string;
  readonly bothToHousehold: readonly [string, string];
  readonly sameDay: string;
  readonly acrossMonthEnd: string;
} = Object.freeze({
  sameAmountOneWeek: two(byHardCase('same-amount-same-week')),
  neverArrives: one(byHardCase('never-arrives')),
  betweenPeople: one(byHardCase('between-people')),
  bothToHousehold: two(byHardCase('both-same-amount')),
  sameDay: one(byHardCase('same-day')),
  acrossMonthEnd: one(byHardCase('across-month-end')),
});

const leg = (side: CrossLeg, date: string, amountCents: number): CoupleLeg => Object.freeze({ provider: side.persona, accountRef: side.accountRef, date, amountCents });

const swappable = (a: CouplePair, b: CouplePair): boolean => a.in.date >= b.out.date && b.in.date >= a.out.date;

/**
 * Groups of interchangeable pairs: their in legs share provider, account, amount and payee, and each in leg is on or after the other
 * pair's out leg, so the rows cannot say which send each arrival belongs to. Connected components (2+ pairs) of that relation per
 * receiving place, by a sweep in out-date order over the pairs' windows; the build fails if a component is not pairwise swappable.
 */
function groupsOf(pairs: readonly CouplePair[], payeeOf: ReadonlyMap<CouplePair, string>): readonly (readonly CouplePair[])[] {
  const byPlace = new Map<string, CouplePair[]>();
  for (const p of pairs) {
    const k = `${p.in.provider}|${p.in.accountRef}|${p.in.amountCents}|${payeeOf.get(p)}`;
    const list = byPlace.get(k) ?? [];
    list.push(p);
    byPlace.set(k, list);
  }
  const out: CouplePair[][] = [];
  for (const list of byPlace.values()) {
    list.sort((a, b) => a.out.date.localeCompare(b.out.date) || a.in.date.localeCompare(b.in.date));
    let cur: CouplePair[] = [];
    let lastIn = '';
    for (const p of list) {
      if (cur.length > 0 && p.out.date <= lastIn) {
        cur.push(p);
        if (p.in.date > lastIn) lastIn = p.in.date;
        continue;
      }
      if (cur.length > 1) out.push(cur);
      cur = [p];
      lastIn = p.in.date;
    }
    if (cur.length > 1) out.push(cur);
  }
  for (const g of out) {
    for (const a of g) for (const b of g) if (!swappable(a, b)) throw new Error(`couple: group at ${g[0]!.out.date} is not pairwise swappable`);
  }
  return out.sort((a, b) => a[0]!.out.date.localeCompare(b[0]!.out.date) || a[0]!.transferId.localeCompare(b[0]!.transferId)).map((g) => Object.freeze(g));
}

/** Every pair and unmatched send over the book's whole history, out-date order, and the interchangeable groups, computed once. */
let all: { pairs: readonly CouplePair[]; unmatched: readonly CoupleUnmatched[]; groups: readonly (readonly CouplePair[])[] } | undefined;
function whole(): NonNullable<typeof all> {
  if (all) return all;
  const book = COUPLE_TRANSFERS;
  const pairs: CouplePair[] = [];
  const unmatched: CoupleUnmatched[] = [];
  const payeeOf = new Map<CouplePair, string>();
  for (let sent = book.historyFrom; sent <= book.historyTo; sent = addDays(sent, 1)) {
    for (const t of book.transfers) {
      for (let n = sendsOn(book, t, sent).length; n > 0; n--) {
        const out = leg(t.from, sent, -t.amountCents);
        if (t.arrives === false) {
          unmatched.push(Object.freeze({ transferId: t.id, out }));
          continue;
        }
        const arrival = arrivalOf(book, t, sent);
        if (arrival > book.historyTo) continue; // the book holds a send only when its arrival falls inside the history (cross.ts)
        const pair: CouplePair = Object.freeze({ transferId: t.id, out, in: leg(t.to, arrival, t.amountCents) });
        pairs.push(pair);
        payeeOf.set(pair, t.to.payee);
      }
    }
  }
  all = { pairs: Object.freeze(pairs), unmatched: Object.freeze(unmatched), groups: Object.freeze(groupsOf(pairs, payeeOf)) };
  return all;
}

/**
 * The expected answer for POLY-71: every pair whose out leg falls in `range` (its in leg may fall after), every unmatched out leg in
 * `range`, and `interchangeable`: every group (2+ pairs, each pair in at most one) of pairs whose arrivals are identical rows and could be
 * swapped without an arrival before its send, returned whole when one of its pairs has its out leg in `range`. Any assignment of in legs
 * to out legs within a group is a right answer; across groups it is wrong. `pairs` is one right assignment.
 */
export function coupleExpected(range: Range): { pairs: CouplePair[]; unmatched: CoupleUnmatched[]; interchangeable: CouplePair[][] } {
  const w = whole();
  const inRange = (x: { out: CoupleLeg }): boolean => x.out.date >= range.from && x.out.date <= range.to;
  return { pairs: w.pairs.filter(inRange), unmatched: w.unmatched.filter(inRange), interchangeable: w.groups.filter((g) => g.some(inRange)).map((g) => [...g]) };
}
