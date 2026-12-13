# qa run 1 on 7806cef1 (first greens): 38 failed, 454 passed, 63 skipped, 22 files, 42 s

Mine, fixed in the next commit (not yet re-run): the backfill world is now planted in SQL (the web code already needs 0055, so entity create 500s at 0054); the held `before` cursor is `<date>_<rawId>`; catalog text forms (proconfig array, lower-case trigger WHEN); entryAccounts keys and parity count every locked active account (`feedRanges`, `yes`); ranges for the bulk-post, tombstone-post and export worlds; G7 brokerage picks the non-cash sub-account; unlink job grant; route rows; no status 'new'.

## Not mine

| # | Finding | Owner | Evidence |
|---|---|---|---|
| 1 | `infra/postgres/gate-check.sql:183-185` requires `tgenabled = 'O'` for every trigger on its list; the guard is ENABLE ALWAYS (`A`). The real gate prints `FAIL trigger custodial_feed_range_10_guard ... tgenabled = A, not O` on a clean 0055 database, so the deploy gate fails. 5 feed-gate cases. | backend-220 | feed-gate.test.ts run 1 |
| 2 | `definers.json` grantee lists: `app.seat_locked` and `app.step_up_fresh` are now EXECUTE-held by poly_journal (ruling §3 line 142), the allowlist still lists the old grantees. | backend-220 | feed-catalog "catalog and allowlist agree" |
| 3 | `PATCH …/feed-start` with an NFD reason answers 200; pins-review and seceng B5 say 400 `invalid` on the route. The route normalises before the definer sees it. | backend-220 | feed-move B5 |
| 4 | `chartTree` returns `feedRanges`; `apps/web/src/lib/api/schemas.ts:334` still declares `feedStart`, so `GET …/chart` answers 500 (3 chart-routes cases). | frontend-220 (DTO) | chart-routes |
| 5 | Preview answers counts `{offered: number, stopped: number}` (feeds.ts:161); ruling §4 line 209 says "held rows that the new start would cover". Test reads rows. Needs architect's word: counts or rows. | architect-220 | feed-move preview x2 |
| 6 | An unmap of an already-unmapped provider account is a no-op (ruling line 124), so `tracked` stays true; import-persona-link "Skip for now" expects tracked false for all four. Which holds? | architect-220 | import-persona-link T3 |

Gaps still open in my set: backfill checks 1, 2, 4 have no plant; races; log capture; web unit and e2e re-pins (wait on frontend DTOs).

## Query-flag test shown red (lead request)
Plant (worktree only, not committed): apps/web/scripts/openapi.ts:29 `required: !(schema).isOptional()` back to the constant `required: true`, openapi.json regenerated. Result: `openapi-contract.test.ts:123` fails (held `before` expected required false, got true). Restored; src/lib/api 27/27 green.
