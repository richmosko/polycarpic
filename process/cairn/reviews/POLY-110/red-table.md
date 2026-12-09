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

## Gate pass on 0b14d44d plus my fixes: row, planted fault, result (each plant restored from the original text; the named fault is what fired)
| # | Fault | vitest result | first failing tests |
|---|---|---|---|
| 0 | S1 roles: owner check changed to manager | 16 failed | 13 passed (29) | R5.3 begin_export: the positive case and what it returns > a stepped-up owner in REPEATABLE READ gets {marker, journal_number, entry_hash, alg_version; R5.3 begin_export: the positive case and what it returns > an entity with no posted entries returns a null head (journal_number, entry_hash, alg_versi; R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > a stepped-up viewer, manager, n |
| 1 | S2 lock: seat_locked check removed from begin_export | 2 failed | 27 passed (29) | R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > S2: a locked owner gets not_fou; R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > a no-MFA owner of a trust is se |
| 2 | S5 step-up: recent_auth_ok() replaced by true | 4 failed | 25 passed (29) | R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > a viewer or manager with NO ste; R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > an owner who is not stepped up ; R5.3 / S1 / S2 the check order: lock, step-up, role [red: role check removed or owner->manager; seat_locked removed] > S5: a stamp 301 s old is refuse |
| 3 | S12/R5.3 isolation check removed (READ COMMITTED accepted) | 1 failed | 28 passed (29) | R5.3 begin_export: snapshot, one at a time, once per transaction > READ COMMITTED is refused export_needs_snapshot / 42501; REPEATABLE READ and SERIAL |
| 4 | S15 binding: complete_export accepts no begun export | 4 failed | 25 passed (29) | R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners' mail (A4) > with no begun export it is refused export_not_begun ; R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners' mail (A4) > a begin by another session, another user, or on anot; R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners' mail (A4) > a bad SHA-256 is refused export_bad_sha256 / 22023 a |
| 5 | I2: export_begun_90_completed_by_commit trigger not created | 2 failed | 27 passed (29) | R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners' mail (A4) > I2: begin_export then COMMIT with no complete_export; R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners' mail (A4) > I5: export_begun_90_completed_by_commit is a deferre |
| 6 | J5: REVOKE EXECUTE on refuse_open_export FROM poly_owner dropped | 1 failed | 46 passed (47) | Addendum J5 the temporary poly_owner EXECUTE is gone > after migrating, app.create_write_seq, app.bump_write_seq and app.refuse_open_export are execut |
| 7 | J2: entity_write_seq insert policy WITH CHECK (true) | 1 failed | 46 passed (47) | Addendum J2 poly_journal may insert a sequence row only at 0 > inserting seq = 5 is refused by the policy (42501); a second row for an existing entity |
| 8 | D1: journal_entry _del trigger created AFTER UPDATE | 1 failed | 46 passed (47) | R4 / Addendum 1 item 10 / Addendum D D1: three statement triggers per exported table, pinned by name and by tgtype > each is AFTER, STATEMENT, exactly |
| 9 | A4.1: import_batch insert trigger row-level (moves seq by 3) | 2 failed | 45 passed (47) | R4 each exported table: insert, update, delete bump once per statement [red if: a table has no trigger, or a row trigger bumps per row] > A4.1 one sta; R4 / Addendum 1 item 10 / Addendum D D1: three statement triggers per exported table, pinned by name and by tgtype > each is AFTER, STATEMENT, exactly |
| 10 | C4: entity_write_seq_91_no_truncate trigger (and its ENABLE ALWAYS line) removed | 2 failed, 45 passed (47) | export-write-seq C4 tests |
| 11 | E: stripping removed in export_mail_actor | 2 failed | 5 passed (7) | RV5 export_mail_actor: zero rows for anything but an export_completed row; name only; return type pinned > C1 in the definer: controls (U+0000-U+001F,; R8a the mail the worker sends [red: name unescaped, the name in the Subject, the "you" flag trusted from the payload] > Addendum E: a single text/plai |
| 12 | H: membership_govern_export_owners policy widened to every owner | 6 failed | 94 passed (100) | AD(a) poly_govern reads only the marker user's own membership rows > AD(a): with marker U, the entity's membership read returns U's row and none of th; AD(a) poly_govern reads only the marker user's own membership rows > AD(a): with no marker it returns no row [red if: the policy admits rows when app.; AD(a) Addendum H2: the owners of an entity poly_govern began exporting in this transaction > H2.2: in that same transaction a read for another entity  |
| 13 | F4: SELECT on app.export_begun granted to poly_app | 2 failed | 36 passed (38) | S17 / RV4 / pins: who may name what > app.export_begun: only poly_govern holds any privilege on it (after app.step_up_pending); Addendum F4 no login role touches the two tables > no login role holds any privilege on app.entity_write_seq or app.export_begun [red: SELECT granted  |
| 14 | S6: entity_id filter removed from the table reads | 1 failed | 20 passed (21) | S6 / S7 / S8 / S26 what the file holds and does not hold > S6: not one row of the owner's other entity B, nor an id that exists only under B, nor B's  |
| 15 | S10 headers: no-store dropped from exportHeaders | 1 failed, 21 passed (22) | new "exportHeaders carries cache-control no-store" test (the old route test stayed green: hooks.server.ts also sets no-store) |
| 16 | S10 method: a GET handler added | 1 failed | 20 passed (21) | S10 the response [red: a GET handler, no-store dropped, the entity name in the file name, a Content-Length] > GET answers 405 and starts nothing |
| 17 | C3: EXPORT_LIMITS.maxBytes raised to 1 GiB | 1 failed | 6 passed (7) | the constants and the route > EXPORT_LIMITS is {64 MiB, 120 s, 2} and the route passes none (no knob a deployment could raise) [red: a different numbe |
| 10 | C4: entity_write_seq_91_no_truncate trigger (and its ENABLE ALWAYS line) removed | 2 failed, 45 passed (47) | export-write-seq C4 tests |
| 15 | S10 headers: no-store dropped from exportHeaders | 1 failed, 21 passed (22) | new "exportHeaders carries cache-control no-store" test (the old route test stayed green: hooks.server.ts also sets no-store) |

Not re-planted in this pass: S7, S16, S21, S24, S26 (their tests were shown red in the first run and are unchanged).

## e2e export.spec.ts (frontend-110, planted on origin 42d7c8b4; reverted, git diff empty, clean re-run 5 passed)
| Fault | Result |
|---|---|
| Fingerprint.svelte aria-label printed reversed | owner test red at export.spec.ts:60 (expected 8e9c0c4e…, received cc1df17c…) |
| `entry.role !== 'owner'` dropped in settings/export/+page.server.ts | manager and viewer tests red at :119 (expected 404, received 200) |

## Delta after the architect's verdict and seceng's BR-1 (backend 910a99e9: EXPORT_LIMITS.concurrent 1)
| Fault | Result |
|---|---|
| EXPORT_LIMITS.concurrent 1 -> 2 | 5 red: export-caps constant pin, the route's second-concurrent-is-429 test, and the others that start with a limit of one (24 pass of 29) |
| an `process.env` read added to export-stream.ts (a knob a deployment could set) | export-caps "no knob" test red (1 of 7) |
| one space added in 0044's copy of verify-v1.sql (V1) | ledger-chain-text "recheck_export embeds the same file" red (1 of 30) |
