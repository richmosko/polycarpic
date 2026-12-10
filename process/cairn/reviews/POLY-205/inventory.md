# POLY-205 — architect inventory (app side)

Read at branch tip 33844598. Line numbers are at that commit. The provisioning side (ops tool, Compose rendering, backup, runbook) is devops-205's `inventory-ops.md`; §6 lists what this side needs from it.

## 1. What exists today

### 1.1 Sealing at link

- `packages/import/src/link.ts:78–121` `linkFake(tx, scope, recipient | null, provider)`, in one `withSession` transaction:
  1. `:80` `SELECT app.recent_auth_ok()`; false → `StepUpRequired` (403). The transaction's first statement.
  2. `:85` INSERT `provider_connection` under RLS; 42501 with the RLS text or 23503 on the entity FK → `LinkRefused` (404).
  3. `:96` INSERT one `provider_account` per discovered account.
  4. `:104–118` 32 random bytes, sha256, then `recipient === null` → `LinkUnavailable` (503); `seal(grant, {purpose:'job_grant', …}, recipient)`; `BindingInvalid`/`PublicKeyInvalid` → `LinkUnavailable`; `SELECT app.mint_job_grant($1..$6)`; grant zeroed in `finally`.
- **Only the job grant is sealed.** No credential is sealed anywhere: `fake` and the persona adapters store none (`fake.ts:2`, `personas/index.ts:1`), and `adapter.connect()` is never called by the link. Credential sealing arrives with POLY-77.
- `app.mint_job_grant` (0038:246, replaced in 0046:60, same six-argument signature) checks the marker kind `session`, the row's xmin, the linker, manager role, byte lengths, the key_id grammar, `alg_version = 1`, then `step_up_fresh()`. **It never compares the key to anything**: any well-formed `key_id` is stored.

### 1.2 Opening (the lead's brief says nothing in the worker uses a keyring; that is not so)

- `apps/worker/src/jobs/import-poll.ts:18–19` and `connection-revoke.ts:15–16` each call `createOpener(binding)` **twice per target per run** (job_grant and credential purposes). `createOpener` (`packages/secrets/src/open.ts:76–82`) calls `readKeyring(KEYRING_PATH)`, i.e. the keyring file is re-read from `/run/secrets/credential_keyring` on every target, every hourly poll and every revoke run.
- So the grant **is** opened today, by the poll and by the unlink revoke. On a box with no keyring file every target fails with `KeyringMissing` and is logged `import_poll.target` (`import-poll.ts:43`); the worker itself stays up. Staging has no linked connection, so this has never fired there.
- The keyring is **not loaded at worker start** (`main.ts:26–48`: config, `startupGuard`, schedule). Nothing derives or publishes a public key.

### 1.3 What `@poly/secrets` offers

- Index (`index.ts`): `seal`, `BindingInvalid`, `PlaintextInvalid`, `PublicKeyInvalid`; types `Binding`, `Opener`, `Recipient` (`{key_id, publicKey: Uint8Array}`), `Sealed`.
- `./open`: `KEYRING_PATH = '/run/secrets/credential_keyring'`, `createOpener(binding, keyringPath?)`, `open(...)`, errors `KeyringInvalid`, `KeyringMissing`, `OpenFailed`, `SealedInvalid`, `UnknownKeyId`.
- `Keyring` (`keyring.ts:14–37`) is not exported; it has `get(keyId)` only. Private keys are imported **non-extractable** (`:101`), so a public key cannot be derived from a `Keyring` as it stands.
- The export surface is pinned by exact equality: `surface.test.ts:7–10` and `packages/secrets/tests/types/surface.ts`. `structure.test.ts` pins that only `keyring.ts` reads a file.
- Carried on POLY-77 (seceng, POLY-130 N1/N3): `keyring.ts:41–45` maps **every** `openSync` failure, EACCES included, to `KeyringMissing`; `:54–62` a throwing `readSync` leaves the buffer unzeroed and lets a raw fs error (path in its message) escape. Both bite on the first real use, i.e. here.

### 1.4 Keyring file format (`keyring.ts`)

- One or more lines `<key_id> <base64url scalar>`, regex `^([a-z0-9][a-z0-9-]{0,31}) ([A-Za-z0-9_-]{43})$`; one trailing `\n` allowed; duplicate key_id refused; 32 bytes, canonical re-encode; X25519 PKCS#8 import must succeed.
- File checks: regular file, **not group- or other-writable** (`mode & 0o022`), size 1..65536. Read permission and owner are not checked (any mode `0400`–`0644` passes).
- The public line web reads (`recipient.ts:9–20`): one line `<key_id> <base64url public key>`, same grammar, 32 bytes, canonical, not all zero.

### 1.5 Registry and `check.ts`

- `registry.ts:20` `CREDENTIAL_KEYRING_FILE`: `services: []`, `shape: 'text'`. Set for any service → `forbidden` (`check.ts:227`). Pinned in every service by `loader.test.ts:112–134` and `tests/config/check-config.test.ts:82–84`. The worker does not read the keyring through config at all; it uses the fixed `KEYRING_PATH`.
- `registry.ts:22` `CREDENTIAL_PUBLIC_KEY_FILE`: `services: ['web']`, `required: false`, `shape: 'line'`. Read at `check.ts:229–244` (empty, multiline, whitespace faults). Not required in any APP_ENV; pinned by `credential-public-key.test.ts`.
- Per APP_ENV: the plain stems `CREDENTIAL_KEYRING` and `CREDENTIAL_PUBLIC_KEY` are refused in **every** APP_ENV (`check.ts:217–219`); any non-`_FILE` name matching `SECRET_NAME_RE` (CREDENTIAL, KEYRING) is refused in staging and production (`:272–277`). Nothing about either credential variable differs between development, staging and production today.
- `worker check-config` cannot see the keyring (no registry row for the worker), so it cannot report a missing or unreadable one.

### 1.6 Compose today (read only; devops owns it)

- The worker's keyring **is already mounted**: `infra/compose/staging.yml:135` and `prod.yml:139` (`credential_keyring__worker` → target `credential_keyring`, i.e. `/run/secrets/credential_keyring`), source files at `staging.yml:223` / `prod.yml:278`; `provision-check.sh:64` lists `credential_keyring` for the worker. The issue's `grep -rn CREDENTIAL_ infra` misses it because the secret name is lower-case. What is missing: the file's contents (no generator), and **any** web mount of the public line.

### 1.7 The link route and the GET today

- `apps/web/src/routes/api/v1/entities/[id]/connections/+server.ts`:
  - POST order: body 400 (`:29`), fake-in-production 400 (`:31`), limit 429 (`:32`), `recipientState()` read (`:34`, no refusal yet), then inside the transaction step-up 403 (`link.ts:80`), DB 404 (`link.ts:85`), key 503 (`link.ts:108`).
  - GET (`:18–25`) → `connectionsPage(tx, id, appEnv())` (`packages/import/src/list.ts:113–119`): `{canLink, canMap, providers, connections}`. No key state.
- `recipient.ts:27–39` caches the parsed file **for the life of the process**.
- The page: `ConnectDialog.svelte:68–86` POSTs first; a 403 opens MFA (`check`/`setup`); the retry's 503 drops back to step 1 with `CONNECT_ERRORS.unavailable` (`copy.ts:146–149`). That is the staging defect.
- `+page.server.ts:26` reads the second-step state only when `view.canLink`; the page shows New connection when `canLink && providers.length > 0` (`+page.svelte:89`).
- DESIGN has the dialog-level state only (`styled-screens/connections.html#connect-unavailable`; DESIGN §5.19 "When connecting fails"). There is **no page-level switched-off state** in DESIGN.

## 2. What the worker needs to load and publish

- **Derive the public keys.** `readKeyring` must yield `(key_id, publicKey 32 bytes)` per line without making the private key extractable. Proposal: in the same parse loop, `createPrivateKey({key: pkcs8, format:'der', type:'pkcs8'})` → `createPublicKey(…).export({format:'jwk'}).x` (base64url, 43 chars); `Keyring` gains `publicKeys(): readonly {key_id, publicKey}[]`, frozen. Touches `keyring.ts`, `keyring.test.ts`, and the surface pins only if a new export is added (a method on the unexported class is not an export).
- **A start-up load** in `apps/worker/src/main.ts` after `startupGuard()`: a new `apps/worker/src/publish-keys.ts` reads the keyring once (new export, e.g. `loadPublicKeys(path = KEYRING_PATH)` on `./open`, returning public keys only so the private keys go out of scope at once), then calls the definer. Outcomes, each one log line through the logger, never key bytes: `credential keyring: ok (key_ids …)`, `unset` (missing), `unreadable` (N1), `invalid`. The worker keeps running in every case (AC "a deployment without the pair starts and stays healthy").
- **Role and connection:** `poly_worker` through `workerPool()`, no marker, like `app.job_schedule` (`packages/db/src/schedule.ts`). A new `packages/db/src/credential-keys.ts` (subpath `@poly/db/credential-keys`), confined in `layers.json` to `apps/worker/src/publish-keys.ts`, and the definer name reserved to that file (as `job_schedule` is at `layers.json:39`).
- **Definer** `app.publish_credential_keys(p_key_ids text[], p_public_keys bytea[])`, owner `poly_authz`, `search_path ''`, EXECUTE `poly_worker` only, the "called on its own" `current_query()` check. Validates grammar, 32 bytes, not all zero, no duplicates. Upserts each key; marks every published key not in the set `retired_at = now()`; un-retires a key that returns. A key_id already published with **different bytes** is refused whole (OQ4).
- **Table** `app.credential_public_key (key_id text PK CHECK grammar, public_key bytea NOT NULL CHECK 32 bytes, published_at, retired_at)`. Owner `poly_owner`; `poly_authz` INSERT/UPDATE; `poly_app` SELECT; `poly_worker` nothing direct. Box-wide, not entity-scoped (OQ5 on RLS).
- **Migrations:** `0047_credential_public_key.sql` (drizzle table, schema file under `packages/db/src/schema/`) and `0048_credential_public_key_rules.sql` (custom: grants, the definer, any mint change), following the 0045/0046 pair. 0047 is the next free number (0000–0046 applied; staging reads 47 applied).
- **Registries that pin definers and grants:** `packages/db/sql/definers.json`, `tests/db/helpers/grants.ts`, `packages/tenancy/permission-matrix.json` (if it lists app tables), pgtap `01_roles.sql`/`11_poly_app_grants.sql`, `infra/ci/changes.mjs` and `tests/ci/db-areas.test.ts` for the new test file's DB area.

## 3. What the link route and the GET need

- **The published-key check.** Web's key is usable only when its file parses (`recipientState().state === 'ok'`) **and** a row `(key_id, public_key)` equal to it exists with `retired_at IS NULL`. Read per request (one PK lookup), never cached: the worker may publish after web starts, and a retirement must take effect without a web restart. Where the check is enforced is OQ1.
- **The key before the step-up.** New POST order: body 400, fake-in-production 400, limit 429, **key 503**, step-up 403, DB 404. The key read is the transaction's first statement (or a statement before `recent_auth_ok`) and names nothing of the entity. This reverses RC10c/arch-ruling A1 ("the key check sits after the 404, so a viewer learns nothing about the box's configuration"): any signed-in user can now learn the box-wide link state. The AC requires the page to show that state to every role anyway, so the information is already given to every member of any entity (OQ2, seceng's call).
- **The GET field.** `connectionsPage` gains `linkOn: boolean` (the same check, in the GET's transaction), for every role; `apps/web/src/lib/connections/types.ts:87–91` (strict parser) and the GET schema in `apps/web/src/lib/api/registry.ts` change with it. The page hides New connection and shows a page-level note when `linkOn` is false, before any dialog; `+page.server.ts:26` stops reading the second-step state when `linkOn` is false. The reason (unset, invalid, unpublished, mismatch, retired) is never in the answer; web logs it (OQ6).
- **Copy and design:** a page-level switched-off note needs a DESIGN state (§1.7). Per the design-first rule this is ux-designer work before frontend builds (OQ7).

## 4. Test harnesses that supply a key today

| Harness | Supplies | Change |
|---|---|---|
| `tests/db/helpers/connections.ts:25–52` (used by `connections-list-route`, `connections-unlink-route`, `import-persona-link`) | X25519 pair; writes web's public file; `ring()` writes a keyring | `init()` publishes the public key: call the definer as `poly_worker` (real path) or a superuser INSERT. Prefer the definer. |
| `tests/db/import-link-post.test.ts:25–52` | own pair and file per state | publish the valid key; **add** the foreign-key case (file valid, not published → 503, zero rows) and the retired case |
| `tests/db/import-fault-500.test.ts:32–40` | own pair and file | publish the key, or its 500 path turns into a 503 |
| `apps/web/tests/e2e/serve.ts:45,274` | public key only, k1; no worker runs | must also publish `k1` into the e2e database (superuser seed in the server's setup), or every e2e link answers 503; `connections.spec.ts:48` links through the UI |
| `apps/worker/src/jobs/{import-poll,connection-revoke}.test.ts` | keyring path for openers | unchanged unless the opener's keyring source changes (OQ3) |
| Direct `mint_job_grant` callers (~30 sites: `import-grants` 9, `import-enter-job` 10, `import-created-xid` 2, `second-step-gates` 1, pgtap 07/10/11 8, `helpers/job.ts`) | key_id `k1`, no file | untouched if the check lives in web only; each needs a published `k1` (one seed helper) if mint checks key_id; each changes call text if mint's signature changes (OQ1) |
| `packages/secrets/src/keyring.test.ts`, `surface.test.ts`, `tests/types/surface.ts` | — | public-key derivation tests; N1/N3 error texts; surface only if a new export |
| `packages/config` `loader.test.ts:112–134`, `tests/config/check-config.test.ts:82–84,137–139` | — | unchanged under OQ3 (a); all three change under OQ3 (b) |

Grep sets used: `CREDENTIAL_PUBLIC_KEY|credential_keyring|keyringPath|KEYRING_PATH|readKeyring|createOpener` over `tests apps packages infra scripts`; `mint_job_grant` over `tests/db packages apps`.

## 5. Open questions, each with a recommendation

- **OQ1. Where link refuses an unpublished key.**
  (a) web only: before sealing, read the row for its key_id and compare bytes; mint unchanged.
  (b) (a) plus `mint_job_grant` refuses a `p_key_id` that is not published and unretired (signature unchanged; same transaction, closes the race with a retirement between web's read and the mint).
  (c) mint takes the public key as a seventh argument and compares bytes in the database.
  The threat (RC10d) is a changed web file, not a changed web image: (a) closes it. (b) adds the database's word on key_id for one seed helper across the ~30 mint call sites. (c) changes every call text and the signature registries for no added reach (a tampered image already sees plaintext, T-31).
  **Recommend (b).**
- **OQ2. The key before the step-up, for every signed-in caller.** Order body → limit → key → step-up → DB. **Recommend yes**: the page shows the same state to every role, and the limit still precedes it. Needs seceng to amend RC10c/A1.
- **OQ3. How the worker finds the keyring.**
  (a) keep the fixed `KEYRING_PATH`; `CREDENTIAL_KEYRING_FILE` stays `services: []`.
  (b) registry row `services: ['worker']`, path through config, `check-config` reports a missing keyring.
  (b) moves three pinned guards and the opener signature, and puts private key bytes in a `Secret` held by config for the life of the process (today they are read per opener and zeroed).
  **Recommend (a)**; the start-up log line covers the operator signal.
- **OQ4. Publication semantics.**
  Publish the full set at start; retire keys absent from it; refuse a known key_id with new bytes (rotation always uses a new key_id).
  A missing or invalid keyring retires every key, so link turns off. A grant sealed while the worker cannot open would never poll.
  **Recommend as stated.** The alternative, leaving rows alone when the keyring is missing, keeps link on through a broken mount.
- **OQ5. RLS on the table.** Box-wide, non-secret, no entity column. **Recommend grants only, no RLS**, with a pgtap pin that `poly_app` holds SELECT and nothing else and `poly_worker` holds nothing. A FORCE RLS table would also read empty to `poly_owner` in a migration.
- **OQ6. What the GET says.** **Recommend one boolean `linkOn`** for every role. Web logs the reason once per change of state (`link.key_state` with `unset|invalid|unpublished|mismatch|retired`), never bytes.
- **OQ7. Design.** **Recommend ux-designer** adds a page-level `#link-off` state to `styled-screens/connections.html` and DESIGN §5.19 before frontend builds. ux-designer is not on the loop's roster.
- **OQ8. N1/N3.** **Recommend folding** POLY-130 N1 (an EACCES gets its own error, `KeyringUnreadable`) and N3 (zero the buffer and map the error on a throwing read) here: the start-up load is the first real use, and a root-owned `0400` mount is the likely first fault. That is a conditions change for seceng (new error text).
- **OQ9. Proof of possession.** The definer cannot prove the worker holds the private half. Anyone with `poly_worker`'s password can publish an arbitrary key, but redirecting sealing still needs web's file changed too. **Recommend accept and state it in SECURITY**; seceng's call.

## 6. What this side needs from the ops side (devops-205)

- Keyring file at the existing worker source path, in §1.4's format, not group- or other-writable, readable by the worker container's uid (state the uid and mode; `0400` root-owned is unreadable to a non-root worker).
- Web's public line: a new Compose secret mounted for web **only**, with `CREDENTIAL_PUBLIC_KEY_FILE` pointing at it; its key_id equal to the keyring's current line; added to `compose-allow.json`, `policy.json`, `provision-check.sh` and the deploy-real sweep alongside the keyring.
- Rotation order for the runbook: add the new line to the keyring and restart the worker (it publishes), then switch web's file and restart web. Keep the old line until no unrevoked grant names it: no re-seal path exists today, so in practice that means for good, or until each connection is re-linked.
- Loss: a lost keyring makes every grant unopenable. Each connection fails its poll and must be unlinked and re-linked.
- Whether the e2e server and the staging check need an ops-tool `keygen` they can call, or generate the pair inline.

## 7. Build split (cost and gate cycles unmeasured; based on POLY-64/194 runs of this shape)

| Sub-issue | Owner | Scope | Cost | Gate cycles |
|---|---|---|---|---|
| 205a ops | devops-engineer | per inventory-ops.md | devops estimates | — |
| 205b worker + DB | backend-lead | keyring public derivation + N1/N3, start-up publish, 0047/0048, definer, mint key_id check (OQ1 b), definers/grants registries | $35–50 | 2 (red → green, one rework likely on the definer's texts) |
| 205c route + GET | backend-lead | POST reorder, per-request published check, `linkOn`, API registry, reason log | $15–25 | 1 |
| 205d page | ux-designer then frontend-lead | `#link-off` design, page note, hide New connection, skip second-step read | $20–30 | 1 |
| 205e tests | qa-engineer | red set: foreign key, retired key, unpublished, order (503 before 403 for a stale session), GET `linkOn` per role, publish definer grants/texts, N1/N3; harness updates in §4 | $30–45 | 2 |
| plan | architect, seceng, devops-engineer | ruling, conditions, ops ruling | $25–35 | — |

App side total about $125–185 plus 205a. The DB suites (205b, 205e) are the cycle risk: a new migration runs every `tests/db` file.
