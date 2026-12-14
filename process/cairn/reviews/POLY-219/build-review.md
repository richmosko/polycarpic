# POLY-219 build review (architect)

**Verdict: pass.** The build at `7dca18e0` matches the ruling and both addenda. Every §8 trap is covered by a test written the strong way, and every changed pin still guards what it did. No blocking finding; three advisories (§6).

Reviewed: backend `8ff59a8b..02cb12d5`, frontend `a347a271..1f4ab6a4`, qa's tests, `planted-faults.md` and `qa-fixture-changes.md` (14 rows), all at `7dca18e0`. qa's clean runs: db 101/101 (at `581c862c`, with the fault rounds) and e2e 11 passed. Read only; nothing run by me.

## 1. Against the ruling, section by section

| § | Ruled | Built | Result |
|---|---|---|---|
| 2.1 | `UPDATE (entry_id)` + `draft_journal_update` for `poly_journal`, nothing else | `0056` (1); postcondition refuses INSERT, DELETE or memo UPDATE | match |
| 2.2 | `repoint_import_drafts`: S1 text, same-tx reversal, move all, at least 1 row; `journal_entry_41`, immediate, ALWAYS | identical texts and order; `WHEN` as ruled | match |
| 2.3 | `refuse_posted_draft`: 0040 body plus one inner branch; role in the outer IF | byte for byte with the ruled body; still invoker under `draft_90_frozen` | match |
| 2.4 | `check_draft_entry_live`, two deferred ALWAYS triggers, scoped, OLD and current entry re-read | as ruled; one text | match |
| 2.5 | postconditions read no rows | catalog and `has_*_privilege` only, run as `poly_owner` (the call I agreed); `pg_policies` count 2 | match |
| 3 | `correctImportEntry` steps 1–7 | `import-correct.ts`: shape, role (own `checkRole`, no date), original, lines (transfer means `not_correctable`), balance at 4 decimals, savepoint (reversal, 23505 as `already_corrected`, insert R, P1 read under the lock, inactive before not-postable, bank lines copied then manager lines in `USD`) | match |
| 4 | strict `kind: 'import'` body; `import_check` for G1–G5 only; log `entry_kind: 'import'` | `schemas.ts`, route `gate !== 'G6'`, registry 409 text, `log.schema.json:54` (Addendum 1 SC1) | match |
| 5 | `entryId`, `corrected`, `trail`, `bankLines` from the journal, `correctable` | `checks.ts`, `list.ts`; `entryTrails` extracted from `manualEntries` (same SQL); `bankLinesOf` reads journal lines only | match |
| 6 | new `CorrectImportDialog` from `LineGrid`; `ReviewDialog` untouched | `ReviewDialog.svelte` not in the diff, so D3 does not ride; D12 in the three hand dialogs plus `about.ts` | match |
| A1 | SC7: 600 ms across the whole confirm; SC12 page check, `#quick-desc` | `QuickCategory.svelte`: `onclickcapture` guard (timer and `detail >= 2`) and the button's own guard; `descriptionProblem` = `textProblem(…, true)` | match |
| A2 | no `bank_account_closed`, no `'closed'` | absent from code; pinned absent in `manual-contract.test.ts:62` | match |

**Counts at `7dca18e0`:**

| Count | Ruled | Read |
|---|---|---|
| Migration files | 57 | 0000–0056 |
| `ERROR_CODES` | 55 | 55 |
| Registry operations | 41 | 41 |
| `LEDGER_TRIGGERS` | 138 | 138 |
| `poly_journal` definers | 27 | 27 (`definers.json` +2; catalog pin `correct-import-catalog.test.ts:21`) |

## 2. The two calls I agreed

- **`checkCaller`'s callers keep the date check.** `manual.ts` changes only by `export` on `checkField`, `cents`, `atSavepoint` and `isReversedKey` (8 lines). `checkCaller` is untouched; the import path uses its own `checkRole`.
- **The postconditions read no table rows.** `0056` §5 reads `pg_trigger`, `pg_policies` and `has_*_privilege` only.

## 3. §8, each trap against qa's tests

| §8 | Test | Strong form? |
|---|---|---|
| 1 all drafts | `correct-import.test.ts:34` (3-row group), `guards:66` | yes; red on LIMIT 1 (planted) |
| 2 bank from body | `correct-import.test.ts:44` (cast body, byte-equal) | yes; red on T14 plant |
| 3 role-only exception | `guards:165, 173, 196, 215` as `poly_journal`/`poly_app`, exact text | yes; each red on its plant |
| 4 X4 on ≥ 2 drafts | `guards:234` (`postedImport(w, 2)`), `:66` | yes |
| 5 quick change is import | e2e `:52` (R import, replaces E, E reversed); db `correct-import.test.ts:59` | yes |
| 6 badge on stale data | e2e `:52`, `reads:31` (E's number on no row) | yes |
| 7 viewer | `reads:75`, e2e `:221` (no actor at any depth); manager cases in the same files | yes |
| 8 | void (Addendum 2) | — |
| 9 X5a exact text | `guards:88` | yes |
| 10 code names | `manual-contract.test.ts:60–62` | yes |
| `import_check` mapping | `correct/server.test.ts` (4 rows, red with the mapping removed; kind-entry and ungated negatives) | yes, named as a race-only path |

## 4. Changed pins: as was, now

| Row | As was → now | Still guards? |
|---|---|---|
| 2 | "no login member of `poly_journal`" → "only `poly_migrator`, INHERIT FALSE" | yes: no login role uses the draft grant without `SET ROLE` (seceng's SC3 ruling) |
| 6 | `draft_90_frozen` `O` → `A` | stronger: the real value since `0040:451` |
| 7 | proconfig equals `search_path=""` → contains it | yes; the body predicates moved into SQL and the planted second mover goes red |
| 8, 9 | fixture mechanics (constraint timing, 4-decimal reads, log mock, escapes) | yes, no assertion weakened |
| 14 | SC7 now also clicks Change category inside the delay | stronger: red with the button's own guard removed |
| 1, 3–5, 10–13 | fixture errors, Addendum 2 removals, copy matched to the drawing | n/a; none matches a build |

The pre-existing D14 pins (`posting-tables-db.test.ts:225–240`, `posting-gates-db.test.ts:216–227, 273–274`) are unchanged and pass. Their exact text is still the refusal for every move but the one ruled.

## 5. ARCH (this branch)

`docs/ARCH/index.html` goes to 1.59.0 and gains:
- §3.2 "Two-way link": the frozen draft, its one move, and the no-draft-on-a-reversed-entry check.
- §3.2a: `poly_journal`'s writes include the move's `draft.entry_id`.
- §4.2a: a "Correcting an imported entry" bullet and `import` in the log line's `entry_kind`.

It is present tense, with no history text.

## 6. Advisories (none blocks)

- **A1.** T9 has no single-guard isolation: `journal_entry_40_import` and `draft_40_import` cover each other. This is by design (M3); qa records it.
- **A2.** The Posted read adds two queries per page load (`entryTrails`, `bankLinesOf`) over at most 100 entries (unmeasured). Watch it in the suite-time delta, no threshold.
- **A3.** D3, the review dialog's "Memo" → "Description", did not ride and is owed to POLY-218, as ruled.

## 7. Delta `7dca18e0..a873b387` (apps, packages, tests)

**Verdict: pass.** Nothing in the delta touches the server, the migration or a ruled count. ARCH needs no line for the shared Toast: ARCH names no UI component, and toasts are DESIGN's (§ Transactions workflow, Toasts).

| Change | Read | Result |
|---|---|---|
| Shared `shell/Toast.svelte` at five sites (Transactions ×2 plus the refusal, `JournalToast` on Transactions, Categories and Custodial accounts, the move-feed and unlink toasts) | `shell` imports only `shell/Icon`; every caller is above it, so the layering holds. A `status` toast is keyed per message (a new 8 s timer each time) and pauses on hover or focus. The refusal is `alert` and never times out, and keeps its Review action. Each site kept its icon, text and action link. `.toast-close` is under `.txn`, and every mount sits in a `.txn` host. | pass |
| Connections' unlink toast | its own Dismiss button (label "Dismiss") gave way to the shared "Dismiss notification" | pass: no test or code reads the old label (`locked-entities.spec.ts:81` "Dismiss" is the locked-seat line, untouched). The toast now goes after 8 s, as DESIGN rules for every toast. |
| `shell/place.ts` and `place.test.ts` (flip above, cap when neither side fits, a fixed bottom sheet left alone) | `CategoryPicker` enables it only for `flip && !inline`, so other pickers are unchanged; outside `pointerdown` closes a non-inline list without choosing | pass |
| QuickCategory: outside click and Escape close; `working` cleared on 201 | outside click is ignored inside 600 ms and while busy, so SC7 still holds for the whole confirm. The `working` latch was the cause of "the second change did nothing": the keyed row keeps the component for R | pass |
| F7 `AcctPath short` on the bank line; F8 "Lines 1 and 2" | display only | pass |

**Tests:** db `correct-import.test.ts` (R1 → R2: import, replaces R1, R1 reversed, every draft on R2). e2e walks 1, 3 and 4 (walk 4 is the Principal's second change, red on the latch), toast lifetime and Dismiss, F1 and F7. This closes the second-correction gap named in `transfer-split-note.md` §8.

**Advisory A4:** no test pins that an `alert` toast never times out. One line in a unit test would hold it.
