# POLY-110 architect verdict: build review at 42d7c8b4

Read against `arch-ruling.md`, its body and Addenda 1–4, and against qa's db-gate measurements. No container was run. Evidence is code read at 42d7c8b4 unless a line says otherwise.

**Verdict: pass, with one condition before merge (V1).** One measurement is accepted with a number and a follow-up (M1). The ARCH correction lands in this commit.

## Axes

| Axis | Result | Evidence (42d7c8b4) |
|---|---|---|
| R4 bump triggers | 42 `_95_write_seq_{ins,upd,del}`, each single-event with its transition tables, ENABLE ALWAYS, all on `app.bump_write_seq()` (Addendum 1 item 10) | `0044_export_fingerprint.sql`: 42 CREATE, 14 ENABLE lines of three |
| Sequence row first | `entity_89_write_seq`, ALWAYS (A3.2); `entity_write_seq_91_no_truncate`, ALWAYS (A3.2); drill list 100 | 0044:28–29, 73–75 |
| Zero-row statement | The bump's UPDATE is `WHERE entity_id IN (SELECT … FROM n / o)`, with no early return and no WHEN clause, so an empty transition table updates nothing (A4.1 test 3 exercises the real path) | 0044 `bump_write_seq` |
| Refusal texts | All of A2.1's texts and codes are present. Seceng's Addendum I adds `export_not_completed` / `55000` (the commit guard) | 0044 RAISE lines |
| `recheck_export` | Lock and owner first, then `recheck_bad_head`. One SELECT joins the embedded verifier to `journal_chain` at n (A2.2). A finding at or below n → `changed`; above n → the stored-hash compare (RV1). Its five SETs equal `verify_chain`'s (A4.2) | 0044:334–509 |
| Embedded `verify-v1.sql` | Byte-equal to the file today: 5,873 bytes between the markers, compared by script. **No test pins it** (V1) | `tests/db/ledger-chain-text.test.ts:165` pins `verify_chain` only |
| Snapshot and marker | `begin_export` returns `exported_at` as one UTC `to_char` form; `lastExport` returns `created_at` in the same form; the page compares them as strings (A1 item 9) | 0044:251; `export.ts:240`; `+page.svelte:88–93` |
| `#done` | Receipt `at`, `bytes` and actor must all match, or `#dropped`; the file is saved only after the match. No hash is computed in the page (RV2, RV7) | `+page.svelte:87–94` |
| Stream and end | `highWaterMark: 0`; one stored chunk per pull; `complete_export`, then COMMIT, then `close()`. A failed COMMIT errors the stream. No `Content-Length` (RV2) | `export-stream.ts:62–107` |
| Failure paths | Every refusal and error throws inside the `withSession` callback, so the transaction rolls back. `429 too_many` is checked before anything begins. Cancel and the deadline reject `finished`, so the callback throws. Nothing returns normally after a begin | `export-stream.ts:41–125` |
| Header name cap | 128 code points plus `…` (RV3) | `export.ts:109–112` |
| Page owner check | The raw `?entity=` is checked against the server's switcher with role `owner`, else `error(404)`. With no `?entity=`, it falls back to the shell's current entity, which is owner-checked the same way | `settings/export/+page.server.ts:14–17` |
| More menu | Shown only on `/general-ledger`, from the server-provided switcher role; the page and the API check again | `+layout.svelte:66`; `ExportMoreMenu.svelte:10` |
| Package surface | `@poly/ledger` gains exactly the nine approved names; `index.test.ts` pins them | `packages/ledger/src/index.ts:211–212` |
| Design walk (R11, extended) | `js/export.js` lists 26 states. `#check-failed` → `recheck.ts` `failed` (network, non-2xx, or an answer with an unknown `result`). `#last-empty` → Receipt "None yet". `#last-other` → Receipt "by another owner". No "Ledger now" row. `#locked-all` removed: Page not found, as R11's row said | design `a17284f1` and its removal; `Check.svelte`, `Receipt.svelte` |
| Pins changed was → now | Every row in `pin-amendments.md` only adds names to an exact set, so each still fails on a dropped or extra object. One loosens: role-raise-refusal AD(c) checks the new policy's qual by "contains `(role = 'owner'::text)`". Behaviour tests H2.1–H2.4 cover that policy, so it is accepted | `pin-amendments.md` |

## Recorded differences from the ruling's text

- **`app.export_begun`'s shape** (ruling body, line 127):
  - The entity column is `for_entity`, not `entity_id`, so the table stays out of the catalog derivation.
  - It has a `uuid id` primary key, and `xid` is UNIQUE, so the C-13 pgTAP check needs no exemption.
  - Seceng accepted both, conditional on Addendum I's commit guard `export_begun_90_completed_by_commit`: a deferred constraint trigger, mode O, not on the drill list.
- **`membership_govern_export_owners`** (seceng Addendum H): `poly_govern` reads an entity's owner rows only inside an export the marker user began in the same transaction. ARCH §3.4 said `poly_govern` reads no other user's membership row; this commit restates that sentence.
- **`recheck_export` on a `no_counter` verdict** compares the stored hash at n rather than answering `changed`. The ruling did not say which. This is accepted: a missing counter row is not a break at or below n.

## V1: condition before merge

`tests/db/ledger-chain-text.test.ts` gains one `it`, in the same form as line 165's: `app.recheck_export(uuid,bigint,text)` embeds `verify-v1.sql` byte for byte between the two markers.

RV1's soundness rests on that copy being the verifier: the lowest-numbered finding comes from the file's `ORDER BY f.at, f.rank`. Without the test, a change to the file leaves the re-check on the old algorithm silently. Red-first: add one space inside 0044's copy.

## Measurements ruled

- **M1 Memory, accepted with a number, plus a follow-up.**
  - **Not a build fault.** R6 and C3.2 rule build-then-stream: the 64 MiB cap is checked before any byte, and the SHA-256 is needed before the end.
  - **One retained copy of the file.** `parts` holds the same Buffers as `chunks`, and the stream enqueues those Buffers one per pull. qa's +119 MiB external and +53 MiB heap at 54.9 MiB is that copy plus build garbage not yet collected: the JSON strings, the joined chunk strings and the driver's row buffers. Peak after GC is **(unmeasured)**.
  - **Fit, using qa's ratio** (about 2.2 × the file at peak):
    - One export at the cap adds about 140 MiB; two add about 280 MiB.
    - Prod's web `mem_limit` is 768m (`infra/compose/prod.yml:69`). Two at the cap fit.
    - Staging's is 384m (`infra/compose/staging.yml:65`). One at the cap fits. **Two at the cap can pass 384 MiB and get the web container OOM-killed.** The web container's idle RSS on the box is **(unmeasured)**; qa's test process idled at 160 MiB.
  - **The harm is availability only.** The export's transaction rolls back, and there is no event and no mail. Reaching it takes an owner with a step-up running two exports at once of books above about 50 MiB each ((384 − 160) / (2 × 2.2)).
  - **Follow-up, on POLY-189:**
    - measure peak RSS on the staging box at the cap;
    - then either derive the per-process limit from the container's memory limit (1 below 512m), or lower the build peak (hash and encode per chunk, and release the row strings as each chunk is flushed).
- **M2 R4's wait is expected by construction.**
  - `bump_write_seq` row-locks the entity's `entity_write_seq` row until the writer commits. Every later writer to that entity's exported tables waits for that commit: the measured 0.2 s behind an 8,200-row import equals the import's own length.
  - Postings already queued per entity on `entity_journal_counter`. What the sequence adds is that imports, drafts and rules of one entity now queue with postings. Other entities do not wait, because the lock is per row.
  - Addendum 4 did not state this wait. It is accepted at this size: posting and import times are +0.6% and +0.9%.
  - A writer that touches two entities in separate statements, in opposite orders, could deadlock. No such writer is known; the worker imports one entity per transaction. **(unmeasured)**

## ARCH

Version 1.50.1, in this commit:
- §3.4's `poly_govern` sentence names the export-mail exception.
- §3.4c says that a begun export can only complete or roll back.

ARCH names none of `app.export_begun`'s columns, so its shape needs no further correction.
