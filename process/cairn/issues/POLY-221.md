---
id: POLY-221
title: Feeds follow-ups
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/265
created: 2026-12-13
updated: 2026-12-18
---

From POLY-220 (PR #224). Batched, none blocks.

- The backfill's "fed by" provider account (0055:744-749) orders by first row then id, without preferring a linked connection: for an account mapped on several connections it can name one that is not linked. Display only. Check on staging whether any account shows it.
- heldInfo (packages/posting review-reads.ts:53) holds a row only when it finds a next start or a previous end; a mapped account with zero ranges (unreachable through the product) is offered in the list and refused at the post. Defence in depth: hold with neither date, with its screen text ruled by ux-designer.
- permission-matrix.json: the map-linked-account note says "no longer custodial_account_id" (history wording); state it as it is.
- Custodial card chevron sits left in the built page and right in the drawing (older than POLY-220): pick one.
- export-page R8 keeps its old substring check beside the exact compare of d.counts: remove the substring check.
- tests/ci: one "pin with a leading v" test with a 5 s limit failed once locally and passed on re-run; measure its margin if it shows in CI.
- A raw import's gap test exists only in feed-hand (H4); add an e2e row for a held gap row if the card's text for it is ever changed.

## Acceptance criteria

Scope approved by the Principal 2026-12-19: every item above and in the comments, one Standard loop.

- [x] C1 A lost answer to create-custodial-account followed by a second Save leaves one account, not two. Proved by `tests/db/feeds-221.test.ts` (replay; SC1 to SC6 incl. SC2 below the route and SC5 for a non-member) and `apps/web/tests/e2e/connect-save-cases.ts` (a lost answer then Save; already_linked), each red on its plant (`reviews/POLY-221/plants.md`).
- [x] C2 A failed connection card shows when its data was last good; the page data carries the last finished sync. Proved by `apps/web/tests/e2e/connections-221-cases.ts` C2 (both forms, owner and viewer, the finished batch's time), `tests/db/connections-list-route.test.ts` (`lastSyncedAt`), `card-221.ssr.test.ts`.
- [x] C3 A connection with no tracked accounts shows Sync now disabled with a pointer to Change accounts. Proved by `connections-221-cases.ts` C3 (aria-disabled, described by the reason, both sentences, no request on a press).
- [x] C4 The relative-day wording for a sync across UTC midnight matches the designer's ruling, and the test asserts it exactly. Proved by `apps/web/src/lib/connections/copy.test.ts` C4 (both DST days; red on three plants) and `connections-sync-cases.ts` C4 ("Last sync yesterday, <time>: " in a zone at 01:xx).
- [x] C5 The custodial card's chevron sits on the side the designer rules, in the page and the drawing. Proved by `apps/web/tests/e2e/feeds-221.spec.ts` C5 (left of the name, desktop and phone, Show/Hide names) and `card-menu.ssr.test.ts`; drawing `custodial-accounts.html`.
- [x] C6 "Fed by" names a linked connection when the account has one. Proved by `tests/db/feeds-221.test.ts` C6 (red on its plant).
- [x] C7 A mapped account with no ranges is held with neither date, with the designer's text, and is not offered for posting. Proved by `tests/db/feed-hand.test.ts` C7, `tests/db/posting-list.test.ts` C7 (G5 keeps a card with no liability account), `feeds-221.spec.ts` C7, `rows.ssr.test.ts`; red on its plants.
- [x] C8 Test hygiene: dashboard-hand-book passes inside the full battery; auth-routing-pool waits on the transaction's end; failure-reason reads its codes from failure.ts; the SC7 isolating case fails on its planted fault on Linux or is replaced by one that does; the three old skips each carry a reason or are removed; export-page R8 has only the exact compare. Proved by the whole tests/db battery at 9fa7bc302 (dashboard-hand-book and search-unanalyzed green in it), `server.test.ts` SC7 red on its plant on macOS and Linux, `failure-reason.test.ts` red on a 16th code (`plants.md`).
- [x] C9 Records: permission-matrix.json states the map-linked-account rule as it is; POLY-196 memory.md holds the first box reading; CI shard times for tests/db and chromium are read against main and the 15-minute cap, with a split only if a shard is within 20% of it. Done: `reviews/POLY-196/memory.md`, `reviews/POLY-221/suite-times.md` (no shard within 20% of 15 min; chromium-2 at 92% of the 8-minute leg guard, for the lead), the permission-matrix note at 55108cc43.

Who does what (sub-issues a to e): qa-engineer C8, C9, the e2e rows and the verdict; backend-lead C1, C2 (data), C6, C7 (server), the permission-matrix wording; frontend-lead C2, C3, C4, C5, C7 (page); ux-designer the rulings for C2, C3, C4, C5, C7 in `process/cairn/reviews/POLY-221/design.md` first, then DESIGN; seceng reviews C1 only, at the exact sha. Not in scope unless it shows: the "pin with a leading v" margin and the held-gap e2e row.

## Comments

### @team-lead — 2026-12-17

Follow-up from seceng's review of POLY-253 (A2, low): if the create-custodial-account answer is lost on the network, a second Save in the connect window makes a second account in the same entity. Candidate fix: an idempotency key on the create, or matching on the provider account before creating.

### @team-lead — 2026-12-18

From POLY-204 (2026-12-18): (1) a failed connection card should show when data was last good; the page data has no last finished sync today. (2) A connection with no tracked accounts still offers Sync now, which can only answer "nothing new"; grey it with a pointer to Change accounts. (3) Three old tests/db skips to explain: `web-server-limits` 1 (slow reader), `search-unanalyzed` 2. (4) tests/db ran 727 s locally against a 900 s cap and chromium 8.1 min: read the CI shard times against main and split if they near the cap.

### @team-lead — 2026-12-18

From POLY-196, test weaknesses to fix here:
- `tests/db/dashboard-hand-book.test.ts`: its "no statistics yet" precondition fails under full-battery load when autoanalyze runs during the long seed (2 failures locally, green on CI). Switch autovacuum off for its tables in the fixture.
- `tests/db` auth-routing-pool: "currentClient() on a dead store throws TransactionEnded" waits a fixed 100 ms; it failed once on CI (run 50423283149). Wait on the transaction's end.
- `connections-sync-cases.ts:38`: a sync 2 hours earlier across UTC midnight shows a date, never "yesterday"; the test now accepts the date. Decide the intended wording.
- `failure-reason.test.ts` uses a hand-copied list of the 15 codes, so a new code leaves it green; read the list from `failure.ts`.
- The SC7 connection-deadline isolating case may prove nothing on Linux.
- tests/db whole battery: 762 s locally against the 900 s cap (727 s at POLY-204); CI splits it in three at 8 min each.

### @team-lead — 2026-12-18

Feature started. Branch: `feature/poly-221-feeds-follow-ups`. First reading of the parser on the staging box (2026-12-19 03:58Z, release 2c02d3c7): 27.5 MiB of 160 MiB at rest, 4 pids; record it in `process/cairn/reviews/POLY-196/memory.md` in this loop.

### @team-lead — 2026-12-18

Lead's decisions under the Principal's grant (2026-12-19). C1: option B of `reviews/POLY-221/c1-design.md`, create and map in one PATCH matched on the provider account under an advisory lock; no migration. Chosen over an idempotency key because it also holds for two tabs and two members, which is the normal case with live feeds, and leaves no stored key to sweep. seceng reviews it at the exact sha. C6: read-only count on staging 2026-12-19 is 0 accounts showing an unlinked connection; the read-side fix is built anyway.

### @team-lead — 2026-12-18

Lead's rulings under the Principal's grant (2026-12-19), C1 after seceng's review (`reviews/POLY-221/security-review.md`):
- L1 and L3 fixed at 202af7c04 (entity id in the lock key; `custodial.created` logged).
- L2, final form: a replay with equal account fields and a different feed start answers 409 with its own refusal code `already_linked` (not `feed_open`, whose card text is false here; not 200, which would drop the changed start silently). It writes nothing, keeps the one account, and carries the existing account id and its stored feed start. A replay with the same or no start answers 200. The card's text is designer-221's ruling in `design.md`. SC6 asserts the new code. My earlier L2 ruling (run the normal map with the new start) is withdrawn: the definer treats a re-map to the same account as a no-op.
- The dashboard's "Fed N ago" keeps reading the range's own connection: it reports when data arrived.
- Designer's rulings for C2, C3, C4, C5 and C7 in `design.md` accepted as written; C5 is chevron left.

### @team-lead — 2026-12-18

PR opened: https://github.com/richmosko/polycarpic/pull/265. Closes when it merges. Also ruled in this loop: the C7 hold applies only where G5 would pass the row, so every G5 refusal comes first; the non-member SC5 case is required, not optional. Follow-up filed: POLY-256 (chromium shard 2 at 92% of its leg guard; tests/db battery 815 s locally). Cost at PR open about $41 against $60 to 90.
