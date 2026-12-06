---
kind: review
issue: POLY-64
sub-issue: POLY-64a
author: seceng
base: d9add2e8
---
# POLY-64 security conditions (before the ruling)

Read at d9add2e8: POLY-64 and every comment on it; `arch-inventory.md`; the architect's split review; SECURITY §4.2.1, §4.4, §6.3, C-30, C-60, T-30 to T-41, A-39, R-42, R-43; migrations 0001 (job_targets), 0003 (has_role, visible_entities), 0011 (tx_identity, enter_job), 0013 (step_up_fresh); `packages/db/src/context.ts`; `packages/secrets/src/*`; `layers.json`; `apps/web/src/lib/server/rate-limit.ts`; `tests/db/helpers/grants.ts`.

The ruling cites these by number (K1…). A condition the ruling does not adopt comes back to me before the build, not after.

## Rulings on the three seams

### S1. Jobs with no connection: rule option (a), with an empty allowlist in this loop

- **K1.** `enter_job` takes a grant on every call that names a connection. A call with `p_connection IS NULL` is allowed only for a job name on a fixed list written as a literal in `enter_job`'s body. **In this loop that list is empty**, so every no-connection call is refused. The issue that adds a no-connection job (POLY-109's verifier, the tax-period freeze) adds its name in a migration, and that issue's ruling comes to seceng with the job's policy reach.
- **K2.** `enter_job` also admits only a fixed list of job names that run with a connection. In this loop that list is `import_poll` alone. A grant is valid for the connection and entity it was minted for, and only for job names on this list.
- **Reach of (a)**, for anyone holding `poly_worker`'s DB password or SQL as `poly_worker` without the keyring: each allowlisted no-connection job can be entered for **any entity**, as that entity's earliest owner, with exactly the reach that job's own policies give (K14). With an empty list this loop, that reach is nil. For the verifier it would be "read the hash chain of every entity". POLY-109 brings that to the Principal as a risk, or picks (b).
- **Reach of (b)** (entity grants minted at entity creation): nil without the keyring. The costs are a grant minted on every entity insert (web seals it), a backfill for existing entities that a migration cannot do, because SQL cannot seal, so it needs a one-off worker command, and a grant with no linking user behind it. Not needed while the list is empty, so it is not chosen here.
- **Why not (a) with a populated list now:** no job uses it in this loop. A list entry with no consumer is reach with no test.

### S2. Reading the sealed grant and the schedule before the marker exists

- **K3.** Rule the definer `app.job_schedule(p_job text)`, as the architect proposes, with these limits:
  - It is owned by `poly_authz`, has `SET search_path = ''`, and has the same exact-call check as the `enter_*` definers, with the text `SELECT * FROM app.job_schedule($1)`. EXECUTE goes to `poly_worker` alone, and is revoked from PUBLIC.
  - It returns exactly `(entity_id, connection_id, provider, grant_enc, grant_ciphertext, grant_key_id, grant_alg_version)`. It never returns `linked_by_user_id`, `grant_hash`, or any credential column.
  - It returns rows only for a job name on K2's list (any other name returns 0 rows, not an error), only for grants that are not revoked, and only where `job_targets` would resolve a principal (K19). It therefore lists nothing that `enter_job` would refuse with P0002.
- **K4.** `app.job_grant` has RLS enabled and forced. That differs from the proposal's "no RLS"; the cost is one policy. The table's grants:
  - No login role holds SELECT on `grant_hash`, `enc`, `ciphertext`, `key_id` or `alg_version`.
  - `poly_app` may INSERT under K15's policy and SELECT `(id, connection_id, entity_id, created_at, revoked_at)`, viewer and up, by entity.
  - `poly_worker` holds no grant on the table at all, and reads it only through `job_schedule` and `enter_job`.
  - The definer owner reads it through an owner-targeted policy, as `tx_identity_purge_read` does.
  - One live grant per connection: a partial unique index on `(connection_id) WHERE revoked_at IS NULL`.
  - A composite FK `(entity_id, connection_id)` to `provider_connection`.
- **What `poly_worker` reads before a marker:** the schedule rows above and reference data. That is the map of which entity holds which connection and provider, plus sealed grants it cannot open without the keyring. It cannot read the principal, a grant hash, a credential or any tenant row.
- **What a compromised worker gains** (code execution, so it holds the keyring and the DB password): it opens every grant and enters `import_poll` for every connection. Under K12 to K14, that gives it the four import tables of every entity that has a connection, every sealed credential (which it already opens today, under R-1 and C-30), and nothing else. Today's §11 text, "act as the linking user of any connection, with that user's full read reach", narrows to the import tables. The grant does not stop a compromised worker. It stops SQL-only reach: a leaked `poly_worker` password, or SQL injection in worker code, which can read neither the keyring file nor the opener.

### S3. Sealing a grant apart from a credential: rule a purpose field in the AAD

- **K5.** `Binding` gains a required `purpose: 'credential' | 'job_grant'`. `encodeAad` writes format byte `0x02`, then length-prefixed `purpose, connection_id, entity_id, provider, key_id, alg_version` (u16 big-endian length, then UTF-8, as now). `alg_version` stays 1, because the HPKE suite does not change. Any other purpose value throws `BindingInvalid('purpose')`.
- **Why not a reserved provider value:** with a reserved provider, the separation rests on every future caller never building a credential binding with that provider, and that is held only by a CHECK on `source_type` and a convention. A required, typed field makes every `seal` and `createOpener` call state its purpose, and the compiler refuses a call that omits it. Nothing sealed exists in any database yet (no `provider_connection` table exists on main or on staging), so the format change needs no migration. POLY-77 is the first real use.
- **Why the swap matters:**
  - If the credential's blob were opened by the grant path, its plaintext would go to Postgres as `enter_job`'s parameter.
  - If the grant's blob were opened by the credential path, the grant would go to the provider in an HTTP request, a third party.
  - K5 makes both opens fail with `OpenFailed`.
- **Existing secrets tests that move.** These are counted against d9add2e8. Every one is an edit to a fixture or an addition; no assertion is weakened.
  - `src/aad.test.ts`:
    - the `binding` fixture adds `purpose: 'credential'`;
    - `GOLDEN` is recomputed. It is now 107 bytes: format byte `02`, then `000a` + "credential", then the same five fields;
    - the title "the 95 bytes of S3.4" becomes 107;
    - add one "a different purpose changes the bytes" case, and purpose refusals for `''`, `'Credential'`, `'grant'` and a missing purpose.
  - `tests/support.ts`: `bindingA` and `bindingB` add `purpose: 'credential'`. That is 2 lines, and it reaches every opener and seal test through the shared fixture.
  - `src/opener.test.ts`:
    - the loop at line 75 ("each AAD field alone") gains a `{ ...bindingA, purpose: 'job_grant' }` case;
    - the invalid-field loop at line 210 gains `[{ ...bindingA, purpose: 'X' }, 'purpose']`.
  - `src/seal.test.ts`: the invalid-binding table near line 129 gains `[{ ...bindingA, purpose: 'X' }, 'k1', 'purpose']`.
  - `src/errors.ts`: `BindingInvalid`'s field union adds `'purpose'`. The message text is unchanged: `the credential binding is invalid: purpose`.
  - `tests/types/surface.ts`: if it builds a `Binding` literal, the literal adds `purpose`. Add a `@ts-expect-error` case for a `Binding` with no purpose.
  - Unchanged: `kat.test.ts` (the RFC vector calls the suite, not `encodeAad`); `keyring.test.ts`; `import-effects.test.ts`; `structure.test.ts`; `surface.test.ts`, because no export is added; `tests/module-graph*`.
  - Lint and layers: unchanged.
  - R-42: no dependency bump, so no review is triggered.
- **K6.** The worker builds two openers per job, `{purpose: 'job_grant', …}` and `{purpose: 'credential', …}`, for the same connection. Only the credential opener is passed to `ingest`. The grant opener never leaves the poll module.

## The grant

- **K7. Generation.**
  - `web` generates the grant at link time: 32 bytes from `node:crypto` `randomBytes`, in the same request and transaction that inserts the connection.
  - The grant is never encoded as text and never held as a JS string anywhere, in web or worker. It stays a `Uint8Array` or `Buffer` end to end, so it does not widen R-43.
  - `web` computes `sha256(grant)` with `node:crypto` for the stored hash, seals the grant under K5 with `purpose: 'job_grant'`, and zeroes the buffer before the request returns, on success or error.
- **K8. Stored form.**
  - `grant_hash bytea NOT NULL CHECK (octet_length(grant_hash) = 32)`, which is SHA-256 of the 32 raw bytes.
  - It is not salted and not slow-hashed: the input has 256 bits of entropy, so a preimage search is infeasible and a password hash would add nothing.
  - The sealed columns are `NOT NULL`.
- **K9. Presentation.**
  - `enter_job(p_job text, p_entity uuid, p_connection uuid, p_grant bytea)`.
  - The three-argument `enter_job` is **dropped**, not left as an overload.
  - `withSystem` takes the grant as a `Uint8Array` and refuses any other type, or a length other than 32, before any query runs.
  - The worker calls `withSystem` inside the grant opener's callback, so the opener zeroes the plaintext when the callback settles.
- **K10. Comparison.**
  - The comparison runs inside `enter_job`: `pg_catalog.sha256(p_grant) = g.grant_hash`, together with `g.connection_id = p_connection AND g.entity_id = p_entity AND g.revoked_at IS NULL`.
  - It compares digests, not grants. Timing can reveal at most a prefix of the digest of a 256-bit secret, which leads nowhere, so no constant-time primitive is needed.
  - No JS code compares grants.
  - The grant check runs **before** principal resolution. Otherwise a P0002 against a 42501 would tell a caller with no grant whether a connection currently has a valid principal.
- **K11. Revocation and logging.**
  - **Revocation:** set `revoked_at`, never DELETE. The row stays for audit until the connection is deleted (FK `ON DELETE CASCADE` from `provider_connection`).
  - A relink revokes the old grant and mints a new one in one transaction. Relink is built in POLY-194, or here if the ruling builds that matrix row.
  - **Logging:** link writes `audit_event` kind `connection.linked`, payload `{connection_id, provider}`. The payload never carries the grant, its hash or a sealed column.
  - A refused `enter_job` writes nothing, because the transaction rolls back. The worker logs only the job name, entity_id, connection_id, and the error's `name` and SQLSTATE.
  - **Postgres logging:** a test pins, as `poly_worker`, `log_statement` ∈ {`none`, `ddl`}, `log_parameter_max_length_on_error = 0`, and either `log_min_duration_statement = -1` or `log_parameter_max_length = 0`. These are the defaults, and they are superuser-only settings, so `poly_worker` cannot raise them. The pin catches a future config change that would write bind parameters to the server log. If meeting it needs a Compose change, that comes to the lead first.
  - **Never:** the plaintext grant never reaches a log, an error message, an HTTP response or a DTO. The hash and the sealed form never reach `poly_app`'s SELECT.

## RLS and the marker's reach

- **K12. The marker carries its scope.**
  - `app.tx_identity` gains `job_entity_id uuid` and `job_connection_id uuid`, written only by `enter_job`.
  - Add `CHECK ((kind ~ '^system:') = (job_entity_id IS NOT NULL))`, and `job_connection_id IS NULL` unless the kind is `system:`.
  - Add two invoker readers, `app.job_entity_id()` and `app.job_connection_id()`, built like `current_user_id()`. They fail closed to NULL in an unmarked transaction.
- **K13. Worker policies on the import tables.** These are `TO poly_worker` only, and never shared with `poly_app` through `visible_entities`, which would hand the worker the linker's whole entity list. Each is `USING`/`WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'))`. The `has_role` term re-checks the linker on every statement.
  - `provider_connection`: SELECT, including the credential columns, for the marker's own row only. No UPDATE in this loop: POLY-193 adds the status-column UPDATE.
  - `provider_account`: SELECT only.
  - `import_batch`: INSERT, SELECT, and UPDATE of status and counts.
  - `raw_transaction`: INSERT and SELECT. No UPDATE and no DELETE.
  - `raw_transaction` and `import_batch` carry `connection_id`, with a composite FK `(entity_id, connection_id, provider_account_id)` to `provider_account`, so the scope check is by connection, not only by entity.
- **K14. Nothing outside the import tables under a system marker.**
  - Today `poly_worker` holds SELECT on `entity`, `membership`, `audit_event`, `notification`, `entity_type` and nine `invitation` columns, under policies `TO poly_app, poly_worker` keyed on `visible_entities()` and `has_role()` (`grants.ts` lines 263–297). Under an `import_poll` marker, those policies would show the worker the linker's entities, members, audit trail, notifications and, for an owner, invitations. That breaks criterion 5.
  - Rule: revoke those SELECT grants from `poly_worker` (entity_type stays, because it is reference data) and drop `poly_worker` from those six policies' `TO` lists. Before the revoke, the builder greps `apps/worker/src` and `packages/db/src/jobs.ts` and shows that no worker path reads those tables except through a definer. If one does, it comes to me.
  - Do **not** neuter `has_role` or `visible_entities` under system markers instead: K13 needs `has_role` to keep working.
- **K15. Web policies (`poly_app`).**
  - `provider_connection`:
    - SELECT, viewer and up, of the non-sealed columns only. Column grants hold this: `poly_app` has INSERT and UPDATE on `enc, ciphertext, key_id, alg_version`, and no SELECT on them.
    - INSERT `WITH CHECK (app.has_role(entity_id,'manager') AND linked_by_user_id = app.current_user_id() AND app.step_up_fresh())`. Step-up is checked in the database, as §4.2 requires; the route's check only gives a clean 403 early.
    - `CHECK` that the four credential columns are all NULL or all NOT NULL. The fake source stores NULLs.
  - `provider_account`:
    - SELECT, viewer and up.
    - INSERT, manager and up, in the link transaction.
    - UPDATE of `custodial_account_id` and `tracked` only, manager and up. A mapping change writes `audit_event` kind `provider_account.mapped`, payload `{provider_account_id, from, to}`, from a trigger.
    - The composite FK `(entity_id, custodial_account_id)` refuses another entity's account.
  - `import_batch`: SELECT, viewer and up. INSERT, manager and up (the upload-csv-ofx row).
  - `raw_transaction`:
    - SELECT, **manager and up, for the whole row.**
    - Column grants cannot separate a viewer from a manager, because every web user is the same DB role, `poly_app`. So the payload's protection is a row policy, or a separate payload table with its own manager policy. A column grant alone is a wrong build.
    - INSERT, manager and up.
    - No UPDATE or DELETE grant to `poly_app` in this loop.
  - `app.job_grant`: INSERT `WITH CHECK (app.has_role(entity_id,'manager') AND app.step_up_fresh() AND EXISTS (connection with this id and entity_id, and linked_by_user_id = app.current_user_id()))`.
- **K16. Unlink and relink matrix rows:** gate them with `requires` until POLY-194. Building policies here for actions with no route gives reach with no endpoint test (C-17).
- **K17.** `dedup_hash` is readable only where `payload` is (K15, K27).

## C-60, the 0-rows half

- **K18.** No fallback: there is no context-free path and no earliest-owner path for a job with a connection.
- **K19.** `job_targets('import_poll')` returns a connection only when all of these hold:
  - its `linked_by_user_id` has a `membership` on the connection's entity with role manager or owner;
  - the user row exists, with no deletion stamp if the account-deletion flow tombstones rather than deletes;
  - `link_health = 'ok'`.
  
  Otherwise `enter_job` raises P0002 and the job writes 0 rows.
- **K20. `linked_by_user_id` and account deletion.** The ruling picks the FK action, and it must meet all three of these:
  - account deletion is not blocked;
  - the connection is not deleted silently, because C-60 forbids a silent stop (POLY-193 builds the flip);
  - the job writes 0 rows afterwards.
  
  `ON DELETE CASCADE` fails the second point. A plain FK with no action fails the first. A "wrong builds" item covers both.

## Link API (web, fake source only, manager and up)

- **K21. Routes.** Link a connection, and map or unmap a provider_account. The ruling names the routes.
  - The body is schema-validated, and `400` on a mismatch.
  - The entity comes from the route and RLS. `linked_by_user_id` comes from the marker. The body never supplies a user, entity_id, grant, hash or sealed field: an extra key is a `400`.
  - The response carries the connection id, its provider_accounts (name and last-4), and nothing sealed, hashed or grant-shaped.
  - Accepting the `fake` source on every deployment is not a security finding: a manager can already write any draft in their own entity, and the fake source gives no reach beyond that.
- **K22. Step-up.** Link needs a fresh step-up, both in the route (403 `{code: 'step_up_required'}`, the existing `recent-auth.ts` shape) and in the database (K15). Mapping needs none, per §4.2.1, but writes an audit_event.
- **K23. Rate limit.** Add `'link'` and `'map'` to `LimitedAction` and use the existing limiter at its existing numbers (10 per account and 30 per address, per one-minute window). The 11th request gets 429 `too_many`, before any DB write. A test proves request 11 is refused with no row written, beside a positive case for request 10.
- **K24. Audit.** `connection.linked` and `provider_account.mapped`, as in K11 and K15, written in the same transaction as the change.

## De-dup hash

- **K25. Inputs.** The ruling and ARCH own the field list, from mosko-fintech 021. Security requires:
  - SHA-256 over a **length-prefixed canonical encoding**, never a delimiter join, which makes `("a|b","c")` collide with `("a","b|c")`;
  - `provider_account_id` is the first field, so the same bank row under two connections, or two entities, hashes differently;
  - `import` computes it, never the adapter;
  - a golden-vector test pins the bytes.
- **K26. Scope.**
  - The unique index is `(entity_id, dedup_hash)`, and the conflict target is exactly that: `ON CONFLICT (entity_id, dedup_hash) DO NOTHING`.
  - A global unique index on `dedup_hash` would let a row in entity A suppress entity B's row, and A's duplicate count would then show that B holds that transaction. That is a cross-tenant existence oracle, and also a denial of service.
- **K27. Leakage.** The hash's inputs (date, amount, payee) have low entropy, so anyone who reads the hash can brute-force the payload. It is therefore held to the payload's rules: readable manager and up only (K17), never in a DTO a viewer receives, and never logged.

## Exact texts (qa takes texts only from here and the ruling)

| Where | Case | SQLSTATE / status | Message or body |
|---|---|---|---|
| `enter_job` | not called on its own | 42501 | `an identity definer must be called on its own` (canonical text `SELECT app.enter_job($1, $2, $3, $4)`) |
| `enter_job` | bad job name | 22023 | `invalid job name` |
| `enter_job` | job not on K2's list (a connection is given) | 42501 | `job <name> is not allowed` |
| `enter_job` | `p_connection` NULL, job not on K1's list (every job, this loop) | 42501 | `job <name> requires a connection` |
| `enter_job` | `p_grant` NULL | 22004 | `a job grant is required` |
| `enter_job` | `octet_length(p_grant) <> 32` | 22023 | `invalid job grant` |
| `enter_job` | identity already set / not first write | 42501 | existing texts, unchanged |
| `enter_job` | wrong grant, revoked grant, another connection's or entity's grant | 42501 | `job grant refused` |
| `enter_job` | grant valid, no principal (C-60) | P0002 | `job <name> resolved no single principal` (existing) |
| `job_schedule` | not called on its own | 42501 | `an identity definer must be called on its own` |
| `job_schedule` | as `poly_app` / PUBLIC | 42501 | `permission denied for function job_schedule` |
| `job_targets` | as `poly_worker` | 42501 | `permission denied for function job_targets` (existing guard) |
| `provider_connection` | `poly_app` selects a sealed column | 42501 | `permission denied for table provider_connection` |
| `app.job_grant` | `poly_app` selects `grant_hash` or a sealed column | 42501 | `permission denied for table job_grant` |
| `app.job_grant` | `poly_worker` selects anything | 42501 | `permission denied for table job_grant` |
| RLS insert refusals (viewer link, no step-up, wrong linker, another entity, worker outside its scope) | | 42501 | `new row violates row-level security policy for table "<table>"` |
| viewer SELECT of `raw_transaction` | | none | 0 rows, beside a manager positive case returning the rows |
| worker SELECT of `entity`/`membership`/`audit_event`/`notification`/`invitation` | | 42501 | `permission denied for table <table>` (after K14) |
| `@poly/secrets` | bad purpose | `BindingInvalid` | `the credential binding is invalid: purpose` |
| `@poly/secrets` | grant blob through a credential opener, or the reverse | `OpenFailed` | `the sealed credential did not open` |
| `withSystem` | grant not a 32-byte `Uint8Array` | `TypeError` | `withSystem: a job grant is required` |
| `withSystem` | P0002 | `NoPrincipalError` | existing |
| link route | viewer | 403 | existing forbidden shape |
| link route | no fresh step-up | 403 | `{code: 'step_up_required'}` |
| link and map routes | 11th in a window | 429 | `too_many` |
| link and map routes | extra or malformed key | 400 | the ruling names the body |

## Wrong builds that would pass a naive test

1. The three-argument `enter_job` is left in place beside the four-argument one. Grants then mean nothing, and a "valid grant works" test still passes. The pin: exactly one `app.enter_job`, with arguments `p_job text, p_entity uuid, p_connection uuid, p_grant bytea`.
2. The grant is checked after `job_targets`. Every refusal test still passes, but the P0002 against 42501 order is an oracle. The pin: a wrong grant on a connection whose linker has lost membership gives 42501 `job grant refused`, not P0002.
3. The revocation check is missing and the hash still compared. "Revoked" tests that use a *wrong* grant still pass. The pin: present the **correct** plaintext of a revoked grant; expect 42501.
4. The grant row is matched on `grant_hash` alone, with no `connection_id` and `entity_id` predicate. The pin: connection X's valid grant, presented for connection Y in the same entity and for an entity B connection, gives 42501 for each.
5. The worker policies are written `TO poly_app, poly_worker USING (entity_id = any(visible_entities()))`. A same-entity test passes. The pin: the linker manages two entities, and an import_poll marker for entity A reads 0 rows and fails to insert into entity B's import tables.
6. The scope is by entity only. The pin: a marker for connection X fails to insert a raw row under connection Y's provider_account in the same entity.
7. K14 is skipped. "Reads no non-import table" passes when the linker has no rows in those tables. The pin: the linker owns the entity with members, audit events, notifications and a pending invitation; each SELECT under the marker is refused, beside the same SELECT as the linker through `withSession` returning rows (the positive control).
8. The viewer's payload is hidden by a column grant. It passes for a test that connects as a separate role. The pin: a viewer and a manager, both through `withSession` as `poly_app`, give 0 rows for the viewer and the rows for the manager.
9. Step-up is checked only in the route. The route test passes. The pin: the policy test inserts `provider_connection` and `job_grant` through `withSession` with a stale `recent_auth_at`, and expects 42501, beside a fresh-stamp positive case.
10. `ON CONFLICT DO NOTHING` uses a global unique on `dedup_hash`. A same-entity re-run passes. The pin: an identical row in entity A, then in entity B; B inserts it, and B's batch counts 0 duplicates.
11. The dedup hash uses a delimiter join. The pin: the golden vector, plus a two-field ambiguity pair that must differ.
12. The purpose is added to `Binding` but left out of `encodeAad`. The type tests pass. The pin: a grant blob through a credential opener gives `OpenFailed`, and the reverse too, with the golden AAD bytes.
13. C-60 is checked only at `enter_job`. The pin: membership is removed by another committed transaction after `enter_job`; the job's next INSERT gives 42501.
14. `job_targets` checks the membership but not the role. The pin: the linker downgraded to viewer gives P0002, and 0 rows.
15. The grant is held as a hex or base64 string between the opener and `withSystem`. Functionally green. The pin: a type test that `withSystem`'s grant parameter is `Uint8Array`, and a unit test that the grant buffer is all-zero after `withSystem` resolves and after it rejects.
16. `job_schedule` returns `linked_by_user_id` or `grant_hash` "for convenience". The pin: an exact column list, by name and order.
17. "Nothing leaked" checks without a positive control. The pin: the test recovers the grant (it seals with a test-time keyring and opens it as the superuser), plants it once in a captured log line, sees the scanner flag it, then shows the response bodies and worker logs are clean.

## Existing guards touched (grepped at d9add2e8; none loosened)

| Guard | Stays green? | Why |
|---|---|---|
| `tests/db/pgtap/07_identity_marker.sql` :70 (signature), :75–76 (owner, definer, search_path, return type), :79 (EXECUTE grantees), :86 (enter_* list) | :70 **moves** to the four-argument signature; the rest stay green if K9 drops the old function and keeps the owner `poly_authz` and the `text` return | an exact pin, edited, not loosened |
| same file :139 (the app function list) | **moves**: adds `job_schedule`, `job_entity_id`, `job_connection_id`, and any minting definer | an exact list |
| same file: tx_identity columns and CHECK | **moves** with K12 | |
| `tests/db/pgtap/01_roles.sql` :77–83, :108–109 | green: job_targets keeps its owner, definer, empty search_path and no grantee | |
| `01_roles.sql` :110 (`M1: job_targets returns zero rows`) | **retired**, replaced by K19's cases | the real body lands here |
| `tests/db/helpers/grants.ts` :280 and :263–297 | **moves**: the `enter_job` signature; K14's revokes; new grants on the import tables and job_schedule | an exact grant snapshot |
| `tests/db/identity-marker.test.ts` :45, :82, :97–106, :134, :181, :318–330, :370, :441 | **moves**: the canonical text becomes `$1, $2, $3, $4`; seeded `job_targets` bodies need a seeded grant; `qa_job` must be on K2's list in-test (or the tests use `import_poll`) | the same refusals, new arity |
| `tests/db/wrappers.test.ts` :66–153 | **moves**: `withSystem` calls gain a grant; :67 ("no principal" when job_targets is empty) becomes "grant refused" or P0002, depending on the seed | |
| `tests/db/helpers/marker.ts` :14 | **moves**: `\bind` gains the grant | |
| `packages/db/src/marked-of.test.ts` :13, :58–62 | **moves**: the mock regex still matches `enter_job`; the `withSystem` call gains a grant | unit, no container |
| `packages/db/src/rollback-failure.test.ts` :231 | **moves**: the `withSystem` call gains a grant | |
| `layers.json` reservedLiterals `enter_job` → `context.ts`; fixture `36-reserved-literal` | green if the literal stays in `context.ts` alone. **Add** `job_schedule` as a reserved literal in exactly one file | |
| `layers.json` confined `packages/db/src/jobs.ts` and `tests/layers/mail-137.test.ts` :29–30 (exact importer list) | green only if the schedule reader is **not** put in `jobs.ts`. Put it in a new confined module (for example `packages/db/src/schedule.ts`, importable only by the poll job). Widening `jobs.ts`'s importers would hand the poll job the purge and mail definers | |
| `tests/layers` 09-secrets-open (`fail-open-in-import`, `pass-open-in-worker`), 15-dynamic-restricted, 14-disable-proofing, 16-config-comment-off | green: the poll imports `secrets/open` from `apps/worker`, and import takes the type only | |
| `tests/config/seceng-static.test.ts` :32–37 (no `console.*` in `apps/worker/src`) | green if the poll logs through the existing logger | |
| `tests/config/check-config.test.ts` :137–139 (only `keyring.ts` reads a file in `packages/secrets/src`) | green: K5 adds no file read | |
| `tests/ci/db-areas.test.ts`, `db-filter-imports.test.ts` | **moves**: new `tests/db` files get `DB_AREAS` entries; `packages/import` joins `TABLE.db` | |
| `tests/db/auth-service-grants.test.ts` :59 | green: `poly_app` gains no `enter_*` | |
| `tests/db/matrix.test.ts` | **moves**: the probes for read-raw-payload, upload-csv-ofx and link-connection; unlink and relink gated under K16 | |
| `packages/secrets` tests | as listed under S3 | |
| `apps/web/src/lib/server/rate-limit.test.ts` | check: if it pins the `LimitedAction` list, it moves by `'link'` and `'map'` | |

## Risks for the Principal

This design accepts none on its own. Two points could turn into one if the ruling departs from these conditions:

- **If K1's list is not empty** (option (a) with entries): the mechanism is that a no-connection job runs as the entity's earliest owner with no grant. The attacker's reach, for anyone with SQL as `poly_worker`, is that job's policies, over every entity. The stronger option is (b), entity grants; it costs a mint on entity creation plus a one-off backfill command. This goes to the Principal at POLY-109, not in this loop.
- **If K7 or K9 lets the grant become a JS string:** that extends R-43's mechanism, a string that cannot be wiped, to grants. The reach is someone who reads the worker's memory, and that person already holds the keyring. The stronger option, bytes end to end, costs nothing here, so it is a condition, not a risk.

The SECURITY text (§4.4, C-60's scoped grants, §11's narrowed worker reach, and §4.2.1's `linked_account` renamed to `provider_account`) waits for the ruling, as briefed.

## Addendum A1: the architect's F1, F2 and draft leans (draft at base d9add2e8, §0 to §2)

Where this addendum and K1 to K27 differ, this addendum holds.

- **F1: adopted.** It is K12. Add one clause: `job_connection_id` is NOT NULL when the kind is `system:import_poll`.
- **F2: adopted, under these conditions.**
  - **K28.** `app.current_user_id()` returns NULL when the marker's kind matches `^system:`, and is unchanged for `web` and `signup`. `current_session_id()` is already NULL for a job.
    - Effect: under a job marker, every policy and definer keyed on `current_user_id`, `has_role` or `visible_entities` gives nothing. That covers the 23 migration files that call it.
    - Where that NULL would refuse, it now refuses for jobs too, and fails closed. Examples: `seat_creator`, the 0013 step-up and second-step guards, 0019:250, 0021:269/390, 0027:495 and 0034:223.
  - **K29. The guards F2 opens.** Some guards treat a NULL user as meaning "no identity: the operator or sign-in path". Under F2 a job marker passes them:
    - `enter_new_user` (0007:33);
    - `claim_invitations` (0007:58, 0023:235, 0025:22, 0031:584);
    - `issue_operator_invitation` (0009:39/83, 0031:858) and the `invitation_operator_issue` policy (0009:15, `TO poly_govern`);
    - `reset_second_step` (0013:542, 0016:167, 0026:25, 0027:57);
    - the triggers `sync_second_step` (0013:331) and `require_enrolled_inviter` (0013:426), which skip their check when the user is NULL.
    
    Reachability today: `poly_worker` holds EXECUTE on none of these functions. Its EXECUTE set is the snapshot in `grants.ts` (lines 277–288, plus `arm_invitation` at line 73), and none of those bodies tests the user for NULL. The two triggers fire on `user`, `two_factor` and `invitation`, none of which `poly_worker` can write. So **F2 opens nothing reachable now.** The conditions:
    - (a) a pgTAP pin: `poly_worker` holds no EXECUTE on any function listed above;
    - (b) the exact `grants.ts` snapshot stays the review point for any new worker grant;
    - (c) SECURITY gains the rule that a new "no identity" guard tests that no marker row exists, never that `current_user_id()` is NULL. I write that text after the ruling.
  - **K30. `app.job_scope()`.** An invoker function, EXECUTE `poly_worker` only, which `poly_app` cannot call. It returns `(principal, entity_id, connection_id, job)` from the marker **only while the principal currently holds manager or owner on `job_entity_id`**, checked on each call. Otherwise, and outside a job marker, it returns NULL. The C-60 mid-run check (wrong build 13) therefore lives in `job_scope`.
    - **No three-argument `has_role(user, entity, role)`.** If any role that `poly_app` can reach held EXECUTE on one, it would answer "does user X hold role R on entity E?" for any X, a membership oracle. K13's `app.has_role(entity_id,'manager')` term is replaced by `job_scope()` being non-null with a matching entity_id and connection_id.
  - **K31. K14 stays in force alongside F2.** The draft says `poly_worker` "has no other tenant grant" (unmeasured). That is wrong: it holds SELECT on `entity`, `membership`, `audit_event`, `notification`, nine `invitation` columns and `entity_type` (`grants.ts` lines 263–297). Each guard gets a case that isolates it:
    - F2: under a valid `import_poll` marker, `SELECT app.current_user_id()` is NULL, `app.visible_entities()` is `{}`, and `app.has_role(E,'viewer')` is false. The positive twin is the same three calls through `withSession` as the linker.
    - K14: `has_table_privilege('poly_worker', t, 'SELECT')` is false for those five tables.
    - **On the draft's "measured needed":** `poly_worker` holds no grant on `journal_entry` or `custodial_account`, so a job marker gets 42501 there today, not rows. The red-today evidence is the five tables above, read as the linker's rows under a seeded `job_targets`.
  - **K32. POLY-109's verifier and the tax freeze are affected, by design.** Neither inherits any reach. Each issue adds its job name to K1's list, a `poly_worker` grant on exactly the tables it touches, and policies keyed on `(app.job_scope()).job = '<name>' AND entity_id = (app.job_scope()).entity_id`. Each comes to seceng at that issue's ruling. Any `audit_event` a job writes takes `actor_user_id` from `job_scope().principal`, because under F2 `current_user_id()` is NULL. That applies to POLY-193's producers too.
- **S1 text.** Keep K1's distinct `job <name> requires a connection`. The draft's single `job grant refused` cannot show that the allowlist check fired rather than a grant lookup that found nothing, so it fails the brief's isolating-case rule.
- **S3: K5 stands.** The draft's lean, `provider = 'job-grant:' + provider`, does not pass `aad.ts`'s grammar `^[a-z][a-z0-9-]{0,31}$`:
  - the colon is refused;
  - `job-grant:` plus a 31-character provider is 41 characters;
  - every grant seal would therefore throw `BindingInvalid('provider')`.
  
  Making it work means changing `packages/secrets` anyway. The KAT is not affected by K5 either way: `kat.test.ts` calls the suite, not `encodeAad`.
- **The grant parameter: K9 stands, as `p_grant bytea` of 32 bytes.** The draft's `text` with `convert_to(...,'UTF8')` makes the worker hold the grant as a JS string (R-43). The digest is `sha256(p_grant)`.
- **`app.job_grant` through definers only: adopted.** It replaces K4's `poly_app` column SELECT and K15's INSERT policy. **K33.** `app.mint_job_grant` (owner `poly_authz`, `search_path ''`, EXECUTE `poly_app` only) refuses unless all of these hold:
  - it is called on its own (the exact-call check);
  - the marker's kind is `web`;
  - `app.has_role(entity,'manager')`;
  - `app.step_up_fresh()`;
  - the connection's `linked_by_user_id = app.current_user_id()`;
  - the connection was inserted by this transaction (`xmin` is the current xid);
  - the hash and the sealed columns are well formed.
  
  `jobs` is set inside the definer to `{import_poll}` and never taken from the caller.
- **`raw_transaction_payload` as a separate table: adopted** (draft §1.3). It meets K15.
  - **K17 and K27 are revised:** viewers may read `raw_transaction` and its `dedup_hash`, because its inputs are columns that viewers already read.
  - The hash must take **no input from `raw_transaction_payload`**, nor from any field a viewer cannot read. If it did, the hash would brute-force a payload-only field.
- **Worker writes to `provider_account`: adopted for INSERT and for UPDATE of `name` only.** `tracked` and `custodial_account_id` are never writable by `poly_worker`: a worker that could change the mapping could redirect where bank data posts, and the mapping is a manager's decision (§4.2.1). The pin: an UPDATE of `custodial_account_id` under a valid marker gives 42501 `permission denied for table provider_account`.
- **The fake source's credential columns are NULL, by CHECK: adopted.** The S3 swap tests seed a non-fake connection directly, as the superuser, with test-time keys.

Exact texts added:

| Where | Case | SQLSTATE | Message |
|---|---|---|---|
| `mint_job_grant` | not called on its own | 42501 | `an identity definer must be called on its own` |
| `mint_job_grant` | stale step-up | 42501 | `step_up_required` |
| `mint_job_grant` | any other precondition (not a web marker, below manager, not the linker, connection not from this transaction, malformed input) | 42501 | `job grant mint refused` |
| `mint_job_grant` | second mint for the connection | 23505 | `duplicate key value violates unique constraint "job_grant_pkey"` |
| `mint_job_grant` | as `poly_worker` | 42501 | `permission denied for function mint_job_grant` |
| `job_scope` | as `poly_app` | 42501 | `permission denied for function job_scope` |
| worker UPDATE of `provider_account.custodial_account_id` or `tracked` | | 42501 | `permission denied for table provider_account` |

## F2: the form that stands is K13, K14 and K34

- **K13 and K14 stand.** `app.current_user_id()` is **not** changed, and it keeps returning the linker under a job marker. Of addendum A1, these are **withdrawn**:
  - K28;
  - K29's three conditions, (a) to (c). No guard is opened, so they are not needed;
  - K30's `job_scope`. No accessor is needed: policies read K12's `app.job_entity_id()` and `app.job_connection_id()`, and `has_role` keeps working;
  - K31's F2 test case;
  - K32's sentence on `actor_user_id`;
  - A1's exact-text row for `job_scope`.

  What stays from A1: F1 and K12; no three-argument `has_role`; K14, with its own case; K32's rule that a later job gets reach only from its own policies; K33; the separate payload table; the 32-byte `bytea` grant; and every other item.
- **Measured** at the tip of this branch: `grep '^poly_worker' tests/db/helpers/grants.ts | grep -iE 'journal|ledger|custodial|account|posting'` matches nothing. poly_worker holds no grant on any ledger or custodial table. Its tenant SELECTs are the five tables in K14, plus `entity_type`.
- **What not nulling `current_user_id` costs, and the guards that pay for it.**
  - **K34:** a pgTAP pin over `pg_policies`.
    - Every policy whose `roles` include `poly_worker`, on a table in `public` or `app`, has a `qual` (and a `with_check`, where set) that calls `app.job_entity_id()`.
    - The exceptions are a fixed list: `entity_type_select` (reference data) and `tx_identity_own`.
    - It is shown red on a planted policy written `TO poly_worker USING (entity_id = any(app.visible_entities()))`.
    - With K14's revokes, the five `TO poly_app, poly_worker` policies drop `poly_worker`, so the pin starts green.
  - **K35:** revoke EXECUTE on `app.visible_entities()` and `app.owner_count(uuid)` from `poly_worker`. Under a job marker, these would list the linker's entities and their owner counts.
    - After K14, no policy that applies to `poly_worker` calls either function, and no worker code does: `apps/worker/src`, `packages/db/src/jobs.ts` and `packages/mail/src` were grepped and contain no call.
    - `grants.ts` moves by those two lines.
  - **K36:** `app.has_role` gains one term: under a `system:*` marker it returns false unless `$1 = app.job_entity_id()`.
    - Without it, a job could ask `has_role(E, r)` for any entity E and learn the linker's role there, a membership oracle on the linker.
    - `web` and `signup` behaviour is unchanged, because `job_entity_id()` is NULL there and the term applies only to system kinds.
    - Pins: under an `import_poll` marker for entity A, `has_role(B,'viewer')` is false where the linker owns B. The positive twin is `has_role(A,'manager')`, which is true.
- **What not nulling gains.** No guard that treats a NULL user as "no identity" opens to a job, so the list in K29 stays closed with no pin to maintain. A job's `audit_event` rows keep `actor_user_id` set to the linker, with the actor taken from the marker's kind.
- **K13's live check, restated.** `app.has_role(entity_id, 'manager')` runs on every statement against the linker. That is the C-60 mid-run check (wrong build 13).
- **The `job_grant` primary key (the architect's second point): accepted for this loop.** `connection_id` stays the primary key, and A1's 23505 text `job_grant_pkey` stands.
  - That differs from K4's partial unique index and from K11's "a relink keeps the revoked row".
  - In this loop no path revokes or relinks: unlink and relink stay gated under K16, and the revoked-grant tests seed `revoked_at` as the superuser.
  - **Carried to POLY-194:** when relink lands, the key becomes `id` plus a partial unique index on `(connection_id) WHERE revoked_at IS NULL`, so a revoked grant stays for audit. That issue's ruling comes to seceng.

## K20: agreed with the architect (ON DELETE NO ACTION)

- I agree with **`linked_by_user_id` → `user` ON DELETE NO ACTION.**
  - ARCH §3.1: account deletion tombstones the user row and never deletes it, and it removes the user's memberships. NO ACTION therefore never fires on the deletion path.
  - The connection stays, so nothing stops silently. POLY-193 flips it to `principal_invalid`.
  - The job resolves no principal under K19's membership clause, so it raises P0002 and writes 0 rows.
- A hard DELETE of a linker's user row (a superuser, or a future purge) is refused. That fails loudly, which is the intended direction.
- **The account-deletion route is not built** (grep at this tip: no deletion definer in `packages/db/migrations`, no route in `apps/web/src`). So this loop's C-60 test reproduces the tombstone's effect: memberships removed and the user row kept. The test title names the deletion issue. That issue re-runs the test through its real route, and adds one case: deleting an account that holds a link succeeds and does not delete the connection.
- K19's "no deletion stamp" clause is redundant once memberships go, but it stays as a second term. It gets its own case: a user row stamped as a tombstone while the membership is still present resolves no principal.
