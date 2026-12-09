# POLY-110 seceng review of the architect's ruling at 4cd75971

Reviewed against my conditions S1–S31 and Addenda A, B and C (origin 4cc8e413), and against design 2ff3427d.

**Verdict: the ruling stands, with seven conditions (RV1 to RV7).** None reopens a decided form. None needs a risk acceptance.

## Recorded here: A8 as amended

`tests/db/matrix.test.ts` may change in two places and no others:
- line 35's active-row count rises by **exactly two**, from fifteen to seventeen, naming `export-books` and `recheck-books`;
- line 99's fresh-probe list is **exactly** `[link-connection, export-books]`. `recheck-books` has no step-up, so it stays off that list.

The `recheck-books` probe asserts:
- viewer and manager refused, `not_found`/`P0001`;
- a locked owner refused, `not_found`/`P0001`;
- an owner with no step-up stamp allowed. Red first: the definer calls `recent_auth_ok()`.

R5.6 carries this exactly: **met**.

## Conditions on the ruling

- **RV1. The re-check must not let a break above n hide a break at or below n (R5.5).**
  - The ruling's "verifier finding of rank 1–7 at or below `p_number`" is sound only if `recheck_export` sees **every** link up to n.
  - `verify_chain` answers one finding. If it reports the top-ranked finding, or the first one anywhere in the chain, a break at k ≤ n can be masked by one above n. The definer would then compare the stored hash at n, which a non-recompute edit at k leaves unchanged, and answer `unchanged`.
  - So the verifier's walk in `recheck_export` is bounded to journal numbers 1 to `p_number`, or it collects the lowest-numbered finding at or below `p_number`, not the verifier's single answer.
  - Red test: an edit to entry k ≤ n made with triggers disabled (no recompute), plus a higher-ranked break above n (for example a moved head) → `changed` at k.
- **RV2. A failed COMMIT must not reach the browser as a complete download (R2, R6 step 5, R8).**
  - R2 sends `Content-Length`. With it, the last data byte completes the HTTP response. A `complete_export` or COMMIT that fails after that byte then cannot fail the download: the reader ends cleanly and the page shows `#done` with no event behind it.
  - That does not weaken guard 3, since no event means no purge right. But the page tells the owner something false.
  - Condition: no `Content-Length` on the file response, so the body is chunked and its end comes only after COMMIT, and an errored stream is a failed download. Progress uses the header's `rows` (already drawn).
  - Alternatively: keep `Content-Length`, but have the page show `#done` only after `lastExport` returns a receipt whose `bytes` and `at` match this download.
  - Red test: a fault forces `complete_export` to fail after the last chunk is pulled. The fetch reader errors (or `#done` does not show), and there are zero events. Whether Caddy keeps the error when it proxies is **(unmeasured)**: the e2e check through the edge measures it.
- **RV3. `entity.name` in the header line: ruled in, with conditions (R2).**
  - The architect's reasons hold: the owner's own record, a name every member already reads, A4 already mails it, and it is a JSON string inside the file, never a header value or a path.
  - 1. **Size.** `entity.name` has no length check in the database (0002), and JSON `\u` escaping can grow a name six-fold. The header's 4 KiB bound must hold for any stored name. The builder either caps `entity.name` in the header (the header is a label, not the record) or the ruling shows another bound. Test: a 10,000-character name made of characters that need `\u` escapes → header ≤ 4 KiB, and the re-check of that file is accepted.
  - 2. **The re-check discards it.** The route's zod schema accepts `entity.name` as an optional bounded string and drops it: it is never passed to the definer, logged or echoed. Red test: a header whose `entity.name` holds canary text → the canary is in no log line and no response.
- **RV4. R5.3's new `poly_govern` select policies on `entity_journal_counter` and `journal_chain`: accepted with conditions.**
  - The data is numbers and hashes, and `begin_export` needs them inside the definer.
  - Column grants exactly as ruled: `entity_journal_counter (entity_id, head_number)` and `journal_chain (entity_id, journal_number, entry_hash, alg_version)`. Nothing else is granted: no `head_hash`, no `prev_hash`, no `entry_id`, no journal content.
  - pgTAP pins both grants and both policies by name.
  - A catalog test holds that among `poly_govern`-owned functions only `begin_export`'s body names those two tables. `poly_govern` owns many definers, so the new read stays confined to the one that needs it.
- **RV5. R8a `export_mail_actor`: accepted with conditions.**
  - It returns zero rows for an outbox id whose kind is not `export_completed`, and for an unknown id. Red test: called on another kind's row.
  - It returns `user.name` only, never the email address. Its return type is pinned.
  - The stripping (C1's ranges) and the 64-character cap are done in the definer and asserted there, and the worker escapes as well. Both are tested: C1's planted name through the definer and through the template.
  - EXECUTE goes to `poly_worker` only, pinned in `definers.json` and `gate-check.sql` by name.
- **RV6. R8's page owner check: accepted, with one test added.** A present but invalid or foreign `?entity=` must 404, never fall back to the shell's choice. The wrong-build list already covers the five callers. Add: `?entity=` naming an entity where the caller is a viewer, while the caller owns another entity → `404`, not that other entity's page.
- **RV7. `#done` and browser hashing (R1 vs R11).**
  - R1 puts browser-side file hashing out of scope (POLY-189), but R11's `#done` row says "the SHA-256 the page computes over the bytes it received equals the event's".
  - Condition: `#done` shows the SHA-256 from the receipt (`lastExport`), and the page computes none. That row of R11 is read that way, or the ruling says otherwise in its addendum.

## Conditions by number

**S1–S3:** met (R5.3, R6 step 2, R5.6, R8). S1's identical bodies, the step-up order and the lock all follow `issue_invitation`'s order.

**S4, S5:** met. Step-up is checked once, in `begin_export`. `requireRecentOrFreshSignIn` is not used.

**S6:** met (R6 step 3: as `poly_app`, with `WHERE entity_id = $id`).

**S7:** met. Sealed columns are not granted, and the six exclusions are in place. The canary test is on S's red-first table.

**S8:** met with RV3.

**S9:** not applicable (JSON Lines, A10).

**S10:** met with RV2. The name pattern holds at 70 characters, and RV2 settles `Content-Length`.

**S11:** met (C3.4).

**S12:** met. `begin_export` refuses a transaction that is not REPEATABLE READ (`export_needs_snapshot`), and the head and marker are read in the same snapshot as the rows.

**S13** (A3, B1–B4): met (R4).

**S14** (C2): met (R5.4).

**S15:** met (`export_begun` with xid8, session and user; `export_not_begun`).

**S16:** met with RV2.

**S17:** met (the literal is in one function only). Guard 3's text is POLY-114's.

**S18:** met (R8 `lastExport`).

**S19–S21:** met with RV1 and RV3.2. On S19 the bounds are a 4 KiB body, zod depth ≤ 3 and a 60 s statement timeout.

**S22:** met (R9, `export-head.test.ts`). The off-box tool is on POLY-189.

**S23:** not ruling text. It is mine, in the SECURITY edit after the build.

**S24–S26:** met (R3, with the wrong-build list's S26 item).

**S27:** on POLY-195 (lead).

**S28:** met (R6).

**S29** (C3): met, as checked by name below.

**S30:** met in the ruling's text. The canary extension is in the qa list below.

**S31:** out, by the lead's decision (O4).

**Addendum A:**
- A1: met (R3). The purge's list is separate, and the difference between the two lists is pinned.
- A2: met.
- A3: met.
- A4: met (R5.4). The mail goes to every owner, in the export's transaction.
- A5: met. Step-up is checked once; the dropped-download cases are covered by RV2.
- A6: met.
- A7: met (R6, R5.3 `55P03` → `429`).
- A8: met as amended, recorded above.
- A9: met with RV1 and RV3.2.
- A10: met.

**Addendum B:**
- B1–B3: settled by the lead.
- B4: met. `entity_write_seq` is on the exclusion list. The export's own writes are `audit_event` and `mail_outbox`; neither carries the trigger, and `mail_outbox` has no `entity_id`. Grants: `poly_journal` holds UPDATE(seq), `poly_govern` SELECT, `poly_purge` SELECT and DELETE, and no login role holds anything. The refusal tests for `poly_app`, `poly_worker` and `poly_govern` are in R4. The catalog test checks that the trigger set equals the export list, both ways.

**Addendum C:**
- C1: met with RV5.
- C2: met.
- C3: checked by name in R6:
  - C3.1, one wall clock: met. `statement_timeout` is set LOCAL to the remaining time before each statement, plus a send-phase timer, with a test for a slow read and a slow consumer.
  - C3.2, the cap checked while building: met. `422 export_too_large` comes before any byte, event or mail.
  - C3.3, the per-process limit of 2: met, with `429 too_many` and nothing begun.
  - C3.4, the buffer dropped on every path: met.
- C4, TRUNCATE: met (R4). The refusing `BEFORE TRUNCATE` triggers and the no-grant catalog test cover the 14 tables and `entity_write_seq`.
- C5, the sequence restoring with a dump: met (R4). A logical load can only keep or raise `seq`, which fails closed. The test is one of the two qa may pick.

## R11 against SECURITY §4.2's matrix

I walked every drawn action against the matrix:
- **The export** (`#reached-from`, `#export`, `#first`, `#step-up`, `#working*`, `#done*`, `#too-*`, `#failed`, `#dropped`): the `export-books` row, owner with step-up. The page and the API are both owner-only (R8, R5.3), and the step-up is in `begin_export`.
- **The re-check** (`#check-*`): the `recheck-books` row, owner with no step-up. It needs a row in SECURITY §4.2.1's table too, which I add at the SECURITY edit stage.
- **The email:** `export-email.html` is not an in-app action.
- **No MFA and locked** (`#no-mfa`, `#locked*`, `#not-found`): S2 as ruled.

No drawn action reaches anything beyond these two rows.

## What qa must show red, beyond R9 and the wrong-build list

1. RV1: a break at k ≤ n masked by a higher-ranked break above n.
2. RV2: `complete_export` failing after the last chunk → the client sees an error, or `#done` does not show; zero events.
3. RV3.1: a 10,000-character name of `\u`-escaped characters → header ≤ 4 KiB, and the re-check accepts the file.
4. RV3.2: canary text in `entity.name` → absent from every log line and response.
5. RV4: a catalog test that only `begin_export` among `poly_govern` functions names `entity_journal_counter` or `journal_chain`; the column grants pinned.
6. RV5: `export_mail_actor` on a non-`export_completed` row → zero rows.
7. RV6: a `?entity=` where the caller is a viewer, while the caller owns another entity → 404.
8. S30: canary text in a description, a memo, a payee and an account name reaches no log line during an export or a re-check.
9. S5: a step-up stamp 301 s old refused; another session's stamp refused; a fresh sign-in with no step-up refused.
10. `export_needs_snapshot`: `begin_export` in READ COMMITTED refused with SQLSTATE `42501` and that message (S12).
11. `export_begun`: a second `begin_export` in the same transaction refused. `export_not_begun`: `complete_export` from another session's transaction refused.
12. The event's `sha256` equals the SHA-256 of the bytes the client received, and `bytes` equals their length.
13. The C4 grant mutant: TRUNCATE granted on `app.entity_write_seq` → the catalog test fails.

## For the SECURITY edit (mine, after the build)

- §4.2.1 gains the `recheck-books` row.
- The `export-books` row's history clause goes.
- C-51 is restated to what the build delivers: build in memory, then stream; no disk; the event only after the last byte.
- C-24's "no head leaves the box" sentence and R-1 are restated per S22, S23 and A4.
