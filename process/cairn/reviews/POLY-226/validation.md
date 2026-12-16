# POLY-226 validation (qa-226), on 30fdfc756

Runs on one container slot, on a quiet machine, each command from the worktree root. Seam: `seam.md` in this folder.

## Page budget (DESIGN/PRD: 2 s of server time), `tests/db/dashboard-timing.test.ts`

Persona 1, 12 months, 650 bank rows posted; one warm-up, five timed visits of the real layout and dashboard loads.

| | sha | median | max | limit |
|---|---|---|---|---|
| before (no row series, no fed reads) | 55db3ff8d tree before the build | 55 ms | 61 ms | 2000 ms |
| after (`rowSeries` 1m and 1y, `lastFed`) | 30fdfc756 | 67 ms | 69 ms | 2000 ms |

The after run also passes the file's POLY-226 case: the timed page carries each row's series and fed lines, so the figure covers the new reads.

## Green on 30fdfc756

| suite | command | result |
|---|---|---|
| db | `vitest run -c tests/db/vitest.config.ts tests/db/dashboard-rows.test.ts tests/db/dashboard-timing.test.ts` | 35 / 35 |
| unit | `vitest run src/lib/dashboard/` (apps/web) | 107 / 107 |
| e2e | `playwright test tests/e2e/dashboard-rows.spec.ts` (apps/web) | 22 / 22, 1280 and 390, owner and viewer |

## Planted faults (each applied alone, run, reverted; tree clean after)

| plant | fault | red cases | green |
|---|---|---|---|
| f1-lastfed | `lastFed` drops `f.entity_id = $entity` | F1 "w's reads name no account of X", the X control, "lists exactly the accounts…" | 29 |
| f1-rowseries | `rowSeries` cash rows drop their entity filter | F1 "w's reads name no account of X", the X control, "cash-nature rows … nothing else" | 29 |
| rls-open | SELECT policies `USING (true)` for poly_app on the seven tables the reads touch | "the outsider reads [] for both" | 31 |
| page-url | the load reads every figure for `?entity=` instead of the shell's entity | none: row-level security still holds | 32 |
| page-url + rls-open | both | the three "w's <seat> asking for ?entity=<B>" page cases, and the outsider read | 28 |
| any-batch (e2e) | `lastFed` counts a failed batch as fed | "a stale feed" at 1280, owner and viewer: expected "Fed 9 days ago", received "Fed 1 day ago" | 20 |

The page seat cases are guarded by a pair: the shell's entity and row-level security; either alone keeps them green, both removed turns
them red. The outsider's page case is not reached by any plant here: the shell gives an outsider no entity, so the load returns before
any read (POLY-63's `dashboard-page.test.ts` covers that path).
