---
kind: review
issue: POLY-191
sub-issue: POLY-191b
author: seceng
base: b77c90a8
---
# POLY-191 security conditions (before the ruling)

Read at b77c90a8: POLY-191, POLY-191b, the standing brief; ARCH §3.2 (two-way link, actor, journal ID), §3.2a (G1 to G7), the `draft`/`rule` row of the data table; SECURITY §4.2, §4.2.1, §4.4, R-2, C-41; migrations 0033 to 0038; `packages/import/src/ingest.ts`; `apps/worker/src/jobs/import-poll.ts`; `apps/web/src/lib/api/schemas.ts`; the POLY-64 conditions.

The ruling cites these by number (D1…). A condition the ruling does not adopt, or adopts with other text, comes back to me through the lead before the build. Error texts below are the test's expected texts unless the ruling names others; a ruling that renames one names the new text exactly, and the test takes the ruling's text. Questions Q1 to Q4 at the end go to the Principal; nothing that depends on one is built before it is answered.

Convention: "refused with `X` (SQLSTATE)" means the test asserts both the SQLSTATE and the exact message. Every refusal test has a positive case beside it (the same statement on a row the guard lets through succeeds).

## 1. Roles: who does what

- **D1. Confirm runs as `poly_app` under a `session` marker** (`withSession`), as a member holding manager or owner. It posts through `@poly/ledger` only; `journal_entry_stamp` already refuses any other marker kind (`journal entries need a signed-in user`, 42501) and forces `actor_kind = 'user'`. No definer posts, and no code path in `packages/posting` opens a transaction with any other role.
- **D2. The worker's reach.** Whether this loop widens it is Q1. Until Q1 is answered, the build assumes option A: **no new grant, policy or definer names `poly_worker`**, R-2 and §4.4 stay as written, and the draft step runs in `web` under a manager's session. If the Principal picks option B, D2b replaces this condition word for word.
  - **D2b (only if Q1 = B).** `poly_worker` gains `INSERT (entity_id, raw_transaction_id)` on `draft` and nothing else: no SELECT, UPDATE or DELETE on `draft`, no grant on `rule`, `ledger_account`, `custodial_account`, `journal_entry` or `journal_line`. One policy `draft_worker_insert … FOR INSERT TO poly_worker WITH CHECK (entity_id = app.job_entity_id() AND app.has_role(entity_id, 'manager') AND EXISTS (SELECT 1 FROM public.raw_transaction r WHERE r.entity_id = draft.entity_id AND r.id = draft.raw_transaction_id AND r.connection_id = app.job_connection_id() AND r.status = 'draft'))`. The insert uses `ON CONFLICT DO NOTHING` (needs no SELECT). Every other draft column takes its default; the proposal columns are NULL. The pgTAP pin over `pg_policies` for `poly_worker` (keyed on the job's entity) is extended to `draft`, not loosened.
- **D3. No auto-post.** No grant or policy lets `poly_worker` INSERT `journal_entry` or `journal_line` in this loop. `actor_kind` stays `'user'` on every entry. If the `rule` table carries an `auto_post` column at all, it is `boolean NOT NULL DEFAULT false CHECK (auto_post = false)`, no login role holds INSERT or UPDATE on it, and `auto_post_by_user_id` does not exist yet. (Preferred: the column is absent until the auto-post issue.)
- **D4. Raw rows flip only by trigger.** `poly_app` gains **no** UPDATE or DELETE privilege on `raw_transaction` or `raw_transaction_payload`. The flip to `posted` is done by an AFTER UPDATE OF `entry_id` trigger on `draft`, `SECURITY DEFINER`, `SET search_path = ''`, owned by a NOLOGIN NOBYPASSRLS role (`poly_journal` or one the ruling names), which holds `UPDATE (status)` on `raw_transaction` through a policy `TO <that role>` only. EXECUTE is revoked from PUBLIC; the function is attached only to `draft` (pgTAP: `pg_trigger.tgfoid` → `tgrelid`), and a direct call fails.
- **D5. Raw row change guard.** A BEFORE UPDATE trigger on `raw_transaction`, ENABLE ALWAYS, refuses any update that changes a column other than `status`, or changes `status` other than `'draft'` → `'posted'`: refused with `a raw transaction changes only from draft to posted` (42501). It runs after the existing `raw_transaction_90_frozen` in name order or is merged into it; either way a posted row still answers `a posted raw transaction is frozen` (42501).
- **D6. New tables are born forced.** `draft` and `rule`: RLS enabled and forced in the migration that creates them, `REVOKE ALL … FROM PUBLIC`, TRUNCATE refused by `app.refuse_truncate()` (ENABLE ALWAYS), as the import tables of 0037/0038.
- **D7. Purge.** `draft` and `rule` join whatever purge path the import tables get. The import tables have none today (`raw_transaction_90_frozen` refuses a purge's DELETE of a posted row); that gap is pre-existing and is the lead's to file, not this loop's to build. This loop adds no `poly_purge` exception that the import tables lack.

## 2. Gates the database re-checks at commit

ARCH §3.2a names G1, G2, G4, G5 as database-checked; D12 adds G3 (Q3). Each check holds with the app's gate code deleted, and with `session_replication_role = replica` (ENABLE ALWAYS on every trigger below).

- **D8. G1, unchanged.** `check_entry_balanced` stays as built: `journal entry % has fewer than two lines` / `journal entry % is not balanced` (23514). The ruling does not alter it.
- **D9. G2.** Every account a draft or rule names is a composite FK `(entity_id, <account>_id)` → `ledger_account (entity_id, id)`; `draft (entity_id, raw_transaction_id)` → `raw_transaction (entity_id, id)`; `draft (entity_id, entry_id)` → `journal_entry (entity_id, id)`; `rule (entity_id, provider_account_id)` → `provider_account` when the rule names one. A draft of entity A cannot link an entry of entity B (FK violation 23503).
- **D10. G4, linked.** One draft per raw row: `UNIQUE (raw_transaction_id)`. `draft.entry_id` is NULL until confirm. A deferred constraint trigger (DEFERRABLE INITIALLY DEFERRED, ENABLE ALWAYS, definer) on `journal_entry` insert and on `draft` update of `entry_id` refuses at commit:
  - an entry whose `source_ref` is the import marker and that has no linked draft: `journal entry % is linked to no draft` (23514). A manual entry therefore cannot pose as imported.
  - an entry with a linked draft whose `source_ref` is not the import marker: `journal entry % links drafts but is not marked imported` (23514).
  - a raw row in status `posted` with no draft whose `entry_id` is set: `raw transaction % is posted without an entry` (23514). (Reachable as the table owner; the test does it that way, with triggers enabled.)
  The import marker is one fixed literal the ruling names (for example `import`), and carries no payee, memo or provider text.
- **D11. Link only to a new entry.** A BEFORE UPDATE trigger on `draft` (ENABLE ALWAYS) refuses setting `entry_id` to an entry whose `created_txid` is not `pg_current_xact_id()`: `draft % can only link an entry of its own transaction` (42501). Without it, linking a draft to an old entry would skip G5, which fires on the entry's insert.
- **D12. G5 and G3, the custodial leg (with Q3).** A deferred constraint trigger (ENABLE ALWAYS, definer, reading through no RLS filter) on `journal_entry` insert, for an entry that has linked drafts, reads the consumed raw rows **from `raw_transaction`, never from the draft's proposal or the request**, and refuses at commit:
  - a consumed raw row whose `provider_account.custodial_account_id` is NULL: `raw transaction % has no custodial account` (23514);
  - for each custodial account touched, the sum of the entry's `native_amount` on that custodial's cash ledger account (the liability account for a credit card; the ruling names the exact lookup from `ledger_account.custodial_account_id`) differs from the sum of those raw rows' `amount`, or the line currency differs from the rows' currency: `journal entry % custodial leg does not match its raw transactions` (23514). Sign is compared, not magnitude alone.
  - (Q3) any consumed raw row's `posted_date` differs from the entry's `posting_date`: `journal entry % date differs from its raw transactions` (23514).
- **D13. G6.** Draft INSERT/UPDATE and rule INSERT/UPDATE/DELETE policies are `TO poly_app … app.has_role(entity_id, 'manager')`; the journal policies and stamp are unchanged. A viewer's confirm writes 0 rows and is refused by the database with the app's role check removed.
- **D14. Frozen draft.** A BEFORE UPDATE OR DELETE trigger on `draft` (ENABLE ALWAYS) refuses any change to a draft whose `OLD.entry_id IS NOT NULL`: `a posted draft is frozen` (42501). With D11 and the raw frozen trigger, a second confirm of the same draft fails three ways; each guard gets an isolating test (D33).
- **D15. Frozen raw row, as built.** `raw_transaction_90_frozen` stays: UPDATE and DELETE of a posted row are refused with `a posted raw transaction is frozen` (42501), for every role. The test runs as the table owner (as `poly_app` the privilege error, also 42501, would hide the trigger) and asserts the message.
- **D16. Actor on drafts.** `draft.actor_kind`/`actor_id` (PRD "actor on every draft row") are NOT NULL and forced on INSERT and UPDATE by a BEFORE trigger from `app.tx_identity`, as `journal_entry_stamp` does: `session` → `user` and the session user; (Q1 = B only) `system:import_poll` → `system` and the linker. `poly_app` holds no grant on either column; a caller-supplied value is overwritten.

## 3. Row-level security and what a viewer reads

- **D17. Draft policies.** SELECT: `entity_id = any ((SELECT app.visible_entities())::uuid[])` (viewer and up). INSERT and UPDATE: manager. **No DELETE grant** to any login role this loop (dismissing a draft is not in scope; a scope change brings it back to me).
- **D18. Column grants on `draft` for `poly_app`.** INSERT only `(entity_id, raw_transaction_id)` plus the proposal columns; UPDATE only the proposal columns and `entry_id`. Never `actor_kind`, `actor_id`, `raw_transaction_id`, `entity_id` on UPDATE, or any timestamp the trigger sets.
- **D19. Rule policies.** SELECT viewer and up (a viewer sees which rule pre-filled a draft). INSERT, UPDATE, DELETE manager. A rule's DELETE is allowed (it has no posted state); its audit event (D29) survives it.
- **D20. No payload in a draft.** No `draft` or `rule` column is copied from `raw_transaction_payload`. A draft's display fields (date, payee, memo, amount, currency, account name and last-4) are read by join from `raw_transaction` and `provider_account`, which viewers already read; no draft column stores a copy of the payload or any `jsonb` derived from it. No view, function or definer added in this loop reads `raw_transaction_payload`.
- **D21. Payload off the wire.** No route, load function or API response in this loop selects `raw_transaction_payload` for any role (Q4: stronger form). The viewer test seeds a canary string in the payload only and asserts it is absent from the drafts API body and the rendered page, for viewer **and** manager.
- **D22. Proposal shape.** If the draft carries proposed lines as `jsonb`, a CHECK bounds it: `jsonb_typeof = 'array'`, at most 50 elements, `pg_column_size ≤ 16384`. The custodial leg is not in the proposal at all (it is derived from the raw rows at confirm, D12), so no request can propose it.

## 4. Permission matrix (SECURITY §4.2.1)

- **D23. The rows I expect after this loop** (I edit SECURITY after the ruling):
  - Read drafts: viewer ✓, manager ✓, owner ✓ (row 1, unchanged). Read rules: viewer ✓ (added to row 1).
  - Read raw payload: ✗ / ✓ / ✓ in the database (unchanged); the note adds that no screen ships it in this loop (Q4).
  - Create or edit a draft; confirm a draft (post): ✗ / ✓ / ✓, **no step-up**. "Delete a draft" is struck from the row for this loop (D17).
  - Create, edit or delete a rule (no auto-post): ✗ / ✓ / ✓, **no step-up**, audit event (D29).
  - Rule auto-post opt-in: unchanged, marked not built.
- **D24. Step-up.** None of confirm, draft edit or rule edit needs step-up. Reason: each is a daily action, a wrong post is corrected by Correct entry and stays on the record, and no action here moves money, admits a person or exposes a credential. This is the matrix as written, not a new acceptance. Auto-post opt-in, when built, is reconsidered then.
- **D25. Answers.** Write routes: 400 bad body; 403 `forbidden` for a member below manager; 404 `not_found`, one answer for a non-member, an unknown id, another entity's draft and a malformed id; 409 `already_posted` when a draft in the request has an `entry_id`; 409 `stale` per D32; 422 with a `GateResult` naming the failed gate. A database error that maps to no gate is a 500 logged as `web.error` with `{type, code}`; the database's message text never reaches the browser. The `can()` check is UI only: with it deleted, the database refuses (D13).

## 5. Rules as stored user input

- **D26. What a rule matches.** Literal text only: `match_kind IN ('contains','equals','starts_with')`, `pattern` 1 to 100 characters, compared case-insensitively against `raw_transaction.payee` after NFC normalisation. Optional: one `provider_account_id` (D9), an amount range `amount_min ≤ amount_max` as `numeric(20,4)`, a sign. No regular expression and no SQL `LIKE`/`SIMILAR TO`/`~` built from a pattern: matching runs in TypeScript with `String.prototype.includes`/`startsWith`/`===` on normalised strings, or in SQL with `strpos(lower(…), lower($1))`. A test asserts no `new RegExp(` and no `RegExp(` call takes rule text in `packages/posting` (grep in the test file, red on a planted call).
- **D27. What a rule sets.** In this loop: the offset ledger account (D9) and nothing that posts. Category is POLY-65's and is set only if the ruling scopes it, under the same FK rule. A rule never writes `entry_id`, never calls confirm, and is never applied at confirm time: confirm posts the values in the request (D32), so a rule edited between review and confirm changes nothing already shown.
- **D28. Bounds.** At most 200 rules per entity (a BEFORE INSERT count under a lock on the entity's rules, or the ruling's form): refused with `rule limit reached` (54000). Rule `name`, if any, 1 to 80 characters with no control or bidi character (D31's CHECK). A draft shows the id and name of the rule that pre-filled it, and the user's override replaces the value and clears the rule mark.

## 6. Audit

- **D29. Rule changes.** A `poly_govern` definer AFTER trigger on `rule` (ENABLE ALWAYS) writes `audit_event` in the changing transaction: kinds `rule.created`, `rule.updated`, `rule.deleted`; actor from the marker, as `audit_connection_linked`; payload `{rule_id, fields}` where `fields` lists the changed column names and the old and new account ids. Never the pattern text, a payee or an amount.
- **D30. Confirm.** No `audit_event` per confirm: the journal entry is the record (actor forced, append-only, numbered, chained from POLY-109), and the draft's `entry_id` links the raw rows. A refused confirm is logged as `posting.gate_failed` with `{entity_id, gate, draft_count}` only, never payee, memo, amount or account name (C-33).

## 7. Untrusted bank text

- **D31. Display and memo.** Payee and memo are stored verbatim in `raw_transaction` (evidence; already bounded 200/500). Wherever they are shown or copied:
  - rendered as Svelte text, never `{@html}` (the existing RC4 test already covers `apps/web/src`);
  - for display and for any copy into `journal_entry.description`, `journal_line.memo`, `draft` or `rule`, control characters (`\p{Cc}`) and bidirectional controls (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) are removed, the text is NFC-normalised and cut to the column's bound (description and memo 500; display truncation by grapheme);
  - new text columns on `draft` and `rule` carry a CHECK `!~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]'` (Q2 asks the same of the two ledger columns);
  - a spreadsheet-formula prefix (`= + - @`, tab, CR) is kept as data: escaping it is the export's job (C-41), and this loop adds no export.

## 8. Idempotence and races

- **D32. Confirm.** One transaction: lock the drafts `SELECT … FOR UPDATE` in id order (no deadlock on overlapping groups); refuse 409 `already_posted` if any has `entry_id`; refuse 409 `stale` if any draft's version (a `version integer` bumped by trigger, or `xmin`, as the ruling names) differs from the one the request carries; insert the entry through `@poly/ledger`; set `entry_id`; commit. The request carries every offset line; the server derives the custodial leg from the raw rows (D12) and never takes it from the request. Group size at most 200 drafts.
- **D33. Two managers, one draft.** Two concurrent confirms of the same draft: exactly one journal entry commits, the other gets 409 `already_posted` (or, with the app's lock removed, `a posted draft is frozen`, 42501), the entity's counter has no gap, and the raw row is posted once. Isolating cases: D11, D14 and the raw frozen trigger each refuse alone with the other two disabled (as owner, in a test transaction).
- **D34. Draft step re-run.** The draft step is `INSERT … ON CONFLICT (raw_transaction_id) DO NOTHING` for raw rows in status `draft`; never `DO UPDATE`. Running it twice, or during a confirm, creates no second draft, overwrites no edit or rule mark, and creates no draft for a posted row. Processing is bounded per call (at most 1000 rows; the ruling may name another number).

## 9. Tests that would pass a wrong build (for qa)

Each is a case qa must write so that the named wrong build goes red.
1. Payload checks run only as viewer → a manager-only leak passes. D21 checks both roles, with a canary only in the payload.
2. Frozen raw row tested as `poly_app` → passes on "permission denied" with the trigger gone. Test as owner; assert the message.
3. G5 tested only with a wrong magnitude → a sign flip passes. Include a sign-flipped leg and a wrong-currency leg.
4. G5 tested through `posting.confirm()` only → an app that computes the leg right hides a missing trigger. Insert entry, lines and draft link by hand as `poly_app` with a wrong custodial sum; expect D12's text at COMMIT.
5. Draft linked to an old entry (D11) not tested → G5 bypass passes.
6. Manual entry with the import `source_ref` and no draft not tested → D10's first case passes unchecked.
7. Viewer confirm tested only at the route → a missing DB policy passes. Run the write as `poly_app` with a viewer's session.
8. Race test run sequentially → a missing row lock passes. Use two connections and a barrier; assert one entry and no counter gap.
9. Re-run test on an unedited draft → a `DO UPDATE` that wipes edits passes. Edit the draft, re-run, assert the edit stands.
10. Rule matching tested with plain words → a regex build passes. Use a pattern `a+.*(b|c)[` (invalid as regex) and `.*`: the first matches only the literal text, the second matches only a payee containing `.*`.
11. Rule audit asserted by count only → a payload that leaks the pattern passes. Assert the payload keys exactly.
12. Bidi test with U+202E only → U+2066 to U+2069, U+200E/F and U+061C pass. One case per range; assert removal in the page and the stored description.
13. Replica-mode not tested → a trigger left ENABLE (origin) passes. Repeat D10, D11, D12, D14 under `SET session_replication_role = replica` as owner.
14. Worker reach (Q1 = A) not pinned → a stray `GRANT … TO poly_worker` on `draft` or `rule` passes. A catalog test: `poly_worker` holds no privilege on either table (and, Q1 = B, exactly D2b's).
15. Gate failure mapped by message only → a DB message leak passes. Assert the 422 body carries the gate id and no database text.

## Questions for the Principal (via the lead)

- **Q1. Who makes drafts: does the worker's reach grow?** Mechanism: the hourly import job writes raw rows as the linking manager. Option A (recommended): the worker gets nothing new; drafts are made by the web app under a signed-in manager's session (on upload, on opening the review screen, inside confirm). Attacker reach: unchanged (R-2 as written). Cost: a viewer who opens the screen before any manager sees pending rows without rule pre-fill. Option B: the worker may insert an empty draft (two columns) for raw rows of its own connection, nothing else. Reach: a compromised worker can create empty drafts for rows it can already create; it reads and sets nothing new. Cost: one grant, one policy, a catalog pin, and R-2/§4.4 text changed before their POLY-77 review.
- **Q2. Refuse control and bidi characters in ledger text in the database?** Mechanism: `journal_entry.description` and `journal_line.memo` are free text; an import copies bank text into them. Option A (recommended): a CHECK on both columns (D31's pattern), so no path (a later import, a manual entry, a script) stores them. Cost: one migration line each; the migration fails if an existing row holds one. Option B: strip in the app only. Reach of B: any path that skips the app's function stores reversed or hidden text that every member and every export then shows.
- **Q3. Re-check G3 (one bank date per entry) in the database?** ARCH has G3 in the app only. Option A (recommended): in D12's trigger, a few lines, no new trigger. Option B: app only; a bug or a hand-built entry posts a weekly summary with one date, which misstates when cash moved.
- **Q4. Ship the raw payload to any screen in this loop?** The database lets managers read it. Option A (recommended): no screen or API returns it in this loop. Option B: a manager-only "raw details" panel. Reach of B: the most PII-dense field we hold reaches every manager's browser cache. Cost of A: none unless the design draws such a panel.

## Addendum 1: Principal's decision 1 (W1 + W5, POLY-191 @ 7c2019bf)

These replace D2, D16 and D34 word for word. D2b and the `system` draft actor are withdrawn. Every other condition stands; test 9 in §9 reads as D34 below.

- **D2 (re-issued).** The worker's reach does not change. No grant, policy, definer or trigger added in this loop names `poly_worker` or runs on its behalf, and R-2 and §4.4 stay as written. A catalog test asserts that `poly_worker` holds no privilege on `draft` or `rule` (`has_table_privilege` false for SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER), and that no policy on either table names `poly_worker` or PUBLIC.
- **D16 (re-issued).** `draft.actor_kind`/`actor_id` are NOT NULL and are forced on INSERT and UPDATE by a BEFORE trigger (ENABLE ALWAYS) from `app.tx_identity`. Under a `session` marker they are `'user'` and the session's user. Under any other marker, or none, the write is refused with `drafts need a signed-in user` (42501), before any lookup. `poly_app` holds no grant on either column, and a value the caller supplies is overwritten. The column's CHECK admits `'user'` only in this loop.
- **D34 (re-issued).** The review list is a read: `raw_transaction` in status `draft`, left-joined to `draft`, with the rule suggestion computed in `packages/posting` under the reader's own session and RLS (viewer and up; no definer). **Nothing is written on read**: the list's load, and any GET, issue no INSERT or UPDATE (a test counts the writes to `draft` across a list load, as viewer and as manager, and expects 0). A draft row is written only inside a manager's override, group or confirm, in that action's own transaction:
  - the write is `INSERT … ON CONFLICT (raw_transaction_id) DO NOTHING`, then `SELECT … FOR UPDATE` on the drafts in id order, never `ON CONFLICT DO UPDATE`;
  - a proposal is changed only by an UPDATE after that lock, under D32's version check. A raw row with no draft row counts as version 0, so if another manager stored a draft after the page was read, the action gets 409 `stale`;
  - writing twice for one raw row leaves one row and keeps a stored override (test: store an override, repeat the write, assert one row with the override intact);
  - no draft is written for a raw row in status `posted`: the unique key makes the INSERT a no-op, and D14 refuses the UPDATE.

## Addendum 2: Principal's decision 5 (inline Post, select all, Post selected; POLY-191 @ f7760341)

- **D35. One action.** Inline Post, Post selected and the dialog's Post all call `posting.confirm()` per row, with D10 to D16 and D32 unchanged. The route's "passes every check" flag, and the client's, are display hints only. With either deleted, a row that fails a gate is still refused.
- **D36. What each row carries.** `{raw_transaction_id, draft_version, basis, offset_account_id, side, memo, amount, posted_date}`.
  - `draft_version` is 0 when the list showed no draft row.
  - `basis` is `{rule_id, rule_version}` when a rule supplied the account. Inline Post and Post selected accept only that basis; a row whose account the manager chose goes through the dialog.
  - `rule.version` is an integer bumped by a BEFORE UPDATE trigger; `poly_app` holds no grant on it.
- **D37. Detecting a change for a row with no draft row.** In the row's transaction, after D34's write and lock, the server recomputes the suggestion from the current rules with the same pure function the read used. The ruling names one deterministic precedence: equals, then starts_with, then contains; then the longest pattern; then the lowest rule id. The row posts only if:
  - the recomputed `(rule_id, rule_version, offset_account_id)` equals the request's, so an edited, deleted or newly winning rule is caught;
  - `draft_version` equals the locked draft's;
  - `amount`, `posted_date` and the request's side match the raw row.
  Otherwise the row is `changed` and nothing of it is written, the draft row included (roll the row's transaction back). The custodial leg is still derived from the raw row (D12), never from `amount`.
- **D38. One transaction per row.** Rows run one after another, never in parallel. Each row has its own transaction and its own `session` marker. A refused row rolls back alone, returns its journal number, and posts nothing; the rows before it stay posted. The first refusal on G6 (role lost) stops the batch, and the rest are `not_attempted`.
- **D39. Cap and validation.** At most 100 rows per request. Select all selects at most the loaded rows, and at most 100.
  - Before any row is posted: 101 or more rows, a duplicate `raw_transaction_id`, or a malformed row is a 400.
  - Every row is read under the caller's RLS within the one entity the request names. Any row not found is a 404 `not_found`, and nothing is posted.
  - A time budget of 20 s: no new row starts after it, and the remaining rows are `not_attempted`.
- **D40. The result.** One entry per request row, `{raw_transaction_id, status, journal_number?}`. `status` is one of `posted`, `changed`, `already_posted`, `needs_review` (a gate refused; the gate id rides along, D25), `not_attempted`, `failed` (a database error mapped to no gate, logged as `web.error`). The response carries no database message, no name and no row outside the request; for Post selected, `already_posted` names no other manager (G4-b applies to the dialog only). The summary text is built from these counts only. One log line per request, `posting.bulk` with `{entity_id, requested, and a count per status}`. No payee, memo, amount or account.
- **D41. Retry.** Re-sending the same request posts no row twice: an already-linked row is `already_posted` (D14 and D34's lock).
- **D42. Rate bounds** (the existing `rateLimiter`, per user): `posting.confirm` (the dialog and inline Post) 60 a minute; `posting.bulk` 6 a minute. Over a bound the request gets 429 `too_many` and nothing is posted.
- **D43. Wrong-build tests** (added to §9):
  16. Server trusts the client's "passes" flag → a bulk row with an account but no matching rule posts. Expect `needs_review` or `changed`, and no entry.
  17. Only the rule's id is compared → an edited rule posts the old account. One case each for the rule edited, deleted and outranked by a new rule.
  18. `draft_version` is ignored → another manager's stored override is overwritten. Expect `changed`.
  19. One transaction for the whole batch → a later refusal rolls back earlier posts. Three rows, the middle one already posted by another session: expect 2 posted, 1 `already_posted`, and no gap in the counter.
  20. No up-front validation → a request with 101 rows, or with a row of another entity, posts some rows. Expect 400 or 404 and zero entries.
  21. The role is checked once per batch → demote the caller after row 1 (a test hook between rows): rows 2 and up are not posted.
  22. A retry posts twice → send the same request twice: one entry per row.
  23. The response leaks → assert its keys exactly, and that no database message text appears in it.
  24. Bulk is not rate-bounded → the 7th request in a minute gets 429 and posts nothing.

## Addendum 3: Principal's decision 6 (saved drafts; POLY-191 @ d631042d)

- **D44. What a draft stores.** `offset_account_id` and `memo` are both nullable; NULL means "follow the rule" and "use the payee". `version integer NOT NULL DEFAULT 1` is bumped by +1 by a BEFORE UPDATE trigger (ENABLE ALWAYS) on every update, and `poly_app` holds no grant on it. The "changed from rule" marker is derived: `offset_account_id IS NOT NULL`. No flag column can disagree with it.
- **D36 (widened).** A row's `basis` is one of:
  - `{rule_id, rule_version}`: no stored override, as in D36/D37;
  - `{saved: draft_version}` with `draft_version > 0`: a stored override.
  For a saved basis, inline Post and Post selected accept the row, and the server, after D34's lock, posts only if:
  - `draft_version` equals the locked row's version;
  - the request's `offset_account_id` and `memo` equal the stored ones;
  - D37's amount, date and side checks pass.
  It posts the stored values. A rule change does not affect a saved row (the override wins). Anything else is `changed`.
- **D45. The save route** (`posting.save`, manager): body `{draft_version, offset_account_id | null, memo | null}`. It runs D34: insert-if-missing, lock, version check, UPDATE. Answers:
  - 200 `{draft_version}` (the new version);
  - 400 for a bad body, including a memo over 500 characters or one matching D31's pattern (refused, not stripped: it is the manager's own text);
  - 403 `forbidden` for a member below manager;
  - 404 `not_found`, one answer for a non-member, an unknown id, another entity's row and a malformed id;
  - 409 `stale` on a version mismatch;
  - 409 `already_posted` when the draft has an `entry_id`;
  - 422 `invalid_account` when the account FK fails: the same answer for another entity's account and one that does not exist;
  - 429 `too_many` at 120 a minute per user;
  - any other database error is a 500 logged as `web.error`.
  With the route's role check deleted, a viewer's save writes 0 rows (D13).
- **D46. Revert keeps the row.** Revert to the rule's choice is a save with `offset_account_id = null` (and, by its own control, `memo = null`). It is an UPDATE, so the version rises. The row is never deleted, and D17's "no DELETE grant" stands. Reason: deleting and later re-inserting would reset the version to 1, so a page loaded before the delete could pass the version check against a different proposal (the ABA case). Keeping the row also keeps who last changed it.
- **D16 (amended).** The actor trigger sets `actor_kind`/`actor_id` on INSERT and on any UPDATE that changes `offset_account_id` or `memo`. The UPDATE that sets only `entry_id` leaves them as they were. A posted draft therefore keeps who chose its account, and the entry keeps who posted it (`journal_entry.actor_id`). These are two durable records, frozen by D14 and C-21, so a save writes no `audit_event`. A screen that names the saver follows G4-b (current members only; otherwise "another manager").
- **D47. Wrong-build tests** (added to §9):
  25. A saved-basis row posts the request's account → a request account that differs from the stored one is `changed`, and no entry is written.
  26. Revert by delete and re-insert → load at version 2, another manager reverts, re-send at version 2: expect `changed`. Assert the row count stays 1 and the version is 3.
  27. A rule edit after a save changes the saved row → it still posts the saved account (positive case).
  28. The link UPDATE overwrites the actor → A saves, B posts: `draft.actor_id = A` and `journal_entry.actor_id = B`.
  29. Viewer save at the database only → 0 rows, with the route's check removed.
  30. Save on a posted draft → 409 `already_posted`. As owner, the database refuses with `a posted draft is frozen` (42501).
  31. A memo with U+202E (and one per D31 range) → 400; inserted directly as owner, the CHECK refuses it (23514, the constraint's name asserted).
  32. Save to another entity's account → 422 `invalid_account`, the same body as for an account id that does not exist.

## Addendum 4: Principal's decision 7 (a rule is created from a transaction and removed from the dialog; POLY-191 @ 19a24ebe)

- **D48. The create request.** The dialog's save or post request carries `create_rule: true` and nothing else about the rule. The browser sends no pattern, match kind, name or account for it. The request schema is strict, so an unknown key such as `pattern` is a 400. Inline Post and Post selected never carry `create_rule`; it is a 400 there.
- **D49. The server derives the rule** from the row it is saving or posting, read under the caller's RLS:
  - `match_kind = 'equals'`;
  - `pattern` is the raw row's `payee`, NFC-normalised, with D31's characters removed, whitespace trimmed and collapsed, lower-cased, and cut to 100 characters;
  - `offset_account_id` is the account being saved or posted;
  - `source_raw_transaction_id` is that row, by a composite FK `(entity_id, source_raw_transaction_id)` → `raw_transaction`;
  - the displayed name is the pattern; there is no separate name column.
  Matching uses the same normalisation function, in one module (D26), so a stored pattern and a normalised payee compare equal. A payee that is empty after normalisation is a 422 `rule_not_possible`, and nothing is written. The `pattern` column carries D26's length CHECK (1 to 100) and D31's character CHECK.
- **D50. One transaction.** The rule is inserted in the save's or the post's own transaction, after D34's lock and before the entry. If anything in it fails, nothing commits: no rule without its save or post, and no save or post without the rule the manager asked for. Precedence (D37) puts the new `equals` rule first, so rows already shown that it now outranks are `changed` at their next post.
- **D51. Duplicates and the cap.** A unique index on `(entity_id, match_kind, pattern)`. A clash is a 409 `rule_exists` and nothing is written; it is reachable only by a race, because an existing equals rule would already have filled the row. D28's cap stands at 200 per entity: the database refuses with `rule limit reached` (54000), and the route answers 422 `rule_limit_reached` with nothing written.
- **D19 (amended).** `poly_app` gets SELECT (viewer and up), INSERT and DELETE (manager) on `rule`, and **no UPDATE grant** in this loop, since no rule is edited. Its actor columns (`created_by`) are forced by trigger, as D16. No `draft` column references `rule`, so a delete cascades nowhere; the dialog's "filled by rule X" is recomputed at read time.
- **D52. Remove.** The `posting.rule_remove` route (manager) takes `{rule_id, rule_version}` and deletes the rule. Answers:
  - 200;
  - 400 bad body;
  - 403 `forbidden` below manager;
  - 404 `not_found`, one answer for a non-member, an unknown id, another entity's rule and a malformed id;
  - 409 `stale` if the version differs;
  - 429 `too_many` at 30 a minute per user;
  - any other database error is a 500 logged as `web.error`.
  With the route's check removed, a viewer's delete removes 0 rows. Effects:
  - a draft that followed the rule becomes `changed` at its next post (D37) and then shows "No account yet";
  - a saved draft keeps its stored account (D36);
  - a posted entry is untouched.
- **D29 (amended).** `rule.created` payload `{rule_id, source_raw_transaction_id, offset_account_id}`; `rule.deleted` payload `{rule_id, offset_account_id}`. `rule.updated` is not written in this loop (no UPDATE). The pattern text is never in a payload.
- **D53. Wrong-build tests** (added to §9):
  33. A pattern sent by the browser is honoured → a request carrying `pattern` gets 400, and a created rule's pattern equals the derived value exactly.
  34. A rule is created though its post is refused → a post refused `stale` (or on a gate) leaves 0 rule rows.
  35. Cap: the 201st create → 422 `rule_limit_reached`. Neither the rule nor the save or post is written.
  36. A race between two creates → one rule; the other request gets 409 `rule_exists` and writes nothing.
  37. Remove, then inline Post a row shown as filled by that rule → `changed`, and no entry.
  38. Remove leaves a saved draft's account (positive case).
  39. Viewer remove at the database only → 0 rows deleted.
  40. Audit payloads are asserted by their exact keys, and contain no pattern text.
  41. A payee with control and bidi characters → the stored pattern has none. A payee that is all such characters → 422 `rule_not_possible`.
  42. `create_rule` on inline Post or Post selected → 400.
  43. `UPDATE rule` as `poly_app` → `permission denied for table rule` (42501).

## Addendum 5: decisions 9 to 11 and the lead's picks (POLY-191 @ 2c93e053)

- **Decision 9.** Addendum 4 stands as written: exact match, and the browser sends only `create_rule`. The guard rails for editable text are on POLY-197.
- **D55. Status value renamed (decision 11).** The raw row's status values are `unposted` and `posted`. Wherever these conditions say status `draft` for a raw row (D5, D34 and D34 re-issued), read `unposted`. D5's message becomes `a raw transaction changes only from unposted to posted` (42501). The rename migration:
  - rewrites the CHECK to `status IN ('unposted','posted')` and the DEFAULT to `'unposted'`;
  - updates existing rows inside the migration as the owner, which `raw_transaction_90_frozen` allows because no existing row is `posted`. If a posted row exists, the migration fails loudly; it never disables the trigger to get past it;
  - adds no new grant.
  The ingest code and the fixtures change in the same commit. A catalog test asserts the CHECK's exact values. The table `draft` keeps its name.
- **D54. Posted tab (decision 8, with Q5 = A).**
  - Read-only for every role: no Post, Correct entry or edit control, and its load issues no write (the D34 write-count test covers this route too).
  - Rows are read under the caller's RLS: `journal_entry`/`journal_line` joined through `draft.entry_id` to `raw_transaction` for the payee. Never the payload (D21); the payee is rendered under D31.
  - Pages hold at most 100 rows, with a server-side limit.
  - Who posted: managers and owners see the name under G4-b (`app.my_entity_members()` only; a former member reads as such). A viewer sees "A manager" for every row. The response sent to a viewer carries no name and no `actor_id`, so the browser gets nothing the screen does not show.
  - Test as viewer: a canary display name on the posting manager is absent from the response and the page, and the response carries no `actor_id` key.
- **D40 (amended by the lead's pick).** The bulk result may name who posted a row first, under G4-b, only to the requesting manager. Everything else in D40 stands: no database text, and no row outside the request.
- **D56. Checks-only module (the lead's pick).** `packages/posting`'s check table and evaluators are a subpath export (for example `@poly/posting/checks`) that imports nothing from `@poly/db`, `@poly/ledger`, `@poly/secrets`, `@poly/import` or `node:*`.
  - The `layers.json` entry allows `apps/web` to import that subpath only. The existing layers test pins this, and a planted import of `@poly/posting` (the root) from `apps/web/src/lib` (client code) goes red.
  - The checks the client runs are display only. The server runs the same table again in `posting.confirm()` (D35), and the database re-checks (D8 to D14). No client check result is ever an input to the server.
  - The check texts hold no database message and no data beyond what the dialog already shows.
- **D57. Bank details shown to viewers (the lead's pick).** Allowed under Q4 = A, because every field comes from a column viewers already read:
  - the bank's description from `raw_transaction.memo`;
  - the reference from `raw_transaction.provider_txn_id`;
  - the import time from `import_batch.started_at`.
  No field is read from `raw_transaction_payload`, and D21's canary test covers this panel. The panel's wording promises nothing about who can see it.

## Addendum 6: D39 amended for select-all in parts (redraw cb49825e)

- **D39 (amended).** The per-request rules stand: at most 100 rows, validation before any row posts, and a 20 s budget. Added:
  - The For review list loads at most 500 rows, newest bank date first, by a server-side limit. Rows past those are not loaded until rows ahead of them are posted; a plain line on the page says so, and there is no paging control in this loop. Select all selects the loaded rows: at most 500, sent as at most 5 parts, which stays under D42's 6 a minute.
  - The browser sends the parts one after another, never in parallel. The next part starts only after the previous one's answer.
  - The browser stops on a 429, on a part whose result carries D38's role-change stop, or on any answer that is not 200. Every row not yet sent counts as `not_attempted` in the one summary.
  - No part is retried automatically. A person re-sends, and D41 makes a re-send post nothing twice.
  - Each part is its own request under D39 and D40. The running count and the summary only add up the parts' results.
- **D58. Wrong-build tests** (added to §9):
  44. Parts sent in parallel → with a stubbed server recording when each request starts, each part starts after the previous answer.
  45. The client carries on past a 429 → the stub answers 429 to part 2 of 3: part 3 is never sent, and its rows show as not attempted.
  46. An automatic retry → the stub fails part 1 with a 500: exactly one request is sent.
  47. The list is unbounded → seed 501 unposted rows: the load returns 500.

## Addendum 7: decision 13 (multi-line entries) and Q6 = A, against the architect's shape note (architect-191 temp/poly-191-multiline-shape.md)

- **D22 (replaced). `draft_line`, a child table.**
  - Typed columns: `line_no` 1 to 50; `side IN ('debit','credit')`; `amount numeric(20,4) > 0` and not NaN; `memo` at most 500 characters under D31's CHECK.
  - Composite FKs to `draft` and to `ledger_account` (`draft_line_account_fk`).
  - RLS forced. SELECT for viewers and up; INSERT and DELETE for managers; no UPDATE grant. TRUNCATE is refused. Nothing names `poly_worker` (D2).
  - `draft.offset_account_id` is dropped.
- **L1. Line input.** In the API, `amount` is a decimal string matching `^[0-9]{1,14}(\.[0-9]{1,2})?$` and greater than 0, and `side` is `debit` or `credit`. Anything else is a 400 before any read. The server sets the sign: debit `+`, credit `−`. The database's CHECKs and G1 are the backstop.
- **L2. Counts.** 1 to 50 manager lines per entry (`no_lines` and `too_many_lines` are 400), and at most 200 bank lines. Over a cap is a 400 before any read.
- **L3. No line onto a custodial account.** RR1 applies to each line (422 `invalid_account`, nothing written). D12's multiset check and its fourth refusal are the database's layer. Each layer is tested with the other one absent.
- **D12 (re-issued), L4. One bank line per raw row.** For each touched custodial, the multiset of the entry's `native_amount`s on its locked account equals the multiset of the consumed rows' `amount`s, compared both ways with `EXCEPT ALL`, sign included. The text is unchanged: `journal entry % custodial leg does not match its raw transactions` (23514). A raw row of amount 0 is refused at confirm as G5 `zero_amount`. The ruling's "a line netting to zero is omitted" is withdrawn.
- **D44 and L5. The database bumps the version on every line change.** A statement trigger on `draft_line` (ENABLE ALWAYS) updates each parent `draft` that has `entry_id IS NULL`, so `version` rises, and the actor is re-stamped, on every save's INSERT or DELETE of lines. The "changed from rule" marker is "has lines".
- **D14 for lines.** `draft_line_90_frozen` (ENABLE ALWAYS) refuses every INSERT, UPDATE and DELETE on the lines of a draft with `entry_id`, with `a posted draft is frozen` (42501). Its one exemption is narrow: `TG_OP = 'DELETE' AND current_user = 'poly_journal' AND` the parent draft's `entry_id IS NOT NULL`.
- **D60. Lines are deleted at post, by the database (Q6 = A; the architect's trigger form).**
  - `draft_70_drop_lines` is an AFTER UPDATE OF `entry_id` trigger on `draft`, ENABLE ALWAYS, firing only on `OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL`. It calls `app.drop_posted_lines()`: SECURITY DEFINER, owned by `poly_journal`, `search_path = ''`, running `DELETE FROM public.draft_line WHERE entity_id = NEW.entity_id AND draft_id = NEW.id` and nothing else.
  - `draft_20_own_entry` (D11) limits it to drafts linked in that transaction.
  - `posting.confirm` issues no DELETE on `draft_line`.
  - The deletion bumps no version and re-stamps no actor (D44 bumps only drafts with `entry_id IS NULL`). Setting `entry_id` does not re-stamp either (D16 amended), so the draft keeps its saver.
  - `poly_journal` gains exactly `SELECT (id, entity_id, draft_id)` and `DELETE` on `draft_line`, with policies `draft_line_journal_select` and `draft_line_journal_delete`, both `TO poly_journal USING (true)`. They are pinned in `02_rls_catalog.sql` with RR4's list. RR3's sentence becomes: "the raw status, and deleting a posted draft's lines, are the only writes poly_journal gains". `definers.json` gains `drop_posted_lines`, so the count goes from 98 to 99.
  - A catalog test pins `drop_posted_lines` as the only `poly_journal`-owned function whose body names `draft_line`.
- **D16 (amended again).** A draft's actor is the last saver. Test 28 stands: A saves, B posts the saved lines, so the draft names A and the entry names B.
- **D36 (re-issued shape).**
  - **Dialog post:** `rows[{raw_transaction_id, draft_version, amount, posted_date}]` (1 to 200) plus `lines[1..50]` plus `memo?` plus `create_rule?`. The bank lines are derived from the raw rows and never sent. Staleness is each row's `draft_version`.
  - **Post selected and inline Post (Q6 = A):** these take one-line drafts only. Each Row carries `basis`, either `{rule_id, rule_version}` (D37's recompute, with one implied line for the full amount on the side opposite the bank's) or `{kind: 'saved', line}`, a single `ManagerLine` that must equal the one stored line (account, side, amount, memo); the server posts the stored line. Inline Post sends this `basis` on `drafts/post` with exactly one row.
  - A saved draft with more than one line, or one out of balance, is `needs_review` in Post selected and nothing is written for it. It gets no inline Post and posts only through the dialog.
- **D45 (re-issued body).** `{draft_version, lines[0..50] | null, memo, create_rule?}`. `lines` is a full replacement; `null` or `[]` is a revert, which keeps the draft row (D46). Saving out of balance is allowed. L1, L2 and RR1 are checked per line.
- **D48.** `create_rule` needs exactly one row and exactly one manager line; otherwise 400.
- **RR5.** `draft_line_account_fk` maps to 422 `invalid_account`.
- **D54.** `PostedRow.lines` comes from the journal through `ledger.entrySummaries`, under D54 and P1. The viewer's shape is unchanged.
- **D59. Wrong-build tests** (48 onward). Tests 3 and 4 gain the multiset and zero-row cases; 17, 25 and 26 compare lines; 33 and 42 gain the two-line refusal.
  48. L1: the amounts `-1`, `0`, `0.001`, `1e3`, `NaN` and a fifteen-figure whole number each give 400; `0.01` passes.
  49. L1: a bad side gives 400.
  50. L2: 51 lines give 400; 50 pass; 200 rows plus 50 lines post.
  51. L3: a manager line on the touched cash account gives 422 through the app; a hand insert of it as `poly_app` fails D12 at COMMIT.
  52. L4: rows of −50 and −50 booked as −60 and −40 fail D12. A zero-amount row gives `zero_amount`.
  53. Mixed sides: bank +3,000.00, Income −4,000.00, Expenses +1,000.00 posts. With Expenses at 999.99 it is G1.
  54. L5: a manager's hand insert of a line raises `version`. A manager's INSERT, UPDATE or DELETE on a posted draft's lines gives `a posted draft is frozen` (42501).
  55. A per-line memo in each D31 range gives 400, and the database CHECK refuses it on a hand insert.
  56. Q6 = A: a two-line saved row in Post selected is `needs_review` and writes no entry; inline Post is refused for it.
  57. D60:
      - A saves three lines and B posts them: the draft has no lines left, its actor is A, and its version equals the saved version.
      - Posting one draft leaves another draft's lines untouched.
      - A direct call of `app.drop_posted_lines()` fails, and `tgfoid` → `tgrelid` shows it attached only to `draft`.
      - The fault case: with `draft_70_drop_lines` disabled as the owner in a test transaction, a post leaves the lines in place. That proves `confirm` itself deletes nothing.
