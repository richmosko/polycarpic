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

## Second round (seceng's rulings @ 7c01e006; SC7 on frontend's d08f82f7), tree @ 14e4942c plus the SC7 test change below

| Fault planted | Files run | Run result | Tests red |
|---|---|---|---|
| SC2: `draft_stamp`'s early return for a posted draft removed (0040:80–82), seceng's plant | correct-import-guards | Tests 24 passed (24) | none: the move branch (0040:89, entry_id changes and memo does not) still keeps version, actor and stamps, so the row is unchanged |
| SC2: that early return removed AND the move branch off, so a move re-stamps the row | correct-import-guards | Tests 8 failed, 16 passed (24) | SC2's own case with `a posted draft is frozen` (read in a run filtered to SC2), plus every case that moves a draft through D14 |
| T9 catalog: `draft_40_import` disabled alone | drill-trigger-list | Tests 2 failed, 2 passed (4) | the list and the ENABLE ALWAYS triggers are the same set; a listed trigger that is gone is reported |
| T9 catalog: `journal_entry_40_import` disabled alone | drill-trigger-list | Tests 2 failed, 2 passed (4) | the same two |
| SC7: Change category's own guard (`e.detail >= 2`, the 600 ms delay) removed | e2e `-g SC7` | 2 passed (before the test change) | none: the double click's second half lands on Cancel and the repeated Enter on the confirm; neither reaches the button |
| SC7: the same fault, after the test change (a single click on Change category inside the delay) | e2e `-g SC7` | 1 failed, 1 passed | SC7 double click: "the double click, and a click inside the delay, posted nothing", received 1 request |
| SC7: only the 600 ms delay removed from Change category | e2e `SC7: a double` | 1 failed | the same assertion, 1 request |
| SC7: the confirm-wide `guard` (detail ≥ 2 on every button) off | e2e `-g SC7` | 1 failed, 1 passed | SC7 double click: the confirm is gone (Cancel took the second click), per architect-219's form (confirm still open, zero requests) |

- SC2 is the same kind of case as T9: two branches of `draft_stamp` cover each other, and only removing both turns SC2 red.
- SC7: as first written, the test never reached the button's own guard. The double-click case now also clicks Change category inside the delay (fixture-change row 14).
- Clean e2e after the change, faults restored (`git status` shows only the spec): 11 passed.
| F1 (design check): 1f4ab6a4's underline rule reverted in `CorrectImportDialog.css` | e2e `-g F1` | 1 failed | F1: `text-decoration-line` expected `underline`, received `none` |

Clean e2e on 46ee04d8 + 1f4ab6a4 with the SC12 wait and the F1 case, faults restored: 12 passed (54.5s).

## The Principal's walk (findings @ 528b860d; expected behaviour from DESIGN d941b72b), red on the unfixed tip 528b860d

| Finding | Assertion | Red on 528b860d | Why the spec missed it |
|---|---|---|---|
| 1. The pop-up off screen for a row at the bottom | walk 1 (1440, 390): the lowest quick row scrolled to the window's bottom; the picker and the confirm inside the viewport and above the cell (the 390 confirm is a bottom sheet) | 1440: picker bottom 850 > cell top 823.5 (inside the window but over the row); 390: picker bottom 1087.75 > 844 | every case opened its row wherever the default viewport put it, mid-page; no case placed a row at the bottom edge, and the drawing had no placement rule to test until d941b72b |
| 2. The corrected toast cannot be dismissed and never goes | D1: hovered 9 s, still there; left, gone within 8 s. AC 4: "Dismiss notification" closes it at once | D1: the toast still there 9 s after the pointer left; AC 4: no "Dismiss notification" button | the cases read the toast's text only; nothing asserted its lifetime or a way to close it, and the spec set neither until d941b72b |
| 3. Outside click and Escape do not dismiss | walk 3: Escape and an outside click close the picker; the confirm survives an outside click inside 600 ms with the choice kept, and closes on one after, and on Escape; no request | an outside click leaves the picker open | the cases left each pop-up only through its own buttons (Cancel, Close, an option) and SC7's guard; none tried the two common ways out |

## Walk finding 4 and design check F7/F8 (DESIGN 3161133e), red on the unfixed tip 0642879b

| Finding | Assertion | Red on 0642879b | Why the spec missed it |
|---|---|---|---|
| 4. A second quick change on the same row does nothing | walk 4 (`twice` seed row): change, wait for the toast, change again past 600 ms; one POST for R1's entry id, 201, R2 replaces R1, the row shows Coffee shops, the popover says "corrects JE-R1" | no request within 10 s (waitForResponse) | every case changed a row once and then read it; no case reused the quick control after a 201, the only path that leaves its latch set. The db side already held: `correct-import.test.ts` "a replacement of an import is itself correctable" passes on the build (a pin, not a red) |
| F7. The bank line's account name cut off at 1440 | F7: the text "Bank Y checking" on line 1 lies inside every clipping ancestor | "cut by acct-path" | the bank line's text was read through its accessible name, which holds the full path whether or not it is clipped on screen |
| F8. "Lines 1 to 2" | the grouped (two-row) case expects "Lines 1 and 2 …"; three or more stay "Lines 1 to N" | the grouped case: "Lines 1 to 2" received | the case took its text from the first drawing, which used the range form for two |
| A4 (architect build review §7 @ fcad79dc): a refusal toast never times out | A4: a ready Waiting row's inline Post refused (409, routed); the role=alert toast is still there 9 s later, then closes on Dismiss notification | with `alert ||` removed from Toast's timer gate: "the refusal is still there after 8 s" fails (not found) | no case raised a refusal toast at all; the toast rule arrived with d941b72b and only the status toast got cases |

Green at fcad79dc (frontend a873b387 under it), slot held alone, faults restored: e2e 18 passed (1.5m); db set (six correct-import files, posting-list, drill-trigger-list) 8 files, 102 passed (15.17s); web units 4 files, 39 passed.
