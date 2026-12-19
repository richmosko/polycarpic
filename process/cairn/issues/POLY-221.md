---
id: POLY-221
title: Feeds follow-ups
status: in-progress
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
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
