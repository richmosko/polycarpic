# POLY-225 architecture verdict (architect) on 298c854be

Read with `git show` and `git diff origin/main...298c854be`; no container run. SC1–SC8 are seceng-225's review.

| Axis | Result | Evidence @ 298c854be |
|---|---|---|
| §1 matching: tokens, prefix, AND, Journal ID, groups, order, totals | pass | `packages/posting/src/search.ts` (`searchQuery`, `tsqueryOf`, `JOURNAL_ID`); `packages/ledger/src/search.ts` (`count(*) OVER ()` before `LIMIT`) |
| §2 migration 0062: steps 1–6, the 0040 body word for word apart from the compare | pass | `packages/db/migrations/0062_search.sql` |
| Snapshot and schema | pass | `meta/0062_snapshot.json`: `prevId` is 0061's `id`; only the three generated columns and `raw_transaction_unposted_idx` differ; `_journal.json` idx 62; `schema/import.ts`, `schema/ledger.ts` |
| `neverExport`, log `outcome: 'aborted'` | pass | `packages/ledger/export/lists.json`; `packages/config/log.schema.json` |
| §3 read order: timeout, `visible_entities()`, entity list, bound array, SC2 early return | **fail (seceng-225's SC6 finding)** | order and SC2 hold; but `searchPosted` reads `draft d` (`ledger/src/search.ts:125`), the final `journal_entry j` (`:137`) and `rv` in `live()` (`:106`) under the policy alone, so the planner scans those whole tables (Seq Scan on `draft`, 359k foreign entries rejected at the heavy caller). | `packages/posting/src/search.ts` `search()` |
| Layers: journal SQL only in ledger | pass | posting's composer names no `journal_*`; `tests/layers/poly-225-search-sql.test.ts` |
| One statement per group | pass, one note | accounts, posted, not posted yet and Journal ID each match and count in one statement; posted decoration adds two reads plus one `linkedLegs` call per entity with hand hits (`packages/ledger/src/search.ts:171`) |
| Shared `linkedLegs` | pass | `packages/ledger/src/manual-reads.ts`: moved verbatim out of `manualEntries`, which now calls it |
| Slots module and route | pass | `apps/web/src/lib/server/search-slots.ts` (1 + 3 per account, 3 + 20 per process, abort leaves the queue, `slotCounts`); `apps/web/src/routes/api/v1/me/search/+server.ts` (body → 422, rate limit, slots, repeatable read, one `search.done` line, no `q`) |
| OpenAPI against the route | pass | `/api/v1/me/search` POST: body `{q, group?}` closed; 200 shape equals `searchResult` (posted keys include `signedAmount`, `memoMatch`); 401/403/415/422/429/503 |
| §5 links and viewer | pass | `apps/web/src/lib/search/view.ts:104-109` (register, `?posted=`/`?entry=`, `?review=`, non-live Journal ID → `/general-ledger#je-…`); one DTO for every role |
| ARCH Search row | pass | `docs/ARCH/index.html` 1.67.0 states the built design |

**Before merge:** add `entity_id = ANY($ids)` to `d`, `j` and `rv` in `searchPosted` (§3: every searched read carries the array), and take seceng-225's SC6 re-measure as the proof. I missed this on the first read.
**Can be filed:** the per-entity `linkedLegs` loop in posted decoration (`packages/ledger/src/search.ts:171`). It is bounded by the number of entities on a page of at most 50 rows; one statement over the array would make it constant.
