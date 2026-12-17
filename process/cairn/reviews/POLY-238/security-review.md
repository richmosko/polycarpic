# POLY-238 security review (seceng)

Build `c991bd8b4` (parent `e13260198`, qa red `5b2d6ba83`). Read the diff `e13260198..c991bd8b4`, `reads.md`, the two new tests and
their helpers. Ran nothing in containers. qa's six plants are being run by qa; their results were not in this folder when this was
written, so the "red on the fault" answer below rests on the tests' text, with the plant results still to be read.

**Verdict: pass, no blocking finding**, on condition that qa's six plant runs each go red for the reason they claim (Q4).

## Q1. Is the list of reads complete?

Yes for the five pages. `reads.md` was taken from what the loads sent (every statement from any pg client during the root layout
load and the page load, streamed promises settled), not from reading the source, so a missed call site would have shown up. The layout
load's one table read (`listMyEntities`) is user-scoped and reads none of the four tables. `hooks.server.ts`'s own session read runs
before any load and is driven by the write-transaction test.

Other entity-scoped routes that read the four tables with no settings and, on a small instance, can plan whole-table scans
(unmeasured; inferred from the same functions' small-instance rows in `reads.md`). **follow-up**:

- `GET /api/v1/entities/[id]/accounts/[accountId]/register` (`accountRegister`) and `GET …/chart` (`chartTree`): the same functions,
  so they carry the filter now, but no settings.
- `GET …/journal-entries` (`journalEntries`, and the posted read at line 24), `…/custodial-accounts` (`custodialSummary`).
- Pages: `/custodial-accounts`, `/custodial-accounts/connections` (`custodialSummary`, `linkedInfo`), `/transactions/rules`
  (`bankCategories`, `chartTree`), `/settings/export` (`exportPage`).

None of these were in scope. Cost to close: one `entityReadSettings` call per read transaction plus the static check's function list
and the plan test's page list extended to them.

## Q2. Filter on every table; can it only narrow?

Yes. Every change replaces a join on another alias's `entity_id` with `<alias>.entity_id = ${entityId}::uuid`, or adds that
predicate with AND. In each statement the outer alias is already filtered to the same id, so the change is result-equivalent and
cannot add a row: it is AND-ed with the SELECT policy, never OR-ed. `rawRead` now takes the entity id and filters `r` itself;
all three callers pass it. `tax_tag` is the one exception (global, no `entity_id`), named in the test with its reason.

`LIVE` (manual-reads.ts) no longer carries `e.entity_id`; all five callers now write it beside the fragment (checked by grep: dashboard
:451, manual-reads :182, :186, :361, :379). `feeds.ts` has its own `LIVE` and is untouched. **follow-up (F2)**: `LIVE` is exported
and no longer self-filtering. A future caller that omits `e.entity_id = …` reads the hand entries of every entity the caller holds a
seat in (the policy's reach, not another tenant's), and the static check sees it only if that function is in `PAGE_READS`. Either
put the entity filter back inside `LIVE` (duplicated predicates cost nothing) or extend the static check to every `LIVE(` caller.

## Q3. Settings transaction-local on every path?

Yes. `entityReadSettings` sends one `SELECT set_config(…, true)` statement (third argument true, pinned by `read-settings.test.ts`).
`withSession` runs everything inside a real BEGIN (`context.ts` `inTransaction`), so the settings end at COMMIT or ROLLBACK. Callers
(by grep): the four page loads (General Ledger's two streamed reads each in their own transaction, each calling it first) and search.
No write path calls it. Search's `statement_timeout` stays its own, sent first in the same statement. The pool test (four distinct
backends read `setting = reset_val`) and the write test (no write statement runs with either off, and no settings statement shares a
transaction with a write) cover the two ways it could leak.

## Q4. Do the tests fail on the faults they claim?

By their text, yes:

- Plan test: Seq Scan on any of the four tables, or a scan node reading more rows in one loop than the page's entity holds there.
  The fixture seats the caller in a second entity as large, so a dropped filter reads at least double. This is the right design
  (a seated entity is what a dropped filter reaches; a foreign one is cut by the policy and would hide the fault).
- Settings test: every watched read must run with both off; per statement, not per transaction.
- Pool test: plant `set_config(…, false)` should go red; write test: plant the call in `withSession` should go red.
- Static check: per-alias, nearest-read binding, so a correlated subquery cannot borrow the outer filter; its own plants pin that.

Still to read: qa's six plant results. Any plant that stays green, or goes red on an assertion other than the one it targets, is
**blocking** until explained.

## Q5. What timing still shows

With the filter on every read and seq scans off, no page read touches another entity's rows in the four tables, so the page's time no
longer grows with them through the plan. What remains is the shared-heap-page remainder C-97 already states for search: about 2 ms on
a fully mixed heap as foreign rows double, none with rows written in batches per entity, and no entity or content revealed. The
routes listed in Q1 still carry the planner's own choice and can scan whole tables on a small instance (unmeasured). I did not read
before/after page timings on the build; the baseline is in `reads.md` and the comparison is qa's.

## SECURITY

1.61.0: the C-97 sentence saying the dashboard's balance reads scan whole tables is removed; a *Page reads* item states the reads as
built and the routes that are not covered; the dashboard matrix row points at it; *Lives at* and *Tested by* name the new files.

## Not checked

qa's plant runs (not yet in this folder); the before/after timing on the build; the static check's scanner against every SQL form in the
listed files beyond the diff; any route in Q1 beyond reading which functions it calls.
