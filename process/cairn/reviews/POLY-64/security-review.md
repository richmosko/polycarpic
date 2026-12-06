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
