# POLY-110 red table: row -> planted fault -> result

Filled at the gate. Rows are shown red on the build by planting the named fault, with the fault's firing asserted.

## Correction to the first red run (against 0043, origin d16e2177)
Two harness faults meant that run's reds for some files were not shown for the right reason:
- `tests/db/helpers/web-api.ts` had the export route on a comment line, so it was never registered. Every "no route 404" in export-head, export-route, export-page and export-recheck-route (about 28 tests) failed for that, not because the build lacked the route.
- Two SQL strings in export-write-seq.test.ts concatenated `tgenabled` ("char") without `::text` and errored before asserting.
Fixed in 5d91b08a. Those files are re-proved red against 0043 with the route registered, in my slot, before they run on the build (result recorded below).

| Row | Planted fault | Result |
|---|---|---|
| (to fill) | | |

## Re-run against 0043 with the route registered (origin f4dda20a + fixes d472c213)
Ten export-* files: 141 failed, 18 passed (the passes are positive controls). Every failure is a missing object: routes answer 500 (the +server.ts import fails), `app.entity_write_seq`, `app.export_begun`, `app.begin_export`, `app.recheck_export`, `app.export_mail_actor` missing, `lists.json` and `exportTables`/`lastExport` missing, `export-stream.ts` and the page's `+page.server.ts` missing. Two fixture defects found by that run and fixed in d472c213: exportWorld's invitation token hash was a constant (a second world in one database collided), and the no-MFA own-person entity lacked `founding_owner_user_id` and the tests' marker user.

## G1/G2 canaries on the old helper (before 37b51aaa), checked case by case
| Case | Old helper | New helper |
|---|---|---|
| G1.0 a good definer row | refused ("tables is empty exactly when db is false") | passes |
| G1.1 db true, tables [], no definer | refused (already so; this canary guards the new rule, not red on old) | refused |
| G1.2 definer row probing another function | refused for the wrong reason (the tables rule), no definer rule exists | refused: "probe 0 must call app.begin_export and name it as its table" |
| G1.3 definer on a db:false row | accepted (red) | refused: "a definer row must have db true" |
| G2 P0001 not_found | read as "not a denial" (red: matrix.test canary fails on the old helper) | a denial |
| G2 P0001 boom | not a denial | not a denial, reported |
The matrix.test canaries: red on the old helper (2 failed), green on the new (5 passed).
