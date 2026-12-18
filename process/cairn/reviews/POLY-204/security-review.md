---
kind: review
issue: POLY-204
sub-issue: POLY-204f
author: seceng
sha: 69999b7ee
---
# POLY-204 security review of the build (seceng)

**Covers exactly 69999b7ee** (ancestor of the branch tip checked). Read, not run: migration 0065, `packages/import/src/{sync,schedule,list,adapters}.ts`, the sync and import-schedule routes, `apps/worker/src/jobs/{import-due,import-attempts,import-poll}.ts`, `rate-limit.ts`, gate check 15b and the trigger list (84f473e8f, in range), and the SC tests in `import-sync-request.test.ts`. qa-204's plant log (each SC red alone) is taken as reported in `verdict-qa.md`.

**Verdict: pass. No finding blocks the merge. Nothing needs the Principal to accept a risk.**

## Per condition

| # | Verdict | Where it holds |
|---|---|---|
| SC1 | met | 0065 G5: SELECT on the five columns only, policy `has_role(entity_id,'viewer')`, no write grant; FORCE unchanged. Gate check 15b now fails any runtime role reading a sixth column or holding any write; the old "no runtime reader" row is replaced, not dropped. Tests: five-column catalog, A/B/C member read, `requested_by_user_id` 42501. |
| SC2 | met | `job_schedule` recreated under `SET ROLE poly_authz`; body keeps 0046's job list, `revoked_at IS NULL`, `p_job = ANY(g.jobs)` and the `job_targets` join; the call-text guard is kept. EXECUTE: PUBLIC revoked, poly_worker only; `request_sync` poly_app only; `provider_sync_allowance` no grantee. Gate check lists `request_sync`'s owner and grantee. |
| SC3 | met | FORCE; SELECT viewer, INSERT/UPDATE manager with WITH CHECK; poly_app INSERT `(entity_id, schedule)`, UPDATE `(schedule)`, no DELETE; stamp trigger (invoker) refuses any non-session write and sets `updated_at`; purge pair, no-truncate, write_seq, export list; NOT NULL + CHECK. |
| SC4 | met | SQL: any input not `fake`/`fake-*`, NULL included, falls to `ELSE` → `(1, 86400)`; never NULL, never raises. TS: registry, then fake family, then `UNKNOWN_PROVIDER_SYNC`; never undefined. |
| SC5 | met | `request_sync` refuses at `per_day − 4` (`OFFSET v_per − 5`) and always for `per_day ≤ 4` (`retryAt` null); `isDue` stops asked and first-import runs at the reserve, scheduled at `perDay`. |
| SC6 | met for this loop | Attempt recorded before `pollOne`; floors the gap, allowance and reserve. Restart leftover stays a POLY-77 entry condition (security-conditions.md SC6). |
| SC7 | met | Row lock `WHERE c.id = p_connection AND c.entity_id = p_entity`; role, seat and state before health, open and allowance. Manager-of-A-only test covers both 409 and 429 leaks. |
| SC8 | met | `isDue` order as ruled; `first_import_pending` requires `a.tracked`; runner's no-overlap flag unchanged. |
| SC9 | met | Line carries exactly `{outcome, user_id, entity_id, connection_id}` with the enum mapping; test asserts the key set and no `dropped`. Audit trigger: actor from the marker, `previous` null on insert, no row on a same-value update. PUT counts one written row. |
| SC10 | met | `SET DEFAULT false` with no UPDATE; no INSERT grant names `tracked`; `link.ts` does not name it. |
| SC11 | met | `can_ask_again` = unlinking ∧ open revoke older than 120 s ∧ (owner ∨ manager who linked); the press is the unchanged DELETE with step-up. |
| SC12 | met, one deviation (L1) | Sync: limit, then params, then the definer's one `not_found`. PUT: limit, standing (own transaction), body; the write re-checks standing and RLS. GET: 200 to any member, 404 otherwise. |

## Findings

- **L1 (low, no action needed).** `syncFreeAt` is computed for viewers too (SC12 asked for null below manager). It is derived from batch start times that viewers already read on the page, so it reveals nothing new. Leave it, or null it below manager in a later touch.
- **L2 (low, POLY-77).** The attempt log floors each allowance term with `later(db_nth, memory_nth)` rather than merging the two lists. Within one process lifetime, unrecorded failures can therefore add up to `perDay − 1` calls on top of the database's count before the floor binds: under 2 × `perDay` a day. Only in-process fakes exist, so this costs nothing outside the box. The POLY-77 close (commit the attempt before the call) removes it together with the restart leftover.
- **I1 (info).** The stamp and audit triggers are `ENABLE ALWAYS` and listed in `always-triggers.txt`, following `provider_category_map`'s pattern. The backup and restore-drill suites run in CI only: the PR's CI run must be green on them before the merge.
- **I2 (info).** The SECURITY 1.66.0 rows for Sync now and the import schedule match the build; no doc change.
