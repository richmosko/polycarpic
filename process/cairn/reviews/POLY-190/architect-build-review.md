# POLY-190 — architect build review @ f9ec53c6f

Read: `git diff 8cf9acaa5 f9ec53c6f` against ruling.md, as re-issued at ca2ed45f0 and later corrected (C8 returns 422; §1 reads `pg_walfile_name(lsn - 1)`). Nothing was run: the architect starts no container suite.

| Axis | Result | Evidence |
|---|---|---|
| 0063 C7 (L2a, every non-reversal line in its account's currency) | met | check_manual_line takes 0055's body, adds L2a after L1's return and keeps L2 |
| 0063 C9 (counter lock first, reactivation under an inactive parent refused) | met | ledger_account_lifecycle takes 0052's body; the lock comes before L4; L5 reads the parent after the lock |
| 0063 S6 (shape re-reads inactive_at under FOR SHARE) | met | ledger_account_shape takes 0061's body; the v_app re-read adds `inactive_at` |
| 0063 C8 (class widened, NOT VALID, count, VALIDATE) | met | the five escapes are in; ZWNJ and ZWJ are absent from the class |
| 0063 postconditions | met | FORCE off on all three tables, checked by relowner and relforcerowsecurity before the counts; FORCE back on after |
| 0063 the five triggers ENABLE ALWAYS | met | `always-triggers.txt` lines 149 to 153, tagged @64 |
| C6 roles.sql and the gate's step 21 | met | eight values, as ruled; poly_backup and poly_migrator unset |
| `busy` on the fifteen routes | met | `isBusy` comes first in each catch, or in `answer`. `guarded` rethrows 55P03; the move route keeps its own `busy` mapping |
| C8 and C9 routes, chart canReactivate, design line | met | `bad_name` and `parent_inactive` return 422 |
| C10 gate: list file, step 27 over the list, S11b step 30 | met | gate-check.sh rejects a blank, CR, comment, duplicate or bad line, or an empty file; an unset variable is a psql error |
| C1 drill: `restore_point` (parts 1 to 8, W from 60..600, `lsn - 1`) | met in code | parts 7 and 3 to 5 cannot occur together, so the printed order makes no difference |
| C2, C3 (D5 at the checkout's migration count), C4 tags | met | L3T, L3A, L4X; tags listed at restore-lib.sh:274 |
| C12a verifier, C12b status line | met | only `unknown_entity` is re-checked; a gone entity is logged by id |
| Heartbeat units, first_deploy, H16, INFRA | met | the compose exec takes the same `opts` as `status`'s psql; the timer is enabled on prod's first deploy only; H16 checks the heartbeat only once prod has a release |
| ci.yml step, root `@types/node` | met | the step runs once, in shard 1, with no step `if:`; `@types/node` is 26.6.6, the pin every package uses |
| **CI drill tests (tests/infra/backup)** | **not met** | see M1 |
| ARCH poly_govern sentence | landed with this review | docs/ARCH/index.html v1.67.1 |

## Must-fix

**M1 (qa-190, devops-190).** `tests/infra/backup` still asserts L5.
- `ledger-check.test.ts:144-178` holds the L5 window cases.
- `drill.test.ts:88` expects the base DR9 line's `(<m> min before <T>, --before)` suffix.
- `drill-dr9.test.ts:76` names `L5`.

restore-lib.sh no longer prints any of these, so the backup shards go red on this sha. The ruled full-drill cases are also absent: §1 (a) to (e), with a heartbeat commit in the seed (`ledger-seed.ts`), no entries, `--before = R + W + 1 s`, no commit after the base, and a middle segment deleted. Only the function-level cases exist (`tests/db/drill-restore-point.test.ts`). These suites are CI-only, so the backup job must be dispatched once they are in. Each case adds about 33 s, so `infra/ci/backup-shards.mjs` is rebalanced in the same push.

## Advisory

- A1. `package.json` `lint` and the ci.yml backup step both type-check and lint `tests/infra/backup`. They duplicate each other, which does no harm: the local command covers a developer's run, and CI's `lint` job does not reach that path.
- A2. The ARCH PDF (`docs/ARCH/ARCH.pdf`) is regenerated at close, with the other docs.
