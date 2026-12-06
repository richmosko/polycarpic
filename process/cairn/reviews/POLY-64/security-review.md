---
kind: review
issue: POLY-64
sub-issue: POLY-64a
author: seceng
---
# POLY-64 security review

## Ruling review (arch-ruling.md @ c5233a4f, against security-conditions.md @ 4a262468)

**Verdict: pass with conditions.** Every condition in force at 4a262468 is adopted:
- K1–K36 as they stand;
- the exact-texts tables;
- W1–W17;
- K20 and D2.

None of RC1–RC9 below changes a seam or a test seam that qa has published. qa takes their texts from this file, alongside the ruling. The builder applies them; they need no re-ruling.

### Clause by clause

| Ruling clause | Against | Result |
|---|---|---|
| §0 F1, the marker's scope columns, CHECKs and readers | K12 | pass; see RC5 for the readers' EXECUTE set |
| §0 F2, K14 revokes and `TO` lists, K35, K36, K34 pin, K13's live check | the F2 section, K13, K14, K34–K36 | pass. The K36 term may read `app.job_entity_id()`, because F1's CHECK ties a non-null value to `system:` kinds |
| §0 D2, `job_grant` keyed on `connection_id` | the F2 section | pass |
| §0 D3, the tombstone term moves to POLY-115 | K19 | pass, ruled below (RC9) |
| §0 K20 and §8.1 #9, NO ACTION | K20 | pass; RC7 names the constraint and the text |
| §1.1 tables | K8, K15, K25–K27, A1 | pass. The provider grammar matches `aad.ts` |
| §1.2 `enter_job`, its order of checks and texts | K1, K2, K9, K10, exact texts | pass. The grant is checked before principal resolution (W2). A null connection is refused with K1's own text (isolating) |
| §1.2 `job_targets`, `job_schedule` | K3, K19 | pass |
| §1.2 `mint_job_grant` | K33 | pass; see RC4 |
| §1.2 web policies | K15, A1 | pass with RC1 and RC2: the column grants on `provider_connection` are not stated |
| §1.2 worker policies | K13, A1 | pass with RC3: the worker's INSERT column grant on `provider_account` is not stated |
| §1.2 audit, freeze triggers, matrix | K11, K15, K16, K24 | pass |
| §2 `packages/secrets` | K5, K6 | pass |
| §3 `hash.ts` | K25–K27, A1 | pass (see the note on the hash) |
| §3 `ingest.ts` | K6, K26 | pass with RC8 (the failed-batch write) |
| §3 `link.ts` | K7, K21, K33 | pass with RC1: `actorUserId` must not reach the insert |
| §4 `withSystem`, `schedule.ts`, `layers.json` | K9, the guard table | pass; see RC4 |
| §5 the worker job | K6, K9, K11 | pass |
| §6 the routes | K21–K23 | pass. `{code:'invalid'}` becomes the 400 text |
| §7 who builds what | the guard table | pass with RC6: the K11 log pin has no file |
| §8 additions 1–13 for qa | W1–W17 | pass. They add to W and loosen nothing |

**Note on the hash.** The id path has three fields and the structural path has six. Every field is length-prefixed, so the two encodings cannot collide: the first prefix after `provider_account_id` would have to be equal, which forces the same length, and then the totals differ. No mode tag is needed. Every input is a `raw_transaction` column, so viewers already read what the hash is built from.

### Conditions

- **RC1. A link cannot name its user.**
  - `provider_connection.linked_by_user_id` gets `DEFAULT app.current_user_id()`, and `poly_app` holds no INSERT privilege on that column.
  - `linkFake` drops the `actorUserId` parameter, so web code has no way to name a user (A-39's rule for `withSession`).
  - K15's `WITH CHECK (linked_by_user_id = app.current_user_id())` stays as the second guard.
  - Test: an INSERT as `poly_app` that names `linked_by_user_id` fails with 42501 `permission denied for table provider_connection`. Beside it, the link without the column stores the marker's user.
- **RC2. `poly_app`'s column grants on `provider_connection`.**
  - INSERT on `(entity_id, provider, source_type, enc, ciphertext, key_id, alg_version)`, plus `id` only if the code generates ids.
  - SELECT on every column except the four sealed ones.
  - No UPDATE in this loop: relink is gated by K16, and `link_health` is POLY-193's.
  - `grants.ts` pins it.
  - Test: an UPDATE of `link_health` as `poly_app` fails with 42501 `permission denied for table provider_connection`.
- **RC3. The worker cannot set a mapping on insert.**
  - `poly_worker`'s INSERT column grant on `provider_account` leaves out `custodial_account_id` and `tracked`, as its UPDATE grant does.
  - Test: an INSERT under a valid marker that names `custodial_account_id` fails with 42501 `permission denied for table provider_account`. Beside it, an INSERT without that column succeeds.
- **RC4. A reserved literal for `mint_job_grant`.**
  - `layers.json` `reservedLiterals` gains `"mint_job_grant": ["packages/import/src/link.ts"]`.
  - Fixture: `fail-mint-job-grant-in-worker.ts` (path `apps/worker/src/x.ts`) is refused by `poly/reserved-literal`, and a pass case sits in `link.ts`.
- **RC5. Who can run the scope readers.**
  - EXECUTE on `app.job_entity_id()` and `app.job_connection_id()` goes to `poly_worker` and to `has_role`'s owner only. It is revoked from PUBLIC.
  - `grants.ts` and `07_identity_marker.sql`'s function list pin it.
- **RC6. A home for the K11 log pin.**
  - K11's Postgres logging pin lands in `tests/db/import-enter-job.test.ts`, run as `poly_worker`.
  - It checks: `log_statement` ∈ {`none`, `ddl`}; `log_parameter_max_length_on_error = 0`; and either `log_min_duration_statement = -1` or `log_parameter_max_length = 0`.
  - If meeting it needs a Compose change, that comes to the lead first.
- **RC7. Name the FK and pin its text.**
  - The migration names the constraint `provider_connection_linked_by_user_id_fkey`.
  - §8.1 #9 (the hard DELETE of the linker's user row, run as the superuser) expects SQLSTATE 23503 with the message `update or delete on table "user" violates foreign key constraint "provider_connection_linked_by_user_id_fkey" on table "provider_connection"`.
- **RC8. The failed-batch write stays inside the grant.**
  - It runs inside the same `grantOpener.use` callback as the failed run, and passes the same buffer to a second `withSystem`.
  - The grant is never copied, re-opened or held after the callback settles.
  - W15's zero check also runs after a run whose `ingest` throws.
- **RC9. D3: ruled acceptable, with two carries.**
  - Until POLY-115 there is no deletion stamp on `public.user` (`packages/db/src/schema/auth.ts`) and no account-deletion route. So no account can be tombstoned while its memberships remain, and the membership term alone decides.
  - That makes the stamp term defence in depth, not a gap now. Moving it is not a risk acceptance.
  - This loop pins:
    - the membership-removed case, giving P0002 and 0 rows;
    - the downgrade-to-viewer case (W14);
    - RC7's FK refusal.
  - The two carries, which the lead files on POLY-115 as one comment:
    - (a) `job_targets` gains the stamp term. Its own case is a stamped user whose membership is still present, and it resolves no principal.
    - (b) The tombstone transaction removes the user's memberships in the same transaction as the stamp, and re-runs this loop's C-60 test through the real route. It adds the case that deleting an account that holds a link succeeds and leaves the connection in place.

### Exact texts added by this review

| Where | Case | SQLSTATE | Message |
|---|---|---|---|
| `provider_connection` | `poly_app` INSERT naming `linked_by_user_id`, or an UPDATE of any column | 42501 | `permission denied for table provider_connection` |
| `provider_account` | `poly_worker` INSERT naming `custodial_account_id` or `tracked` | 42501 | `permission denied for table provider_account` |
| `public.user` | hard DELETE of a linker's row | 23503 | `update or delete on table "user" violates foreign key constraint "provider_connection_linked_by_user_id_fkey" on table "provider_connection"` |
| link and map routes | malformed body or extra key | 400 | `{code:'invalid'}` |

## Existing tests: additions to the guard table

qa's list (`qa-64/temp/poly-64-moving-tests.md`, lines 21–22) names two tests that K14 and K35 move and that my guard table missed. Both moves tighten a guard; neither loosens one. The changes are right with the exact forms below.

- **`tests/db/pgtap/04_tenancy.sql`**
  - **:38 (the EXECUTE set): right.**
    - The expected array becomes exactly `ARRAY['has_role=>poly_app', 'has_role=>poly_journal', 'has_role=>poly_worker', 'owner_count=>poly_app', 'visible_entities=>poly_app']`.
    - The title becomes `EXECUTE: has_role to poly_app, poly_journal and poly_worker; owner_count and visible_entities to poly_app only (K35)`.
    - **:34 is unchanged and must stay green.** K36's `CREATE OR REPLACE` of `has_role` keeps it `STABLE`, `SECURITY DEFINER`, owned by `poly_authz`, with `search_path` pinned. If the build turns :34 red, the build is wrong; the pin does not move.
  - **:84–85 ("poly_worker can read all six"): right, in this form.**
    - Assert the exact set of tables, among the six, on which `has_any_column_privilege('poly_worker', 'public.' || t, 'SELECT')` is true. It must equal `ARRAY['entity_type']`, with the title `poly_worker reads entity_type only (K14)`.
    - Use `has_any_column_privilege`, not `has_table_privilege`. `invitation` is granted by column, and `has_table_privilege(…,'SELECT')` is already false for it today, so a check built on it would pass with the nine column grants still in place.
  - :89 stays.
- **`tests/db/tenancy.test.ts`, :426–431: right, in this form.**
  - The title becomes `poly_worker holds SELECT on entity_type only and no write privilege on any (K14)`.
  - The write check (`fff` for each of the six) stays. The current body never checked SELECT, despite its title, so this adds a check.
  - SELECT is checked with `has_any_column_privilege`, for the reason above: `t` for `entity_type`, and `f` for `entity`, `membership`, `invitation`, `notification` and `audit_event`.
  - **The new 42501 reads.** Under a valid `import_poll` marker, each of the five tables refuses a SELECT with 42501 `permission denied for table <table>`.
    - Each read sits beside its positive control: the same SELECT through `withSession` as the linker returns rows. This is the ruling's §8.1 #12.
    - The linker's fixture must hold a row in each of the five tables, invitation included (the linker as owner, with a pending invitation). W7 needs this.

## RC10: the public key web seals to (a ruling gap found by the builder)

Scope, as the lead decided it (`temp/poly-64-rc10-request.md`): this loop adds a reader and a config entry, and the link fails closed. There is no Compose change. Wiring the value onto the boxes goes to POLY-165.

- **RC10a. The variable.**
  - It is `CREDENTIAL_PUBLIC_KEY_FILE`, a file, following the OAuth client-id precedent: a public value mounted as a file.
  - The name ends in `_FILE`, so `SECRET_NAME_RE` (it matches CREDENTIAL and KEY) passes it untouched. `SECRET_NAME_ALLOW` does **not** change.
  - The plain stem `CREDENTIAL_PUBLIC_KEY` is then refused in staging and production by `check.ts:215`, as every registry stem is.
  - The registry row, in `packages/config/src/registry.ts`, is `{ var: 'CREDENTIAL_PUBLIC_KEY_FILE', services: ['web'], required: false, shape: 'line' }`, with `secret` left at its default.
  - `CREDENTIAL_KEYRING_FILE` keeps `services: []`.
- **RC10b. Format and checks.**
  - The file holds one line, `<key_id> <public key>`, matching `^([a-z0-9][a-z0-9-]{0,31}) ([A-Za-z0-9_-]{43})$`. The key_id grammar is `aad.ts`'s.
  - The key is base64url with no padding. It decodes to exactly 32 bytes, and re-encoding gives the same 43 characters, so non-canonical trailing bits are refused.
  - It is not 32 zero bytes.
  - `apps/web/src/lib/server/recipient.ts` takes the value from `@poly/config`'s loaded config and **reads no file itself**. It parses the value once, at web start, into a frozen `Recipient` (`{key_id, publicKey: Uint8Array}`) or a reason: `unset` or `invalid`. It never throws at start.
  - `seal()` stays the second check: `BindingInvalid('key_id')` or `PublicKeyInvalid` at link time is treated the same as `invalid`.
  - Web logs one line at start, through the existing logger: `credential public key: unset`, `credential public key: invalid`, or `credential public key: ok (key_id <id>)`. It never logs the key bytes or the raw line.
- **RC10c. The refusal.**
  - The link route answers **503 `{code:'link_unavailable'}`** when the recipient is `unset` or `invalid`, or when `seal()` refuses it.
  - It does so after authentication, the role check, step-up and `limit('link', …)`, and before any write. The transaction rolls back, so a refused link leaves no connection, provider_account, grant or audit row.
  - The map route does not read the key.
  - Tests: unset gives 503, a malformed line gives 503, and an all-zero key gives 503. Each asserts zero rows in `provider_connection` and `app.job_grant` afterwards. Beside them, a valid test-time key gives 201, and the stored sealed grant opens through a grant opener built from the matching private key.
- **RC10d. What someone who can set web's config gains.**
  - The mechanism: web seals to whatever key its file names, and nothing ties that key to the worker's keyring.
  - In this loop that reach is nil. Only job grants are sealed, and a grant is useless without `poly_worker`'s DB access. A grant sealed to a foreign key makes the poll fail loudly with `UnknownKeyId` or `OpenFailed`. That is a denial of service, not a leak.
  - From POLY-77, credentials are sealed too, and the reach becomes **offline harvest**. Every credential linked while the file is altered can be opened later, from any DB dump or backup, by the holder of the matching private key, with no need to be present at link time.
  - The person who can alter web's mounted file, through host or Compose access or a tampered image, already sees plaintext tokens at link time (T-31), and with host access already holds the keyring. The added reach is therefore later, offline capture instead of live capture.
- **RC10e. Risk for the Principal. Decided before POLY-77 seals a real credential, not in this loop.**
  - **The stronger option:** at start, the worker derives the public keys of its keyring and publishes `(key_id, public key)` through a worker-only definer, into an app table that `poly_app` can read but not write. The link refuses a recipient that is not in that table. A change to web's config alone could then not redirect sealing; it would need a DB write as the definer's owner.
  - **The cost:** one table, one definer, one startup write in the worker, and a link that waits until the worker has started once. About 0.5 loop-day (unmeasured).
  - **My recommendation:** build it in POLY-77, before the first real credential is sealed. This is a recommendation, not an acceptance. The lead carries it to the Principal and files it on POLY-77.
- **RC10f. Existing guards (grepped at 66dbbbcb).**
  - `packages/config` tests look rows up with `REGISTRY.find`, and none pins the row count or the full list of variables. They stay green: `auth-service.test.ts`, `providers.test.ts`, `mail-137.test.ts`, `loader.test.ts` (:112–134 still refuses the keyring file in every service).
  - `tests/config/check-config.test.ts` :82–84 (the keyring in web is refused) and :137–139 (only `keyring.ts` reads a file in `packages/secrets/src`) stay green, because `recipient.ts` lives in `apps/web` and reads through config.
  - `tests/config/seceng-static.test.ts` :32–37 stays green if the start-up line goes through the logger.
  - **New tests:**
    - a pin of the row's `services` (`['web']`), `shape`, `required` and `secret`;
    - the loader refuses `CREDENTIAL_PUBLIC_KEY_FILE` in worker, auth, migrate and operator;
    - the plain `CREDENTIAL_PUBLIC_KEY` is refused in staging.
  - Compose and the Dockerfile test are not touched.

Exact texts added:

| Where | Case | Status / text |
|---|---|---|
| link route | key unset, invalid, or refused by `seal()` | 503 `{code:'link_unavailable'}` |
| web start log | key state | `credential public key: unset` / `credential public key: invalid` / `credential public key: ok (key_id <id>)` |

## RC11: `entity_type` for the worker (the builder's second point)

- **Measured:** 0003:291–292 reads `CREATE POLICY entity_type_select ON public.entity_type FOR SELECT TO poly_app, poly_worker USING (owner_user_id IS NULL OR owner_user_id = app.current_user_id() OR id IN (SELECT type_id FROM public.entity))`. 0003:300 grants SELECT on `(id, created_at, name, kind, system_key)` to `poly_app` and `poly_worker`.
  - Once K14 revokes SELECT on `entity`, a worker SELECT on `entity_type` fails with 42501 `permission denied for table entity`. The policy's subquery runs with the caller's privileges.
  - Under an `import_poll` marker, the policy would also show the linker's own custom types, through `owner_user_id = current_user_id()` and the entity subquery. That is a read outside the import tables.
  - No worker code reads `entity_type`: `apps/worker/src` and `packages/refdata` were grepped, with no hit.
- **Ruled: revoke it.** `entity_type` is a per-user tenant table, not reference data like prices or CPI.
  - Revoke `poly_worker`'s SELECT on the five `entity_type` columns, and drop `poly_worker` from `entity_type_select`'s `TO` list.
  - The worker then reads no tenant table outside the import tables.
  - A later job that needs `entity_type` gets its own policy keyed on `app.job_entity_id()`, under K32.
- **Changes this makes to earlier text.**
  - K14's "`entity_type` stays" (the conditions; ruling §0 F2) no longer holds.
  - K34's exception list becomes **`tx_identity_own` alone**.
  - The section "Existing tests: additions to the guard table" changes as follows:
    - `04_tenancy.sql` :84–85: the expected set of tables among the six on which `has_any_column_privilege('poly_worker', 'public.' || t, 'SELECT')` is true is **empty**. Write it as `NULL::text[]`, as the file's other empty sets are. The title is `poly_worker reads none of the six (K14, RC11)`.
    - `tenancy.test.ts` :426–431: SELECT is `f` for all six, and the title is `poly_worker holds no privilege on any of the six (K14, RC11)`.
    - The new 42501 reads cover all six tables. `entity_type` gives `permission denied for table entity_type`, because with no column grant the table check comes first.
  - `grants.ts` deletes :263–267 (the `entity_type` columns), on top of K14's lines.
- **A third existing test that moves, not in qa's list:** `tests/db/pgtap/07_identity_marker.sql` :112–114 and :117–119 (the K2 controls and the forged-setting zeros) run `poly_worker` over all six tables.
  - After K14 and RC11, the `poly_worker` cases expect `'ERR:42501'` for each of the six. That holds both with a marker (the control) and with a forged setting.
  - The `poly_app` cases are unchanged.
  - Write it as two statements, one for each role, so the `poly_app` controls still prove that the zeros count.
  - This is a tightening: a refusal replaces a row count.
- **Test for RC11.** In `tests/db/import-policies.test.ts`, under a valid `import_poll` marker whose linker owns a custom entity type, `SELECT count(*) FROM public.entity_type` fails with 42501 `permission denied for table entity_type`. Beside it, the same SELECT through `withSession` as the linker counts the custom type (the positive control).

## RC12: route texts for viewers and cross-entity mapping (qa's two gaps)

Measured: `apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/+server.ts`.
- A viewer, a non-member, an unknown entity and a non-uuid id all get **404 `{code:'not_found'}`**, decided by the database's refusal and never by `can()`. The route logs nothing.
- `readBody` answers 400 `invalid` for a body that is not JSON or does not fit the schema.
- No API route answers 403 `forbidden`. My earlier row "403, existing forbidden shape" is **replaced** by the rows below.

Step-up comes from the database, in the offers pattern (`packages/tenancy/src/offers.ts:95`, where 42501 `step_up_required` maps to 403).

| Route | Case | Status | Body |
|---|---|---|---|
| POST link | body not JSON, wrong shape, or extra key | 400 | `{code:'invalid'}` |
| POST link | 11th in a window | 429 | `{code:'too_many'}` |
| POST link | no fresh step-up, whatever the role | 403 | `{code:'step_up_required'}` |
| POST link | fresh step-up; viewer, non-member, unknown entity or non-uuid id | 404 | `{code:'not_found'}` |
| POST link | key unset or invalid (RC10) | 503 | `{code:'link_unavailable'}` |
| PATCH map | body invalid or extra key | 400 | `{code:'invalid'}` |
| PATCH map | 11th in a window | 429 | `{code:'too_many'}` |
| PATCH map | viewer, non-member, unknown entity, unknown provider_account, a provider_account of another entity, or a non-uuid id | 404 | `{code:'not_found'}` |
| PATCH map | `custodialAccountId` of another entity, or one that does not exist (23503 from the composite FK) | 404 | `{code:'not_found'}` |

- **The order on the link route:** body (400), then the limit (429), then step-up (403), then the database (404), then the key (503).
  - The step-up check runs first, so it says nothing about the entity: a non-member gets the same 403 whether or not the entity exists, then the same 404 once stepped up.
  - The key check sits after the 404, so a viewer learns nothing about the box's configuration.
  - No 4xx or 5xx response writes a row.
- **PATCH map's 404 cases:**
  - Under RLS, an UPDATE by a viewer or non-member changes 0 rows. The route maps 0 rows to 404.
  - The two 23503 cases answer the same body, so the response does not reveal whether another entity's custodial account id exists.
  - A refused mapping writes no `provider_account.mapped` audit row.
  - Tests: each row above, asserting status, body and zero writes, beside a same-entity manager positive case (200).

## RC13: the step-up check and the web marker's kind (corrections found while measuring)

- **Measured.**
  - `app.step_up_fresh()` is not executable by `poly_app`: 0014:148–153 revokes it, and its EXECUTE goes to `poly_auth` and `poly_govern` (`grants.ts` :131, :235).
  - `poly_app`'s step-up check is **`app.recent_auth_ok()`** (0015:135–150), a definer that refuses with 42501 `a web session is required` unless the marker's kind is `'session'`.
  - `withSession` writes kind **`'session'`**, not `'web'`. The CHECK at 0015:24 allows `web`, `signup`, `auth`, `session` and `system:*`.
- **K15, corrected.** The `WITH CHECK` on `provider_connection`'s INSERT uses `app.recent_auth_ok()` in place of `app.step_up_fresh()`.
  - Written with `step_up_fresh()`, every link would fail 42501 with `permission denied for function step_up_fresh`. A test that only checks the stale-step-up refusal would pass that broken build.
  - That makes **W18:** the fresh-step-up positive case must insert the row, and the stale case must be refused.
- **The early 403.** `linkFake` runs `SELECT app.recent_auth_ok()` first, in the same transaction. If it returns false, it throws the `step_up_required` refusal before any write, and the route maps that to 403.
- **K33, corrected.**
  - `mint_job_grant` requires the marker's kind to be **`'session'`** (it was `'web'`).
  - It checks step-up through `app.step_up_fresh()`. That needs `GRANT EXECUTE ON FUNCTION app.step_up_fresh() TO poly_authz`, which adds one line to `grants.ts` (`poly_authz routine app.step_up_fresh() [EXECUTE]`).
  - The alternative of copying `recent_auth_ok`'s predicate inline is not chosen: one predicate should have one home.
  - Its refusal text stays 42501 `step_up_required`.
- **F1's CHECK** keeps the existing kinds: `kind IN ('web','signup','auth','session') OR kind ~ '^system:…'`, plus K12's terms.
- **Every "web marker" in the ruling** (§8.1 #12's K36 twin) means a `withSession` marker, of kind `'session'`.

## Existing tests: three more list pins (backend's `poly-64-unlisted-reds.md`, items 1–3)

Each of these extends an exact list; none loosens a guard. All three are right, with one condition on the first.

1. **`tests/db/custodial-tables.test.ts`, :51: right, with a condition.**
   - Append `['provider_account_custodial_fk', 'a', 'a', 's']`. `ORDER BY 1` puts it last. NO ACTION on delete and update, and MATCH SIMPLE.
   - MATCH SIMPLE is correct for a nullable mapping: a NULL `custodial_account_id` is not checked, and a set one is checked on both columns.
   - **Condition:** add, beside the existing `ledger_account_custodial_fk` definition check, `expect(pg_get_constraintdef of 'provider_account_custodial_fk').toMatch(/FOREIGN KEY \(entity_id, custodial_account_id\) REFERENCES (public\.)?custodial_account\(entity_id, id\)/)`.
   - Why: a key built on `custodial_account_id` alone would pass the delete-type tuple, and would let a mapping point at another entity's account. The RC12 404 test catches that at the route; this pins it in the schema.
   - The title becomes `every FK touching it is NO ACTION; the ledger and provider-account links are MATCH SIMPLE on (entity_id, custodial_account_id)`.
2. **`apps/worker/src/jobs/jobs.test.ts`, :86–88: right.**
   - Add `'import_poll': 3_600_000` (ruling §5), and update the header comment at line 5.
   - The title gains `, import_poll hourly`.
   - The job name passes `withSystem`'s grammar.
3. **`apps/web/src/lib/api/openapi-contract.test.ts`, :30–58: right.**
   - Insert `'PATCH /api/v1/entities/{id}/provider-accounts/{pa}'` after the members PATCH, and `'POST /api/v1/entities/{id}/connections'` before the custodial-accounts POST. Both follow the default `sort()` order.
   - "eighteen" becomes "twenty". The comment on :29 gains `and POLY-64's two (ruling §6)`.

The two route texts (viewer on POST and PATCH; cross-entity map) are already in RC12, at 74eff8b7.

**RC13, addition (where the step-up grant is pinned).** `grants.ts` does not snapshot `poly_authz`, so RC13's grant is pinned in `tests/db/import-grants.test.ts`, against the function's **full** grantee list. qa's `has_function_privilege` alone would also pass with an extra grant to `poly_app`. The pin:
- the owner of `app.step_up_fresh()` is `poly_govern` (0013:108–112);
- `SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY 1) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid = 'app.step_up_fresh()'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner` equals `{poly_auth,poly_authz}`.

At this tip the non-owner set is `{poly_auth}`: 0013:577 grants it to `poly_app`, 0014:148–153 revokes that, and 0014:142–147 grants it to `poly_auth`. So `poly_authz` is the only addition. If the red run shows any other grantee, it comes to me before the expected list changes.

## Existing tests: the web bundle list gains `@hpke/core` and `@hpke/common`

- **`apps/web/bundle-packages.txt`: both entries confirmed**, in sorted position.
  - SECURITY §6.3's link flow has web sealing, and C-30 says "web seals". With this loop's link route, `@poly/secrets`' index reaches the web server bundle for the first time, and its HPKE library comes with it.
  - The versions are those reviewed under R-42: `@hpke/core` 1.10.1, pinned exactly in `packages/secrets/package.json`, and `@hpke/common` 1.13.0, held by the frozen lockfile.
  - No other package may join the list in this loop without coming back to me.
- **R-42 wording: no change needed.**
  - It already covers this reach: "read plaintext tokens in `web` at link time and private keys in `worker`". The review on every bump of either package stays as written.
  - It stays the Principal's either way. I propose no edit.
- **The image scan's scope: unchanged.** One image carries both entrypoints (§6.3), so `@hpke/*` was already in the scanned image through the worker. Only the web build's own package list grows.
- **Condition: what the web bundle must not contain.** C-30 names a bundle scan of the web build, and I grepped `tests/` and `infra/ci` and found none. This loop is the first in which web bundles `@poly/secrets`, so it adds one, in `tests/ci/audit-exemption.test.ts`'s real-build case, in the pattern of the `tldts` check beside it:
  - **The server output** (`build/server`) holds none of these open-path markers:
    - `credential_keyring`, the keyring path;
    - `the credential keyring file is missing`;
    - `the sealed credential did not open`;
    - `no credential key for key_id`.
  - Control: the server output does hold `the sealing public key is invalid`, `seal()`'s own text, so the search is not blind.
  - **The client output** (`.svelte-kit/output/client` and `build/client`) holds none of `the sealing public key is invalid`, `the credential binding is invalid` or `DHKEM`. Sealing runs on the server only.
  - Shown red: plant an import of `@poly/secrets/open` in a server file of a scratch copy. The open-path markers appear, and the case fails.
  - This is a second line behind A-39's module-graph test. It is held because the bundle is what ships.

## Existing tests: `auth-new-user-step`, and the matrix gating (qa's 5c545f6a and 68f3fcc8)

- **`tests/db/auth-new-user-step.test.ts`, :193–202: right.**
  - The assertion is unchanged: a `withSystem` Tx has no `enterNewUser`, beside the context-free control that has it.
  - Only the harness moves, to the four-argument entry: a seeded entity, a connection linked by the test user, a 32-byte grant made at test time (`tests/db/helpers/job.ts`, no key material in the repo), and the job `import_poll`.
  - `job_targets`' body is replaced as the superuser, in that file's database only, as `wrappers.test.ts` already does. `CREATE OR REPLACE` keeps the owner `poly_authz`.
  - A real `enter_job` still runs, so the K10 grant check is exercised and not stubbed.
- **The unlink and relink rows: right under K16.**
  - `"requires": ["app.unlink_connection"]` and `["app.relink_connection"]` keep both rows inactive.
  - `matrix.test.ts` pins `unresolved[...]` for each, so a row cannot go active without a probe.
  - **Carried to POLY-194:** that issue creates functions with exactly these names, or changes `requires` in the same commit. It cannot leave a row that never activates.
- **The `fresh` probe flag: right, with one condition.**
  - `fresh` runs the probe in a stepped-up session for every actor. That holds step-up constant, so the matrix tests the role half of the link row.
  - The step-up half (a stale session refused, a fresh one allowed) is held by W9 and W18 in `tests/db/import-policies.test.ts`, not by the matrix.
  - **Condition:** `matrix.test.ts` pins that the set of rows carrying any `fresh: true` probe is exactly the set of rows whose `note` contains `step-up`, intersected with the active rows. Today that is `['link-connection']`.
  - Why: `fresh` would otherwise be a quiet way to make a probe pass on a row that should not need step-up, or to mask a missing step-up requirement.
  - The link probe names no `linked_by_user_id`, which is consistent with RC1.

**The `fresh` pin, revised (qa's a3f3e933): accepted.**
- The form: active rows with a `fresh` probe are a subset of the rows whose note says `step-up`, and they equal exactly `['link-connection']`. That holds the guard I asked for: `fresh` cannot spread to another row without editing this pin.
- The other active `step-up` rows without a `fresh` probe are **not a gap to file**:
  - §4.2 puts step-up recency in the route for those actions, and their endpoint tests hold it;
  - had any of them been enforced in the database, its probe would already fail its `allow` cell without `fresh`.

## Build additions no ruling names (backend's worktree, read before its push)

1. **`infra/postgres/gate-check.sql` :94–95: right.**
   - `poly_app`'s exact EXECUTE set (`app_execute`, check 9) gains `app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)`. That matches K33 and 0038:278–279: REVOKE from PUBLIC, GRANT to `poly_app`.
   - `job_entity_id`, `job_connection_id`, `job_scope` and `step_up_fresh` stay out of that set. So check 9 also holds RC5 and RC13 on the box: `poly_app` executes none of them.
   - **Condition, three rows:** add the import definers to the gate's owner-and-executor list (`def137`, or a sibling CTE checked the same way), so a drifted box fails the gate and not only CI:
     - `('app.enter_job(text,uuid,uuid,bytea)', 'poly_authz', 'poly_worker')`;
     - `('app.job_schedule(text)', 'poly_authz', 'poly_worker')`;
     - `('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)', 'poly_authz', 'poly_app')`.
2. **`packages/db/sql/definers.json` :31: right.** `step_up_fresh`'s owner stays `poly_govern`, and its EXECUTE is `["poly_auth", "poly_authz"]`. That is exactly RC13's addition, and it matches the grantee pin in `import-grants.test.ts`.
3. **The 0038 TRUNCATE triggers: right.**
   - All six import tables refuse TRUNCATE through `app.refuse_truncate()`: `raw_transaction` (:343), `job_grant`, `provider_connection`, `provider_account`, `import_batch` and `raw_transaction_payload` (:346–350).
   - This matches the existing tenancy and ledger tables (C-13), and no role holds TRUNCATE anyway.
   - Each is pinned by the C-13 per-table check that qa's batch moves.

## `poly_backup` reads the import tables (qa's ec5d2c73)

- **The pin: right, with two additions.**
  - `poly_backup` holds `pg_read_all_data` and BYPASSRLS by design (C-79, T-89): a backup that left out the import tables would not restore them.
  - qa's separate case holds the line that matters: no INSERT, UPDATE, DELETE or TRUNCATE on any import table, `raw_transaction_payload` or `app.job_grant`, with SELECT on `app.job_grant` as the positive control.
  - **Addition (a):** pin the roles exempted from the "holds nothing" list as exactly `{poly_backup, the superuser}`. A login role added later must not fall out of that list unnoticed.
  - **Addition (b):** `has_function_privilege('poly_backup', …, 'EXECUTE')` is false for `app.enter_job(text,uuid,uuid,bytea)`, `app.job_schedule(text)` and `app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)`. `pg_read_all_data` grants no EXECUTE, and this pins it, so the backup login can read a grant row but never use one.
- **C-79, T-89 and the K-conditions: no change.**
  - **The hash:** `grant_hash` is SHA-256 of 32 random bytes. Using it needs a preimage, which is infeasible (K8), and `enter_job` takes the plaintext, never the hash. So a backup that holds the hash gives no entry.
  - **The sealed grant:** it is inert without the worker's keyring, exactly as T-89 already says of the sealed credential blobs. The keyring is not in the database, so it is not in a backup.
  - **What a stolen `poly_backup` gains:** the map of entities and connections, plus sealed grants. That is a subset of what T-89 already names, since it reads every tenant's rows.
  - T-89's wording ("the sealed credential blobs (inert without the keyring)") gains "and job grants" in my SECURITY edit after green. That states the current design; it is not a new risk.

## Existing tests: qa's second batch (`poly-64-moving-tests-2.md`, nine rows; each entry checked against 0037 and 0038 at 9540853f)

All nine moves are additions the build names, and none loosens a pin. My grant read of 0038: `poly_app` at :53–84, `poly_worker` at :89–125, the K14/RC11 revokes at :136–143, `poly_authz` at :45–46 and :151, and the definers' EXECUTE at :220–279 and :315–326.

1. **`pgtap/02_rls_catalog.sql` col_allow: right.** Add exactly 0038's column grants, column by column, and nothing else:
   - `poly_app`:
     - `provider_connection` SELECT on `(id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health)`, and INSERT on `(entity_id, provider, source_type, enc, ciphertext, key_id, alg_version)`;
     - `provider_account` INSERT on `(entity_id, connection_id, provider_account_ref, name, number_mask)`, and UPDATE on `(custodial_account_id, tracked)`;
     - `import_batch` INSERT on `(entity_id, connection_id, status, range_from, range_to)`;
     - `raw_transaction` INSERT on `(entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash)`;
     - `raw_transaction_payload` INSERT on `(raw_transaction_id, entity_id, payload)`.
   - `poly_worker`:
     - `provider_account` INSERT on the same five columns, and UPDATE on `(name)`;
     - `import_batch` INSERT on the same five, and UPDATE on `(status, finished_at, inserted, duplicate, needs_category)`;
     - `raw_transaction` INSERT on the same eleven;
     - `raw_transaction_payload` INSERT on the same three.
   - These match RC1 (no `linked_by_user_id`), RC2 (no UPDATE on `provider_connection`) and RC3 (the worker gets neither `custodial_account_id` nor `tracked`). Neither role gets `status` on `raw_transaction`.
2. **`pgtap/04_tenancy.sql` :68: right.** 26 becomes 32, and the title gains `POLY-64: six, the five import tables and app.job_grant`. All six use `app.refuse_truncate()` (0038:343, :346–350).
3. **`pgtap/10_session_handle.sql` :61: exempt `mint_job_grant` by signature, and pin its shape. The count names `mint_job_grant`, not `enter_job`.**
   - The query counts functions that **`poly_app` or `poly_auth`** can execute. `enter_job` is executable by `poly_worker` alone (0038:220–221), so it is not counted, and the one function counted is `app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)` (0038:278–279).
   - The pin exists so that no identity can be entered by hash. `mint_job_grant` enters no identity: it returns `void` and writes one `job_grant` row under K33's checks. So an exemption by signature is right, as for `invitation_live`.
   - Exact clause: `AND p.oid IS DISTINCT FROM to_regprocedure('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)') -- POLY-64 K33: stores a grant's hash and sealed form; it enters nothing (its return type is pinned below)`.
   - Add a pin beside the `invitation_live` one: `SELECT is((SELECT p.prorettype::regtype::text || ' set=' || p.proretset::text FROM pg_proc p WHERE p.oid = to_regprocedure('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)')), 'void set=false', 'POLY-64: the exempt mint_job_grant returns nothing: it enters nothing')`.
   - The title gains `and mint_job_grant (POLY-64)`.
   - **The worker side of "no entry by hash"**: `enter_job` takes the plaintext and hashes it. The test in `tests/db/import-enter-job.test.ts`, if it is not already there: presenting the row's stored `grant_hash` itself as `p_grant` gives 42501 `job grant refused`, beside the plaintext's positive case.
4. **`pgtap/11_poly_app_grants.sql` :101, :109–110 and the lists: right.**
   - "twelve" becomes "thirteen", naming `app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)`.
   - Table-level SELECT on `provider_account`, `import_batch`, `raw_transaction` and `raw_transaction_payload` (0038:60, 69, 76, 83).
   - The column-grant set gains row 1's `poly_app` columns, and `routine_privileges` gains `mint_job_grant`.
   - No UPDATE or DELETE on `raw_transaction` or the payload table, and none on `provider_connection`.
5. **`second-step-gates.test.ts` :819 (N1): right.** It adds exactly `app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)`.
6. **`second-step-reset.test.ts` :458–473 (the R9/A8 snapshot): right, exactly these 38. I read each against 0038.**
   - `poly_govern routine app.audit_connection_linked() [EXECUTE]` and `… app.audit_provider_account_mapped() [EXECUTE]`. Both are trigger functions **owned** by `poly_govern` (`SET ROLE poly_govern` at 0038:283), so the entry is the owner's own privilege. PUBLIC is revoked (:315), and `poly_owner`'s grant for trigger creation is taken back (:317, :326). No other role executes them.
   - `poly_worker`:
     - `import_batch`: INSERT on `connection_id`, `entity_id`, `range_from`, `range_to` and `status`; UPDATE on `duplicate`, `finished_at`, `inserted`, `needs_category` and `status` (0038:105–106);
     - `provider_account`: INSERT on `connection_id`, `entity_id`, `name`, `number_mask` and `provider_account_ref`; UPDATE on `name` (:94–95);
     - `raw_transaction`: INSERT on its eleven columns (:116);
     - `raw_transaction_payload`: INSERT on its three (:125);
     - EXECUTE on `job_connection_id()`, `job_entity_id()` and `job_schedule(text)` (:21, :243);
     - table SELECT on the five import tables (:89, :93, :104, :115, :124).
   - Nothing in the printed list is unruled. `removed: []` is right only because K14, K35 and RC11's revokes and `enter_job`'s new signature are already in the baseline qa moved under my earlier lines. The planted-grant case follows, at 38 + 7 + 1.
7. **`sign-in-controls-pins.test.ts`:** follows row 4, with no change of its own. Right.
8. **`ledger-rules.test.ts` :53–57: right.** The superuser helper that writes the `system:nightly` marker sets `job_entity_id` to the test entity and `job_connection_id` to NULL. That is allowed by K12, since the kind is not `system:import_poll`. The assertion and its message are unchanged.
9. **Reverse coverage: one real row and one `unlisted` entry. qa edits `permission-matrix.json` (64c paths).**
   - **`public.provider_account`: a real row.** §4.2.1 already has the action, "Map a linked account to a custodial GL account" (`map-linked-account`, :189–202). It names `public.linked_account`, a table that does not exist, so it was inactive.
     - Its `tables` becomes `["public.provider_account"]`, and its note reads `enforced by: UPDATE policy on provider_account (custodial_account_id, tracked): manager+. The target must belong to the same entity (composite FK provider_account_custodial_fk). A mapping change writes an audit_event (provider_account.mapped).`
     - Add an update probe: `update public.provider_account set tracked = tracked where entity_id = :entity`. Its fixture is tenancy.test's seeded account. It has no `fresh` flag, since there is no step-up per §4.2.1.
     - `ACTIVE_AFTER_POLY_107` gains `map-linked-account`, making twelve active.
     - I fix SECURITY §4.2.1's `linked_account` wording in my after-green edit.
   - **`app.job_grant`: `unlisted`**, reason `not role-scoped: no login role holds any privilege on it; read and written only by app.enter_job, app.job_schedule and app.mint_job_grant (POLY-64 K4, K33); covered by tests/db/import-grants.test.ts and import-enter-job.test.ts`.
   - The matrix.test canary count follows.

**A recommendation, measured by the builder (it does not block the gate).**
- 0038:45 grants `poly_authz` table-level SELECT on `provider_connection`, which includes the four sealed credential columns. No `poly_authz` definer reads them: `job_targets`, `job_schedule`, `enter_job` and `mint_job_grant` read `id`, `entity_id`, `provider`, `linked_by_user_id`, `link_health` and `xmin`.
- Narrow it to `(id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health)` **if** `mint_job_grant`'s positive case stays green. Its `xmin` check may need table-level SELECT (unmeasured).
- If it does not stay green, keep the grant, and say so in the build record.

10. **`pgtap/07_identity_marker.sql`'s R8 function list gains `audit_connection_linked` and `audit_provider_account_mapped`: right. They belong, read at 0038:280–329 at 9540853f.**
    - **What they are:** trigger functions, `SECURITY DEFINER`, owned by `poly_govern`, with `SET search_path = ''`. They follow the pattern of `audit_membership` (0011).
    - **Who executes them:** PUBLIC is revoked. `poly_owner` holds EXECUTE only while it creates the triggers, and it is revoked again in the same file (:315–326). No login role executes either one, and a trigger needs no EXECUTE from the caller.
    - They read the marker (`app.tx_identity`, under `tx_identity_own`, whose `TO` list already has `poly_govern`) for the actor, which is why the R8 reader list must name them.
    - **The triggers:**
      - `provider_connection_50_audit` runs AFTER INSERT;
      - `provider_account_50_audit` runs AFTER UPDATE OF `custodial_account_id`, only when the value changes;
      - both are `ENABLE ALWAYS`.
    - **What they write:** one `audit_event` row in the changing transaction.
      - `connection.linked` has payload `{connection_id, provider}` (K11).
      - `provider_account.mapped` has payload `{provider_account_id, from, to}`: custodial account ids (K15, K24).
      - `actor_user_id` is `app.current_user_id()`.
    - **What cannot reach `audit_event`:** neither payload names `enc`, `ciphertext`, `key_id`, `alg_version`, a grant or a hash. The grant is minted after the insert, into `app.job_grant`, which these functions never read.
    - **Who can fire them:** only `poly_app`, in a `session` transaction. `poly_app` alone inserts `provider_connection` (step-up through `recent_auth_ok`) and alone updates `custodial_account_id`; the worker holds neither privilege (RC3). So a `system:*` actor never reaches them.
    - The CASE maps `signup`, `auth` and `session` to `user`, and any other kind to itself. A `web` kind cannot arrive, because the insert policy requires a `session` marker, so the gap from `audit_membership`'s `web` → `user` is harmless.
    - **Pins to hold:** the R8 list entry; owner, `prosecdef` and `proconfig` beside the other definers; no EXECUTE grantee (row 6's snapshot shows only the owner's own); and the K11 and K24 payload tests already in `import-link` and `import-policies`.

**The `poly_authz` narrowing, measured: it fails, so the table-level SELECT stays (per the condition above).**
- With `poly_authz`'s SELECT on `provider_connection` limited to the seven columns, `SELECT xmin` fails with 42501. System columns need table-level SELECT. So `mint_job_grant`'s `c.xmin = pg_current_xact_id()` check is refused, and `import-link-post` goes 9 red of 27. The builder reverted it, and nothing was pushed.
- **The residual: small, and not worth an issue of its own.**
  - `poly_authz` is NOLOGIN. To become it, you need SQL as `poly_migrator` (which holds SET on it and already owns the schema), or a bug in a `poly_authz` definer that returns the columns.
  - What it then gains is the four sealed credential columns. They are inert without the worker's keyring, which is not in the database.
  - `poly_worker` (K13, its own row) and `poly_backup` (T-89, every row) already read the same blobs.
  - The added reach is nil beyond what T-30 and T-89 name.
- **The form I would rule later:**
  - Add a column `created_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id()` on `provider_connection`, with no INSERT or UPDATE grant on it for any login role, so the default cannot be overridden.
  - `mint_job_grant` then checks `c.created_xid = pg_catalog.pg_current_xact_id()` in place of `xmin`.
  - `poly_authz`'s SELECT can then be the seven columns plus `created_xid`.
  - The cost: one column, one changed line in the definer, one grant line, and the pins that move with them (`02_rls_catalog` col_allow, `import-grants`). That is under 0.1 loop-day (unmeasured).
  - **Where:** fold it into POLY-194, which next changes `provider_connection` (relink); not a new issue. The lead files it there as one comment.

## The architect's addendum 1, item 7 (the link route's 404 narrows; read at architect-64 0b73d304, routes at e4bbfe4b)

**Pass, with one change to the discriminator and the same rule applied to the map route.**

1. **The narrowed 404 still leaks nothing.**
   - A viewer, a non-member, an unknown entity and a non-uuid id (which `linkFake` inserts as the zero uuid) all fail at the same place: RLS `WITH CHECK` on the `provider_connection` INSERT, 42501 `new row violates row-level security policy for table "provider_connection"`.
   - For an unknown entity, `has_role` is false. RLS is checked before the foreign key, which is an after-row trigger, so RLS fires first.
   - So those four callers still get one byte-identical answer, timing aside (RC12 holds).
   - Rule (b), the entity FK 23503, is reachable only in a race: an entity removed between the role check and the end of the statement. It answers the same 404.
   - The route has no cross-entity case: it names only the route's entity.
   - A step-up that lapses between the early `recent_auth_ok` check and the policy also gives the RLS message and a 404. That is rare and fails closed, so I accept it as is.
2. **Matching the message string: acceptable only together with the failing statement. The sturdier discriminator is which statement failed.**
   - Postgres raises the RLS refusal with SQLSTATE and message only: no table field, no constraint field. So the message is the only way to name the table from the error alone.
   - The text is stable across versions, but `lc_messages` translates it. If it changed, every refusal would become a 500. That fails loudly, never a leak, and the viewer positive twin would catch it.
   - **Rule, replacing (a) and (b):**
     - `linkFake` runs the `provider_connection` INSERT alone, and catches errors **from that statement only**.
     - It converts an error to a named `LinkRefused` only when the SQLSTATE is 42501 **and** the message is exactly the RLS text above, or the SQLSTATE is 23503 **and** `constraint` is exactly `provider_connection_entity_id_entity_id_fk`.
     - The route maps `LinkRefused` to 404 `{code:'not_found'}`. Everything else goes to the 500.
   - Why both halves:
     - The statement scope keeps a 42501 from `provider_account`, from `mint_job_grant` (`job grant mint refused`), or from a drifted `poly_authz` grant from ever becoming a 404, whatever its message.
     - The exact text keeps a `permission denied for table provider_connection` (a column-grant drift, such as an RC1 regression) from becoming a 404.
   - The route no longer reads SQLSTATEs itself.
3. **The map route has the same catch-all, and it narrows the same way.**
   - At e4bbfe4b, `provider-accounts/[pa]/+server.ts` maps `ProviderAccountNotFound` **and every 42501 and 23503** to 404.
   - Under RLS, a viewer's UPDATE matches 0 rows, giving `ProviderAccountNotFound`, never a 42501. So no caller-side case needs the 42501 mapping. A 42501 there is a bug, such as an update naming a column outside RC2's grant.
   - **Rule:**
     - 404 `{code:'not_found'}` only for `ProviderAccountNotFound`, and for 23503 whose `constraint` is exactly `provider_account_custodial_fk` (another entity's custodial account, or one that does not exist, which give the same answer).
     - `mapAccount` converts that 23503, raised by its own UPDATE statement, to a named `MappingTargetNotFound`.
     - Everything else, including any 42501 and a failure in the audit trigger, is rethrown to the logged 500.
   - **Test, the fault case in qa's map-route file:**
     - as the superuser, `REVOKE UPDATE (tracked) ON public.provider_account FROM poly_app`, and assert `has_column_privilege` is false, which shows the fault fired;
     - a manager's PATCH with `tracked` gets 500 and one `web.error` line, and `custodial_account_id` is unchanged;
     - re-grant in a `finally`.
   - Positive twins: a viewer gets 404, and another entity's custodial account gets 404, neither with a `web.error` line.
4. **What `web.error` carries: nothing it should not.**
   - `@poly/config/log` reduces any `err` to `{type, code}` (log.ts:57–66, C-33). A pg error's message, `detail` (for example `Failing row contains (…)`, which for a CHECK on `provider_connection` or `job_grant` would quote the sealed columns or the hash), `where` and stack never reach the line.
   - The line is `{event:'web.error', outcome:'error', err:{type, code}, status:500, route}`. The 500 body is `{message:'Internal Error'}` (hooks.server.ts:158–164).
   - The fault tests assert the line's keys are exactly those, and that it contains neither the grant's bytes nor its hash. The grant is recovered as in W17, with a planted positive control.

## qa's change to the C-30 bundle scan: it now skips `.map` (aaad3c86, `tests/ci/audit-exemption.test.ts`)

**Right as pushed. No follow-up.**

1. **Skipping `.map` is right.**
   - The scan claims that the web server output cannot open: no code that runs there carries the open path.
   - A source map runs nothing. Its `sourcesContent` embeds whole source modules, tree-shaken parts included, so a map can quote `open()` that the bundle never kept. Reading maps made the scan red on code that cannot run.
   - The skip names `.map` only. Every `.js` file under the server output is still read.
   - The `seal()` control is still asserted on the files left after the filter, so the scan cannot be passing because it reads nothing.
   - Why a map can quote the open path at all: a module in the web graph holds open-path text that only tree-shaking removes. That is not a reach. The executable output is what the scan claims, and `layers.json` already refuses a web import of `@poly/secrets/open` (the existing refusal fixture), so a real import fails before the bundle scan.
2. **No `.map` ships in the image, so nothing sensitive ships with them.**
   - The web stage deletes every map after the build (`Dockerfile`: `find build -name '*.map' -delete`, then `chmod -R a-w build`). The runtime stage copies only `apps/web/build` from that stage.
   - That line is pinned with a red case: `tests/infra/web-stage.test.ts:38` and `:85`, "source maps kept".
   - The built image is checked too: `infra/ci/image.sh:101` fails on any `*.map` under the web build.
   - So the opening code's source text and any path quoted in a source module never leave the build stage.
   - No keyring path is in the web source in any case: the web holds only the public key file's variable name (RC10).
   - No change to the build or the image is needed: the maps are dropped after the scan and the package list read them, which is the order R14 needs.
3. **Re-showing the planted red case: needed, and done by the suite itself, not as a separate step.**
   - The planted-import case (:136–144) calls the same `openPathMarkers`, through the same filter. So it is the proof that the narrowed scan still sees opening code in the built JS.
   - qa records, in the tests-red or build-green record, that this case and the clean-tree scan both pass at a commit that includes aaad3c86. That entry is the re-show.
   - If the planted case fails after the change, the filter is wrong, and the gate does not pass.

## The architect's amendment to item 7: the logger takes a SQLSTATE from `cause` (read at architect-64 dd716a90)

**Pass, with three tightenings to `errOf` and one finding about the worker line.**

1. **What can match `^[0-9A-Z]{5}$`, and whether any of it leaks.**
   - A SQLSTATE matches, and so does any other five-character upper-case code. Examples are Node's `EPIPE`, `EPERM`, `EBUSY`, `EINTR` and `EROFS`.
   - Those are lifted too, so the field is "a five-character code", not proof of a SQLSTATE. That is harmless: the top-level rule already lets any `^[A-Z0-9_]{1,32}$` through (`log.schema.json` `err.code`; log-seceng M-3 keeps `ECONNREFUSED`). The lift is strictly narrower than what an error's own `code` may already carry, so it adds no reach.
   - **The crafted chain:** a `cause` is set by code, but a value parsed from a request (JSON) can be passed as one. **Tightening A:** the walk follows a `cause` only when it is `instanceof Error`. A plain object such as `{code:'42501'}` stops the walk, so it gives `{type}`.
   - **Tightening B:** the walk runs only when the Error's own `code` is `undefined`. An own code that is present but rejected (a canary, M-3) is dropped and counted as it is today, and nothing is lifted in its place. log-seceng :55–60 and :153–157 stay green unedited.
   - **Tightening C:** every step reads only `cause` and `code`, inside one try. A cycle (`e.cause = e`) ends at the 3-step cap.
2. **A change to the shared logger is right for this loop.**
   - The gap is the logger's (C-33): every wrapped database error loses its SQLSTATE, so a drifted grant in any service reads as a bare `Error`.
   - One rule in `errOf` fixes web, the worker and every later caller, and it emits no data the schema did not already allow.
   - **Pins that move: none.** `log.test.ts:150` keeps its own `code` (`23505`), and its `cause` has no code. log-seceng's two dropped-code cases are kept by B. No other test asserts a missing `err.code` (grep of tests, apps and packages).
   - `packages/config/src/log-seceng.test.ts` is not edited. The builder runs `packages/config` alone after the change.
   - I add the lift rule to SECURITY C-33 in my after-green edit.
3. **K11 and RC6: RC6 is untouched, and the worker line has had no pin at all.**
   - RC6 pins Postgres's own log settings (`log_statement` and the rest) in `import-enter-job.test.ts`. That has nothing to do with what the worker logs, and it passes with or without a SQLSTATE.
   - **The finding:** `log.schema.json` is closed and declares neither `error_name` nor `sqlstate`. So `import-poll.ts`'s `errFields` keys are **dropped by the logger** and counted in `dropped`, and the `import_poll.target` line has never carried the error at all.
   - Nothing pins that line (grep: no test names `import_poll.target`). Switching to `err: e` is therefore required, not optional. `errFields` is deleted.
4. **Tests I require** (qa, 64c).
   - **`packages/config/src/log.test.ts`:**
     - an Error with no own `code` and a canary message, whose `cause` (an Error) has code `42501` and a canary message, gives exactly `{type:'Error', code:'42501'}`. No canary appears in the line, and the line has no `dropped` key;
     - the boundary: a code 3 causes down is lifted, and one 4 causes down is not;
     - a cause with code `ECONNREFUSED` is not lifted (pattern);
     - a plain-object cause `{code:'42501'}` gives `{type}` (A);
     - an own `code` that is a canary, with a cause of `42501`, gives `{type}` with `dropped:1` (B);
     - `e.cause = e` ends with `{type}`;
     - a `cause` getter that throws, and a `code` getter that throws on the cause, each give `{type}`, never a throw.
   - **The item 7 fault tests (the link route and the map route), in the fault-fired form:**
     - assert the fault fired (`has_table_privilege` or `has_column_privilege` is false);
     - the thrown error's own `code` is `undefined` while its cause's code is `42501`. That shows the lift, not a top-level code, produced the field;
     - the `web.error` line's `err` equals exactly `{type:<the wrapper's measured name>, code:'42501'}`, with no `dropped` key and neither the grant's bytes nor its hash.
   - **The worker test** (`apps/worker` or `import-enter-job`):
     - a target whose grant is revoked as the superuser; first assert `revoked_at` is set (the fault fired);
     - the poll logs exactly one `import_poll.target` line with `job`, `entity_id`, `connection_id` and `err` equal to `{type:<measured>, code:'42501'}`, and no `dropped` key;
     - the line holds neither the plaintext grant nor its hash. The grant is recovered as in W17, with the planted positive control.

## `connection_id` in the closed log schema (the `import_poll.target` line)

**`connection_id` joins the schema, with the same pattern and maxLength as `entity_id`.** K11's field list for that line stands: `job`, `entity_id`, `connection_id`, `err`.

- **What it reveals, and to whom.**
  - The value is `provider_connection.id`, `gen_random_uuid()` (0037:52): opaque and random. It carries no provider, account, number, name or credential, and it is no capability. Acting on a connection needs the job grant (K4) or a tenant session under RLS.
  - A log reader is the operator, or whoever reads the log pipeline or a log backup. They learn that the entity, already logged as `entity_id`, has a connection with that id, and that its poll failed with `{type, code}`.
  - The operator can already learn the same from the database. A log-only reader learns only the connection count per entity, and only from failures.
  - Without the field, an entity with two connections gives failure lines that cannot be told apart, so a drifted grant on one connection cannot be traced. The field earns its place.
- **The exact schema text** (`packages/config/log.schema.json`, after `entity_id`):
  `"connection_id": { "type": "string", "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", "maxLength": 36 },`
- **Pins that move: two lines, add-only.**
  - `packages/config/src/log.test.ts:40`: the exact key list gains `'connection_id'`.
  - `packages/config/src/log-seceng.test.ts:74`: the parity sample gains `connection_id: UUID`. That test fails with "add a sample for schema key connection_id" until it does, and that is the guard working. Nothing else in log-seceng is edited.
  - `tests/ci/changes.test.ts:54` already routes `log.schema.json` to node and db, so no change there.
- **Tests (qa, 64c):**
  - `log.test.ts`: `connection_id: UUID` is kept. A canary value (`CANARIES.token`) and an upper-case uuid are each dropped and counted (`dropped:1`), and the canary never appears in the line.
  - The worker failure test (the real logger) asserts the `import_poll.target` line's keys are exactly `ts, level, service, event, job, entity_id, connection_id, err` (plus `commit` if the worker sets it), and that the line has no `dropped` key. The ids equal the target's, and `err` is as ruled in the cause-lift section.
- **SECURITY:** in my after-green edit, the §9 "Logged" list gains "connection UUID (worker job lines)".
- **The architect's item 7 text needs no line.** The field list is K11's, and `packages/config/**` is already in 64c's and 64d's paths. The builder edits the schema; qa edits the two pins.

## Build review at 7f58c05f (read from the code and from 0037/0038; migrations unchanged since 9540853f)

**Verdict: pass with two conditions. B1 blocks the merge, and B2 is a one-line strengthening in the same commit. The code meets every condition. The gaps are in the tests.**

### Conditions

| Condition | Result | Evidence (code; test) |
|---|---|---|
| K1 the no-connection list is empty | met | `enter_job`: `p_connection IS NULL` gives 42501 `job % requires a connection`; `import-enter-job` |
| K2 `{import_poll}` | met | `enter_job` `NOT IN ('import_poll')`, and `job_schedule` and `job_targets` filter the same; `import-enter-job` "is not allowed" |
| K3 `job_schedule` | met | owner `poly_authz`, `search_path ''`, exact-call text, the seven columns, unrevoked, joined to `job_targets`, EXECUTE `poly_worker` only; `import-grants`, `import-enter-job` |
| K4 and K33 `job_grant` through definers | met | no login role holds a privilege on it, there are owner policies only, PK `connection_id`, a composite FK; `import-enter-job` ("not writable directly"), `import-grants` |
| K5 and K6 purpose in the AAD, two openers | met | `aad.ts` format byte 0x02 and purpose; `import-poll.ts` passes only `credentialOpener` to `ingest`; `aad.test`, `opener.test`, `import-poll.test` |
| K7 bytes and zeroing | met | `link.ts`: `randomBytes(32)`, never a string, `fill(0)` in a `finally`; seam type tests |
| K8 the stored form | met | `job_grant_hash_check` (32), and the sealed columns NOT NULL; `import-tables` |
| K9 presentation | met | the three-argument form is dropped (0038); `withSystem` refuses a non-`Uint8Array` or a length other than 32 before any query; `with-system-grant.test` |
| K10 compare inside the database, before the principal | met | the `sha256(p_grant) = grant_hash` EXISTS runs before `job_targets`; `import-enter-job` 7b (the stored hash refused, the plaintext enters) |
| K11 audit, logging and the RC6 pin | met | `audit_connection_linked` payload `{connection_id, provider}`; `import_poll.target` logs `err: e`; `import-enter-job` (Postgres log settings), `import-poll.test` |
| K12 marker scope | met | 0037:62–66, three CHECKs; `import-enter-job` (23514 cases) |
| K13 worker policies | met | `TO poly_worker` only, keyed on entity, connection and `has_role(manager)`; the payload is scoped through its parent row; `import-policies`, and wrong build 13 (the mid-run removal) |
| K14, K35, K36, RC11 | met | 0038:136–143 and :41; `has_role`'s job term; `import-policies`, `14_import.sql` |
| K15 web policies | met | as ruled, including the separate payload table, manager and up; `import-policies`, matrix probes |
| K16 unlink and relink gated | met | `requires: app.unlink_connection` and `app.relink_connection`; `matrix.test` |
| K17 and K27 hash and payload | met | the revised form: viewers read `dedup_hash`, and the payload stays manager and up; matrix row read-raw-payload probes the payload table |
| K18 and K19 | met | `job_targets`: linker is manager or owner, user exists, `link_health = 'ok'`, no fallback; `import-enter-job` P0002 |
| K20 and RC7 | met | `provider_connection_linked_by_user_id_fkey`, NO ACTION; `import-tables` (the text) |
| K21 the routes | met | the body is schema-validated; the response is ids, names, masks and mapping only |
| K22 and RC13 step-up | met at the route and the policy; **mint not tested** | `recent_auth_ok` first in the transaction and in the INSERT policy; `step_up_fresh` in mint. See B1 |
| K23 rate limit | met | `import-link-post` (`too_many`) |
| K24 audit in the same transaction | met | AFTER triggers, ENABLE ALWAYS; `import-link` |
| K25 and K26 de-dup | met | `hash.ts`: `v1`, then `provider_account_id` first, u16 length prefixes; `raw_transaction_entity_id_dedup_hash_key`; `hash.test` golden vector |
| K34 policy pin | met | `14_import.sql` |
| RC1 and RC2 | met | DEFAULT `app.current_user_id()`, no INSERT on `linked_by_user_id`, no UPDATE grant; `import-policies` (the exact texts) |
| RC3 | met | the worker's INSERT and UPDATE columns leave out the mapping; `import-policies` |
| RC4 | met | `layers.json` `reservedLiterals.mint_job_grant` |
| RC5 | met | EXECUTE `poly_worker` and `poly_authz`; `import-grants` |
| RC8 | met | the failed batch runs inside the same `grantOpener.use` callback; `import-poll.test` (`fill(0)`) |
| RC9 and D3 | met | the membership term decides; the carries are on POLY-115 |
| RC10 and RC12 | met | 503 `link_unavailable` after the insert; one 404 for all caller-side cases (below) |
| Item 7 and the second batch | met | below |

### The four points asked

1. **qa's 9d3efdc9, the map twins without the fault: the reasoning is right, and RC12 holds in normal operation.**
   - `mapAccount` always names `tracked` in its SET (`COALESCE(…, tracked)`). So revoking `UPDATE (tracked)` from `poly_app` refuses the statement at the privilege check, which Postgres runs at executor start, before any row is filtered by RLS. Under that fault every caller, viewer and manager alike, gets the 500.
   - That is a fault of the role, not of the caller's standing, so it tells no caller anything about an entity.
   - In normal operation `poly_app` holds the column. A viewer's UPDATE passes the privilege check, and RLS (`provider_account_update`, manager) filters it to 0 rows, giving `ProviderAccountNotFound` and 404. A foreign or missing custodial account gives `MappingTargetNotFound` and the same 404. RC12 is intact.
   - Running the twins with the grant held is the right test.
2. **The routes and `linkFake` after item 7: met.**
   - `linkFake` scopes the catch to the `provider_connection` INSERT alone. It converts to `LinkRefused` only on 42501 with the exact RLS text, or on 23503 on `provider_connection_entity_id_entity_id_fk`.
   - `pgFields` reads the driver error one `cause` down. It is statement-scoped, so that depth is enough.
   - `mapAccount` converts only 23503 on `provider_account_custodial_fk`.
   - Both routes now map only the named classes to 404. Everything else goes to `handleError`, which answers 500 and logs `web.error`. `import-fault-500` covers both faults.
3. **`errOf`'s lift and the schema field: met.**
   - `liftedCode` runs only for an Error with no own `code`. It walks at most 3 causes, through `instanceof Error` only, reads only `cause` and `code`, inside one try, and the pattern is `^[0-9A-Z]{5}$`. That is tightenings A to C as ruled.
   - `connection_id` is in `log.schema.json` with the uuid pattern and length 36. The pins in `log.test` and `log-seceng` are add-only.
   - Non-blocking, and pre-existing, not this loop's: `errOf` reads the top-level `code` and `name` outside any try, so an Error whose own `code` getter throws makes the logger throw. File it as a C-33 follow-up, not here.
4. **Nothing loosened.**
   - In the diff, every `@ts-expect-error` is a deliberate type-test refusal: the seam and surface tests, and RC1's. There is no `eslint-disable`, `.skip`, `.only`, `todo`, `skipIf` or `gitleaks:allow`, and `.gitleaksignore` is untouched.
   - `gate-check.sql` gains exactly the three ruled rows. `definers.json` narrows `visible_entities` and `owner_count` to `poly_app` (K35), adds the ruled definers, and grows `step_up_fresh` to `{poly_auth, poly_authz}` (RC13).
   - The `changes.mjs` additions widen what triggers the db areas, which means more CI, never less.

### Conditions before the merge

- **B1 (blocks): `mint_job_grant`'s refusals have no tests.** Only the "as `poly_worker`" row of K33's text table is covered. The table's other rows, which are the only guards on how a grant enters `app.job_grant`, appear in no test (grep for `job grant mint refused` and `job_grant_pkey` in tests). qa adds to `import-enter-job.test.ts`, as `poly_app` through a real session, each asserting SQLSTATE **and** message beside the positive mint:
  - (a) called inside a larger statement gives 42501 `an identity definer must be called on its own`;
  - (b) a stale step-up, with the connection inserted in a step-up-fresh transaction and then the step-up aged by the superuser, gives 42501 `step_up_required`;
  - (c) 42501 `job grant mint refused` for each precondition alone:
    - a connection inserted in an earlier transaction (the xmin check);
    - another user's connection (the linker check);
    - a viewer;
    - `p_hash` of 31 bytes;
    - an empty `p_enc`;
    - an empty `p_ciphertext`;
    - `p_key_id` `'K1'`;
    - `p_alg_version` 2;
    - a non-`session` marker (`auth`);
  - (d) a second mint for the same connection gives 23505 `duplicate key value violates unique constraint "job_grant_pkey"`;
  - (e) the positive mint stores `jobs = {import_poll}` whatever the caller passes. Its signature takes no jobs argument, so assert the stored array.
- **B2 (same commit): the posted-freeze test asserts its code.**
  - `import-policies.test.ts:165–169` checks only that some SQLSTATE came back.
  - Assert 42501 `a posted raw transaction is frozen` for both the UPDATE and the DELETE, and the refuse-truncate message for the TRUNCATE.
  - A refusal asserted only as "it fails" has hidden a broken guard before.

After B1 and B2, the verdict becomes **pass**, with no new risk to accept. I edit SECURITY when the lead calls the build green.

## B1, B2 and the folded bundle plant (read at d3a1acd8 and 67d0f9be; qa's record ba1b6b83)

**B1 and B2 are closed. The build review's verdict is now a plain pass.**

1. **The C-30 plant folded into the server-only build: right.**
   - `check()` deletes and rebuilds the copy on every call (`rmSync(COPY)`, then a fresh `vite build`), and `openPathMarkers(web)` reads the copy each test has just built.
   - The real-build case builds an unplanted copy itself and asserts `server` is `[]` with the `seal()` control true. It does not depend on the planted case or on test order.
   - The folded case plants `@poly/secrets/open` into `hooks.server.ts` and asserts that open-path markers appear in the built server JavaScript, with the control true, through the same `.map`-skipping filter. That still proves the scan can go red.
   - The second plant (tailwindcss) in the same build does not mask it: the two assertions read different outputs, the package list's stderr and the server JavaScript, and each must hold.
2. **B1, the `mint_job_grant` refusals: closed. All 11 cases are in `import-enter-job.test.ts`, each asserting SQLSTATE and message.**
   - The cases run as `poly_app` through `withSession`:
     - (a) exact call;
     - (b) stale step-up, aged between the insert and the mint;
     - (c) an earlier transaction's connection;
     - (c) the five malformed arguments;
     - (d) the 23505 `job_grant_pkey`;
     - (e) the stored `{import_poll}`.
   - Each sits beside its positive mint.
   - The linker, viewer and `auth`-marker cases run in a superuser transaction with a marker, because a `poly_app` session cannot vary any of those alone. That is sound:
     - the definer still runs as `poly_authz`;
     - `current_user_id()` and the kind come from the marker the test wrote;
     - each twin, with the one term right, reaches `step_up_required`, which proves the refused case stopped at the named precondition and not at a later check.
3. **B2, the posted freeze: closed.** `import-policies.test.ts` asserts 42501 `a posted raw transaction is frozen` for both the UPDATE and the DELETE, and 42501 `TRUNCATE on raw_transaction is not permitted` for the TRUNCATE, beside the draft row's successful UPDATE.

**Still to come, and not reviewed here:** qa's removal of `entity_type_select` from K34's exception list in `14_import.sql`, with its planted case (RC11). I read it when it lands.

**K34 and RC11 in `14_import.sql` (8309d8f2): right.**
- The exception list is `tx_identity_own` alone.
- A pin holds `entity_type_select`'s roles at exactly `{poly_app}`.
- The planted `ALTER POLICY entity_type_select … TO poly_worker` is reported as `entity_type:entity_type_select`, and putting the policy back turns the pin green. That is RC11 as ruled, shown red.

**The reviewed sha.** The build verdict, a plain pass, holds for origin's tip at aa602aa2.
- Everything from 7f58c05f to aa602aa2 outside `tests/`, `docs/` and `process/` is one file: `packages/import/tests/types/seam.test.ts`, a type test whose only change is a 60 s tsc timeout.
- No source, migration, config, schema, CI script or `layers.json` changed (`git diff --stat 7f58c05f aa602aa2` with those three trees excluded).

## The uploader tests: pausing the stack's Postgres (qa's approach, `qa-64/temp/2026-12-06-qa-uploader-quiesce-approach.md`)

**Approved, with four amendments. Only one file changes, and no assertion is weakened.**

1. **No test in `uploader.test.ts` needs Postgres to run or proves archiving.**
   - The file tests the uploader against planted spool files and fake-b2: R4, R2/T8, T3–T8, U4/C11 and C2.
   - The only test that touches Postgres is T4's route probe (`/dev/tcp/postgres/5432`). It claims a **route** (uploader to Postgres: none; once attached to the Postgres network: reachable), not a live server.
   - A frozen container's listening socket still completes the TCP handshake in the kernel, so the positive twin stays meaningful under the pause.
   - Archiving itself is proved in `backup.test.ts`, `roundtrip.test.ts` and the global setup, all of which run unpaused. `fileParallelism: false` (`vitest.backup.config.ts`) means no other file runs while the container is paused.
2. **The pause weakens no R4 or R11 claim. Concurrency needs no test of its own.**
   - The uploader and a running archive are safe together by construction, and each half is already tested: `archive-wal.sh` writes only into `wal/.inflight/` and publishes with an atomic `ln`, and the uploader never ships a `.inflight` file or a symlink (T8, :129).
   - A timing race test would be flaky and would add no claim. The pause removes only a source of files the tests did not plant.
3. **`docker compose pause` is sound on the runner.** It uses the cgroup freezer (cgroup v2 on the hosted runner), freezes every process in the container, and resumes them on unpause. A frozen `archive-wal.sh` either never published or published atomically. A run whose temp file the next `clearSpool` removed fails its `ln`, and Postgres retries the segment, so it is not lost.

**Amendments (exact terms):**
- **A1. Fail closed in `beforeAll`.**
  - If `.inflight` is not empty within 30 s, throw `quiesce: an archive is still in flight`. Never proceed unquiesced.
  - After `pause`, assert `docker inspect -f '{{.State.Paused}}'` is `true` in `beforeAll` itself, not only in the later "quiesced" test.
- **A2. Unpause however the file ends.**
  - `afterAll` unpauses with any error ignored.
  - The global teardown in `global-setup.ts` also runs `unpause postgres`, ignoring "not paused", so a failed or killed file cannot leave the next file or the stack frozen.
- **A3. The red-on-the-fault test makes a segment that will actually switch.**
  - On an idle cluster, `pg_switch_wal()` returns without switching when no WAL has been written since the last switch.
  - Write first (`SELECT txid_current()` in its own transaction), then `pg_switch_wal()`.
  - Assert a file matching `^wal-[0-9]+-[0-9]+-[0-9A-F]{24}\.age$` appears in `wal/` within 60 s.
  - In a `finally`: re-quiesce exactly as `beforeAll` does (drain `.inflight`, pause, assert paused), then `clearSpool`.
- **A4. Show T4's positive twin on the runner under the pause.** The PR run's T4 must be green with Postgres paused, and qa's record notes it. If it is red there, T4 alone runs with Postgres unpaused, between a re-quiesce and a `clearSpool`. Its claim must not be dropped.
