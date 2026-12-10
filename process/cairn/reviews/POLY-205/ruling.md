# POLY-205 — architect ruling

Read at branch tip 92b1fad3, against `inventory.md` (architect) and `inventory-ops.md` @ 9e27d7d0 (devops). §9 is the **single source** for every error text, SQLSTATE, state name, log event and column name. The body names them and never restates them; seceng and qa copy from §9 alone. Cost and gate cycles are unmeasured.

## 1. Decisions

| # | Decision |
|---|---|
| OQ1 | Web compares its key with the published row before sealing. `app.mint_job_grant` also refuses a key_id that is not published or is retired (§5.3). |
| OQ2 | The key is checked before the step-up, for every signed-in caller (§6.1). This replaces RC10c's order and POLY-64 arch-ruling A1's. |
| OQ3 | The worker reads its keyring at the fixed `KEYRING_PATH` (`/run/secrets/credential_keyring`). `CREDENTIAL_KEYRING_FILE` keeps `services: []`. |
| OQ4 | At start the worker publishes its whole set and retires every published key that is not in it. A missing, `none` or invalid keyring publishes the empty set. A key_id published again with other bytes **replaces** them. The replacement is audited, and every connection whose grant names that key_id is flagged (§5.2). This covers a database restored onto a box with a new keyring, and a keyring remade by hand. **For seceng to rule on, with OQ9 (§11).** |
| OQ5 | The table has grants only, no RLS, pinned by pgtap. |
| OQ6 | The GET answers one boolean, `linkOn`; web logs the reason. |
| OQ7 | ux-designer designs `#link-off` before frontend builds. |
| OQ8 | POLY-130 N1 and N3 are folded in (§3). |
| Ops Q2–Q7 | Accepted: provision writes `none` placeholders; openssl derives on stdin; the first key_id is `k1`; the set is rebuilt at start; no rotation tooling; `status` gains a WARN line. |
| `init-keyring` | There is no `--replace` in this loop. The tool creates `k1` only when the keyring is absent, `none` or the legacy placeholder. On a valid keyring it changes nothing and exits 0, saying so (§7). |
| OQ9, OQ4's replace rule, ops Q1 | Open (§11). |

## 2. Configuration and the `none` convention

- **Web.** `CREDENTIAL_PUBLIC_KEY_FILE` stays as it is in the registry (`services: ['web']`, `required: false`, `shape: 'line'`). `parseRecipient` (`apps/web/src/lib/server/recipient.ts:12`) reads the exact value `none` as state `unset`. Any other value that does not match stays `invalid`.
- **Worker.** There is no config variable. A keyring file whose whole content is `none` or `none\n` is read as missing (the `KeyringMissing` error). The file checks (regular file, mode, size) still run first.
- **Compose.** The worker's `environment` does **not** gain `CREDENTIAL_KEYRING_FILE`: `check.ts:227` refuses it (`forbidden`), and the worker would not start. This corrects `inventory-ops.md` §3.
- A box provisioned with both placeholders starts and stays healthy. Both services log `unset`, link answers 503, and the page shows `#link-off`.
- The legacy staging placeholder (44 bytes, no key_id) is invalid (`KeyringInvalid`). The worker logs it and carries on (§4).

## 3. `@poly/secrets`

- **N1.** In `readKeyringBytes` (`keyring.ts:41–45`), an `openSync` error whose `code` is `ENOENT` throws `KeyringMissing`; every other open error throws `KeyringUnreadable`.
- **N3.** A throwing `readSync` (`:54–58`) zeroes `buf` and throws `KeyringUnreadable`. No fs error escapes.
- `KeyringUnreadable` has a fixed text, no `cause`, and is exported from `./open`. The comment at `errors.ts:1` says nine errors.
- **Public keys.** Only when called as `readKeyring(path, true)`, which only `loadPublicKeys` does, `readKeyring` derives each public key inside its parse loop, from the same PKCS#8 bytes. The openers never derive, so no private `KeyObject` is made per poll (review N5). The derivation is `createPublicKey(createPrivateKey({key, format: 'der', type: 'pkcs8'})).export({format: 'jwk'}).x`, which decodes to 32 bytes.
  - The PKCS#8 buffer is zeroed in the existing `finally`. The private keys stay non-extractable.
  - `Keyring` gains `publicKeys()`: a frozen array, in file order, of frozen `{key_id, publicKey}`.
- **New `./open` export:** `loadPublicKeys(path = KEYRING_PATH)`. It returns only the public keys and keeps no reference to the `Keyring`. It throws exactly what `readKeyring` throws.
  - The surface pins (`surface.test.ts:9–10`, `tests/types/surface.ts`) gain `KeyringUnreadable` and `loadPublicKeys`.
  - `structure.test.ts` is unchanged: `keyring.ts` is still the only file reader.

## 4. The worker at start

New `apps/worker/src/publish-keys.ts` is called from `main.ts` after `startupGuard()` and before `startSchedule`. It never exits the process and never throws to `main`. In order:

1. **Load.** `loadPublicKeys()`, then one `credential_keyring.state` line whose state is the §9 state for the outcome. Any throw other than the three named errors counts as invalid.
2. **Publish.** The set (empty unless the state is ok) goes to `publishCredentialKeys` (§5.4). Then one `credential_keys.published` line.
   - A throw, including the definer's refusal, gives one `credential_keys.publish_failed` line, and the worker carries on. The table then stays as it was.
3. Publishing happens **at start only**. The openers keep re-reading the keyring for each target (`open.ts:76–82`).

## 5. Database

### 5.1 `0047_credential_public_key.sql` (drizzle; schema file `packages/db/src/schema/credential-public-key.ts`)

`app.credential_public_key` has the four §9 columns. CHECKs:
- the key_id grammar `^[a-z0-9][a-z0-9-]{0,31}$`;
- the public key is exactly 32 bytes;
- `published_at` is `NOT NULL DEFAULT now()`.

### 5.2 `0048_credential_public_key_rules.sql` (custom; as 0046, it ends on `poly_owner` with CREATE on `app` revoked)

- **Grants (OQ5):**
  - `poly_app`: SELECT only;
  - `poly_authz`: SELECT and INSERT, plus UPDATE of `public_key`, `published_at` and `retired_at`. It holds no UPDATE of `key_id`, no DELETE and no TRUNCATE;
  - `poly_worker`: nothing on the table;
  - PUBLIC: revoked.
  - No RLS. A FORCE RLS table would read empty to `poly_owner` in a migration, and it has no entity column. The table has four catalog exemptions: RLS not enabled, RLS not forced, no policy, and a primary key that is not a uuid.
  - Trigger `credential_public_key_91_no_truncate`: `BEFORE TRUNCATE ... FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate()`, then `ENABLE ALWAYS` (as 0046:27–28). A TRUNCATE would remove the retired rows, and publish would then never flag grants on those key_ids.
- **`link_health`:** 0048 drops `provider_connection_link_health_check` (0037:66) and re-adds it with the §9 value added. `poly_authz` gains UPDATE (`link_health`) on `public.provider_connection`. Its UPDATE policy already exists (0046:16), and no trigger fires on that column (0046:50 fires on `state` only).
- **`app.publish_credential_keys(p_key_ids text[], p_public_keys bytea[])`**, `RETURNS TABLE (published integer, retired integer, replaced text[], flagged integer, restored integer)`:
  - Owner `poly_authz`, `LANGUAGE plpgsql VOLATILE SECURITY DEFINER`, `SET search_path = ''`. EXECUTE for `poly_worker` only; PUBLIC is revoked.
  - It answers only the exact call text `SELECT * FROM app.publish_credential_keys($1, $2)`. The check is `job_schedule`'s `current_query()` check, with the §9 call-text refusal.
  - It refuses the whole call with the §9 shape refusal when:
    - an array is NULL;
    - the lengths differ, or there are more than 64 entries;
    - an id fails the grammar, or repeats;
    - a key is not 32 bytes, or is all zero.
  - Then, in one transaction (the caller's), each step its own SQL statement, so that step 5 reads a fresh snapshot that includes steps 1–4:
    1. **Replace.** For each key_id whose row holds other bytes: set `public_key`, set `published_at = pg_catalog.clock_timestamp()` (not `now()`: a mint that held the row while the replace waited carries a `created_at` later than the publish transaction's start) and `retired_at = NULL`, and add the key_id to `replaced`. The audit trigger below writes the event.
    2. **Insert** each key_id that has no row.
    3. **Un-retire** each key_id whose row holds the same bytes and is retired: set `retired_at = NULL`.
    4. **Retire:** set `retired_at = now()` on every unretired row whose key_id is not in `p_key_ids`.
    5. **Flag.** Set `link_health` to the §9 value on every `provider_connection` that meets all of these:
       - `state = 'linked'`;
       - `link_health` is not already that value;
       - its `app.job_grant` row is unrevoked;
       - the grant's key_id was replaced in step 1 or retired in step 4.
       `flagged` is the count.
    6. **Restore.** Set `link_health = 'ok'` on every connection that meets all of these:
       - it holds the §9 value;
       - its unrevoked grant's key_id was un-retired in step 3 with unchanged bytes;
       - the grant is newer than the key's current bytes: `g.created_at > k.published_at`.
       A replaced key is never restored: its old grants cannot open. The last condition also covers a key replaced earlier, then retired, then returned. Because a replace stamps `published_at` with `clock_timestamp()`, a grant sealed to the old bytes is always older and stays flagged. `restored` is the count.
    7. Return the counts and `replaced`.
  - Empty arrays are valid. They retire every key and flag every connection with a live grant.
- **The audit event.** `app.audit_credential_key_replaced()` is owned by `poly_govern`, `SECURITY DEFINER`, `search_path ''`, following `app.audit_connection_linked` (0038:284).
  - Trigger: `AFTER UPDATE OF public_key ON app.credential_public_key FOR EACH ROW WHEN (OLD.public_key IS DISTINCT FROM NEW.public_key)`, then `ENABLE ALWAYS TRIGGER` on it (as 0038:323).
  - It inserts one `public.audit_event` with `entity_id` NULL, `actor_user_id` NULL, and the §9 actor, kind and payload keys.
  - A fingerprint is the first 16 lowercase hex characters of `sha256` over the 32 raw public-key bytes. It never carries the key itself. `init-keyring` and the `status` line print the same fingerprint (§7).
  - `poly_govern` already holds INSERT on `audit_event`, with its policy (0003:15, :289). EXECUTE on the trigger function is granted to `poly_owner` to create the trigger, then revoked, as at 0038:317 and :326.
- **What happens to grants sealed to old or retired bytes.** The connection is flagged in step 5. The page shows it as Needs attention (`copy.ts:32`, any `link_health` other than ok), with the §9 attention text. `job_targets('import_poll')` schedules only `link_health = 'ok'` (0046:101), so the poll stops trying it.
  - The signal is loud and has three parts: the flag on the page, the `replaced` and `flagged` fields of the worker's `credential_keys.published` line, and the audit event.
  - A grant the flag misses (a keyring edited by hand without a restart) still fails each poll with `UnknownKeyId` or `OpenFailed`, logged per target (`import-poll.ts:43`).
  - Nothing is skipped silently.

### 5.3 `app.mint_job_grant`, redefined in 0048

The signature, call text and every existing check stay. After `step_up_fresh()` and before the INSERT:

```sql
PERFORM 1 FROM app.credential_public_key k WHERE k.key_id = p_key_id AND k.retired_at IS NULL FOR SHARE;
IF NOT FOUND THEN RAISE ... -- §9 mint refusal
```

- `FOR SHARE` needs UPDATE privilege, which the owner `poly_authz` holds. PG docs, SELECT: "The use of FOR NO KEY UPDATE, FOR UPDATE, FOR SHARE or FOR KEY SHARE requires UPDATE privilege as well."
- The lock makes a concurrent retire wait until the link commits.
- The mint checks key_id only. Comparing bytes is web's job (§6.2): the threat is a changed web file, and an image that has been tampered with already sees plaintext (T-31).

### 5.4 Code and registries

- `packages/db/src/credential-keys.ts`: `publishCredentialKeys(keys)` runs the exact call text on `workerPool()` and returns `{published, retired, replaced, flagged, restored}`. This adds a new subpath, `@poly/db/credential-keys`.
- `layers.json`: add the subpath to the db package and the worker's `allow`. Confine `packages/db/src/credential-keys.ts` to `apps/worker/src/publish-keys.ts`, and reserve the literal `publish_credential_keys` to `packages/db/src/credential-keys.ts` (as `job_schedule`, `layers.json:31,39`).
- `packages/db/sql/definers.json`: the new definer, owner `poly_authz`, execute `["poly_worker"]`; the audit trigger function, owner `poly_govern`, execute `[]`.
- `tests/db/helpers/grants.ts`: the grants above, including `poly_authz`'s UPDATE (`link_health`).

## 6. Web

### 6.1 The link route's order

1. body: 400;
2. fake provider in production: 400;
3. limit: 429;
4. **key: 503**;
5. step-up: 403;
6. database: 404.

- **Before the transaction:** `recipientState()` not ok → 503. `recipientState()` keeps its process-lifetime cache: the file does not change without a restart.
- **The transaction's first statement:** the published check of §6.2 (not ok → `LinkUnavailable`). Then `recent_auth_ok`, which `linkFake` keeps.
- `linkFake` takes `recipient: Recipient` (no longer nullable). The `recipient === null` check at `link.ts:108` goes away.
- The route's invalid-uuid branch (`+server.ts:39–41`) also passes the parsed recipient, so a valid key still gives 403 and then 404 there.
- `seal()` refusing an accepted key stays at its current place. It answers 503 with no rows written.
- **The re-check after the mint.** Directly after `mint_job_grant`, in the same transaction, `linkFake` runs `keyState(tx, recipient)` again. The mint's `FOR SHARE` now holds the row, so a replace can no longer commit under it. Anything but ok throws `LinkUnavailable`, and the transaction rolls back. This closes the race where a replace commits between the first `keyState` and the mint: the mint would pass on key_id alone, and the new grant would be sealed to the old bytes and never flagged.
- The mint's §9 refusal is mapped to `LinkUnavailable`. The mapping matches SQLSTATE and exact text and is scoped to the mint statement, like `pgFields` (`link.ts:63`). Any other error still propagates.

### 6.2 The published check

- New `packages/import/src/credential-key.ts`, function `keyState(tx, recipient)`. It runs one SELECT of `public_key` and `retired_at` for `recipient.key_id` and returns a §9 key state:
  - no row: unpublished;
  - bytes differ (`timingSafeEqual`): mismatch;
  - `retired_at` set: retired;
  - otherwise ok.
- It is read on every request and never cached: the worker may publish after web starts.
- It names nothing of the entity, so it runs before the step-up.

### 6.3 The GET

- `connectionsPage(tx, id, appEnv, recipient: Recipient | null)` adds `linkOn` to every answer it gives (every role). The value is `recipient !== null && (await keyState(tx, recipient)) === ok`. The route passes `recipientState()`'s recipient, or null.
- Changes with it:
  - `apps/web/src/lib/connections/types.ts:87–91`: the field is a required boolean;
  - the GET response schema in `apps/web/src/lib/api/registry.ts`;
  - `+page.server.ts:26`: the second-step state is read only when `canLink` is true and either `linkOn` is true or some connection has `canUnlink`. Unlink needs the step-up while linking is off, and nothing that starts a link prompts for MFA when it is off (KP21).
- The reason (unset, invalid or a key state) is never in the answer.

### 6.4 Logging

- The start-up line (`recipientLogLine`) is unchanged. `none` logs as unset.
- `link.key_state` is logged at warn when the key state a process sees changes to anything other than ok. It carries the state and the key_id, and never key bytes. It is logged from the route and from the GET.

### 6.5 Page (from ux-designer's `#link-off`)

- When `linkOn` is false: New connection is absent in both places (`+page.svelte:89`, `:120`), and the `#link-off` note shows for every role before any dialog.
- Change accounts and Unlink stay. Mapping reads no key; an unlink completes only when the worker's keyring opens that grant, and otherwise stays Unlinking.
- The dialog's existing unavailable error stays, for a key that goes away between the GET and the POST.
- A connection flagged with the §9 `link_health` value shows the existing Needs attention badge. ux-designer adds its attention text to DESIGN §5.19, beside `token_expired`, `principal_invalid` and `stale`, and frontend adds it to `attention()` in `copy.ts:63–80`.
- An unlink of a flagged connection stays Unlinking, because its grant cannot open. Its way out is a follow-up for the lead, not built here.

## 7. The ops interface (agreed with devops-205)

| Item | Value |
|---|---|
| Worker file | `<root>/worker/credential_keyring`, mode 0440 `root:10102` (staging) or `root:10002` (prod). Compose already mounts it, target `credential_keyring`. |
| Web file | `<root>/web/credential_public_key`, mode 0440 `root:10101` (staging) or `root:10001` (prod). Secret `credential_public_key__web`, target `credential_public_key`. Web env `CREDENTIAL_PUBLIC_KEY_FILE=/run/secrets/credential_public_key`. |
| `<root>` | `/etc/polycarpic/staging-secrets` or `/etc/polycarpic/secrets` |
| Off | `provision --stage host` writes `none` to both when absent, and never overwrites. |
| Keyring line | `<key_id> <43-char base64url scalar>`, the grammar of `keyring.ts:8`, one per key. |
| Public line | `<key_id> <43-char base64url public key>`, the newest key in the keyring. |
| key_id | `k1`. Appending `k2` and retiring `k1` belong to the rotation follow-up, which starts from devops's append form. |
| Generation | `init-keyring [--staging]`: `os.urandom` scalar, public half from `openssl pkey` on stdin, never printed (`inventory-ops.md` §2). It writes `k1` (both halves) only when the keyring is absent, `none` or the legacy placeholder. With a valid keyring, it leaves the keyring unchanged. If web's file is `none` or absent, it writes the public line derived from the keyring's newest key. If web's file already holds that key, it changes nothing. It exits 0 in both cases, saying which. If web's file holds a valid line that is not the keyring's newest key, it refuses with a non-zero exit and changes neither file. It refuses, with a non-zero exit and changing nothing, a keyring that is none of these. It has no `--replace`. |
| Fingerprint | the §5.2 fingerprint, printed by `init-keyring` and the `status` line; it is the value the audit event carries |
| Backup | Not backed up (INFRA §6.1). Losing the keyring means every connection is re-linked. |

## 8. Rollout order

The ops bundle must be on the box before the deploy that first names the web mount. The guard accepts the old compose under the new policy, but refuses the new compose under the old policy (`inventory-ops.md`, "Measured").

1. **Principal:** install the reviewed ops bundle from this branch's checkout (`infra/ops/install.sh`).
2. **New box only — Principal:** `provision --stage host`. It writes `web/credential_public_key` and the keyring as `none`. Skip this step on a box whose secrets directories already exist (staging). A rerun needs the first run's `--target` and `--domain` flags, and a rerun with fewer may change the mail and alert files.
3. **Principal:** `init-keyring --staging`. It replaces the legacy placeholder and writes both halves as `k1`. If `web/credential_public_key` does not exist, it creates it.
4. **Lead (read-only):** `list-secrets --staging` and `provision-check`.
5. **Lead:** merge. Staging deploys `main`, and the migrations apply 0047 and 0048.
6. The staging check (§10).

Merging before web's file exists (step 2 on a new box, step 3 on staging) is safe for the app: the deploy's config check fails on the missing web file and quarantines the digest. That is safe, but it costs a re-release, so the order above is required.

## 9. Single source: names, states, texts

| Kind | Where | Name / value |
|---|---|---|
| column | `app.credential_public_key` | `key_id` text PK; `public_key` bytea; `published_at` timestamptz; `retired_at` timestamptz NULL |
| GET field | connections GET | `linkOn` (boolean) |
| key state | `keyState` | `ok`, `unpublished`, `mismatch`, `retired` |
| recipient state | `recipientState` | `ok`, `unset`, `invalid` (existing) |
| keyring state | `credential_keyring.state` log | `ok`, `unset`, `unreadable`, `invalid` |
| error | `KeyringUnreadable` | `the credential keyring file cannot be read` |
| log | worker, `credential_keyring.state` | info for `ok` (field `key_ids`: the key_ids comma-joined in one string) and `unset`; error for `unreadable` and `invalid` (field `err`); field `state` |
| log | worker, `credential_keys.published` | info; fields `published` (the number of keys sent), `retired`, `replaced` (key_ids comma-joined in one string; empty when none), `flagged`, `restored`. Level warn when `replaced` is not empty or `flagged` > 0 |
| log schema | `packages/config/log.schema.json` | fields `key_id`, `key_ids`, `replaced` (strings); `state` (enum of every keyring and key state in this table); `published`, `retired`, `flagged`, `restored` (integers). An event name needs a dot: the logger rewrites any other name to `log.invalid_event`. Arrays fail the log filter. |
| `link_health` value | `public.provider_connection` | `key_unavailable` |
| attention text | page, `key_unavailable` | Owned by ux-designer; DESIGN §5.19 is the source. It must say that a missing key clears itself if the person who runs Polycarpic restores it, and that otherwise the connection is unlinked and made again. |
| audit | `public.audit_event` | kind `credential_key.replaced`; actor `worker`; payload keys `key_id`, `old_fingerprint`, `new_fingerprint` |
| log | worker, `credential_keys.publish_failed` | error; field `err` |
| log | web, `link.key_state` | warn; fields `state`, `key_id` |
| SQL | publish, call text | 42501 `an identity definer must be called on its own` (existing text) |
| SQL | publish, shape | 22023 `credential key publish refused` |
| SQL | mint, unpublished or retired | 55000 `credential key not published` |
| HTTP | POST link, any key refusal | 503 `{code:'link_unavailable'}` (existing) |


## 10. Staging check (AC 6)

Each variable on the path, and where a staging deployment gets it:

| Service | Variable / file | Source |
|---|---|---|
| web | `APP_ENV=staging`, `PLAID_ENV=sandbox`, `DATABASE_*` | `infra/compose/staging.yml` web `environment` (:45–52) |
| web | `TLS_MODE`, `PUBLIC_ORIGIN` | `/etc/polycarpic/staging-host.env`, written by `provision.sh` `host_env` (:499–503, :621) |
| web | `DATABASE_PASSWORD_FILE` | secret `db_password_app__web` (provision) |
| web | `CREDENTIAL_PUBLIC_KEY_FILE` | new web `environment` line; file created by step 3's `init-keyring` (staging skips step 2) |
| web | Persona 1 offered | `linkableProviders('staging')`: the fake family is offered outside production |
| worker | `APP_ENV`, `DATABASE_*`, `RESEND_API_KEY_FILE` | `staging.yml` worker `environment` (:123–131) |
| worker | `MAIL_FROM`, `OPERATOR_ALERT_EMAIL` | `staging-mail.env`, `staging-alert.env` (provision) |
| worker | keyring | `/run/secrets/credential_keyring`, from secret `credential_keyring__worker`; file from step 3 |

Checks, in order:
1. The worker log has one `credential_keyring.state` line with state ok and `key_ids` `"k1"`, then `credential_keys.published` with `published: 1`.
2. The web start-up line reads ok, `k1`.
3. As superuser, `SELECT key_id, retired_at FROM app.credential_public_key` returns one row, `k1`, with `retired_at` NULL.
4. The Principal, on the page: Connections shows New connection. Persona 1 links after the MFA step-up, two accounts are mapped, and drafts reach For review after the worker's poll. One link is then unlinked and shows Unlinked.
5. Neither container's log contains a key byte. The lead greps both logs for the public line's 43 characters, which is safe because the value is public, and finds none.

## 11. Open: seceng's ruling, then the Principal's decision

- **OQ9.** The definer cannot prove the caller holds the private half. Anyone with `poly_worker`'s database password can publish a key of their own. Redirecting sealing would also need web's file changed.
- **OQ4's replace rule.** A key_id published again with other bytes replaces the old bytes, with the audit event and the flagging of §5.2. The alternative is to refuse the whole call. That leaves link off after a restore or a hand-made keyring, until someone writes the table as the migration owner. Refusing adds no protection against the OQ9 caller, who can publish a new key_id anyway.
- **Ops Q1.** No offline copy of the private half in this loop. A lost keyring means every connection is re-linked.

## 12. Build split

Build order: ops and design first, then backend, then frontend. qa's red set comes before backend and frontend build. Everything is one issue and one PR.

| Sub-issue | Owner | Paths | Cost | Cycles |
|---|---|---|---|---|
| ops | devops-engineer | `infra/ops/**` (`init-keyring`, `lib/secrets.py`, the status item), `infra/provision.sh`, `infra/provision-check.sh`, `infra/compose/{staging,prod}.yml`, `infra/deploy/compose-allow.json`, `infra/lint/policy.json`, `infra/ci/deploy-real-sweep.mjs`, `tests/infra/**`, `tests/ci/deploy-real-sweep.test.ts`, `docs/INFRA/**` | $30–45 | 2 |
| design | ux-designer | `docs/DESIGN/styled-screens/connections.html`, `docs/DESIGN/index.html` (§5.19) | $10–15 | 1 |
| backend | backend-lead | `packages/secrets/src/{errors,keyring,open}.ts`; `apps/worker/src/{main,publish-keys}.ts`; `packages/db/migrations/{0047,0048}_*.sql`, `packages/db/migrations/meta/**`, `packages/db/src/schema/credential-public-key.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/credential-keys.ts`, `packages/db/package.json`, `packages/db/sql/definers.json`, `layers.json`; `packages/import/src/{credential-key,link,list,index}.ts`; `apps/web/src/lib/server/recipient.ts`, `apps/web/src/routes/api/v1/entities/[id]/connections/+server.ts`, `apps/web/src/lib/api/registry.ts` | $45–60 | 2 |
| frontend | frontend-lead | `apps/web/src/lib/connections/{types,copy}.ts`, `apps/web/src/lib/connections/ConnectionCard.svelte` (only if the attention text needs it), `apps/web/src/routes/custodial-accounts/connections/{+page.svelte,+page.server.ts}` | $15–20 | 1 |
| tests | qa-engineer | below | $40–55 | 2 |
| plan / review / ARCH | architect, seceng | `process/cairn/reviews/POLY-205/**`, `docs/ARCH/**`, `docs/SECURITY/**` | per sub-issue | — |

### qa's red set (each refusal asserts SQLSTATE and text from §9, with a positive case beside it)

- **Secrets:** `packages/secrets/src/{keyring,surface}.test.ts` and `packages/secrets/tests/types/surface.ts`:
  - `none` and `none\n` give `KeyringMissing`;
  - mode 0o000 gives `KeyringUnreadable` (skipped under root, and the skip says so);
  - a symlink loop gives `KeyringUnreadable`;
  - an injected throwing read gives `KeyringUnreadable`, with the buffer zeroed and no path in any message;
  - RFC 7748 §6.1 vectors pass through `publicKeys()`;
  - seal to a derived key, and a `createOpener` on the same file opens it.
- **Recipient:** `apps/web/src/lib/server/recipient.test.ts`: `none` gives unset; `None` and `none ` give invalid.
- **Worker:** `apps/worker/src/publish-keys.test.ts`:
  - each keyring state logs its line;
  - a publish throw logs `publish_failed` and does not exit;
  - a planted scalar is absent from all log output (with a positive control).
- **Definer:** `tests/db/credential-keys.test.ts` (new; DB area in `infra/ci/changes.mjs`, `tests/ci/db-areas.test.ts`) and `tests/db/pgtap/15_credential_keys.sql`:
  - each of the definer's refusals;
  - the rest are retired, and empty arrays retire all;
  - a returning key is un-retired;
  - **replace**: the same key_id with other bytes updates the row and returns it in `replaced`. Exactly one `audit_event` of the §9 kind is written, with fingerprints that match sha256 of the old and new keys computed in the test. A planted key's base64url and hex are both absent from the payload, with a positive control. Republishing the same bytes writes no event;
  - **flag**: a linked connection with a live grant on a replaced or retired key_id gets the §9 `link_health`, and `flagged` counts it. A revoked grant, an unlinked connection, and a grant on another key_id are untouched. `job_targets('import_poll')` then omits the connection;
  - **restore**: un-retiring the same bytes sets those connections back to `ok`. A replace never restores. Replace, then retire, then return the new bytes: a grant sealed to the old bytes stays flagged, and one minted after the replace is restored;
  - the `link_health` CHECK accepts the new value and still refuses an unknown one;
  - the audit trigger is enabled ALWAYS (`pg_trigger.tgenabled = 'A'`), and a replace under `session_replication_role = replica` still writes the event;
  - `poly_authz` holds no UPDATE of `key_id`, no DELETE and no TRUNCATE on the table (pgtap);
  - **no-truncate**: `credential_public_key_91_no_truncate` exists with `tgenabled = 'A'`. A TRUNCATE by the table owner is refused, and the rows are still there afterwards. Show the trigger exists before the call (the fault path is live);
  - `poly_app` INSERT and UPDATE fail with 42501, and `poly_worker` SELECT fails with 42501;
  - the grant pins;
  - `tests/db/pgtap/{01_roles,11_poly_app_grants}.sql`.
- **Mint:** an unpublished and a retired key_id are each refused, and a published one passes. Assert the row's absence or retirement before the call (the fault fired).
- **Link route:** `tests/db/import-link-post.test.ts`:
  - **foreign key**: a valid file key the worker never published gives 503;
  - the same with mismatch, and with retired;
  - with the key unset: a stale step-up gives 503 not 403, and a non-member gives 503;
  - `none` gives 503;
  - every 503 leaves zero rows in `provider_connection`, `provider_account` and `app.job_grant`;
  - a published key gives 201, and the grant opens with the matching keyring;
  - an invalid uuid with a valid key gives 403, then 404;
  - **re-check (A3)**: a replace of the key's bytes committed after the first `keyState` and before the mint gives 503 and zero rows. Drive it from a second connection, e.g. a hook between the two statements, and assert the replace committed before the mint ran (the fault fired).
- **GET:** `tests/db/connections-list-route.test.ts`: `linkOn` for owner, manager and viewer when ok, unset, `none`, unpublished and retired. A flagged connection answers `linkHealth` with the §9 value.
- **Page:** a unit test of `attention()` for the §9 value (`apps/web/src/lib/connections/copy.test.ts`).
- **Harnesses:**
  - new `tests/db/helpers/credential-keys.ts` `publishKey(db, keyId, publicKey)`, through the definer as `poly_worker`;
  - every direct `mint_job_grant` caller seeds `k1` with it: `tests/db/{import-grants,import-enter-job,import-created-xid,second-step-gates}.test.ts`, `tests/db/helpers/job.ts`, pgtap `07`, `10`, `11`;
  - `tests/db/helpers/connections.ts` `init()`;
  - `tests/db/import-fault-500.test.ts`;
  - `apps/web/tests/e2e/serve.ts` seeds `k1` as the superuser after migrate.
- **e2e:** `apps/web/tests/e2e/connections.spec.ts`: with web's key unset, an owner and a viewer each see `#link-off` and no New connection, before any dialog. qa states the seam (a second server mode, or the key unpublished) in the red commit. With linking off and a stale step-up, a manager's Unlink shows Confirm it's you (KP21).
- **Page load:** `page.server.test.ts`. With `linkOn` false and one connection with `canUnlink`, the second-step state is read. With `linkOn` false and no unlinkable connection, it is not read.
- **Ops:** per `inventory-ops.md`.

The backend sub-issue adds a migration, so every `tests/db` file runs at its gates.
