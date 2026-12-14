# POLY-219: seceng conditions against the ruling @ `cc08f004`

Against `ruling.md` @ `cc08f004`, preconditions @ `d29950cd`. Tree read at `cc08f004`. Nothing here blocks the build; SC1 adds a path to backend-lead's list.

## 1. The two judgment calls

**M1 held in the X5 trigger, `check_manual_entry` untouched: yes, this meets M1.** No path replaces an import without firing it, because:
- every row has at most one of `reverses_entry_id` and `replaces_entry_id` (`journal_entry_one_link_check`, `0033:30`). So a replacement is never a reversal, and its `source_ref` is non-NULL (`0054:18`, enforced on new rows though `NOT VALID`);
- its marker is therefore `import`, which fires `journal_entry_41_import_repoint`, or a hand marker, which S1 refuses (`0055:584`, kept byte for byte);
- no marker outside the four exists (`0054:18`).

The form I require:
- the trigger is `ENABLE ALWAYS`, immediate (not a constraint trigger), owned by `poly_journal`, with `SET search_path = ''`;
- E is read with `entity_id = NEW.entity_id` in steps 1 and 2;
- step 2's reversal is matched on `entity_id`, `reverses_entry_id = E` and `created_txid = pg_current_xact_id()`;
- T7 runs as raw `poly_app` SQL, not only through `correctImportEntry`;
- the criterion-9 wording, "R1 widened", is met by this form.

**X4's guard as fail-closed under `SET CONSTRAINTS IMMEDIATE`, no separate guard: yes, this meets X4.** My precondition asked for a per-row guard because a check that can pass early and then be undone without a re-check fails open. Here that cannot happen. Only two events can break the invariant: (a) a reversal's insert and (b) a draft's `entry_id` change. Each queues its own check. An early fire before the drafts move refuses, and the draft move fires (b) at the end of its statement, after every row has moved. No third event exists, because:
- `poly_app` cannot insert a draft with `entry_id` set (`0040:12`);
- `poly_app`'s re-point is refused by D14;
- journal rows are append-only (`journal_entry_90_append_only`).

The form I require: T2 sets `SET CONSTRAINTS ALL IMMEDIATE` at **two** points, before V's insert and between V and R. It asserts the exact X4 text at both, and then that the full correction commits when constraints are left deferred. SC4 pins the "no third event" premise.

## 2. Conditions

- **SC1. Log schema (H2): a gap in the ruling.** `packages/config/log.schema.json:54` allows `entry_kind` only as `entry`, `opening` or `adjustment`, so `entry_kind: 'import'` would be dropped and counted. Add `import` to the enum and add the file to backend-lead's paths. T12 asserts the line carries `entry_kind: 'import'` and no `dropped` (memory: log-absence tests).
- **SC2. The exception (§2.3).** Its body is 0040's (`0040:120-130`) with only the inner branch added; diff it against 0040's. Order of BEFORE triggers on `draft`: `draft_10_stamp`, then `draft_20_own_entry`, then `draft_90_frozen`. The jsonb equality depends on `draft_10_stamp` returning NEW unchanged for a posted draft (`0040:82`). A test edits nothing else and asserts that a genuine move leaves `version`, `actor_id`, `memo` and `updated_at` equal.
- **SC3. The `poly_journal` grant (§2.1, X5b).** Measured: there are 25 `poly_journal` `SECURITY DEFINER` functions over 0000–0055, the same names as §2.6. None runs dynamic SQL, and none issues `UPDATE public.draft` (the only body that does is `bump_draft_version`, an invoker that is not `poly_journal`'s). T15 pins all of these from `pg_proc`:
  - the 27 names after the migration;
  - `prosecdef`, `proowner` and `proconfig` (`search_path=`) for each;
  - that only `repoint_import_drafts` has `UPDATE public.draft` in its `prosrc`;
  - that none has `EXECUTE` followed by a string or `format`.

  Also pin that `poly_journal` is `NOLOGIN` and that no login role is a member of it, since `draft_journal_update` is `USING (true)`.
- **SC4. The X4 premise.** pgTAP pins:
  - `poly_app`'s column grants on `draft`: INSERT `(entity_id, raw_transaction_id, memo)` and UPDATE `(memo, entry_id)`, unchanged;
  - that `poly_journal` gains only `UPDATE (entry_id)` on `draft` and no INSERT or DELETE;
  - that `journal_entry_90_append_only` stays `ENABLE ALWAYS`.
- **SC5. Bank lines (M5).** `correctImportEntry` copies E's lines that have `custodial_account_id IS NOT NULL` from the row read under RLS in step 4, never from the body. The body's zod schema is `z.strictObject`, so an unknown field is 400 at the route. The ledger test still calls with cast extra fields and asserts that R's bank lines equal E's (ruling §8.2, T14).
- **SC6. D1 is the same door.** The quick change posts the same body to the same route (`registry.ts`: 41 operations before and after; measured 41 today). It is Correct entry in SECURITY §4.2: manager and owner only, no step-up. The page offers the pencil only on `canPost`.
- **SC7. The in-place confirm (`#quick-confirm`, D1).** A confirm drawn where the picked option was is hit by the second click of a double click (memory: confirm in place, POLY-192). The confirm must either not sit under the option that opened it or ignore activation from the gesture that opened it. Like every post control, it disables itself before the request. Frontend test: a double click on a picker option sends no request. Server side, a second request answers 409 `already_corrected` (unique `reverses_entry_id`).
- **SC8. Viewer data (Q5, H5).** `postedRows` already gives a viewer `{kind: 'manager'}` (`list.ts:224`). The new `trail` and the corrected row's `postedBy` go through that same function, `by()` at `list.ts:248`. The viewer's page JSON carries no `actorId` and no actor name at any depth (ruling §8.7). `bankLines` is read from journal lines only, never from `raw_transaction.payload` (T-36, C-92).
- **SC9. Answers.** Steps 2 and 3 run before any read that could tell entities apart. A foreign, unknown or malformed `entryId`, a non-member and a locked seat give one byte-identical 404, asserted on the body and on the headers that vary. `not_correctable`, `bank_account_closed` and `already_corrected` are reached only after the role check, and only for a member's own entity. `import_check` is `{code}` only, never the database message.
- **SC10. Migration postconditions (§2.5).** Read as `postgres`, as written. Also assert:
  - `has_table_privilege('poly_journal', 'public.draft', 'INSERT')` and `…'DELETE'` are false;
  - `draft_journal_update` is the only new policy.
- **SC11. Restore.** The new triggers are created in pg_dump's post-data section, after the data load (`restore-lib.sh:237`), so they never fire during a restore. They are added to `LEDGER_TRIGGERS` (135 → 138, measured 135). After a restore, a stored `created_txid` can equal a new transaction's id (memory: xid markers after a restore). X3 and X5a could then accept an old reversal as this transaction's. That is inert here only because:
  - a corrected E's replacement slot is taken (`journal_entry_replaces_entry_id_key`);
  - no draft links a reversed entry (X4, and the §9 staging count);
  - D11 already carries the same exposure.

  No new control is required. The staging read (POLY-219.md @ `6727fba3`; read-only `docker exec` on `polycarpic-staging-postgres-1`, not ruling §9's `polycarpic-prod` form) is 0 drafts on a reversed entry, but staging holds 0 journal entries, so it proves nothing about a populated ledger. The premise therefore rests on construction, not on that read. Before 0056, the only writer that could reverse an import without moving its drafts is `reverseEntry`/`correctEntry`, which no page or route imports (the layer test in SECURITY's writers list). From 0056 on, X4 refuses it. The same query is run on any populated ledger the migration reaches, and a non-zero count goes to the Principal.
- **SC12. Not security, for the architect.** The quick change sends the row's description back unchanged. An import description that the hand text rule refuses (empty after trim, or a character `checkField` refuses but `cleanBankText` keeps) gets 400 `invalid`, which has no drawn state. Refusing is the safe direction; the gap is a missing state, not a hole.

## 3. Counts against the tree (at `cc08f004`)

| Ruling's figure | Measured | Result |
|---|---|---|
| 56 migration files | 56 (0000–0055) | matches |
| 25 `poly_journal` definers, names as listed | 25, same names (static parse of `SET ROLE` + `SECURITY DEFINER`, `ALTER … OWNER` followed) | matches |
| 0 definers `UPDATE public.draft` | 0 | matches |
| `LEDGER_TRIGGERS` 135 | 135 | matches |
| `ERROR_CODES` 54 | 54 | matches |
| registry operations 41 | 41 | matches |

## 4. Tests shown red on a planted fault

T1–T15 from the preconditions stand, written as ruling §8 says, with these additions:

| Test | Planted fault |
|---|---|
| T2 at both points (§1, X4) | trigger (a) `journal_entry_49_reversed_drafts` dropped |
| T7 as raw `poly_app` SQL | step 2 of the X5 trigger removed |
| SC2 move leaves version, actor, memo, updated_at equal | jsonb equality removed from the exception |
| SC3/T15 catalog pin | a second `poly_journal` definer that updates `draft` (planted, then dropped) |
| SC1/T12 log line | `import` left out of the schema enum |
| SC7 double click on a picker option | confirm placed under the option without the gesture guard |
| SC9 404 byte-identical across the five cases | `not_correctable` answered before the role read |

Each red is read for its own assertion.
