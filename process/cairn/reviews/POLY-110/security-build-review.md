# POLY-110 security build review (seceng) at origin 42d7c8b4

Read: the statements of migration 0044, `packages/ledger/src/export.ts` and `export-tables.ts`, both routes, `apps/web/src/lib/api/export-stream.ts`, the settings/export page server, the `export_completed` template and its worker case, `tests/db/helpers/matrix.ts` with the two rows, and `red-table.md`. No container suites were run; the reds are qa's.

**Verdict: met, with one gating item (BR-1).** Nothing else blocks the merge.

## Gating

- **BR-1, the memory worst case does not fit the staging web container.** The web service has `mem_limit: 384m` in `infra/compose/staging.yml` and `768m` in `prod.yml`. qa measured +119 MiB of rss for a 54.9 MiB file, starting from a 160 MiB baseline (on the Mac, not in the container). At the limits as built (64 MiB cap, 2 concurrent), the worst case is 160 + 2 × ~140 ≈ 440 MiB, plus one 500-row FETCH batch `(unmeasured)`. That is over 384m, so the kernel OOM-kills web.
  - **What is safe:** the books. The transaction rolls back, and no event or mail is written (S16).
  - **What is lost:** availability. Every user's in-flight request fails, and web restarts.
  - **Who can cause it:** one stepped-up owner, in two requests (two of their entities, or two owners of different entities). The per-account limit (2 per minute) does not stop it; the per-process limit is the only bound, and it allows exactly this.
  - **So the 2-concurrent and 2-per-minute limits do not make qa's finding (b) acceptable on staging.** On prod's 768m the worst case fits, with about 330 MiB to spare `(unmeasured in the container)`.
  - **Condition:** concurrent exports × the peak per export + web's baseline must fit inside every compose file's web `mem_limit`, with margin. This must be shown by one measurement on the real image under staging's limit (rss at the peak of a cap-size export).
  - **Ways to meet it (the lead or architect picks one):**
    1. `concurrent: 1`. The worst case is about 300 MiB in 384m; a second export answers 429. This is my recommendation: one-at-a-time costs nothing on a family box.
    2. Keep 2 concurrent and set `maxBytes` to 32 MiB.
    3. devops raises staging's web `mem_limit`.
  - Whichever is picked, test 17 keeps pinning the constants.
  - **Shipping as built is a risk acceptance for the Principal** (see below), not mine to grant.

### BR-1 resolution: `concurrent: 1` closes it

The lead chose `EXPORT_LIMITS.concurrent` 1 (arch-verdict M1). That closes BR-1 for me once the backend commit lands with all three of these:

1. `EXPORT_LIMITS` is `{64 MiB, 120 s, 1}`, and the caps test pins exactly that.
2. The per-process test refuses the second concurrent export (429 `too_many`, nothing begun), and a new export passes after the first ends.
3. No environment knob or route argument can raise the limit.

I do not require a memory-based limit or a lower byte cap now. The worst case becomes about 160 + ~140 + one FETCH batch ≈ 300 MiB in 384m.

The container measurement on POLY-189 is acceptable as follow-up, not gating, because the failure is availability only. It must:
- measure the peak rss of one export at the cap on the real image, including BR-5's FETCH batch;
- trigger a change if the margin under staging's `mem_limit` is below 64 MiB. In that case `maxBytes` comes down, or the limit goes up, in the next loop.

## Conditions checked against the statements

| Condition | Result | Where it stands |
|---|---|---|
| S1, S2, S5: order lock → step-up → owner, P0001 `not_found` / 42501 `step_up_required` | met | `begin_export` matches; reds 0, 1, 2 |
| S12 snapshot; A7 one per entity | met | isolation check, then `pg_try_advisory_xact_lock` → 55P03 → 429; red 3 |
| S15 binding; Addendum I commit guard | met | `complete_export` selects on xid + user + entity and deletes the row afterwards. The deferred constraint trigger raises 55000 `export_not_completed`. The poly_owner EXECUTE is revoked at line 188; reds 4, 5, 6 |
| H1 `membership_govern_export_owners` | met | the policy is word for word H1: `role='owner'`, `pg_current_xact_id_if_assigned()`, `for_entity`, `current_user_id()`; red 12 |
| J1 poly_verify identity | met | `tx_identity_own` changes only the role list (poly_verify added), with the predicate unchanged; EXECUTE on `current_user_id`, `seat_locked` and `member_role` is granted by name |
| J2 seq row at 0 | met | red 7 |
| J5 temporary EXECUTE gone | met | revoked at lines 148 and 188 for all three functions; the catalog test is red 6 |
| D1 tgtype pin | met | 14 tables × 3 statement triggers, ENABLE ALWAYS; red 8 (`_del` on UPDATE) |
| A4.1 one bump per statement | met | red 9 |
| C4 TRUNCATE | met | red 10 |
| RV4 poly_govern's reads | met | column grants only (`entity_id, head_number`; `entity_id, journal_number, entry_hash, alg_version`). USING (true) is safe because poly_govern is NOLOGIN and reached only through definers |
| C2 the event payload | met | sha256, bytes, format_version, marker, head; no counts |
| C1/E mail | met | the name and the "You" flag come from `export_mail_actor` at send time, never the payload. The name appears in the body only; the Subject carries the entity name through `mailedName`. A single text/plain part, no escaping. Stripping is in the definer; red 11 |
| S6 entity filter; S7 never-export | met | `WHERE t.entity_id = $id` on every table, read as poly_app under RLS; red 14 |
| S10 response | met | POST only (red 16); `exportHeaders` sets no-store, no-referrer and nosniff, with no Content-Length; the file name is uuid + UTC time only |
| RV2 / S16 completed means committed | met | in `pull` after the last part: `completeExport`, then `finish.ok`, then `await committed`, then `close`. A COMMIT failure, cancel or deadline errors the stream; there are tests for a cancel at 4 MiB and for a refused event |
| C3 caps | met as written, but see BR-1 | the 120 s timer, the size checked at each flush (422), 2 per process (429), 2 per account per minute; `dispose` on every path through `finally` |
| R7 / S19–S21 re-check | met | header only; the 4 KiB body is read and capped before the limit; `not_this_entity` is checked before the database; the definer does lock + owner with no step-up; a full recompute (RV1 cases tested); writes nothing |
| A1 / S24 derived list | met | the catalog query has no RLS filter; 20 tables = 14 exported + 6 excluded; the inversion canary is there |
| F unlisted entries | met | both app tables are unlisted, with the Addendum F cover-test title |
| G1 / G2 harness | met | `validate` requires db true, a probe, and every probe calling the definer and naming it as its table; G2 counts P0001 as a denial only with `not_found`. See BR-3 |
| R8 page | met | the raw `?entity=` is read; anyone but an owner of a visible entity gets 404, so locked owners are absent |
| qa finding (a), no-store masked by hooks | met | the direct `exportHeaders` test exists and was shown red (red 15) |

## Not gating (follow-ups for POLY-189 or the area umbrella)

- **BR-2, wider stripping of the exporter's name.** The definer strips exactly what C1 named (U+0001–U+001F, U+007F, the bidi marks and isolates). It does not strip C1 controls (U+0080–U+009F), U+2028/U+2029 or U+061C. The web schema's `\p{Cc}` already covers U+0080–U+009F. The reach is small: the name is body-only and capped at 64, so it cannot hold a fake 64-hex fingerprint next to its label. This is my condition's gap, not the build's. Widen the class to `\p{Cc}`, U+2028/U+2029 and U+061C, with a test.
- **BR-3, a definer row's deny cell accepts zero rows with no error.** For non-select probes, `denied()` passes `error === null && rows === 0`. Both definers raise rather than return empty, so a broken `begin_export` that returned nothing to a viewer would pass the matrix. Today the export-definers tests catch that, by asserting the SQLSTATE and message (red 0). Tighten it: a definer row's deny cell requires `isDenialError`.
- **BR-4, forward-only seq (Addendum J).** `entity_write_seq_journal_update` is still WITH CHECK (true); POLY-114 carries it.
- **BR-5, the per-export peak beyond 2× the file.** One FETCH batch (500 rows of `raw_transaction_payload`) is held before the size check runs `(unmeasured)`. Include it in BR-1's measurement.

## For the Principal (risk acceptance, only if BR-1 is not met in code or compose)

Shipping with 2 concurrent exports at 64 MiB under staging's 384m web limit lets one stepped-up owner restart the web service for every user with two export requests. No data is lost or exposed. Accepting this is the Principal's call; the stronger option is `concurrent: 1`, which costs nothing measurable.

## BR-1 closing review at 910a99e9: closed

I read `export-stream.ts` at 910a99e9.
- `EXPORT_LIMITS` is `{64 MiB, 120_000, concurrent: 1}`. The only caller is the export route, which passes `undefined`, so neither a setting nor a request reaches the limit.
- The refusal (429 `too_many`) comes before `running++`. A refused call never increments the count, so it never needs a release.

**Every path after `running++` reaches the one `running--`.** The work runs inside `withSession`, which is an `async` function: it cannot throw synchronously, so its promise always settles, and the `finally` that holds `running--` always runs.
- **Success:** after the last part, `completeExport` runs, then `finish.ok`, then the callback returns, the transaction commits and `work` resolves.
- **Build error or refusal:** the callback throws, the transaction rolls back and `work` rejects.
- **Abort:** `cancel` calls `finish.fail`, and `await finished` throws.
- **Deadline:** the timer is armed once the file is built and calls `finish.fail`. While the file is being built, each statement runs under `timeLeft`'s `statement_timeout`, and `ExportDeadline` is thrown before the next one.
- **A client that neither reads nor cancels:** the deadline timer covers it.

**The one exposure left fails closed.** A connection wait or BEGIN that hangs before the callback starts is not under the 120 s timer. While it hangs, the slot stays taken and later exports get 429. Exports stop working; nothing is exposed and no memory is used.

**Closed** once qa's delta pins `concurrent` at 1 and adds the second-export 429 test and the release test.

Non-gating nit: the doc comment above `startExport` still says "A third export"; it should say "A second".
