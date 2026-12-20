# POLY-243 security verdict (seceng, POLY-243c)

Reviewed at build sha **4657237f9** (CI run 50600326886 green, as the lead reports). Read in full: `packages/db/migrations/0067_five_top_levels.sql`,
`process/cairn/reviews/POLY-243/plants.md` and `process/cairn/reviews/POLY-243/preflight.sql`. Read in their security-relevant parts:
`tests/db/chart-reshape-{catalog,guards,migration}.test.ts` and the `packages/ledger/src/chart.ts` diff. Each replaced body was diffed against its
latest prior body: shape against 0063:182-401, move plan against 0061:265-430, postable against 0054:231-266. Only the ruled lines differ; no
branch of the prior bodies was dropped.

**Verdict: pass.** Every condition SC1–SC17 is met. No finding blocks the merge.

| SC | Result | Evidence (0067 line, or test file:line) |
|---|---|---|
| SC1 named triggers only | met | 0067:622, 642-643 name only `_30_shape` (A) and `_30_shape` + `_40_parent_lock` (B); no ALL/USER/replica. Window checker over ten planted texts plus the real file: catalog.test:102-119 |
| SC2 each window closed with ENABLE ALWAYS | met | 0067:635, 659-660; no plain ENABLE: catalog.test:120 |
| SC3 one UPDATE per window, keyed and counted | met | 0067:627-632 and 648-656 (entity and system_key, ROW_COUNT against the live count); the INSERT runs guarded at 638-639 |
| SC4 re-check of the window rows | met | 0067:741-753; migration.test:99 |
| SC5 trigger state before commit | met | 0067:853-871 (13 names, mode A, count against the step-0 count); the list equals `always-triggers.txt`: catalog.test:172. Plant with plain ENABLE red on P10: migration.test:157 |
| SC6 FORCE back on, ends as owner | met | 0067:908-935 (all ten tables); migration.test:93 |
| SC7 windows shut on the real catalog | met | guards.test:320-352. Four layers, each pinned by message; SC7.4 is 42501 with the shape text |
| SC8 event contents | met | 0067:671-689: actor `system:migration`, no user, ids only |
| SC9 how it is written | met | NO FORCE route on `audit_event` (0067:17), back on and proven by SC6 |
| SC10 postcondition from another source | met | 0067:872-898, compared with the snapshot and the table, with a no-`"name"` check; migration.test:111 |
| SC11 no `account.*` events | met | migration.test:128 |
| SC12 `expenses` in the postable set | met | 0067:604-607 |
| SC13 red on the fault, origin pinned | met | guards.test:115-185, three runs per case with `err.where`; trigger order pinned at :126. P6 plant: migration.test:167 |
| SC14 R3, R4, M6 one level down | met | guards.test:187-265, each accepted under the old body and refused under 0067's, also through the route |
| SC15 nothing under Expenses | met | shape R5 at 0067:300-303, move-plan `v_closed` at 0067:411, app `CLOSED_KEYS`; guards.test:266-318, for each writer and for the group-key exception |
| SC16 non-live rows refused; whole-table checks | met | 0067:48-52, 768-783; plant: migration.test:189 |
| SC17 working tables | met | no grant or default privilege (catalog.test:127); final check at 0067:940-953; after migrate (catalog.test:164); plant: migration.test:198 |
| Write sequence moves | met | the `_95_write_seq_*` triggers stay on; migration.test:107 |

**Plant isolation (checked).** Runtime plants swap function bodies as the superuser on a per-file clone (`cloneMigrated()`, guards.test:21),
and the clone restores each body by md5 in `finally`. A parallel file never runs against a planted body.

**Preflight (`preflight.sql`).** It cannot write. The script is `BEGIN TRANSACTION READ ONLY`, SELECTs over tables and built-in aggregates
only, and `ROLLBACK`. It calls no user function and no `nextval`, takes no `SET ROLE`, creates no temp object and never sets
`transaction_read_only` off. Under `ON_ERROR_STOP=1` an error ends the session, which rolls the transaction back. Output is counts only, plus
the role name and system template keys: no tenant id, account id or name.

## For the Principal

- No new risk to accept. R1 is accepted on its two conditions (staging first with its checks read; a fresh backup right before production).
  R3 needed none, because SC1–SC7 hold.
- R6 is still open: the staging and production count of `5000-…` numbers, which `preflight.sql` line P2 gives. Before 0067 runs, the
  operator reads the preflight on each box as superuser. Every count must be 0 except the stated P2b figures, and SC16 must read 0 (no
  purged entity holding accounts). Any other count stops the deploy before it starts; 0067 itself would refuse and roll back.

## SECURITY doc

Bumped to 1.69.0 in this commit. T-113 now names an account directly under Expenses and a guard left off by a migration. In C-95: the group is
read on the path; nothing sits under Expenses; the move and postability rules read the path; a new *Five top levels* bullet states the shape,
the trigger windows and the migration's checks; Lives at and Tested by gain 0067 and the three reshape test files. The purge section's lock
fact is corrected to SHARE ROW EXCLUSIVE. No history text.

## Paths that need seceng again

- Any later change to `ledger_account_shape`, `ledger_account_move_plan`, `journal_line_postable`, `check_import_entry` or `check_manual_line`.
  Diff each against 0067's body, branch by branch.
- Any migration that disables a trigger, or that adds, drops or renames a `ledger_account` trigger (the P10 list and `always-triggers.txt`).
- Templates and seeding: a new system key, a fourth expense group, a template row under Expenses, saved templates (POLY-233), per-type
  Equity names (POLY-257, which renames system rows the audit trigger skips).
- Chart copy (`chart-copy.ts`), if it ever copies rows under Expenses, or roots.
- The entity purge (POLY-114). 0067 rests on a tombstone never holding accounts, and any later migration over live entities rests on it too.
- A reverse migration for 0067 (R1), if one is ever written. It needs the same windows and a delete past the append-only guard.
- qa's acceptance e2e and ticks on top of 4657237f9: no review is needed unless they touch `packages/db/migrations/`, the three bodies, or a
  route under `apps/web/src/routes/api/v1/entities/[id]/accounts` or `…/chart`.
