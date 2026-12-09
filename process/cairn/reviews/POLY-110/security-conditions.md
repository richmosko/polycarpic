# POLY-110 security conditions (seceng, before the ruling)

Read against the branch at 9d169d6e (migrations through 0043; SECURITY 1.43). The architect rules within these. "Must" is a gate condition; "Recommend" is a position the architect may rule against with a reason. Counts are mine from the migrations and are replaced by the architect's inventory where they differ.

## A. Who may export

- **S1 Owner only, by the database.** Export is the `export-books` row of `packages/tenancy/permission-matrix.json` (SECURITY §4.2.1): viewer deny, manager deny, owner allow with step-up. Any owner may export, a co-owner included; sole ownership is a purge condition (guard 2), not an export one. The check runs in the database in a `SECURITY DEFINER` function with `search_path = ''` (called "the export definer" below), never only in web. Its order follows `app.issue_invitation` (0043 lines 175 to 192):
  1. `app.seat_locked(p_entity, app.current_user_id())` true: `RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'`;
  2. `NOT app.recent_auth_ok()`: `RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501'`;
  3. `app.member_role(p_entity, uid) IS DISTINCT FROM 'owner'`: `'not_found'`, `P0001`.
  Nothing of the target is read before step 2. A viewer, a manager, a non-member and an unknown entity id get the same answer: web `404 not_found` (when stepped up) or `403 step_up_required` (when not). A test asserts the four give byte-identical bodies.
- **S2 The per-entity MFA lock (0043).** A locked owner gets `not_found`, as if never seated: no `step_up_required`, no file, no event. A user with a pending operator reset meets web's gate first (`403 second_step_required` on the API). An owner of their own unshared Person with no second step is not locked but cannot step up, so export answers `403 step_up_required` and the page sends them to MFA set-up (SECURITY R-7, PRD line 128: "their first export ... " forces set-up). Tests: one per case, asserting SQLSTATE and message, plus the positive case (an enrolled, stepped-up owner exports).
- **S3 Matrix probe.** The `export-books` row gets a `probe` that calls the export definer, so `tests/db/matrix.test.ts` exercises viewer, manager and owner on it. Its `note` loses the history clause ("Revised: 8963efb allowed manager+."). A new grant of EXECUTE to `poly_app` is added to any pinned function list by name; no pin is widened by pattern.

## B. Step-up

- **S4 What "recent" means.** `app.recent_auth_ok()` (0015 line 135): `session.recent_auth_at` within the last 300 s by the database's clock, on the marker's own session. It is checked once, in the export definer, at the start of the export, before the first row is read. A long export does not re-check mid-stream; the stamp is not consumed.
- **S5 No weaker proof.** `requireRecentOrFreshSignIn` (`packages/auth/src/recent-auth.ts`), the provider-link fallback, is never used for export: a fresh sign-in is not a step-up here. A web-only `requireRecentAuth` call does not replace the database check (S1 step 2). Test: a session 2 minutes after sign-in with no step-up stamp is refused `step_up_required`; a stamp 301 s old is refused; a stamp of another session of the same user is refused.

## C. The file: what it may and may not contain

- **S6 Read as poly_app under RLS, one entity, filtered twice.** Every row of the file is read on the web request's `withSession` transaction, as `poly_app`, under FORCE RLS. No definer, no `poly_owner`, `poly_purge`, `poly_verify` or `poly_worker` path reads tenant rows for the file. Every table read carries `WHERE entity_id = $target` as well, because RLS bounds a read to every visible entity, not to the one asked for. Journal reads go through `@poly/ledger` (journal-SQL lint).
  Test: a user who owns entities A and B, both with rows in every exported table, exports A; the file holds zero rows whose `entity_id` is B and zero ids that exist only under B.
- **S7 Never in the file.** By grant, `poly_app` cannot read these, and the test asserts their absence from the bytes, not only from the column list:
  - another entity's rows (S6);
  - any row or column of `user`, `session`, `account`, `verification`, `two_factor`, `passkey`, `app.session_handle`, `app.sign_in_record`, `app.step_up_*`, `app.tx_identity`;
  - sealed credentials: `provider_connection.enc`, `.ciphertext`, `.key_id`, and every column of `app.job_grant` (0037 lines 19 to 33);
  - another user's email, name, IP address or user agent;
  - `audit_event` rows (they survive purge and are not purgeable; they name other members);
  - `notification` rows (per recipient; RLS would export only the caller's);
  - `invitation` emails.
  A canary test plants a known string in each forbidden column it can reach as the superuser fixture (a ciphertext, a session token, an invitee email, an audit payload) and greps the full file bytes for each.
- **S8 What it must contain.** Every exported table (S24) with its rows for the entity; the entity id; the chain head `{journal_number, entry_hash, alg_version}` or an explicit null with a reason `no_posted_entries`; the snapshot marker (S12); the format version; per-table row counts. Every column the chain encodes (`packages/ledger/chain/fields-v1.json`) is present in the file in a form from which the encoding in `ENCODING.md` can be recomputed exactly (S17).
  Members appear by user id and role only. Raw imports (`raw_transaction`, `raw_transaction_payload`) are in: PRD line 159 names "raw imports", and the owner's row is `allow` on `read-raw-payload`. The payload goes out as stored.
- **S9 CSV.** If any part of the file is CSV, every cell beginning with `=`, `+`, `-`, `@`, tab or CR is neutralized (C-41, T-55). A test plants `=HYPERLINK("x")` in a payee, a memo and an account name and asserts the neutralized form. JSON needs no neutralization.
- **S10 Response.** Method `POST` only; `GET` answers `405`. (A `GET` would let a cross-site link, sent with the Lax cookie, start an export and write the `export.completed` event the purge trusts.) SvelteKit's origin check stays on for the route. Headers on the file response, each asserted by a test:
  - `Content-Disposition: attachment; filename="<name>"`, where `<name>` is built by the server from the entity id and a UTC timestamp only and matches `^[A-Za-z0-9._-]{1,128}$`. No entity name, no user text, no bidi character, no CR or LF;
  - an exact `Content-Type` for the chosen format, and `X-Content-Type-Options: nosniff`;
  - `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
  The route is outside `/api/auth/` and carries no secret in its path.
- **S11 Nothing on disk (C-51, T-53).** The file is streamed or built in memory and never written to disk, a temp directory, a Postgres temp file under our control (no `COPY ... TO` a server file), or object storage. If the architect rules an async export, C-51's encrypted-temp, 24-hour-expiry form applies and comes back to me first. Test: the route's process writes nothing under `os.tmpdir()`, the app's working directory or any volume during an export (checked by listing before and after), and C-51's "no file remains after download" integration test exists.

## D. Snapshot marker, receipt and `export.completed`

- **S12 One snapshot.** The rows, the counts, the chain head and the snapshot marker are read in one `REPEATABLE READ` (or `SERIALIZABLE READ ONLY DEFERRABLE`) transaction, so the head in the file is the head of exactly the rows in the file. `head()` in `packages/ledger/src/chain.ts` already runs on the caller's transaction; it must be called on the export's. Test: a posting committed from a second connection between the first and last table read appears in neither the rows nor the head.
- **S13 What the marker must let guard 4 decide.** Guard 4 (ARCH §3.4, SECURITY §4.5) asks: "no tenant write to the entity since the export". The marker is the architect's ruling; whatever it is, it must:
  1. be taken by the database in the export's transaction, never supplied by web;
  2. let `app.purge_entity` decide, inside the database, whether any insert, update **or delete** on any exported table for that entity committed after it;
  3. not depend on 32-bit `xmin` comparisons across wraparound or freezing (a deleted row leaves no `xmin` to compare);
  4. be unwritable by every login role.
  Recommend: a per-entity write sequence bumped by a statement-level trigger on every exported table, with a catalog test that every table in S24's list carries that trigger. If the ruling uses `pg_current_snapshot()` instead, it states how a delete after the export is detected.
- **S14 One record, written by the database.** The receipt is the `audit_event` row of kind `export.completed`; any ExportReceipt DTO is read from it, and no second mutable table holds a receipt. The row is inserted by a `poly_govern`-owned definer (only `poly_govern` and `poly_verify` hold INSERT on `audit_event`; `poly_verify`'s policy admits only `ledger.chain_break` and `ledger.chain_verified`, 0042 line 94). Fields:
  - `entity_id`, `actor_user_id = app.current_user_id()`, `actor = 'user'` (or the existing user value), `kind = 'export.completed'`, `created_at` = the database's `now()`;
  - `payload`: `sha256` (64 lowercase hex), `bytes`, `format_version`, the snapshot marker, `head` as `{journal_number, entry_hash, alg_version}` or `null`, and per-table row counts. Nothing else: no file name with user text, no entity name, no row content.
  The definer reads the head and the marker itself in the same transaction; web supplies only `sha256` and `bytes`.
- **S15 The SHA-256 is bound to a begun export.** The definer accepts `sha256` only for an export begun by the same session in the same transaction (the S1 definer call), once. A second call, a call with no begun export, or a call from another session is refused `42501`. So a web bug cannot mint an `export.completed` without having read the books under the step-up. (A compromised web can still write a hash of bytes it did not send: that stays within R-2.)
- **S16 "Completed" means every byte was sent.** The event commits only after the last byte was written to the response without error. A client disconnect, a stream error or a timeout rolls the transaction back: no event, and the purge's guard 3 finds nothing. The test aborts the client mid-stream and asserts zero `export.completed` rows.
- **S17 What POLY-114 needs to trust it** (recorded here; POLY-114 builds it):
  - guard 3 reads `kind = 'export.completed' AND entity_id = $e AND actor_user_id = app.current_user_id() AND created_at > now() - interval '24 hours' AND payload->>'sha256' ~ '^[0-9a-f]{64}$'`;
  - a catalog test holds that the only function body in `pg_proc` writing the literal `export.completed` is the S14 definer, so no other `poly_govern` definer can forge one;
  - guard 4 uses S13's marker from that same row;
  - `entity.purged` records that event's id and its head.
  The purge requires an `export_id` (§4.5); it must be this event's `id`.
- **S18 Who reads receipts.** Owners of the entity, and the exporting user, through the existing `audit_event_select` policy (0043 line 401), which already hides a locked entity's rows. No new read path.

## E. The re-check

- **S19 Bounds and answers.** It parses a file the user uploads:
  - Size: refused `413 too_large` above a cap the ruling states, before parsing, from `Content-Length` and from a counting reader both;
  - Depth and shape: schema-validated against the export's own format (zod or equivalent); refused `400 invalid` on depth above the format's own (a fixed small number), an unknown `format_version`, or a head field out of shape (`journal_number` not a positive integer string, `entry_hash` not 64 lowercase hex, `alg_version` not a known version);
  - Time: the database read under the 60 s statement timeout the verifier uses, and the parse bounded too;
  - Rate: S28.
  Only the entity id, the head and the format version are read from the file. Rows in the file are never written anywhere.
- **S20 Who, and against what.** The entity comes from the route, authorized by S1's order (lock, then role), never from the file; recommend owner, no step-up, because the page is the owner's. The matrix gets a row for it. If the file's entity id differs from the route's: one answer, `not_this_entity`, with nothing read from the chain and nothing echoed from the file. So the re-check cannot read another entity's chain: the only chain it reads is one the caller already owns.
- **S21 What the re-check checks.** It must recompute, not compare stored hashes: run the verifier (`verify-v1.sql` logic, the same function the weekly job uses) over journal numbers 1 to n, and then compare the recomputed hash at n with the file's `entry_hash`. Comparing `journal_chain.entry_hash` at n alone would pass an edit made under disabled triggers that left `journal_chain` untouched. Results, each with a fixed code: `unchanged`; `changed` (with the first breaking journal number and the verifier's code); `not_reached` when the file's n is beyond the current head (a wound-back tail: a tampering sign, shown as a failure, never as "not found"); `no_head` when the file says the entity had no posted entries.

## F. R-1 and C-24

- **S22 What reduces R-1, and what does not.** R-1's adversary runs the box, so they also run the in-app re-check, and can make it say `unchanged`. The in-app re-check is a convenience; it is no evidence against the operator. R-1 is reduced only by what leaves the box and can be checked off it:
  1. the head is in the downloaded file and shown on the page with a full-hash copy (an owner can write it down);
  2. the file carries every chained field (S8), so a later export's rows 1 to n can be recomputed off the box with the public spec (`ENCODING.md`, `fields-v1.json`, `vectors.json`) and compared with an earlier export's head. Rows that rewrite any entry up to n cannot reproduce that head;
  3. a test proves (2): the file's rows, fed to the test-only TypeScript encoder written from the spec, recompute the file's head. This is also the issue's "the export's head equals the verifier's".
  An off-box verifier tool (a script that runs on the owner's machine against two export files, with no database) is not in this issue's scope as filed. Without it the check in (2) is possible but needs a programmer. Open point O1.
- **S23 What stays open in R-1 after this issue**, for the SECURITY edit I make after the build:
  - detection depends on the owner keeping an export and later checking it off the box; nothing leaves on its own (scheduled off-box export is out of scope);
  - entries posted after the owner's last kept export are unprotected against a full rewrite;
  - a compromised box can serve a doctored file at download time: the owner's copy is only as good as the box when it was made;
  - the chain still vouches for nothing posted before migration 0042.
  R-1's text and C-24's "No head leaves the box until POLY-110" sentence change to say the head now leaves in the export, and say the four points above.

## G. The table list

- **S24 Derived, two-way, fail-closed.** The list of exported tables is derived from the catalog, not typed by hand: every table (`pg_class` kinds `r` and `p`) in schemas `public` and `app` that has an `entity_id` column, minus a named exclusion list in which each entry carries its reason (S7 gives `audit_event`, `notification`, `invitation`, `app.job_grant`; the membership table's columns are limited to user id and role). A test holds the catalog set equal to exported ∪ excluded, both directions, so a table added later fails CI until it is placed. An inversion canary: the test creates a table with an `entity_id` column in a transaction and asserts the derivation picks it up.
  At 0043, by my reading, 18 tables in `public` and `app.job_grant` carry `entity_id`.
  The purge (POLY-114) uses the same derivation; the export and the purge differ only by the exclusion list, and that difference is itself pinned by a test.
- **S25 Columns too.** For each exported table, every column is either exported or on a named never-export column list (the sealed columns of S7). A test holds the catalog's columns equal to exported ∪ never-exported, so a new secret column fails closed.
- **S26 A table RLS hides is a silent gap.** Under FORCE RLS an exported table whose policy does not admit the owner exports zero rows with no error. The coverage test seeds at least one row for the entity in every exported table and asserts each table's count in the file is at least 1. An export test on an entity with empty tables is the wrong build's pass.
- **S27 Attachments.** No attachment table exists (POLY-195). If attachments are stored as files outside Postgres, the catalog derivation cannot see them: POLY-195 must carry the condition that the export covers its stored bytes. Open point O3.

## H. Resource use, rate and logs

- **S28 Rate.** A new `export` action in `apps/web/src/lib/server/rate-limit.ts` at 2 per account per minute (address at the same ratio), and `export_recheck` at the default 10. One export in flight per user per web process; a second gets `429 too_many`. These limits are unmeasured; the ruling may set others with a reason.
- **S29 Bounded transaction.** The export's transaction has a statement timeout and a total-duration cap the ruling states. It never waits on a slow client while holding the snapshot: either the file is built from the database at database speed into a bounded buffer, or the stream applies backpressure under the duration cap, and on the cap the transaction rolls back (S16). A size cap on the whole file is stated; above it the export refuses with a fixed code before writing the event.
- **S30 Logs.** One line per export through the closed log schema: route, action `export`, outcome, entity id, latency, and byte and row counts if the schema admits them. Never the file, a row, an amount, a payee, a memo, the entity name or the file name. The C-33 canary test is extended: canary text in a description, memo, payee and account name reaches no log line during an export or a re-check.
- **S31 Operator alert.** SECURITY §9 lists "an export" among the operator alerts. Whether that alert ships here is open point O4.

## I. Tests shown red on the fault first

Each one is shown failing on a planted fault before it is shown passing:

| Test | Fault that must turn it red |
|---|---|
| S1 roles | export definer's role check removed, or `owner` changed to `manager` |
| S1 identical bodies | a viewer answered `403` instead of `404` |
| S2 lock | `seat_locked` check removed |
| S5 step-up | `recent_auth_ok()` replaced by `true`; window widened to 301 s |
| S6 two entities | the `entity_id = $target` filter removed from one table's read |
| S7 canaries | a sealed column added to a `SELECT *` |
| S10 method | a `GET` handler added |
| S10 headers | `no-store` dropped; entity name put in the file name |
| S12 snapshot | export run in `READ COMMITTED` |
| S15 binding | definer accepts a SHA-256 with no begun export |
| S16 abort | event written before the stream ends |
| S21 recompute | re-check compares stored `journal_chain.entry_hash` only |
| S21 tail | `not_reached` answered as `not_found` or `unchanged` |
| S24 catalog | a table with `entity_id` added and not placed |
| S26 coverage | an exported table's fixture left empty |

**Assertions that would pass a wrong build:**
- "the export returns 200 and a file" with a single entity: passes with no entity filter (S6).
- "the head in the file equals `head()`": passes when both are read in different snapshots on a quiet database, and passes when the file lacks the chained fields; the test is S22 (3), recompute from the rows.
- "the re-check says unchanged on an untouched ledger": passes the stored-hash comparison; S21 needs the edit-under-disabled-triggers case.
- "an export.completed row exists": passes when the event is written before the stream ends (S16) or with a SHA-256 of nothing; assert the SHA-256 equals the hash of the bytes the client received.
- "403 for a viewer": the step-up answer, not the role answer; assert the stepped-up viewer gets `404 not_found`.

## Open points (to the lead)

- **O1 (architect / lead).** An off-box verifier tool for two export files: in scope here, or filed? Without it, R-1 is reduced only for an owner who can run the spec by hand. Recommend: file it as its own issue; this issue delivers S22 (1) to (3).
- **O2 (architect).** The snapshot marker's form (S13): a per-entity write sequence (recommended) or `pg_current_snapshot()` with a stated delete rule.
- **O3 (lead).** Put S27's condition on POLY-195 now, so the attachment issue cannot land without export coverage.
- **O4 (lead).** The operator alert on export (§9): in this issue, or stays unbuilt with the other §9 alerts?
- **O5 (architect / designer).** Re-check permission (S20): owner, no step-up, recommended; the matrix row and the page must agree.
- **O6 (designer).** A co-owner's export: should the other owners be notified? Not required by SECURITY today. Recommend a notification row to every other owner (cheap; an exfiltration-shaped action seen by the people it affects). If declined, nothing to accept: SECURITY does not ask for it.

## Risk acceptances

None needed if S1 to S31 hold. Two would become acceptances for the Principal if ruled against:
- dropping S16 (an aborted download counts as an export): it weakens purge guard 3 (SECURITY §4.5, docs/SECURITY/index.html line 767), because the owner may purge holding no copy;
- dropping S21's recompute: the re-check would then report `unchanged` over an edit the weekly verifier catches (C-24, docs/SECURITY/index.html line 1275).

## Addendum A: conditions on the architect's inventory §6 (109380ca)

Where this addendum and S1 to S31 differ, the addendum holds. S13 and S24 are restated here whole.

- **A1 (§6.1, D1): the table list.** I accept the architect's lean (b), with three changes:
  - Derive from the `entity_id` column alone, **without** the `relrowsecurity` filter. A table with `entity_id` and no RLS must not drop silently out of the export. C-13's battery already fails such a table, and the export's two-way test must fail on it too.
  - Columns: those `poly_app` holds SELECT on (`has_column_privilege`), minus a committed column exclusion list. The test holds catalog columns equal to exported ∪ excluded ∪ not-granted, both ways, so a column newly granted to `poly_app` is a reviewed choice and never a silent addition (S25).
  - The committed table exclusion list for the export is exactly `audit_event`, `membership`, `invitation`, `notification` and `app.job_grant`, each with its reason in the file. Any other entry needs my written ruling.
  Under (a), the `poly_purge`-policy list, the export would miss the raw imports, drafts and rules PRD line 159 requires, and a new table would be left out until someone wrote a purge policy for it. That fails the "silently left out" test I was asked to set.
  **Export and purge are not one list.** They may share one derivation function (the `entity_id` catalog read), but each has its own committed exclusion list, and a test pins the difference. The difference today: the purge keeps `audit_event` and deletes `membership`, `invitation`, `notification` and `app.job_grant`, which the export does not carry.
  A shared list would do one of two wrong things:
  - make the purge skip `membership`, `invitation`, `notification` and `app.job_grant`, leaving people and grants behind after the purge;
  - or make the export carry `app.job_grant` and the people tables.
  How the purge applies its list (policies, the zero-rows-remain assert) is POLY-114's.
- **A2 The four non-book tables.** The file holds none of `audit_event`, `membership`, `invitation` or `notification`.
  - `audit_event`: it survives purge, it names other members, and receipts are read in-app.
  - `membership`: people, not books. Actor ids in `journal_entry` stay as bare UUIDs.
  - `invitation`: third-party email addresses and the claim state.
  - `notification`: per-recipient. RLS would export only the caller's own rows, a partial table, which S26 forbids.
- **A3 (§6.4): the snapshot marker. S13 restated.** I do not accept lead (a), `xmin` against `pg_current_snapshot()`, without a measurement:
  - `xmin` is a 32-bit xid. Mapping it onto the `xid8` snapshot is ambiguous for a row older than 2^31 transactions, and a frozen row keeps its original `xmin`. Guard 4 would then misread an old row as written after the export (purge refused, which is safe) or a new row as old (purge allowed, which is unsafe).
  - It also scans every row of the entity at purge time.
  Recommend (b): a per-entity write sequence in a table no login role can write (`poly_owner`-owned, as `entity_journal_counter`), bumped by `AFTER INSERT OR UPDATE OR DELETE ... FOR EACH STATEMENT` triggers with transition tables, so a 500-row import bumps each entity once. The triggers are `ENABLE ALWAYS`, like the ledger's.
  A catalog test holds that every table in the export list carries the trigger. That makes (b) catalog-checked even though it is not catalog-free: a table added later fails CI until it has the trigger.
  The marker in the event is that sequence's value, read in the export's snapshot. Guard 4 is "the current value equals the marker" under the entity's `FOR UPDATE` lock.
  A delete need not be detected for guard 4's purpose (the export already holds the deleted row), but (b) catches it anyway.
  If the architect still rules (a), the ruling must carry a measurement on PG 17.12 that a frozen row and a row from before an epoch boundary are classified correctly. Otherwise it is `(unmeasured)` and cannot gate the build.
- **A4 (§6.5): R-1 and the owner email. S22 extended.** Required:
  - Every export writes, in the same transaction as `export.completed`, an outbox notice to **every owner** of the entity, the exporter included.
  - The notice carries the time, the journal number, the full `entry_hash`, `alg_version` and the file's SHA-256 (or "no posted entries"), and nothing else of the ledger: no amounts, payees or memos. The entity's name is allowed, because SECURITY permits it in the owners' mail.
  - The mail leaves the box when it is sent, without the owner doing anything. That is the R-1 reduction that does not depend on the owner keeping the file, and it also answers O6 (co-owners see an exfiltration-shaped action).
  - A failed send does not undo the export. It goes through the existing outbox and its alerts.
  What stays open is as S23, plus one more point: mail a box attacker suppresses at send time never leaves, so the owner's own kept file remains the stronger copy.
- **A5 (§6.6): the event at the end of the stream. S15 and S16 restated.** Accepted, with one change: step-up is checked **once**, at the begin, in the database, and **not again** at the end.
  - The begin definer runs the order S1 gives (lock, step-up, owner). It then records `(xid, user_id, entity_id)` in a table no login role can read or write, following `app.step_up_pending` (0019 line 59). It takes `pg_try_advisory_xact_lock` on the entity and refuses a second concurrent export (A7).
  - The end definer (`poly_govern`-owned) requires that row for `pg_current_xact_id()` and the caller, consumes it, reads the head and the marker itself, and accepts only `sha256` and `bytes` from web.
  - A second `step_up_fresh()` at the end would refuse a long export the user had legitimately begun. It would add nothing, because the begin row already proves the step-up within this transaction.
  - Dropped download: a stream error, a client abort or the duration cap rolls back, so no event and no mail. An event therefore means every byte was handed to the socket. It does not mean the client saved them. That residual is POLY-114's to show at the purge, which should show the receipt's SHA-256 and head. It is not a risk acceptance here.
- **A6 (§6.7): the receipt.** Accepted: the receipt is the `export.completed` row, with no new table (S14). The DTO's "file name" is the server-built name of S10, never user text.
- **A7 (§6.11): rate limits. S28 restated.**
  - `export`: 2 per account per minute and 6 per address, in `rate-limit.ts`.
  - One export in flight per entity, across processes, by the begin definer's `pg_try_advisory_xact_lock`. A refusal answers `429 too_many` with nothing written; in the database it is `RAISE EXCEPTION 'export_in_progress' USING ERRCODE = '55P03'`.
  - `export_recheck`: 10 per account per minute (the default).
  - The re-check definer recomputes up to the whole chain under the 60 s statement timeout.
  All four numbers are unmeasured. The ruling states them as written here, or gives a measured reason for others.
- **A8 (§6.8): the matrix pins.** My written ruling on a guard changing:
  - Two edits are allowed, and no others: `tests/db/matrix.test.ts` line 35's active-row count goes up by exactly one, with `export-books` added; line 99's fresh-probe list becomes exactly `[link-connection, export-books]`.
  - This widens what the test exercises, so it tightens, not loosens.
  - The `export-books` probe asserts viewer and manager refused with `not_found`/`P0001`, a non-stepped-up owner with `step_up_required`/`42501`, and a stepped-up owner allowed.
  - `purge-books` stays `db: false`.
  - Any other edit to `matrix.test.ts`, `definers.json` or `gate-check.sql` beyond adding the new definers by name comes to me first. I review those files at the build sha.
- **A9 (§6.3): the re-check.** The architect's lean (a), reading the header only, through a `poly_verify`-owned definer that recomputes the chain, is consistent with S19 to S21, on these conditions:
  - the entity comes from the route, never from the header;
  - the definer itself checks the lock and the owner role in S1's order and answers `not_found` otherwise;
  - it returns only the S21 result codes and the first breaking journal number;
  - a header whose `entity_id` differs from the route's answers `not_this_entity` before the definer runs.
  "Never parsed beyond the header" still needs S19's size cap. Over-cap is refused before any read: the header line is capped at 4 KiB, and the upload is refused above the export size cap the ruling states.
- **A10 (§6.2): format.** JSON Lines is fine by me, and S9 then does not apply. Per S8 and S22, every row of the chained tables must carry the exact fields `fields-v1.json` encodes.

## Addendum B: S13 against the architect's `xmin` paper

I read the paper at `.claude/worktrees/architect-110/temp/2026-12-08-architect-snapshot-marker.md`, and the lead's decision at 9eb6a881 (the write sequence).

- **B1 Where the paper corrects me.**
  - Deletes: S13.2's "or delete" is withdrawn, as A3 already said. A delete after the export leaves the kept file a superset of the books, so guard 4 need not see it.
  - Freezing: S13.3's concern is narrower than I wrote. Since PG 9.4 freezing keeps the raw `xmin`, so an ancient row can only read as new, which refuses the purge. A post-export row read as old would take about 2^31 xids inside the 24-hour window. As reasoning, that holds.
  - Subtransactions: comparing against the snapshot's `xmin`, never `pg_visible_in_snapshot`, is right. A subxid is assigned after its parent's xid, so it is never below the marker when its parent was in flight.
- **B2 What I would require to admit the `xmin` form.** It is admissible, but only if each of these is shown red on its fault first:
  - (a) a post-export insert, and a post-export update, refused;
  - (b) a write in a plpgsql `EXCEPTION` block (a subtransaction) whose parent commits after the export, refused. Fault: the guard uses `pg_visible_in_snapshot`;
  - (c) a post-export insert, then `VACUUM (FREEZE)` on that table, then purge: refused. This test measures the claim the whole form rests on, that freezing keeps the raw `xmin`. Fault: compare a planted xmin of `2` (FrozenTransactionId);
  - (d) `VACUUM (FREEZE)` on the entity's tables before the export, then export and purge: allowed;
  - (e) a post-export delete: allowed;
  - (f) the marker taken under `READ COMMITTED`, or before the export's first read, is refused by the end definer.
  Without (c), the form is `(unmeasured)` and cannot gate a build.
- **B3 Which one stands.** S13, as amended by A3 and B1, admits either form: the write sequence, or `xmin` with B2's tests. The lead has decided the write sequence (9eb6a881). I do not reopen that:
  - it rests on no PostgreSQL internals;
  - its one failure mode, a table without the trigger, is caught by a catalog test.
  The `xmin` form's advantages, no trigger on the write paths and catalog-free, are real but are not security advantages.
- **B4 Conditions on the write sequence, either form aside.**
  - The sequence table has an `entity_id` column, so A1's derivation finds it. It goes on the export exclusion list, with the reason "the guard's own counter". That makes the list exactly six entries; this is my written ruling adding it. The purge deletes it.
  - The rows the export itself writes (the `export.completed` event, A4's outbox rows) must not bump the sequence. `audit_event` and `app.mail_outbox` are not on the export list (`mail_outbox` has no `entity_id`), so they carry no trigger. A test exports, then runs guard 4's comparison at once, and it passes.
  - The bump triggers are `ENABLE ALWAYS`, owned by `poly_owner`, and the bump is the only writer of the sequence. A test shows `poly_app`, `poly_worker` and `poly_govern` refused on INSERT, UPDATE and DELETE.
  - A worker write after the export bumps the sequence and refuses the purge: an import poll, or `provider_connection.link_health`. This is fail-closed and correct; the owner exports again. A test covers the import case.
  - The catalog test: the set of tables carrying the bump trigger equals the export list, both ways. A table on the export list with no trigger fails, and so does a trigger on a table off the list.

## Addendum C: the owners' email, P1, P2 and TRUNCATE

Not carried from my early read of the architect's draft: everything on the write log (its restore hole, grants and prune predicate) and P3 (trigger mode `O`). The lead withdrew both; the marker is A3's write sequence, with ENABLE ALWAYS triggers.

- **C1 The exporter's name in the owners' email (A4).** It is allowed, as the display name only:
  - Never the email address, the user id, or any session or device detail.
  - The worker reads it from `user.name` when it sends the mail, never from web or the outbox payload.
  - It goes in the body only, never in the Subject or From.
  - It is HTML-escaped, with control characters (U+0000 to U+001F, U+007F) and bidi characters (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F) stripped, and capped at 64 characters with `…`.
  - An empty or all-stripped name reads `An owner`. The exporter's own copy says `You` in place of the name.
  - Test: a name of `Mallory\r\nBcc: x@example.com` + U+202E + `<b>x</b>` (CR and LF written here as \r\n) gives a body with the escaped, stripped text, and a Subject and headers identical to a plain name's. Red first: name unescaped, or put in the Subject.
- **C2 (P1) No per-table counts in the event.** S14's counts are withdrawn. The payload is `sha256`, `bytes`, `format_version`, the marker and `head` (or null). The counts in the file's header line are computed by the server from the rows it wrote, and the SHA-256 covers them.
- **C3 (P2) Build first, then send.** The whole file is built at database speed before the first byte, under four conditions:
  1. **One wall clock.** A 120 s cap `(unmeasured)` runs from `begin_export` to COMMIT, enforced by web, which cancels the backend and rolls back. `statement_timeout` and `idle_in_transaction_session_timeout` do not bound the total. Test: a slow read and a slow consumer each hit the cap, and neither leaves an event or a mail.
  2. **Size checked while building.** The build stops once the buffer passes 64 MiB `(unmeasured)` and answers `422 export_too_large`, before any byte is sent and before any event. Test: a fixture just over the cap is refused, with no event and no mail.
  3. **Concurrency per process.** A limit on concurrent exports per web process (recommend 2, unmeasured); above it, `429 too_many` with nothing written. This is in addition to A7's per-entity lock and per-account rate.
  4. **No leftover buffer.** The buffer is dropped on every exit path (commit, rollback, cancel, cap) and never reaches disk (S11).
  qa reports one export's time and peak memory at the largest fixture at the red gate. Either within 50% of its cap goes to the lead before the build gate.
- **C4 TRUNCATE.** The bump triggers fire on INSERT, UPDATE and DELETE, and row triggers never fire on TRUNCATE. So a TRUNCATE would empty a table without moving the sequence. A catalog test holds that no role but `poly_owner` and the superuser holds TRUNCATE on any exported table or on the sequence table. Red first: grant TRUNCATE on one exported table to `poly_app`.
- **C5 Restore.** The sequence table is in the `pg_dump` (it is not excluded from the backup), so a dump restore keeps each entity's value, and a write after the restore bumps it and refuses guard 4. The test is one of these two:
  - dump, restore, write and check guard 4, in qa's container slot;
  - or the drill's restored copy shows the sequence rows equal to the source's.

## Addendum D: the ruling's Addendum 1, items 8 to 10

Items 8 to 10 of the ruling's Addendum 1 (319a21b4) are carried.

- **D1 (item 10: three statement triggers per exported table, `_95_write_seq_ins`, `_upd` and `_del`).** The catalog test pins, for each trigger:
  - its name;
  - `tgenabled = 'A'`;
  - its function;
  - its `pg_trigger.tgtype`: AFTER, FOR EACH STATEMENT, and exactly the one event matching its suffix (INSERT for `_ins`, UPDATE for `_upd`, DELETE for `_del`).
  The set of (table, suffix) pairs equals the export list × {ins, upd, del}, both ways.
  Red first: a `_del` trigger created `AFTER UPDATE` fails the test.
- **D2 (item 9) carries my RV2 condition.** The page shows `#done` only when the receipt's time equals the header's `exported_at`, and its `bytes` equals the byte count received. Both times are the export transaction's `now()`, in one UTC text form, compared as strings. Otherwise it shows `#dropped`.
  Red test: export twice with no change between, fail the second export's commit, and the page shows `#dropped`, not the first export's receipt.

## Addendum E: the exporter's name in a plain-text mail (C1 amended)

The owners' mail is plain text only. For a plain-text body, C1's HTML-escaping is withdrawn: it would show `&amp;` and `&lt;` to the reader and protect nothing. The protection comes from four things:
- the definer strips control characters (U+0000 to U+001F, U+007F) and bidi characters (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F);
- the 64-character cap with `…`;
- the name goes in the body only, never in the Subject, From or any other header;
- `An owner` replaces an empty or all-stripped name, and `You` the exporter's own.

Conditions:
- **E1.** The mail has a single `text/plain; charset=utf-8` part. A test asserts the Content-Type and that no `text/html` part exists. If an HTML part is ever added, HTML-escaping of the name in that part is required again (C1 as first written), with its own test.
- **E2, the expected text for C1's planted name.**
  - The name is `Mallory` + CR + LF + `Bcc: x@example.com` + U+202E + `<b>x</b>`.
  - The name in the body is exactly `MalloryBcc: x@example.com<b>x</b>` (33 characters): CR, LF and U+202E removed, nothing escaped.
  - The Subject and every header are byte-identical to those of a mail for the plain name `Mallory`.
  - Red first: the stripping removed from the definer, or the name placed in the Subject.

## Addendum F: the matrix pin and the two new `app` tables (A8 extended)

Precedent: `app.step_up_pending`, the begin/complete binding table of step-up, is an **unlisted** entry with a no-privilege cover test. It is not a listed table of any row. `app.export_begun` is the same kind of table, and `app.entity_write_seq` is like it: no login role holds any privilege on either. All of their grants go to NOLOGIN roles (B4: `poly_journal`, `poly_govern`, `poly_purge`; R5.2: `poly_govern` only). So:

- **F1. `app.export_begun` is not a listed table of `export-books`.**
  - A row's `tables` names the relations whose policies enforce that action for a role. `export_begun` enforces nothing for any role; it is the definer's own bookkeeping.
  - `export-books.tables` stays `[]`. The row is made active by its probe on `app.begin_export` (R5.6).
  - If the matrix tooling cannot mark a row active without a listed table, that comes back to me. `export_begun` is not listed to get round it.
- **F2. Both tables become `unlisted` entries in `packages/tenancy/permission-matrix.json`**, with these reasons:
  - `app.entity_write_seq`: "not role-scoped: no login role holds any privilege on it; written only by app.bump_write_seq (poly_journal) and the entity-row trigger, read by begin_export (poly_govern), deleted only by the purge (poly_purge); covered by tests/db/export-seq.test.ts (POLY-110 B4)".
  - `app.export_begun`: "not role-scoped: no login role holds any privilege on it; written and consumed only by begin_export and complete_export (poly_govern); covered by tests/db/export-seq.test.ts (POLY-110 R5.2)".
  - qa may use another file name; the reason must then name the real one.
- **F3. The exact edits qa may make to `tests/db/matrix.test.ts`**, in addition to A8's two (line 35's count rising by exactly two, and line 99's list), and no others:
  1. Line 52's sorted unlisted list gains exactly `'app.entity_write_seq'` and `'app.export_begun'`, each in its sorted place.
  2. The `COVER` map gains exactly two entries, both pointing at one no-privilege test whose title is exactly `no login role holds any privilege on app.entity_write_seq or app.export_begun`:
     ```
     'app.entity_write_seq': { file: '<the test file>', needle: () => 'no login role holds any privilege on app.entity_write_seq or app.export_begun', why: 'the no-privilege test in <the test file> (POLY-110 B4)' },
     'app.export_begun': { file: '<the test file>', needle: () => 'no login role holds any privilege on app.entity_write_seq or app.export_begun', why: 'the no-privilege test in <the test file> (POLY-110 R5.2)' },
     ```
  So A8 as extended allows four edits: line 35, line 99, line 52 and the `COVER` map.
- **F4. The cover test.**
  - For each runtime login role, taken as the same set the existing no-privilege tests use (for example the six of `sign-in-record.test.ts`), and each of SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER on both tables: `has_table_privilege` is false, and an attempted SELECT, INSERT, UPDATE and DELETE as `poly_app` and `poly_worker` is refused with `42501`.
  - Red first: grant SELECT on `app.export_begun` to `poly_app`.
  - B4's refusal tests may be this same test.

## Addendum G: matrix harness, and the pins 0044 turns red

Read against backend's baseline list (`backend-110` worktree `temp/baseline-db-run.md`, tip ddff8805). Every existing active matrix row probes table DML. `export-books` and `recheck-books` are the first rows whose probe calls a definer.

- **G1. `validate()` (tests/db/helpers/matrix.ts line 45): an explicit field, not a looser rule.**
  - A row may carry `"definer": "<schema.function>"`.
  - The rule becomes: `tables` is empty exactly when `db` is false **or** `definer` is set.
  - A row with `definer` must have `db: true`, a non-null `probe`, and every probe entry's `sql` must call that function. Each probe entry's `table` field names the function (for example `app.begin_export`).
  - `export-books` gets `"definer": "app.begin_export"`, and `recheck-books` gets `"definer": "app.recheck_export"`. Both keep `tables: []` (F1).
  - Rows without `definer` keep today's rule unchanged.
  - Canaries, red first in the validate test: `db: true` with `tables: []` and no `definer` is refused; a `definer` row whose probe calls another function is refused; a `definer` on a `db: false` row is refused.
- **G2. Denials by a definer's `not_found`: SQLSTATE and message, never a bare code.**
  - `Outcome` gains `message: string | null`.
  - A denial is any of:
    - `42501` (any message, as today);
    - `23514` (as today);
    - `P0001` **with the message exactly `not_found`**.
  - `P0001` with any other message is not a denial; it is reported as an unexpected error.
  - For `export-books`, the not-stepped-up owner's `42501` must carry the message `step_up_required`. That is asserted in the row's own fresh-probe test, not by `DENY_ERRORS`.
  - Canary, red first: a probe whose function raises `P0001 'boom'` for the viewer is reported as "not a denial".
- **G3. The exact-set pins 0044 turns red.**
  - qa may amend a pin only where its was → now **adds** objects from the list below and nothing else.
  - A removal, a changed owner, a changed `search_path`, a grant to a login role not listed, or any object not on the list comes to me with its was → now before the edit.

  The list, from R4, R5, Addendum 1 and Addendum F:
  - **Functions:**
    - `app.bump_write_seq` (owner `poly_journal`);
    - the entity-row trigger function that creates the sequence row;
    - `app.begin_export`, `app.complete_export` and `app.export_mail_actor` (owner `poly_govern`);
    - `app.recheck_export` (owner `poly_verify`).
    - Each has `search_path = ''`.
  - **EXECUTE:**
    - `poly_app` on `begin_export`, `complete_export` and `recheck_export`;
    - `poly_worker` on `export_mail_actor`;
    - `poly_verify` on `app.member_role` and `app.seat_locked(uuid, uuid)`. This one is called for by R5.5, which I accepted at the review, so the definer can run S1's order. No other new EXECUTE for `poly_verify`.
  - **Tables:** `app.entity_write_seq` and `app.export_begun`, each with RLS **enabled and forced** (C-13's catalog pin, `02_rls_catalog`, must show both).
  - **Grants, all to NOLOGIN roles:**
    - `entity_write_seq`: `poly_journal` SELECT and UPDATE(seq); `poly_govern` SELECT; `poly_purge` SELECT and DELETE (B4).
    - `export_begun`: `poly_govern` only.
    - `poly_govern`: column SELECT on `entity_journal_counter (entity_id, head_number)` and `journal_chain (entity_id, journal_number, entry_hash, alg_version)` (RV4).
    - Any grant `export_mail_actor` needs on `user` or `app.mail_outbox`, named column by column. It must not include `user.email`.
  - **Policies:** role-targeted only, to the roles above. None `TO poly_app` or any other login role.
  - **Triggers:**
    - the 42 `_95_write_seq_{ins,upd,del}` (D1);
    - the entity-row trigger;
    - a refusing `BEFORE TRUNCATE` on `app.entity_write_seq` (C4).
    - The count in the drill list (98 or 100) is the architect's to rule. It is set equal to the catalog, as `drill-trigger-list.test.ts` already holds.

  Of backend's list, the items consistent with this:
  - second-step-gates N1;
  - offers (the `poly_verify` EXECUTE);
  - the trigger and grant pins in ledger-chain-grants, posting-schema, ledger-append-only, custodial-tables and ledger-numbering;
  - drill-trigger-list;
  - matrix.test under A8 and F3.
  Approval for second-step-reset, sign-in-controls-pins and the five pgTAP snapshots waits for their exact was → now: an object from a migration of the auth path changing there would not be on the list.

## Addendum H: how complete_export reads the entity's owners (replaces my one-line acceptance)

The policy as built, `membership_govern_owner_read … FOR SELECT TO poly_govern USING (role = 'owner')`, is refused. It gives every `poly_govern` definer every owner row of every entity, with no marker and no entity binding. That is the widening AD(a) and AD(c) in `tests/db/role-raise-refusal.test.ts` exist to stop. My earlier line accepted a description, not this text.

- **H1. The form.** One added permissive policy, bound to an export the marker user began, in this transaction, on that entity:
  ```sql
  CREATE POLICY membership_govern_export_owners ON public.membership FOR SELECT TO poly_govern
    USING (role = 'owner' AND EXISTS (
      SELECT 1 FROM app.export_begun b
       WHERE b.xid = pg_catalog.pg_current_xact_id_if_assigned()
         AND b.entity_id = membership.entity_id
         AND b.user_id = app.current_user_id()));
  ```
  What it means:
  - The policy admits rows only while an `export_begun` row exists, and that row exists only after `begin_export` has passed S1's lock, step-up and owner checks.
  - It admits only owner rows of that one entity, in the transaction that began the export.
  - `pg_current_xact_id_if_assigned()` assigns no xid in a read-only transaction.
  - `complete_export` reads the owners **before** it consumes its `export_begun` row. The existing `membership_govern_own_read` is unchanged.
  - The column grant stays exactly SELECT (entity_id, user_id, role).
- **H2. AD(a) as amended.** The two existing cases stay as written and must still pass: with marker U and no export begun, only U's row; with no marker, no row. Add three cases, each red first on the as-built policy:
  1. Marker U, who owns entity E, has begun an export of E in this transaction (through `app.begin_export` with a step-up stamp). The read for E returns U's own rows plus E's owner rows, and none of E's viewer or manager rows.
  2. In that same transaction, the read for another entity F, where U is not a member, returns no row.
  3. An `export_begun` row for E from another transaction (committed by a test fixture as superuser), with marker U in a new transaction, gives U's own rows only.
- **H3. AD(c) as amended.** The catalog query returns exactly two rows, ordered by `policyname`:
  - `membership_govern_export_owners`: `SELECT`, `PERMISSIVE`, `{poly_govern}`, and a qual that contains each of `(role = 'owner'::text)`, `app.export_begun`, `pg_current_xact_id_if_assigned()`, `membership.entity_id` and `app.current_user_id()`, asserted as substrings of `pg_policies.qual`;
  - `membership_govern_own_read`: `SELECT`, `PERMISSIVE`, `{poly_govern}`, `(user_id = app.current_user_id())`, exactly as today.
  The test title becomes "exactly two policies let poly_govern read membership: its own rows, and the owners of an entity it began exporting in this transaction [red if: a third read policy exists, or either predicate is wider]". AD(c)'s column-privilege case and the AD6 case stay unchanged.
- **H4. G3's list.** H1's policy replaces the "poly_govern may read owner membership" item. Nothing else on `membership` changes.

## Addendum I: no begun export survives a commit (the condition on `for_entity`)

Renaming `app.export_begun`'s entity column to `for_entity` takes the table out of the catalog-derived export and purge lists. That is accepted on one condition: no `export_begun` row ever outlives its transaction, so neither the export nor the purge has a row to cover. The database enforces this at COMMIT.

- **I1. The form.**
  ```sql
  CREATE FUNCTION app.refuse_open_export() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $fn$
    BEGIN
      IF EXISTS (SELECT 1 FROM app.export_begun b WHERE b.xid = NEW.xid) THEN
        RAISE EXCEPTION 'export_not_completed' USING ERRCODE = '55000';
      END IF;
      RETURN NULL;
    END
    $fn$;
  CREATE CONSTRAINT TRIGGER export_begun_90_completed_by_commit
    AFTER INSERT ON app.export_begun
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION app.refuse_open_export();
  ```
  - The function is owned by `poly_govern`, the only role holding privileges on `export_begun`. No login role may EXECUTE it.
  - The trigger is enabled `O` (origin) and stays off the drill list. Only a superuser can set `session_replication_role`, and a superuser could drop the trigger anyway. No restore carries `export_begun` rows or runs `begin_export`. `LEDGER_TRIGGERS` stays at 100.
  - SQLSTATE `55000` (object_not_in_prerequisite_state), message exactly `export_not_completed`.
  - `SET CONSTRAINTS ALL IMMEDIATE` makes it fire at the insert, while the row exists, so `begin_export` fails. That fails closed, and is accepted.
- **I2. Red test**, in qa's export-definer file. As a stepped-up owner: `begin_export(E)`, then COMMIT with no `complete_export`. The COMMIT is refused with `55000` / `export_not_completed`, and `SELECT count(*) FROM app.export_begun` as superuser is 0.
  - Red first: drop the trigger, and the COMMIT succeeds with one row left.
  - Positive case: `begin_export`, `complete_export`, COMMIT succeeds, and the count is 0.
- **I3. The web route's refusal paths.**
  - `422 export_too_large`, `429 too_many` (the limiter and `55P03`), a dropped download, the 120 s cap and any thrown error all end in ROLLBACK, never COMMIT, so the trigger never fires on them.
  - No path needs its own new test. Each existing test for those paths (C3, S16, A7) adds one assertion: zero `export_begun` rows and zero `export.completed` events afterwards.
  - The trigger's real value is the path nobody intended: a handler that catches a refusal inside `withSession` and returns normally, so the wrapper COMMITs. That now fails with `export_not_completed` instead of leaving a begun row. I2 covers it.
- **I4. G3's list** gains `app.refuse_open_export` (owner `poly_govern`, `search_path = ''`) and `export_begun_90_completed_by_commit`.
- **I5. Mode.** As I1 states, with the architect's concurrence: `O`, off the drill list.
- **I6. AD(a)'s direct-insert fixture (qa, 3a22a964): accepted, with two conditions.**
  - AD(a) tests the policy's predicate, not how a row gets into `export_begun`. So a row planted by direct insert (`xid`, `user_id`, `for_entity`, `marker`) is the right fixture there, H2.1 included.
  - Condition 1: the real path keeps its own check in `export-definers.test.ts`. After `begin_export` and `complete_export` at REPEATABLE READ, the mail rows go to exactly E's owners: none of its viewers or managers, and no owner of another entity. If that test exists, it carries H2.1 through `begin_export`. If not, qa adds it.
  - Condition 2, the commit guard: every transaction that plants an `export_begun` row must end in ROLLBACK. With I1 in place, a fixture that commits one is refused with `export_not_completed`. No fixture disables or drops the trigger, or uses replica mode, to get round that.
  - H2.3 ("another transaction's begun row") is therefore planted in the same rolled-back transaction, with an `xid` value that is not `pg_current_xact_id()`, for example `pg_current_xact_id()::text::bigint + 1000` cast back to `xid8`. That checks the policy's xid binding without a committed row.
  - qa's fourth case, a row begun by another user that widens nothing, is accepted.

## Addendum J: the held items and the remaining pins (qa's pin-amendments.md @ d81a2805, read against 0044 on origin)

- **J1. `poly_verify` SELECT on `app.tx_identity`, and EXECUTE on `app.current_user_id()`: approved.**
  - 0044 line 328 changes only the `TO` list of `tx_identity_own`. Its predicate is still 0011's own-transaction `USING (xid = pg_catalog.pg_current_xact_id_if_assigned())`, so `poly_verify` reads only its own transaction's marker.
  - It needs this because `recheck_export` calls `app.current_user_id()` as its owner.
  - The amended 07_identity_marker ACL (ten roles to eleven, `+ poly_verify:SELECT`) and the ledger-chain-grants `poly_verify` snapshot are approved.
  - Condition: the pgTAP case that pins `tx_identity_own` also pins its qual, unchanged, so a later edit cannot widen it.
- **J2. `poly_journal` INSERT on `app.entity_write_seq`, with `entity_write_seq_journal_insert … WITH CHECK (seq = 0)`: approved.**
  - The entity-row trigger (`create_write_seq`) and the backfill need it.
  - An insert can only create a row at 0. The primary key stops a second row for an entity, so the INSERT cannot reset an existing sequence.
  - G3's list gains it. The posting-schema line is approved as received.
  - Red test, if not already present: as `poly_journal`, inserting `seq = 5` is refused by the policy, and inserting a second row for an existing entity fails on the primary key.
  - **Recommendation for POLY-114, not gating here.** `entity_write_seq_journal_update … WITH CHECK (true)` lets any `poly_journal` definer set `seq` to any value, including back down to an old marker. None does. When guard 4 is built, add a forward-only check (a BEFORE UPDATE trigger refusing `NEW.seq <= OLD.seq`). I note it there, through the lead.
- **J3. `begin_export` reading `transaction_isolation`: approved.**
  - It is a built-in, server-set read that S12 and R5.3 require (`export_needs_snapshot`).
  - The pgTAP 12 pin exists to stop a function trusting a setting the session controls, as a custom GUC would be. `transaction_isolation` is set by `BEGIN ISOLATION LEVEL` and cannot carry an identity or a grant.
  - The pin gains exactly `app.begin_export → transaction_isolation` and nothing else.
- **J4. The pgTAP snapshots and pins: approved exactly as qa received them**, each adding only objects on G3 (as extended by H, I, J1 and J2):
  - 04_tenancy: BEFORE TRUNCATE count 36 → 38 (`entity_write_seq_91_no_truncate` and `export_begun`'s no-truncate), and `seat_locked` EXECUTE `+ poly_verify`;
  - 07_identity_marker: J1;
  - 11_poly_app_grants and `sign-in-controls-pins`: `poly_app` EXECUTE `+ begin_export(uuid)`, `complete_export(uuid,text,bigint)`, `recheck_export(uuid,bigint,text)`;
  - 12_sign_in_controls: J3, plus the same `poly_app`/`poly_govern` routine and column additions as 11 and second-step-reset;
  - 15_ledger_chain: `+ journal_chain_95_write_seq_{ins,upd,del}`;
  - `second-step-reset` R9 snapshot, privileges added:
    - `poly_govern`: SELECT `entity_journal_counter.{entity_id,head_number}` and `journal_chain.{alg_version,entity_id,entry_hash,journal_number}`; EXECUTE `begin_export`, `complete_export`, `export_mail_actor` and `refuse_open_export` (all owned by it); SELECT `app.entity_write_seq`; DELETE, INSERT and SELECT on `app.export_begun`;
    - `poly_worker`: EXECUTE `export_mail_actor`.
  - Anything else in a received value that is not in this list comes back to me before the commit.
  - The 02_rls_catalog fix, where `export_begun` takes a uuid primary key with `xid` UNIQUE so that it needs no exemption, is better than an exemption and is approved. The I1 function still keys on `xid`.
- **J5. The temporary EXECUTE for `poly_owner` (0044 lines 69 and 148, and 183 and 188): approved.**
  - CREATE TRIGGER needs EXECUTE for its creator. Each grant is revoked by the function's owner in the same migration, and `poly_owner` is NOLOGIN.
  - Condition: a catalog test that, after migrating, the ACLs of `app.create_write_seq`, `app.bump_write_seq` and `app.refuse_open_export` hold exactly their owner, with no `poly_owner`, no PUBLIC and no login role. Red first: drop one REVOKE.
