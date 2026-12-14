# POLY-220 qa: acceptance criteria to proving tests

Criteria are the ten in `process/cairn/issues/POLY-220.md`, in order. A row is "proved" when its tests are green on a tip the team-lead names; nothing here is ticked by qa.

| # | Criterion | Proving tests |
|---|---|---|
| 1 | A custodial account with no feed takes hand entries, an opening balance, adjustments (A2: adjustments are not offered; the opening, entries and Correct entry set its balance) | `tests/db/feed-hand.test.ts`: H1 manual, H2 opening ("an unfed account is a hand-kept one"), H3 ("no range is not_adjustable"); `tests/db/linked-opening.test.ts` H2 block; `apps/web/tests/e2e/linked-entries.spec.ts` "on an account with no feed the menu offers New journal entry and Set opening balance…"; `apps/web/src/lib/custodial/card-menu.ssr.test.ts` (a never-fed card draws its menu; red on the old gate) |
| 2 | Manager picks the feed start, after the latest hand entry; bank rows before it kept, never offered | `tests/db/feed-map.test.ts` S1 (the map opens a range; `hand_entry_after`); `tests/db/feed-move.test.ts` "V1 / SC12: held rows stay visible"; `tests/db/feed-races.test.ts` (hand entry against map, both orders); `tests/db/feed-backfill.test.ts` |
| 3 | The start is stored; unlink or relink does not move it | `tests/db/feed-ranges.test.ts` (F1, the guard); `tests/db/feed-map.test.ts` E1/E2 (the automatic end); `tests/db/connections-tombstone-post.test.ts`; `tests/db/feed-races-owed.test.ts` (ingest against an ending unmap) |
| 4 | After a feed ends the account takes hand entries again from the end; a later feed starts after the latest hand entry | `tests/db/feed-hand.test.ts` H1 to H4 (the ended-range cells); `tests/db/feed-hand-spans.test.ts` (fed, ended and fed again; ended); `tests/db/feed-map.test.ts` S1; e2e `linked-entries.spec.ts` ended-feed menu |
| 5 | POLY-216's rules read the stored dates; no hand entry and bank row cover one range | `tests/db/linked-opening.test.ts`, `tests/db/adjustment-feed.test.ts`, `tests/db/feed-opening-bound.test.ts` (`bound`), `tests/db/feed-hand.test.ts` parity (PC11, T15) and H4 imports, `tests/db/feed-gate.test.ts` SC16 (an overlap fails the gate), `tests/db/feed-races.test.ts`, `tests/db/feed-races-owed.test.ts` |
| 6 | Hand entries before the feed start; a deliberate move; a bank row in the hand range refused at posting | `tests/db/feed-hand.test.ts` H1 (`in_feed_range`), H4 (`in_hand_range`), and the gap and after-end rows (a raw row between an ended and a later range, and after an ended range with no later one: listed held through `reviewList`, 409 `in_hand_range` at the post); `tests/db/feed-opening-bound.test.ts` (`bound` entry or feed); `tests/db/feed-move.test.ts` S2 earlier and later; `tests/db/feed-races-owed.test.ts` (import post against move later); e2e `journal-entry.spec.ts` P4 |
| 7 | A wrong start can be corrected: by whom, with what audit | `tests/db/feed-move.test.ts` "S2: who, which range, which reason" (manager, step-up, one `moved` version with `moved_from`, one audit event, no reason in it); `tests/db/feed-identity.test.ts` (N2: a non-session identity is refused); `tests/db/feed-logs.test.ts` (SC10); `tests/db/feed-hand-spans.test.ts` (a viewer reads `{kind: 'manager'}`) |
| 8 | Add account's "held at a bank?" question leads to a usable account | e2e `custodial-create.spec.ts` ("Done saves each account untracked") and `connections.spec.ts` (Skip sends `{custodialAccountId: null}`); both ran green in the loop's e2e run; the owner is frontend-220's flow |
| 9 | The link and unlink screens designed first, with phone and refusal states | Not a test: ux-220's `design-check.md`, the styled screens and the spec sections they cite. The built pages are checked against them by `linked-entries.spec.ts`, `custodial-accounts.spec.ts` (every card has its chevron) and the lead's shots |
| 10 | seceng reviews the guard and the link route (a step-up path) | Not a test: `seceng-conditions.md`, `seceng-build-review.md`. The tests it asked for: `feed-gate.test.ts`, `feed-catalog.test.ts` (grants, triggers, prosrc), `feed-identity.test.ts`, `feed-map.test.ts` "step-up lives in the definer", `feed-logs.test.ts`, `feed-races.test.ts` (the guard locks for itself) |

## Run 11 versus run 15

Run 11 was the whole feed set plus the seven re-pinned files (18 files, 383 tests). Run 15 was `feed-*.test.ts` plus `linked-opening` and `adjustment-feed` (15 files, 253 tests): it lacks the seven re-pinned files (`chart-routes`, `connections-tombstone-post`, `export-write-seq`, `export-lists`, `import-persona-link`, `manual-entry-reads`, `posting-bulk`) and adds `feed-identity`, `feed-opening-bound`, `linked-opening`, `adjustment-feed`.

## Slowest new tests (from the runs that printed times; the reporter prints a time only for failures and slow cases)

| Test | Time |
|---|---|
| `feed-backfill`: check 3 failed (extended) | 2.1 s |
| `feed-backfill`: check 6 (an open range with no provider account) | 2.0 s |
| `feed-backfill`: check 3 (a live manual line on a covered date) | 1.9 s |
| `feed-backfill`: check 5 (a raw row, no range) | 1.8 s |
| `feed-backfill`: a clean world passes every check | 1.7 s |

Each of those starts a migration copy. The feed set as a whole ran in 20 s (run 15) and 54.8 s with the re-pinned files (run 11), against a CI db shard cap of 15 minutes.

## Added since the first map

- `tests/db/feed-opening-bound.test.ts` (4 tests): the 409 `before_feed` `bound` pins ('entry' only for the first live non-opening line strictly earlier than every start).
- `tests/db/feed-hand.test.ts` H4: the gap and after-end raw-row tests, through list and post.
- `tests/db/feed-identity.test.ts` (N2): map and move refuse any non-session `tx_identity` kind with 42501 "no user in context"; a positive control; the fault test.
- `tests/db/ledger-numbering.test.ts`: `feed_start_at` exemption with seceng's asserts, red on a SECURITY DEFINER clone.
- `tests/db/export-page.test.ts` R8 compares `d.counts` exactly.

Criterion 1 stays unticked on the issue (A2 wording is with the Principal).
