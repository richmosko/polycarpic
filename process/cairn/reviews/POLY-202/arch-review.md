# POLY-202 architect review @ 86b3f8483

Scope: `git diff main...86b3f8483`. Probe: a script outside the tree that runs `coupleExpected` and `generatePersonaRows` over the whole
history (2020-01-01..2029-12-31). **Verdict: changes needed: three must-fix items, each one or two declarations or a type field, no rewrite.**

## Answers

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Shape for POLY-71 / 111 / 203 | holds, two gaps (M1, M2) | `TransferBook` + `CrossTransfer` are additive; `salary`/`cardPayment` optional; persona 1 pinned. POLY-203 adds holdings/trades fields beside them with nothing to redo. Gaps: the answer cannot say when two pairings are equally right (M1); no cross-entity pair is same-day and none spans a month end (M2) |
| 2 | Honest for matching | mostly; one undecidable pairing pinned as one answer (M1) | Probe: 600 pairs, 131 unmatched; lag 1/2/3 business days 202/208/190; 0 weekend legs; 0 crossings (a later send never arrives first); 38 overlaps (second send before the first arrives); 3 same-day arrivals from different sends. In 82 of 120 months the two household payments arrive on different days with identical receiver rows (`Online Transfer Received`, $2,200.00), so the data cannot say which send each belongs to |
| 3 | Rows pure at edges | yes | Probe: 8 accounts × 8 ranges (history start and end, ranges past both, leap Feb–Mar, year end, one-day range, a Monday after a weekend send): 0 mismatches against a full-history run. 2a checking: 371 cross rows = 371 expected legs |
| 4 | Reaches production | no | `isFakeProvider` covers `fake-*`; `linkableProviders` drops them in production; the no-credential CHECK in `packages/db/src/schema/import.ts` covers `^fake-`; only `couple.test.ts` imports `couple.ts`. The book's `hardCase` and `arrives: false` do reach the import bundle as plain data (A2) |
| 5 | ARCH text | one overclaim (M3); no history | "every 30-day import holds an aged Cash in Transit item": not on a weekend import whose one send is 3–4 calendar days old (2 business days, under the default 3) |

## Must-fix

- **M1 The answer must say when pairings are interchangeable.** `a-to-household` and `b-to-household` leave on the same day for the same
  amount and land in the same account with the same payee, but on different days in 82 months. A correct matcher can pair either way; the
  answer pins the generator's pairing, so POLY-71 would be failed for a correct choice or tuned to the draw. Fix: `coupleExpected` returns,
  beside `pairs`, groups of pairs whose legs are interchangeable (same receiving account, amount and in-payee, sends in one window), and
  states that any assignment within a group that keeps each in leg at or after its out leg is right. The data stays ambiguous; that is the
  hard case.
- **M2 Two cases the next issues need and the data lacks.** (a) A cross-entity pair on one bank date (lag 0, e.g. the between-people transfer
  at one bank): POLY-71's same-date multi-leg entry and POLY-111's "groups span one bank date" have no cross-entity data. (b) A pair whose
  send and arrival fall in different months: probe 0 of 600, so Cash in Transit open at a month end (the M3 roll-up) is never exercised.
  Fix: an optional fixed lag on `CrossTransfer` (0 allowed), and one declaration sent on the month's last business day.
- **M3 ARCH: "aged".** Say the 30-day import holds a send that never arrives, or shorten the cadence so the lone send is always ≥ 3
  business days old. The test checks "holds a send", which is right.

## A matcher must not read

- `raw_transaction_payload`: a cross leg's payload `key` is `<transfer id>@<scheduled date>`, the same on both sides, and `kind` is
  `cross-transfer`. That is the answer. POLY-71 needs a criterion: the matcher reads account, date, amount, payee and category only, and a
  test plants a mismatched payload key and stays green.
- Anything under `packages/import/src/personas/` (the book's `hardCase`, `arrives`).
- The provider id (`fake-persona-2*`) or account ref.

## Advice (recorded, not worked)

- **A1** No transfer runs household → person. POLY-111's contribution/distribution is tested in one direction only; a monthly reimbursement
  from joint checking would give the other sign.
- **A2** `hardCase` and `arrives` sit on data that reaches the import bundle. Harmless (fake-only), but they could move to `couple.ts` keyed
  by transfer id if the book should carry nothing a reader could lean on.
- **A3** `coupleExpected(range)` filters by out date only, so a range whose start cuts a pair has an in leg the answer does not mention.
  POLY-71 can derive partial windows from the whole list; say so on POLY-71 or return in-only legs too.
- **A4** Each profile's `historyFrom/To` and the book's are separate fields that happen to match (`COUPLE_HISTORY`); a guard that they are
  equal would stop one leg existing without the other at an edge.
- **A5** The lag never exceeds 3 business days; real ACH sometimes does. Fine for POLY-71's default threshold; note it if the threshold is
  ever tested above 3.
- **A6** ARCH says personas register as `fake-persona-<n>`; the couple's ids are `<n><letter>`. Optional wording.

## Delta @ 6291ca1ab

Scope: `git diff 86b3f8483..6291ca1ab`; the same probe re-run. **Verdict: approve.**

| Item | Result | Evidence |
|---|---|---|
| M1 interchangeable pairings | fixed | `coupleExpected(range).groups`; probe: 158 groups, all of 2 pairs, 0 assignments inside a group that put an in leg before its out leg. POLY-71 carries the criterion |
| M2 same-day and month-end pairs | fixed | `lagBusinessDays` (0–3); probe: 120 same-day pairs (household → 2a), 119 pairs across a month end (9 across a year end); 0 weekend legs |
| M3 ARCH "aged" | fixed | ARCH now says each 30-day import holds "a send whose other side never comes"; no history text |
| Payload names no pair | fixed | Cross legs' keys are per-side hashes; probe: 0 `x-` keys shared by two rows; `kind` is `transfer` on both sides |
| Purity after the change | held | 8 accounts × 8 edge ranges: 0 mismatches against a full-history run (the lookback now includes lag 0) |

Advice: `CoupleGroup`'s doc says any assignment within a group is right. That holds for groups of two. A chain of three or more can contain a
pair of members that cannot swap, so if one ever appears, state the in ≥ out constraint as well. The household → person transfer also covers A1.

Group rule against a correct matcher (same arrival account, amount and in-payee; swappable when each in leg is on or after the other's out
leg): **it matches this data; it is neither too wide nor too narrow.** It is not too wide: every group has two pairs, and inside a group
both assignments keep in ≥ out, which is all the rows can tell. It is not too narrow: the in-payee split never separates two candidates,
because each receiving account gets each amount under one payee text. The sending account and out-payee rightly play no part, since
neither tells which arrival is whose. The rule would widen wrongly only for a chain of three or more, where two members cannot swap. A
matcher that ignores payee would be wrongly marked down only if an account ever received one amount under two payee texts. Neither
happens in this data; if POLY-71 adds data, it should check both.
