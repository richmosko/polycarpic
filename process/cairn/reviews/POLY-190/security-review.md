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

Extended to 8707aa4dd. 499632edd (restore-lib.sh): on a failed start, `scratch_wait` prints the scratch server's last 20 LOG/WARNING/ERROR/FATAL/PANIC lines through `clean` (`tr -c '\040-\176\n' '?'`: every byte outside printable ASCII and newline, controls, ESC, CR and non-ASCII included, becomes `?`). DETAIL, CONTEXT, STATEMENT and HINT lines are dropped. An ERROR line can itself carry a value (`invalid input syntax for type …: "<value>"`, `invalid byte sequence …: 0x…`). The print runs only in `scratch_wait`, though, which both restore paths call straight after the server starts (restore-lib.sh:240, :257): before the globals, pg_restore or any client statement, so the log then holds only startup and WAL-replay messages, with no row data and no secret. The scratch keeps the file only as long as it keeps the decrypted database. Advice A7: if the print ever runs after a load (pg_restore, COPY, roles.sql), ERROR lines can carry row values; a pin that the log is printed only from `scratch_wait` would hold that. The pass stands on 8707aa4dd; the CI condition is unchanged, and run 50014414929 was still queued when read.

**Final verdict @ 0462b8286: pass.** The CI condition is met: in run 50014414929 on 8707aa4dd, backup (4) passed 36 of 36, drill-dr4 (a), (c), (d) and (e) included (the lead's read). 0462b8286 (ci.yml): the audit-exemption step used to run when `node || image`. It now runs when `(node || image) && !ci` (`&&` binds tighter than `||`). When `ci` is true, the next step in the same job runs the whole tests/ci suite (`include: tests/ci/**/*.test.ts`, which holds audit-exemption.test.ts), under the same success() chain. The guards therefore run in every case they ran before, and once instead of twice when `ci` and `node` both changed.
