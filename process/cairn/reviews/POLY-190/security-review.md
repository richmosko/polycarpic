# POLY-190 — security build review (seceng), on f9ec53c6f

Against security-conditions.md S1 to S12 and the ruling at ca2ed45f0. Read only; nothing was run.

| Cond. | Result | Evidence |
|---|---|---|
| S1 | met (function level) | restore_point part 8 on `pg_walfile_name(l - 1)` low 16 digits; drill-restore-point.test.ts part-8, boundary and timeline cases. Full-drill plant (e) still owed by qa. |
| S2 | met | `^archive_timeout = ([0-9]{1,4})$` exactly once, 60..600; tests 600, 60, 601, 0, `5min`, two lines, none. |
| S3 | met | conf path from drill's own HERE; T regex or `date -u`; pin test on POLY_/DRILL_ and the DR4R tag. |
| S4 | **open** | units root:root 0644, fixed argv, `-d postgres`, hardening, no uploader coupling, H16 owner/mode/enabled/active on a prod box. Missing: the unit-file pin test (F1); argv has no `-f`, its run on the pinned compose is unmeasured (F2). Sent to devops-190. |
| S5 | met | stamp has_role before the counter UPDATE (0042); busy-routes.test.ts non-member 404 within 1 s on a counter route and a write-sequence route, plus the DB-only case. |
| S6 | met | 0063 shape body = 0061 + `inactive_at` in the FOR SHARE re-read (diffed); race test in account-inactive-race.test.ts. |
| S7 | met | three bodies diffed against 0055:459, 0052:352 and 0061:17: only the ruled hunks; replaced-definers.test.ts pins every prior RAISE text and the attributes. |
| S8 | met | owner + FORCE-off assertion before the counts; FORCE restored; flags pinned for every table in public and app, incl. RLS-on-no-policy. |
| S9 | met | rls-policy-pin.test.ts: public and app, permissive, five weakenings. |
| S10 | met | five at @64; replica-mode UPDATE, DELETE, TRUNCATE refused; row trigger alone refuses. |
| S11 | met | gate-check.sh and read_trigger_list reject empty, missing, CR, blank, duplicate, comment; no `-v` fails closed; S11b step with its plant. |
| S12 | met | only unknown_entity re-checked; gone ids logged; broken stays an alert. |

The heartbeat's other additions: first_deploy enables walbeat with the backup timers on prod only. H16 skips the walbeat units only when the box has no prod release (`deploy/prod/current` absent). With a release, a missing, changed, disabled or inactive timer is a FAIL, so H16 cannot hide a missing heartbeat on a live prod.

Verdict: block until F1 and F2 land and qa's full-drill cases (c), (d), (e) and C2 to C4 are green.
