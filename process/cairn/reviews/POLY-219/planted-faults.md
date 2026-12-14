# POLY-219: tests shown red on planted faults (qa)

Tree: feature branch @ 581c862c (backend 02cb12d5 + da98e471). Each fault was planted in the working tree, the named files run alone in the held
container slot, and the file restored byte for byte (`git status` clean after). Runner: one fault at a time; the failing titles below are the run's own.
Every red reads its own assertion (exact SQLSTATE and text, or the named row), not a setup error, except where noted.

| Fault planted | Files run | Run result | Tests red |
|---|---|---|---|
| T3 X2 replaces test removed | correct-import-guards | Tests  1 failed | 23 passed (24) | T3: to an entry that does not replace OLD (an unrelated new import entry with matching amounts) is 42501 "a posted draft is frozen" |
| T4 X3 same-transaction reversal dropped | correct-import-guards | Tests  1 failed | 23 passed (24) | T4: off an entry reversed in an EARLIER transaction is 42501 frozen |
| X2 source_ref test removed | correct-import-guards | Tests  1 failed | 23 passed (24) | a replacement marked other than import (manual) is 42501 frozen |
| T5 X1 jsonb equality removed | correct-import-guards | Tests  1 failed | 23 passed (24) | T5: a move that also changes memo is 42501 frozen (poly_journal's memo grant planted in the rolled-back transaction, so only X1 can refuse) |
| T6 exception extended to DELETE | correct-import-guards | Tests  1 failed | 23 passed (24) | T6: re-point to NULL is frozen as poly_journal and as poly_app; DELETE of a posted draft is frozen even as the superuser |
| X5c exception keyed on role only | correct-import-guards | Tests  1 failed | 23 passed (24) | T1 / X5c: as poly_app, re-pointing one of two drafts of a grouped E to its genuine R is 42501 frozen (poly_app never moves a posted draft) |
| T7 X5 step 2 removed | correct-import-guards | Tests  3 failed | 21 passed (24) | R inserted before V (the reversal written second) is refused with the same exact text; a reversal from an EARLIER transaction does not count (X3 in the trigger): planted committed V, then R alone is refused; as raw poly_app SQL, R with no reversal of E is 23514 with the ruled text at R's insert |
| X5 step 2 reads reversed at any time | correct-import-guards | Tests  1 failed | 23 passed (24) | a reversal from an EARLIER transaction does not count (X3 in the trigger): planted committed V, then R alone is refused |
| X5 step 1 removed | correct-import-guards | Tests  1 failed | 23 passed (24) | an import replacement of a hand (manual) entry is 23514 with S1's text at R's insert |
| X5 step 4 removed | correct-import-guards | Tests  1 failed | 23 passed (24) | planted: an import entry with no draft (its import check off in the rolled-back transaction), reversed and replaced: 23514 at R's insert |
| T1 X5 moves one draft (LIMIT 1) | correct-import-guards, correct-import | Tests  5 failed | 24 passed (29) | SC2: a genuine move (the full correction) leaves version, actor, memo and updated_at of every draft equal; T2 positive: the same V then R with constraints left deferred commits; V and R written by raw SQL as poly_app commit; every draft of a grouped E is on R and none on E; a body carrying bank amount, account, memo and date fields (cast) changes nothing: R's bank lines equal E's byte for byte, in E's order; every draft of a 3-row grouped entry links R after the correction; the count equals the bank rows |
| X4 check made a no-op | correct-import-guards | Tests  4 failed | 20 passed (24) | T10: a reverse-only of an import entry (raw poly_app SQL) is refused at commit with the X4 text, naming E and one of its drafts; T10: the ledger's reverse-only writer (correctEntry, no replacement) is refused the same way; T2 point 1: SET CONSTRAINTS on X4 immediate before V's insert refuses at V with the X4 text; T2 point 2: SET CONSTRAINTS ALL IMMEDIATE between V and R refuses there with the X4 text |
| SC1/T12 import out of the log enum | correct-import-routes | Tests  1 failed | 15 passed (16) | a correction logs journal.manual_corrected with entity_id and entry_kind "import" and nothing else; no "dropped"; no amount, payee, description, memo or account |
| SC9 role read after the kind | correct-import-routes | Tests  1 failed | 15 passed (16) | a viewer is 403 forbidden, on an import entry and on a hand entry alike (the role before the kind) |
| T14 bank line from the body | correct-import | Tests  1 failed | 4 passed (5) | a body carrying bank amount, account, memo and date fields (cast) changes nothing: R's bank lines equal E's byte for byte, in E's order |
| T2/T10 X4 trigger (a) dropped, postcondition off | correct-import-guards | Tests  6 failed | 18 passed (24) | T10: a reverse-only of an import entry (raw poly_app SQL) is refused at commit with the X4 text, naming E and one of its drafts; T10: the ledger's reverse-only writer (correctEntry, no replacement) is refused the same way; T2 point 1: SET CONSTRAINTS on X4 immediate before V's insert refuses at V with the X4 text; T2 point 2: SET CONSTRAINTS ALL IMMEDIATE between V and R refuses there with the X4 text; T4: off an entry reversed in an EARLIER transaction is 42501 frozen; a reversal from an EARLIER transaction does not count (X3 in the trigger): planted committed V, then R alone is refused |
| T15 X5 trigger set ENABLE, postcondition off | correct-import-catalog | Tests  1 failed | 10 passed (11) | journal_entry_41_import_repoint is a plain (immediate) AFTER INSERT row trigger, ENABLE ALWAYS, calling repoint_import_drafts |
| T9 both import checks off for R (draft_40_import and journal_entry_40_import) | correct-import-guards | Tests  4 failed | 20 passed (24) | R dated a day off is refused at commit (G3); R with a ±X pair added on the bank account is refused at commit (the multiset, L4); R with the bank amount changed (and the manager line to balance) is refused at commit (G5); R with the bank line moved to Suspense is refused at commit |

Notes
- The migration's own postcondition (0056 §5, `IF v_n <> 3`) refuses two faults before any test runs: dropping `journal_entry_49_reversed_drafts`
  and setting `journal_entry_41_import_repoint` to ENABLE. Each was then re-planted with that postcondition off, and the rows above are those runs.
  So each of these faults is caught twice: by the migration and by the tests.
- T9: disabling `draft_40_import` alone turns nothing red (24/24 pass). `journal_entry_40_import` re-checks R at commit with the drafts already moved,
  so each guard covers the other. Turned red with both disabled. No single-guard isolation exists for T9; this is by design (M3), not a gap.
- In the T2 run, T4 and X3-in-the-trigger also go red: their plant `ALTER`s the dropped trigger. That is collateral, not their own assertion.
- `import_check` route mapping: red on the mapping removed (4 rows of `correct/server.test.ts`), restored (run before 4dba054f).
- SC2: removing the jsonb equality reddens T5, not SC2. SC2 holds because `draft_10_stamp` leaves a posted draft unchanged; its fault is a stamp
  that rewrites the row, which would be a 0040 change. SC2 is kept as a positive pin.
- Not yet run: SC7 (double click / Enter repeat). It waits for frontend's push.
