---
kind: review
issue: POLY-194
sub-issue: POLY-194b
author: seceng
base: 17eac05f
---
# POLY-194 security review (build)

Reviewed `git diff origin/main...17eac05f`, tracker excluded, against `security-conditions.md` (N1–N34 as at 46cf7fc1 and c403d32f) and the frozen ruling (ea8397d8). Read only; no suite run. The test files named below are the ones green at 17eac05f per the lead (137 tests/db files), with qa's mutation table `mutation-check.md`.

**Verdict: approve.** No blocking item. The advisories below do not gate the merge; A1 and A2 need a home (follow-up or POLY-77).

## Conditions

| # | Met | Where it is, and what shows it |
|---|---|---|
| N1 | met | link route `connections/+server.ts` POST order body → production check → limit → step-up → database → key; `import-persona-link.test.ts` (201 per id, 404 paths unchanged from POLY-64) |
| N2 | met | `0046` `unlink_connection`: session marker, `step_up_fresh`, `FOR UPDATE`, seat lock, owner or own-linker manager; `import-unlink.test.ts` (positive own link; stale step-up first); `connections-unlink-route.test.ts` (403 before any 404) |
| N3 | met | one P0001 `not_found` for every refusal; `connections-unlink-route.test.ts` "N3 … all answer 404 not_found with one body, and change nothing" |
| N4 | met | EXECUTE poly_app only, owner poly_authz, `search_path=''`; `import-connection-request.test.ts` (definer owner, grants); `import-unlink.test.ts` "N4: poly_app holds no UPDATE" and "a marker that is not a session" |
| N5 | met | `list.ts` selects no sealed column, `created_xid`, `linked_by_user_id` or request row; `connections-list-route.test.ts` viewer case walks every key at every depth |
| N6 | met | page draws from `canLink`/`canMap`/`canUnlink`; route tests drive each refused case regardless (`connections-unlink-route.test.ts`, `connections-list-route.test.ts`) |
| N7 | met | `linkBody` is `z.enum(LINKABLE_PROVIDERS…)`, 400 `invalid`; `import-persona-link.test.ts` (unknown id byte-identical) |
| N8 | met | `linkFake(…, provider)`; accounts from `discoveredAccounts`; seal binding carries `provider` (`link.ts:111`); `import-persona-link.test.ts` N8 (opens under the persona binding, not `fake`) |
| N9 | met | `0045` CHECK by prefix; `import-persona-link.test.ts:108` (`fake`, every persona, `fake-unregistered` → 23514) |
| N10 | met | `isFakeProvider`, `adapterFor` throws for an unregistered `fake-*`; `import-persona-link.test.ts` registry and adapterFor cases |
| N11 | met | `link-mode.ts` fails closed (unreadable config counts as production); POST refuses before the limit; GET filters `providers`; `import-persona-link.test.ts` "production … eleven of them stay 400" and staging 201; `connections-list-route.test.ts` N11 |
| N12 | met | `0046` `created_xid` in no grant; `import-created-xid.test.ts` (column shape, INSERT naming it 42501, no INSERT/UPDATE for any login role) |
| N13 | met | mint checks `created_xid`, `created_at = now()`, `state = 'linked'`; `import-created-xid.test.ts` T1 three cases; mutations M1–M3 red |
| N14 | met | poly_authz column SELECT, ten columns, no sealed four; `import-created-xid.test.ts` "exactly the ten … and UPDATE exactly the six", "cannot read a sealed column: 42501" |
| N15 | met | see §Grants below |
| N16 | met | one transaction in the definer; `import-unlink.test.ts` T5 (state, jobs, open request, one event); M4 red |
| N17 | met | `enter_job('import_poll')` refused after unlink (T5); `job_targets` import branch requires `state = 'linked'` |
| N18 | met (ruling form) | no lock; nothing to test beyond N17 |
| N19 | met | K2 list `('import_poll','connection_revoke')`; `job_targets` revoke branch; `import-unlink.test.ts` "job_targets lists a connection_revoke target only for an unlinking row" |
| N20 | met | requester from `current_user_id()`; re-stamp via upsert; `connection_request_50_audit` writes `repeat: true`; `import-unlink.test.ts` demoted-requester and removed-linker cases, re-stamp event case |
| N21 | met | `finish_unlink` keyed on the marker, exact-call guard, kind check, state check; `import-unlink-finish.test.ts` (three refusals, clears a real credential); M6 red |
| N22 | **partly** | contract written on `ImportAdapter.revoke` (`adapter.ts`); the worker retries (`connection-revoke.test.ts` "next run succeeds"). The fault-after-revoke-before-commit test is not written. Advisory A2 |
| N23 | met | a throwing revoke leaves the row `unlinking`, is logged and retried; `connection-revoke.test.ts` |
| N23a | deferred | POLY-77, as ruled |
| N24 | met | `import-unlink.test.ts` concurrent case (one transition, one request, later requester, one plain and one repeat event) |
| N25 | met | `provider_connection_40_state`, 42501 `connection state change refused`; `import-unlink.test.ts` derived sets (two allowed, four refused) and no-op case; M5 red |
| N26 | met | `provider_connection_unlinked_check`; `import-unlink-finish.test.ts` N26 and the CHECK cases in `import-created-xid.test.ts` |
| N27 | met | `import-unlink-finish.test.ts` "the tombstone is never polled, entered or re-minted" |
| N28 | met | `connections-tombstone-post.test.ts` (posting and S3 mapping); `import-unlink-finish.test.ts` N28 |
| N29 | met | matrix row active with `ownSql` and `fresh`, note updated; `relink-token` untouched; `tests/db/matrix.test.ts` |
| N30 | met | `audit_connection_state`, `audit_connection_request`; payloads `{connection_id, provider[, repeat]}`; asserted in T5 and the re-stamp case |
| N31 | met | `LimitedAction` `unlink`; `connections-unlink-route.test.ts` N31 (eleventh is 429, before step-up) |
| N32 | met | route logs `entity_id` only; the worker logs `err` through C-33's filter like `import_poll`; `connection-revoke.test.ts` "no grant bytes" |
| N33 | met | `lists.json`: `state`, `unlinked_at` exported; `app.connection_request` excluded with its reason; `export-lists.test.ts` |
| N34 | met | `unlink-reread.ts` (setTimeout only, 5 s, 120 s, arm keeps the deadline, stop on unmount); `unlink-reread.test.ts` seven cases; `keepalive-source.test.ts` exemption by exact path with a planted copy red |

## The four points the lead asked about

**(1) Triggers out of gate-check's `trig` list (795bce69).** Correct as a fix: `trig` asserts `tgenabled = 'O'`, so an ENABLE ALWAYS trigger (`'A'`) can never pass it. Removing a trigger is still caught in three places:
- CI's catalog tests: `import-connection-request.test.ts` asserts `tgenabled = 'A'` for all four triggers, and `drill-trigger-list.test.ts` compares the list with every ALWAYS trigger in the catalog.
- The behaviour tests: M5 and the audit assertions go red.
- The drill: DR9 (`restore-lib.sh:348`) reads `tgenabled` for each listed trigger on the restored copy of production.

What nothing catches at deploy time is an operator running `ALTER TABLE … DISABLE TRIGGER` on the live box: no gate-check step looks at any ALWAYS trigger, in any table. That gap is project-wide, older than this loop, and not widened by it (A1).

**(2) Grants after 0046, column by column.**
- **poly_authz on `provider_connection`:**
  - SELECT on `id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health, state, unlinked_at, created_xid`, and never `enc, ciphertext, key_id, alg_version`;
  - UPDATE on `state, unlinked_at, enc, ciphertext, key_id, alg_version`;
  - no INSERT, no DELETE.
  - Pinned over every column by `import-created-xid.test.ts`.
  - The UPDATE on the sealed four is used only by `finish_unlink` to set NULL. A non-NULL write on an unlinked row is refused by `provider_connection_unlinked_check`; on a linked row it would need a new definer body.
- **poly_authz on `app.job_grant`:** SELECT and INSERT (POLY-64), UPDATE on `jobs` alone, and DELETE. Pinned in `import-connection-request.test.ts`; no login role holds DELETE.
- **poly_authz on `app.connection_request`:** SELECT, INSERT, and UPDATE on `requested_by_user_id, requested_at, done_at`; no DELETE. No login role and no PUBLIC grant. Pinned, with RLS forced and every policy for poly_authz.
- **poly_govern on `provider_connection`:** SELECT on `id, entity_id, provider` only, through a `USING (true)` policy. Pinned in `import-created-xid.test.ts` and in the `grants.ts` snapshot.
  - It reads all entities' rows, because the trigger runs in whatever entity changed. The columns are not sensitive, and poly_govern is NOLOGIN.
- **poly_app:** SELECT gains `state, unlinked_at`; no UPDATE and no DELETE; `created_xid` and the sealed four unread. Pinned in `import-grants.test.ts`, `import-connection-request.test.ts` and pgTAP 11.

**(3) The hand parse (`lib/connections/types.ts`) and a hostile reply.**
- `parseConnections` checks every key it copies by type, and copies nothing else. A reply with a wrong type anywhere yields `null`; `types.test.ts` proves unknown keys such as `enc` are dropped.
- With `null`:
  - the server load answers 404;
  - the re-read stops, because `unlinking(null)` is false;
  - nothing partial is drawn.
- Strings reach the page only as Svelte text (escaped). No connection component uses `{@html}`. The one built `href` uses the load's entity id, not the reply.
- The gap: `linkConnection` (`api.ts`) casts the POST's `accounts` to `MappedAccount[]` without the same check (A3). Its values are only drawn as text, and the account ids go to the PATCH through `encodeURIComponent`, so a hostile reply could mis-draw the dialog but reach nothing else.

**(4) N34 against a second unlink after a window ends.**
- When the window has ended, `running` is false, so the unlink's 202 calls `arm()` and opens a new 120 s window. Each window is bought by a user action, so windows chain only through user actions: the bound N34 sets. `unlink-reread.test.ts` "a new user action after a window ended opens a new window" pins it.
- A second unlink inside a running window does not extend it, so the later revoke may get under 120 s of re-read and show the "slow" state. That is a design question, not a security one.
- A failed or non-200 read ends the window, so an expired session stops the re-read at once.

## Blocking

None.

## Advisories

- **A1 (follow-up, project-wide).** Add a gate-check step over the ENABLE ALWAYS triggers: `tgenabled = 'A'` for every entry of the drill's `LEDGER_TRIGGERS`, read from one shared list. Today a live `DISABLE TRIGGER` on any ALWAYS guard shows only at the next drill.
- **A2 (carry to POLY-77 with N23a).** N22's test: a fault after `revoke()` and before the finish commits, then a second run ends `unlinked`. It should assert exactly one `connection.unlinked` and two revoke calls. With fake and persona revokes a no-op it guards nothing yet; it must exist before a real adapter.
- **A3.** Run the POST's `accounts` through the same `account()` check as the GET.
- **A4 (POLY-77).** `revokeConnection` builds the sealed credential with `alg_version: 1` hard-coded instead of the stored value. That is harmless while no credential exists.
- **A5.** N34's "GET only" is the page's `read` closure, not something the module enforces. A page test that the closure calls only `readConnections` would pin it.
- **A6.** M9 is an equivalent mutant: `has_role` already refuses a seat-locked caller, so the explicit `seat_locked` term is redundant. Keep it as a second guard; the locked-owner test pins the outcome.
- **A7.** qa's three guards not yet mutated are open in qa's next slot. This verdict assumes each goes red on its fault; report any that does not.

## Delta 17eac05f..3f239c27

**Verdict: approve.** No blocking item. Read only; this relies on qa's reported runs.

| Advisory | Status | What closes it |
|---|---|---|
| A2 (N22 test) | closed | `import-unlink-finish.test.ts` T11, three tests: revoke runs before finish; a throwing revoke leaves `unlinking`, grant and request; a fault after the revoke and before commit rolls back, and the re-run revokes twice and finishes once. Mutation M17 red. N22 is now met. |
| A3 (POST accounts unchecked) | closed | `parseAccounts` in `types.ts`; `linkConnection` treats a misshapen 201 as no link; `api.test.ts` |
| A5 ("GET only" by convention) | closed | `unlink-read.ts` is the one closure the re-read gets: it calls `readConnections` and nothing else. `unlink-read.test.ts` drives it against a recording fetch and checks its imports. The e2e keepalive N34 case pins the 120 s budget against the real page (M18 red). |
| A7 (guards not yet mutated) | closed | M14 (requester standing in `job_targets`), M15 (K2 list), M16c (both revoke-target terms; M16 and M16b alone are equivalent, by the analysis in `mutation-check.md`) and M17 are red with the assertion named. |
| A1, A4 | open | still a project follow-up (A1) and POLY-77 (A4: `alg_version: 1` is still hard-coded in `revokeConnection`) |

The other changes in the delta:
- **`revokeConnection` (2320e31b).** The test-only adapter argument is gone, so no caller can swap the adapter. The SELECT is now keyed on the target's connection and entity, on top of the worker policy's marker scope; that adds a guard and removes none.
- **Skip sends `tracked: false` per account (b018af35).** It is the existing PATCH, manager and above, each call audited as `provider_account.mapped`. A partial failure shows the save error and leaves the rest as they were, and nothing imports to an untracked account. Closing the dialog sends nothing and keeps the link's defaults (tracked, no custodial account), so nothing posts until an account is mapped. No new reach.
- **Custodial account names read for every member (0a31253e).** A viewer already reads the same `custodialSummary` under RLS on the Custodial Accounts page (`custodial-accounts/+page.server.ts:19`, for every role). The connections load passes only `id`, `name` and the masked last four to the client, never a balance. No widening.
- **The rest** (nav, icons, copy, e2e fixtures, ARCH and DESIGN text) touches no control.

**Second delta 3f239c27..176124da: approve.**
- The connect dialog's single Dialog, `map-requests.ts` (Save and Skip go through the existing audited PATCH only; closing sends nothing) and the caution-free read-only cards add no request, sink, timer or control.
- `tests/e2e/serve.ts` generates an x25519 pair per run, writes only the public half to a temp file, and gives it to web alone. The private half is never written or kept, matching C-30's "web seals, never opens".
- The new persona-mask and Skip route checks in `import-persona-link.test.ts` add tests and relax none.
