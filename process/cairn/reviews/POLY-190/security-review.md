# POLY-190 — security build review (seceng), on f9ec53c6f

Against security-conditions.md S1 to S12 and the ruling at ca2ed45f0. Read only; nothing was run.

| Cond. | Result | Evidence |
|---|---|---|
| S1 | met (function level) | restore_point part 8 on `pg_walfile_name(l - 1)` low 16 digits; drill-restore-point.test.ts part-8, boundary and timeline cases. Full-drill (a), (c), (d), (e) in tests/infra/backup/drill-dr4.test.ts (7372c7c33). |
| S2 | met | `^archive_timeout = ([0-9]{1,4})$` exactly once, 60..600; tests 600, 60, 601, 0, `5min`, two lines, none. |
| S3 | met | conf path from drill's own HERE; T regex or `date -u`; pin test on POLY_/DRILL_ and the DR4R tag. |
| S4 | met @ 65165cbf5 | F1: tests/infra/walbeat-units.test.ts pins the exact directive set (1d947fe76). F2: exec with no compose file measured on compose 5.7.1, exit 0 (65165cbf5); not measured under systemd with ProtectHome, but the compose plugin sits outside /root and H16 now fails on a failed last beat, so a broken beat shows at provision-check. |
| S5 | met | stamp has_role before the counter UPDATE (0042); busy-routes.test.ts non-member 404 within 1 s on a counter route and a write-sequence route, plus the DB-only case. |
| S6 | met | 0063 shape body = 0061 + `inactive_at` in the FOR SHARE re-read (diffed); race test in account-inactive-race.test.ts. |
| S7 | met | three bodies diffed against 0055:459, 0052:352 and 0061:17: only the ruled hunks; replaced-definers.test.ts pins every prior RAISE text and the attributes. |
| S8 | met | owner + FORCE-off assertion before the counts; FORCE restored; flags pinned for every table in public and app, incl. RLS-on-no-policy. |
| S9 | met | rls-policy-pin.test.ts: public and app, permissive, five weakenings. |
| S10 | met | five at @64; replica-mode UPDATE, DELETE, TRUNCATE refused; row trigger alone refuses. |
| S11 | met | gate-check.sh and read_trigger_list reject empty, missing, CR, blank, duplicate, comment; no `-v` fails closed; S11b step with its plant. |
| S12 | met | only unknown_entity re-checked; gone ids logged; broken stays an alert. |

The heartbeat's other additions: first_deploy enables walbeat with the backup timers on prod only. H16 skips the walbeat units only when the box has no prod release (`deploy/prod/current` absent). With a release, a missing, changed, disabled or inactive timer is a FAIL, so H16 cannot hide a missing heartbeat on a live prod.

Verdict @ 65165cbf5: pass. S1 to S12 are met in the code and tests. The container cases (drill-dr4, drill-ledger-check) are CI-only on this machine; the pass holds when the backup shards are green on the build sha.

Extended to 748dfcc0e. 1dca28eb1 (export.ts): `too_many` only for 55P03 with begin_export's own fixed text `export_in_progress` (0044:232, a constant the definer raises, after the step-up and owner checks, so a non-owner never reaches the try-lock). Any other 55P03 is rethrown and fails the export as the deadline does. No app or package source sets lock_timeout or idle_in_transaction_session_timeout; the one SET is migrate.ts for poly_migrator, as ruled (A1 holds). 16b58c96a and 748dfcc0e change tests only. The pass stands, with the CI condition unchanged.
