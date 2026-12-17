# POLY-202 test seam (qa-engineer, for backend-lead)

The names the tests import. A change goes to qa-202 by message before the build; this file is then re-committed whole.

## Module

`packages/import/src/personas/couple.ts` exports everything below and is in no index (the expected answer must not reach a service bundle);
`personas/index.ts` re-exports the three profiles only. The transfer book is `couple-book.ts`.
`PersonaProfile.crossTransfers?: TransferBook` carries the cross-profile transfers (backend-lead's choice).

```ts
export const persona2a: PersonaProfile;   // id 'fake-persona-2a', a Person
export const persona2b: PersonaProfile;   // id 'fake-persona-2b', a Person
export const persona2h: PersonaProfile;   // id 'fake-persona-2h', the Household
export const COUPLE = [persona2a, persona2b, persona2h] as const;

/** One leg of a cross-profile transfer. amountCents is signed: negative out, positive in. */
export interface CoupleLeg { provider: string; accountRef: string; date: string; amountCents: number }
export interface CouplePair { transferId: string; out: CoupleLeg; in: CoupleLeg }
export interface CoupleUnmatched { transferId: string; out: CoupleLeg }

/** The expected answer for POLY-71: every pair whose out leg falls in `range` (its in leg may fall after), and every unmatched out leg in `range`. */
export function coupleExpected(range: Range): { pairs: CouplePair[]; unmatched: CoupleUnmatched[] };

/** The hard cases, by transfer id in the couple fixture. */
export const COUPLE_HARD_CASES: {
  sameAmountOneWeek: readonly [string, string]; // same sender account, same receiver account, same amount, sends within 7 days, both arrive
  neverArrives: string;                          // a small monthly send, an amount no other transfer has, no other side in any profile
  betweenPeople: string;                         // 2a -> 2b or 2b -> 2a
  bothToHousehold: readonly [string, string];    // one from 2a, one from 2b, into 2h, same amount, same Mon-Sun week
};
```

`PERSONAS` holds the three under their ids. `PersonaProfile.salary` and `.cardPayment` become optional; nothing else in the type changes for persona 1.

## What the tests read from rows

- Two expected legs may share one (provider, account, date, amount); the rows there number the expected legs there.
- Rows come only through `personaAdapter(profile, opener).fetchTransactions` and `PERSONAS`; the pairs are checked against rows by (provider, accountRef, postedDate, amount), not by payload.
- Cross-profile legs carry `providerCategory` `TRANSFER_OUT_ACCOUNT_TRANSFER` / `TRANSFER_IN_ACCOUNT_TRANSFER`. A profile's own `transfers` (same-day, inside one profile) are told apart by `payload.key` being one of that profile's `transfers[].id`; every other transfer-category row must be a leg in `coupleExpected`.
- Lag: business days from out date to in date is 1, 2 or 3; at least two different lags occur over the history. No leg (out or in) is on a Saturday or Sunday.
- `neverArrives` (plan item 5 @ 428da7456): one unmatched entry per send; every worker window `lastDays(now, 30)` (now-30 through now, 31 days inclusive) from 2024-01-01 to 2027-12-31 holds a send; its amounts appear on no pair and no profile's own transfer, and no `TRANSFER_IN_*` row of them exists in any profile.
- Balances: every non-card account's running balance (opening plus rows, day by day over the whole history) stays above -$1,000; each card's stays above -$10,000.
- Joint account: `persona2h` has a checking account, no salary, a recurring rent (`RENT_AND_UTILITIES_RENT`), at least one other `RENT_AND_UTILITIES_*` payee and a `FOOD_AND_DRINK_GROCERIES` spend category. Each person has a salary, a card account and spend categories on it.
- Persona 1: the sha256 of all its rows over its whole history and all its balances is pinned in `persona-1-pin.test.ts`; it must not move.

## After the architect's review (plan @ 7bbe46b2f)

- `COUPLE_HARD_CASES` gains `sameDay: string` (a monthly cross-entity transfer whose in date equals its out date, a business day; the only lag-0 transfer) and `monthEnd: string` (a monthly transfer whose in leg is in the month after its out leg, every month).
- `coupleExpected(range)` also returns `groups: CoupleGroup[]` (`CoupleGroup = { pairs: CouplePair[] }`, backend-lead's names): groups of two or more pairs, each pair in at most one group, a group returned when any member's out date is in range. Two pairs are swappable when their in legs have the same provider, account, amount and row payee, and each in date is on or after the other's out date. A group is a connected set of swappable pairs: every member is swappable with another member, and every two swappable pairs with sends within 7 days share a group. Both new cases occur in every month of 2026. Any assignment within a group is a right answer.
- A leg's stored payload names no pair: the transfer id appears in neither leg's payload, and the two legs share no payload value beyond `source`, `kind` and `date`.
