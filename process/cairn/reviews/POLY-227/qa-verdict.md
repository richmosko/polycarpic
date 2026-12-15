# POLY-227 qa verdict

**Build `a8a44f36`: pass on criteria 1 and 2.** Criterion 3 (the docs) is not qa's. CI on the branch is the gate; this verdict covers the
local runs of the affected modules only.

| Criterion | Result | Evidence |
|---|---|---|
| 1. A hand entry with a line on a listed account is listed, hand-added accounts included | pass | `tests/db/dashboard-recent-hand.test.ts` (red at `c3277eeb`: 9 red, 3 green): 12/12 green on `a8a44f36`. Pinned: the Store card purchase reads `-42.00`, category groceries, total `42.00`. A hand-added + custodial payment and a card-to-card move read amount null, categories `[]`, with their totals. A counted line's path is never a category. Reimbursement stays out at every limit. The rows match the Posted list's order. The cut comes after the filter. |
| 2. Seat rule unchanged | pass | Same file, criterion 2 block. It is red on a planted fault, and the fault fired (the `XOTHER` leak): `planted-fault.md` |
| Regression: the other dashboard reads | pass | Gate run of the five `tests/db/dashboard-*` files on `a8a44f36`: 88/88, 6.65 s. The db job's cap is 15 min per shard |

## Notes

- **The tax_authority case is unreachable by hand, so it is not pinned.** A tax_authority custodial makes no ledger account. An account planted
  with `custodial_account_id` on one takes no hand line: `POST` of a manual entry answers `422 {"code":"not_postable","line":1}` (qa's first
  red run, 2026-12-15, on the pre-build tree). The lead's ruling holds: the rule is "custodial or listed", and the fixture does not
  reach a state that the product refuses.
- No e2e row. Adding a Store card to the shared Dash Full fixture would change its fixed net worth and Credit cards figures. The read is the
  whole fix, and the page renders the read's rows unchanged.
- The new db file is registered in both DB area lists (`infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts`). `db-areas.test.ts` passes 105/105.
