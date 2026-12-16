# POLY-225 architecture verdict (architect) on add9cd80b

Read with `git show` and `git diff`: the build at 298c854be against `origin/main`, then the delta 298c854be..add9cd80b against Addendum 1
(`ruling.md` @ aaedb2cef). No container run. SC1–SC8 are seceng-225's review.

| Axis | Result | Evidence @ add9cd80b |
|---|---|---|
| §1 matching: tokens, prefix, AND, Journal ID, groups, order, totals | pass | `packages/posting/src/search.ts` (`searchQuery`, `tsqueryOf`, `JOURNAL_ID`); `packages/ledger/src/search.ts` (`count(*) OVER ()` before `LIMIT`) |
| §2 migration 0062: steps 1–6, the 0040 body word for word apart from the compare | pass | `packages/db/migrations/0062_search.sql` |
| Snapshot and schema | pass | `meta/0062_snapshot.json`: `prevId` is 0061's `id`; only the three generated columns and `raw_transaction_unposted_idx` differ; `_journal.json` idx 62; `schema/import.ts`, `schema/ledger.ts` |
| `neverExport`, log `outcome: 'aborted'` | pass | `packages/ledger/export/lists.json`; `packages/config/log.schema.json` |
| §3 read order: settings, `visible_entities()`, entity list, SC2 early return | pass | `packages/posting/src/search.ts` `search()` |
| Addendum 1 item 1: the array on every table read of each searched statement | pass | `ledger/src/search.ts`: `custodial_account`, `entity` (accounts); `draft d`, `journal_line` in the hand amount, final `journal_entry j`, `rv` in `live(e, ids)` (posted); `journal_line`, `ledger_account`, `custodial_account`, `provider_account` (decoration); `entity`, `draft`, `raw_transaction`, `rv` (Journal ID); `posting/src/search.ts`: `provider_account`, `custodial_account` (not posted yet). Pinned by `tests/layers/poly-225-search-array.test.ts` |
| Addendum 1 item 2: one first statement, three transaction-local settings | pass | `posting/src/search.ts` `search()`: `statement_timeout` 3000, `enable_seqscan` off, `jit` off, each `set_config(…, true)` |
| Addendum 1 item 3: plan test on all four groups; defaults back on the pooled connection | pass (qa's red/green record) | `tests/db/search-timing.test.ts`; `tests/db/search-cost.test.ts:178`; planted faults F14–F18 in `validation.md` @ add9cd80b |
| Layers: journal SQL only in ledger | pass | posting's composer names no `journal_*`; `tests/layers/poly-225-search-sql.test.ts` |
| One statement per group | pass, one note | each group matches and counts in one statement; posted decoration adds two reads plus one `linkedLegs` call per entity with hand hits (`packages/ledger/src/search.ts:171`) |
| Shared `linkedLegs` | pass | `packages/ledger/src/manual-reads.ts`: moved verbatim out of `manualEntries`, which now calls it |
| Slots module and route | pass | `apps/web/src/lib/server/search-slots.ts` (1 + 3 per account, 3 + 20 per process, an aborted wait never runs, `slotCounts`); `apps/web/src/routes/api/v1/me/search/+server.ts` (body → 422, rate limit, slots, repeatable read, one `search.done` line, no `q`) |
| OpenAPI against the route | pass | `/api/v1/me/search` POST: body `{q, group?}` closed; 200 shape equals `searchResult` (posted keys include `signedAmount`, `memoMatch`); 401/403/415/422/429/503 |
| §5 links and viewer | pass | `apps/web/src/lib/search/view.ts` (register, `?posted=`/`?entry=`, `?review=`, non-live Journal ID → `/general-ledger#je-…`); one DTO for every role |
| ARCH Search row | pass | `docs/ARCH/index.html` 1.67.0 states the built design |

**Before merge:** nothing.
**Filed by the lead:** the per-entity `linkedLegs` loop in posted decoration (`packages/ledger/src/search.ts:171`), on POLY-189.
