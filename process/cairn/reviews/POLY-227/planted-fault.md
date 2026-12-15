# POLY-227 criterion 2: the seat test on planted faults

Build: `a8a44f36`. Test file: `tests/db/dashboard-recent-hand.test.ts` (red sha `c3277eeb`). Command for each run:
`pnpm exec vitest run -c tests/db/vitest.config.ts tests/db/dashboard-recent-hand.test.ts`, run from qa's worktree on the build tree. Every plant
was an edit to `recentHandEntries` in `packages/ledger/src/dashboard.ts`, and each was reverted before the next run. After the last revert,
`git diff a8a44f36 -- packages` was empty.

The read has two entity bounds. One is `LIVE(entityId)` (`e.entity_id = entityId`) on the entries. The other is `RECENT_COUNTED(entityId)`,
the counted-accounts set, on the lines. Each fault below drops one of them or both. "Every account row-level security admits" means
`SELECT id FROM public.ledger_account` with no entity filter, which in this fixture includes all of X's accounts.

| Run (UTC) | Fault planted | Result | What failed |
|---|---|---|---|
| 19:17:34 | none (the gate run: all five `tests/db/dashboard-*` files) | 88/88 green | none |
| 19:17:58 | A: `LIVE` entity bound dropped (the predicate with no `e.entity_id`) | 12/12 green | none: X's entries are still left out, because none of their lines is on a counted account of w |
| 19:18:10 | B: counted set is every account RLS admits; `LIVE` intact | 6 red / 6 green | criterion 1: Reimbursement listed. Criterion 2's leak test stays green, because `LIVE` alone keeps X out |
| 19:18:21 | C: A and B together (no entity bound in the read) | 7 red / 5 green | **criterion 2's leak test fired**: `owner XOTHER: expected '[{"kind":"manual",…' not to contain 'XOTHER'`. Its X control and five criterion 1 tests also went red |

## Findings

- The fault fired. With no entity bound, X's entries reach w's list for a member who holds a seat in both. The test names the leaked
  `XOTHER` text, so this red comes from the leak and not from a failing setup.
- Each bound holds the seat rule by itself (A and B). Dropping one does not leak, so the seat test reddens only when both are gone. This is
  defence in depth, not a gap. seceng may want a cheaper single-bound tripwire: one candidate is an X hand entry on an account of w, but a
  line's entity follows its entry's (unmeasured), so it is not built.
- The seatless case (`outsider` reads `[]`) stayed green under every fault, because row-level security alone holds it.
