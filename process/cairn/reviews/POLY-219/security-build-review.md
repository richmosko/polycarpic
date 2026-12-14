# POLY-219: seceng build review @ `7dca18e0`

Read against the preconditions @ `d29950cd`, conditions @ `a665bc58`, ruling @ `cc08f004` with Addenda 1 and 2, and `planted-faults.md` @ `7dca18e0`. I read the code and qa's recorded runs; I ran no suite.

**Verdict: pass.** Every condition below is met. Nothing blocks the merge. The SECURITY doc change is owed and made on this branch (§5).

## 1. The frozen-draft exception and the draft move (X1–X7)

| Id | Result | Evidence |
|---|---|---|
| X1 only `entry_id`; never DELETE or NULL | met | `0056:25-26` (`UPDATE`, `NEW.entry_id IS NOT NULL`, jsonb equality minus `entry_id`); DELETE falls to the raise at `0056:34`. T5, T6 red on plants |
| X2 to the original's own `import` replacement, this transaction | met | `0056:27-28` (entity, `replaces_entry_id = OLD.entry_id`, `import`, not a reversal, `created_txid`). T3 and the source_ref row red |
| X3 original reversed in this transaction | met | `0056:29-30`; T4 red |
| X4 no draft on a reversed entry at commit, both events, fail-closed early | met | `0056:74-99`, triggers `0056:108-111`; T10 (raw SQL and `correctEntry`), T2 at both points plus the deferred positive |
| X5 the database moves every draft | met | `repoint_import_drafts` `0056:46-69`, immediate trigger `0056:106-107`; the ledger writes no draft (`import-correct.ts:84-128`). T1 (grouped, LIMIT 1 plant red) |
| X5a reversal first | met | `0056:58-61`; "R before V" and "earlier-transaction V" rows red |
| X5b one grant, one mover | met | `0056:13-14`; catalog: 27 definers, only `repoint_import_drafts` matches `UPDATE public.draft`, no dynamic EXECUTE (`correct-import-catalog.test.ts:21-31`, with its own planted second mover) |
| X5c not keyed on role alone; `poly_app` move refused | met | role test plus X1–X3 in one branch, `0056:25-31`; the role-only plant reddens T1/X5c |
| X6 draft lines stay frozen | met | `refuse_posted_draft_line` untouched (0056 does not replace it) |
| X7 no exemption from the import, feed or postable checks | met | 0056 replaces none of them; T9 rows (G3, G5, L4, bank line to Suspense) refused at commit |

## 2. The marker rule (M1–M5)

| Id | Result | Evidence |
|---|---|---|
| M1 import replaced only once reversed | met | in the X5 trigger (`0056:58-61`); raw-SQL `poly_app` row at `correct-import-guards.test.ts:76` |
| M2 S1 byte for byte | met | `check_manual_entry` not replaced; both S1 directions tested (`:113`, `:119`) |
| M3 `check_import_entry` on R with drafts linked | met | `draft_40_import` and `journal_entry_40_import` unchanged; the pair is one guard (T9 ruling), each alone pinned by `drill-trigger-list` (second round, both rows red) |
| M4 hand text rule on description and manager memos | met | `import-correct.ts:30,36`; route `handText`/`handLine` (`schemas.ts:415`); shape row `correct-import-routes.test.ts:147` |
| M5 bank lines copied server-side | met | `import-correct.ts:70-76,113-120`; `z.strictObject` (`schemas.ts:415`); T14 red on a body-built bank line |

## 3. What still holds (H1–H7)

| Id | Result | Evidence |
|---|---|---|
| H1 chain | met | `correct-import-routes.test.ts:183` (verify ok over E, V, R) |
| H2 audit and log | met | route logs `entity_id`, `entry_kind` only (`+server.ts:24`); enum has `import` (`log.schema.json:54`); test `:204` asserts no `dropped`, red on the plant |
| H3 never back to review | met | raw status one-way (`0040:57-69`); X4; `:183` |
| H4 de-dupe | met | raw row untouched; re-import writes nothing (`:183`) |
| H5 tenancy | met | `:31` five cases byte-identical 404; viewer 403 `:54`; role before kind (SC9 plant red) |
| H6 who may correct | met | manager and owner, no step-up (`:67`); D1 same route (§4) |
| H7 refusals | met | `:76`, `:86` (race, 23505), `:93` (R → R2), `:102` |

## 4. Conditions (SC1–SC12)

| Id | Result | Evidence |
|---|---|---|
| SC1 log enum | met | `log.schema.json:54`; red on the plant |
| SC2 move leaves the row equal | met; pair accepted (below) | `correct-import-guards.test.ts:222`; second-round row 2 (8 red, SC2's own case with "a posted draft is frozen") |
| SC3 definers and membership | met | `correct-import-catalog.test.ts:21-46`: NOLOGIN, one direct login member `poly_migrator` (INHERIT FALSE / SET TRUE / ADMIN FALSE), no USAGE path, recursive MEMBER false for every other login role |
| SC4 the X4 premise | met | catalog `:63` (append-only), `:73`, `:80` (grants) |
| SC5 bank lines from E under RLS | met | `import-correct.ts:70-76` read as the caller; T14 |
| SC6 D1 is the same door | met | `QuickCategory.svelte` sends `quickBody` through `sendCorrection` to the correct route; registry 41 operations (measured); pencil only on `canPost` (`correct-import.ts:15`) |
| SC7 in-place confirm | met | `QuickCategory.svelte:75` (`working`, `detail >= 2`, 600 ms) and the confirm-wide `guard` `:106-112`; `busy` set before the request; three SC7 plants red in e2e |
| SC8 viewer data | met | `byOf` `list.ts:212-218` for row and trail; `correct-import-reads.test.ts:75` (no `actorId`, no name); payload canary `:43-52`; e2e §8.7 |
| SC9 answers | met | `+server.ts:28-29` code only; 404 identical `:31`; `bank_account_closed` gone (Addendum 2) |
| SC10 postconditions | met | `0056:121-142` catalog only, as `poly_owner` (ruled); INSERT, DELETE and memo UPDATE refused; two `poly_journal` policies |
| SC11 restore | met | 138 `LEDGER_TRIGGERS` (measured); staging 0 on an empty ledger, premise by construction |
| SC12 description the hand rule refuses | met (not security) | `QuickCategory.svelte:55` `descriptionProblem`; `#quick-desc` |

**SC2 ruling: the pair is accepted, as for T9.** `draft_stamp` keeps a posted draft's row unchanged by two branches: the early return (`0040:82`), and the move branch (`0040:90`, `entry_id` changed and memo unchanged), which restores actor, version and bump. Each covers the other. Only removing both re-stamps the row, and then SC2's own case is red with "a posted draft is frozen". The pins:
- SC2's positive test (`correct-import-guards.test.ts:222`);
- the both-branches-off plant in `planted-faults.md` @ `7dca18e0`;
- T5, which reddens if the jsonb equality that turns any re-stamp into a refusal is removed.

`draft_stamp` is 0040's body, which 0056 does not replace. A future replacement of it is diffed against 0040 (memory: replaced function drops branches).

## 5. SECURITY doc change (owed, made here)

SECURITY 1.52.0:
- **C-92 gains "Correcting an imported entry":** the draft move, the frozen-draft exception, `poly_journal`'s one grant, the reversed-entry check, the answers and the viewer trail. Its Lives at and Tested by gain 0056, `import-correct.ts`, the route and the five `correct-import*` test files.
- **§4.2.1:** the "Save a draft" row notes the one move. The Correct entry row states that an import correction and the one-action category change carry no step-up and post to the same route.
- **The Logged list:** `entry_kind` gains `import`.

No new risk, no R- entry and no change to the permission matrix's ✓/✗ cells.

## 6. Not reviewed here

The pending web change (a truncated account path on the bank line) gets a delta read when its sha arrives.

## 7. Delta read `7dca18e0..a873b387`

**Verdict at `a873b387`: pass.** Nothing reopens a condition.

- **Scope.**
  - `git diff --stat` over `packages/` and `apps/web/src/routes/api/` is empty: no migration, ledger, posting or route change.
  - The web changes are in `QuickCategory.svelte`, `CategoryPicker.svelte`, the new `shell/Toast.svelte` and `shell/place.ts`, the five toast sites, and display text (F7 `AcctPath short`, F8 "Lines 1 and 2").
  - No `@html`, `innerHTML` or `eval` was added.
- **SC7, the outside click and Escape (`QuickCategory.svelte:117-126`).** They only close the confirm, as Cancel does. The listener ignores a pointerdown inside the confirm, one while `busy`, and one within 600 ms of `shownAt`, so the second half of the opening double click closes nothing and posts nothing. No path here sends a request. The picker's own outside click (`CategoryPicker.svelte`) closes the list with nothing chosen. Walk 3 (e2e) asserts this with no request.
- **SC7, `working` cleared on a 201 (`QuickCategory.svelte:82-87`).** It is cleared in the same step that sets `to = null`, so the confirm is gone. A second change needs a new pick, and that pick resets `shownAt` (`choose`), so the 600 ms guard and `detail >= 2` apply again. `busy` and `working` are still set before the request. Walk 4 shows the second change goes to R1, the live replacement, not to E. A stale E would answer 409 `already_corrected`, since the database holds one correction per entry (unique `reverses_entry_id`).
- **Toast (`shell/Toast.svelte`).** A status toast dismisses itself after 8 s, pausing while hovered or focused. An `alert` toast never times out, so refusals, the post refusal included, stay until dismissed. The no-answer state ("cannot tell whether it posted") is a refusal inside the confirm or the dialog, not a timed toast. Toast text is unchanged, and the toasts carry no actor, amount or id beyond what they showed before.
- **F7 and F8.** These are display only. The bank line's path is shortened on screen; the data sent and read is unchanged.

No SECURITY doc change follows from this delta.

## 8. qa's test-only commit `e2986fb6`

**Verdict: pass.**
- **Scope.** The commit touches only `tests/db` (four files) and `qa-fixture-changes.md`; nothing under `apps/` or `packages/`.
- **The `ledger-posting.test.ts` change is the ruled behaviour, on the right guard.** An `import` replacement of a hand entry is now refused at its insert by `repoint_import_drafts` step 1 (`0056:54-57`, ruling §2.2 step 1), with S1's text, before any line can meet the foreign key.
- **What the test still proves.** Its purpose is the atomicity of a refused correction: neither entry is written and the counter is unchanged. Those assertions are kept.
- **Cross-entity foreign keys** (C-22) stay covered by `ledger-rules.test.ts:190` and `:203` (23503).
- **The eight catalog edits** grow pins for 0056's triggers and definers.

## 9. The I6 fix `a21a930f` (Toast's timer)

**Verdict: pass.**
- **The timer.** `shell/Toast.svelte` now runs `setTimeout(() => (value = null), left)` on a `$bindable` value, so the timer only writes state, the form ruled. `ondismiss` is called by the × alone.
- **The sites.** All seven bind their own toast state; the alert toast has no timer. No parent `$effect` watches those states.
- **The test.** `keepalive-source.test.ts` is unchanged in the commit. Run alone at `a21a930f`: 13 of 13 pass.
- **Correction to §7.** It passed this file at `a873b387` without running the I6 source scan.
