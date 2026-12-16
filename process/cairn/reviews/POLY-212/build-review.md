# POLY-212 build review (architect)

**What was read.** The build at 735f06f1, against ruling.md @ b5487059:
- `0061_account_move.sql`
- `chart.ts`, `chart-types.ts` and `internal.ts`
- the move routes and `account-move.ts`
- `schemas.ts`, `definers.json`, `gate-check.sql` and `permission-matrix.json`

I did not run the build. qa's first run found no build fault. The route tests have not run yet.

**Verdict: no build fault found.** Nothing in this review blocks the build.

## Ruling against build

| Ruling | Build | Result |
|---|---|---|
| §2 grants and policy; `USING` checks the manager only; `WITH CHECK` filters system and custodial rows (MF1) | 0061:9–12 | matches |
| §2 order: manager, isolation (40001), counter, account, target, subtree (MF3, MF4) | 0061:457–476 | matches |
| §2 step 6: an unlocked count against the locked count; stops past 500 (SC10, SC14) | 0061:478–490 | matches |
| §2 steps 7–9: plan, the plan's count against the walk, `expect` (an empty list is stale), `set_config`, top-down writes each checking a count of 1, setting cleared | 0061:492–515 | matches |
| §2a no `name` read as `poly_journal`; no `ledger_account` read as `poly_govern` | plan 307–334 and the writer read no name; audit 571–587 reads only the setting | matches |
| §3 M1–M7, first refusal wins, M1 over the whole subtree (SC2) | plan 350–376 | matches |
| §4 order: manager, account, target, count, checks, then numbers (SC3, SC4) | plan 304–376 | matches |
| §4 numbers: group root +50; level-1 category +1…+49; else `P-NNN`; highest child, else lowest free; old numbers reserved; over 16 characters → `too_deep`; over 999 → `range_full` | plan 379–424; the rules equal `nextCategoryNumber`/`pick`/`nextChildNumber` line for line | matches (N2 pins it) |
| §4 nature *N*: the target's key when it is a nature parent, else its `nature_class` | plan 379 | matches |
| §5 guard: no-op returns; then current user, SC13 walk, M1, cycle, R1–R8, P2 and P4 with M4's text, P7's own text | 0061:52–81, 106–110, 168–191 | matches |
| §5 parent lock from 0054's body; custodial, system and root refused (MF2) | 0061:239–254 | matches |
| §6 preview: plan, then the name check as `poly_app`, then the ends and names; `nature` set only when the class changes | `chart.ts` `moveAccountPreview` | matches |
| §6 codes and HTTP statuses; SC13 and P7 unmapped, so 500 | `moveRefusal`, `account-move.ts` | matches |
| §6 `moveTargets`: reasons in ruled order; `kept` and `legacy` from `systemKey` | `chart-types.ts:311–352` | matches |
| §7 F1: `CHILD_PARENT_MAX` 16 in `nextChildNumber`, `createAccountAt` and ChartTree `add` | `internal.ts`, `chart.ts` | matches |
| §8 audit payloads; the renumbered branch raises on an empty or non-uuid setting; no name in any payload | 0061:571–587 | matches |
| Catalog: definer listed in both gate-check lists and in `definers.json`; plan in `app_execute`; permission-matrix rows | diff | matches |

## Notes (none blocks)

1. **Body before the 404.** The move route validates the body before the id and the role check. A viewer who sends a malformed body gets 400, not the single 404. That answer reveals no entity fact, because the body is checked before anything is read. It is in line with the other chart routes.
2. **Drizzle snapshot.** `0061_snapshot.json` carries no schema change, as `generate --custom` writes it. The journal entry is present.
3. **The SQL has not run yet.** The 0061 SQL has not yet run against a database (commit message). qa's run is the first proof of every row marked "matches" above that is a database claim.
