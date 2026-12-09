# POLY-205 — architect build review

Build at 66093776, read against ruling 7203c5e1. Static reading only: I started no container and ran no suite. `node scripts/layers/check.mjs` was clean at e743639f, and the layer files have not changed since.

**Result: 1 blocking finding (B1), 5 non-blocking (N1–N5).**

## Ruling sections

| § | Built as ruled | Evidence |
|---|---|---|
| 2 `none` | yes | `recipient.ts:14`; `keyring.ts:98` (after the file checks); the worker's Compose environment has no `CREDENTIAL_KEYRING_FILE` (`staging.yml`, `prod.yml`: web gains the variable and the mount only) |
| 3 secrets | yes | N1 at `keyring.ts:56–62`; N3 at `:71–80`; `KeyringUnreadable` at `errors.ts:39–44`; public derivation at `keyring.ts:128–132`, with the PKCS#8 buffer zeroed in `finally`; `publicKeys()` frozen (`:25–35`); `loadPublicKeys` at `open.ts:94–102`; surface pins updated |
| 4 worker | yes | `publish-keys.ts:18–39`; `main.ts:41`, after `startupGuard` (`:39`) and before `startSchedule` (`:45`); it never throws or exits |
| 5.1 table | yes | `0047:1–8`; the `link_health` CHECK is re-added at `0047:10–11` (the ruling said 0048; it belongs in the drizzle half, so this is right). Drizzle schema in `schema/credential-public-key.ts` and `schema/import.ts` |
| 5.2 rules | yes, with N1 | grants `0048:9–14` (no UPDATE of `key_id`, no DELETE, no TRUNCATE); definer `:40–112`, VOLATILE, call text `:52`, shape refusal `:55–64`, steps 1–6 as separate statements `:66–107`; audit `:19–34`, trigger `:155–157` with ENABLE ALWAYS, EXECUTE revoked from `poly_owner` `:162`; no-truncate `:159–160` |
| 5.3 mint | yes | `0048:145–148`, after `step_up_fresh()` and before the INSERT; FOR SHARE; owner holds the column UPDATE (`:12`) |
| 5.4 registries | yes | `credential-keys.ts`; `layers.json` subpath, worker `allow`, confinement and the reserved literal; `definers.json` (two rows); `permission-matrix.json` exemption; `gate-check.sql` (both definers, both triggers); `package.json` export |
| 6.1 order | yes | `+server.ts:43–50`: limit, then the key 503, then `withSession`. `link.ts:85–86` checks `keyState` as the first statement, before `recent_auth_ok`. The invalid-uuid branch passes the recipient (`+server.ts:56`). The mint's 55000 is mapped by SQLSTATE and text, scoped to that statement (`link.ts:122–129`) |
| 6.1 A3 re-check | yes | `link.ts:132–133`, after the mint, in the same transaction |
| 6.2 keyState | yes | `credential-key.ts:9–17`: one SELECT, `timingSafeEqual` with a length guard, not cached |
| 6.3 GET | yes as ruled, but the ruling is wrong: **B1** | `list.ts:116–130`; `schemas.ts`, `openapi.json`, `types.ts:87–91`; `+page.server.ts:27` |
| 6.4 log | yes | `+server.ts:18–23`: one warn line when the state changes to anything but ok |
| 6.5 page | yes | `+page.svelte:89`, `:106–114`, `:128–130`; `copy.ts` `attention()` for `key_unavailable`, with the self-clearing sentence (A6) |
| 7 ops | yes, with N3 | `init_keyring.py:95–143`; fingerprint at `keypair.py:33–35` |
| 9 names | yes | every text, SQLSTATE, state, event and field matches §9. Events at `publish-keys.ts:25–37` (comma strings); `log.schema.json` has 8 fields and the `state` enum; audit kind, actor and payload at `0048:24–28` |

## Blocking

**B1. Unlink cannot pass the step-up while linking is off. The cause is the ruling (§6.3), not the build.**
- `+page.server.ts:27` reads the second-step state only when `canLink && linkOn`, as §6.3 and KP21 say, so with `linkOn` false `data.secondStep` is null.
- Unlink stays offered (§6.5). On a stale step-up the DELETE answers 403, and `UnlinkDialog.svelte:56` sets `step = 'check'`.
- But `ConfirmItsYou` renders only when `secondStep` is set (`:65`), so the dialog falls back to the confirm frame (`:89`). Each Unlink then gets 403 again and stays on the confirm frame. A manager or owner cannot unlink while linking is off unless a fresh step-up from elsewhere is still valid.
- `page.server.test.ts:26–30` pins the wrong behaviour.
- **Fix:**
  - `+page.server.ts:27` becomes `view.canLink && (view.linkOn || view.connections.some((c) => c.canUnlink))`. KP21's aim holds: nothing that starts a link can prompt for MFA.
  - Ruling §6.3 and seceng's KP21 take the same condition, by line edit with seceng's word.
  - `page.server.test.ts` gains the case "linkOn false, one connection with canUnlink → second-step state read", and keeps "linkOn false, no unlinkable connection → not read".
  - An e2e with web's key unset and a stale step-up: Unlink shows Confirm it's you.

## Non-blocking

- **N1. Restore can clear a flag on a grant sealed to bytes that were replaced earlier.**
  - The sequence:
    1. k1 is replaced; grant G, sealed to the old bytes, is flagged.
    2. k1 is later retired (the keyring is missing).
    3. k1 returns with its current bytes, and step 6 restores G to `ok`.
  - G still cannot open. The poll then fails loudly on every run (`import-poll.ts:43`) while the page shows ok.
  - **Fix:** step 6 also requires `g.created_at >= k.published_at`, joining `app.credential_public_key k ON k.key_id = g.key_id`. Test: replace, then retire, then return, and assert G stays flagged.
- **N2. Noise from the revoke job.** `job_targets('connection_revoke')` does not filter on `link_health`, so an unlinking connection flagged `key_unavailable` fails its revoke every 60 s, one error line each time. This is not silent, and it is the case already carried to POLY-77. No change here.
- **N3. Beyond the ruling:** `init-keyring` refuses (exit 1) when both files are valid but the public line is not the keyring's newest key (`init_keyring.py:121–123`). §7 says "otherwise it changes nothing" with exit 0. The build is the safer form. **Fix:** §7 takes it by line edit, and INFRA states it.
- **N4. Beyond the ruling, from DESIGN:**
  - the unlinking line when linking is off (`copy.ts` `unlinkingOffLine`);
  - the unlink consequence for `key_unavailable` (`unlinkConsequences`);
  - `LINK_OFF_EXISTING`;
  - `ConnectionCard`'s `linkOn` prop, and the warn body split into paragraphs.
  These match ux's DESIGN §5.19 and need no ruling text.
- **N5. A private `KeyObject` cannot be zeroed.** `createPrivateKey` (`keyring.ts:129–132`) copies the scalar into OpenSSL memory that JavaScript cannot zero; it is freed by GC. This now runs on every opener too (two per target per poll), not only at start. The exposure is the same kind as the existing `importKey` (unmeasured). seceng's call whether to derive public keys only in `loadPublicKeys`.

## Layering and registries

- No new cross-layer import. `@poly/db/credential-keys` is imported only by `apps/worker/src/publish-keys.ts`.
- The layers fixtures cover the reserved literal in import, web and worker (fail) and in db (pass).
- `@poly/import` exports `keyState`; web uses it only through `connectionsPage` and `linkFake`.

## Deltas

| Commit | Finding | As ruled? |
|---|---|---|
| 044face7 | B1 | Yes. `+page.server.ts:27` reads the second-step state when `canLink && (linkOn \|\| some connection canUnlink)`. `page.server.test.ts:26–48` pins four cases: off and nothing unlinkable (not read), off and unlinkable (read), viewer (never read), on (read). **Closed.** |
| a768c9cc | N1 (seceng B2) | Yes. `0048:68`: a replace sets `published_at = pg_catalog.clock_timestamp()`; an un-retire leaves it. `0048:99–107`: a restore joins `app.credential_public_key` and requires `g.created_at > k.published_at` (strict), matching ruling §5.2. **Closed.** |
| a768c9cc | N5 | Yes. `readKeyring(path, withPublic = false)`; only `loadPublicKeys` passes `true`, so the openers make no private `KeyObject`. Matches ruling §3. **Closed.** |
| c1cb266f | N3 | Yes. INFRA §3.2 and the §7.5 `init-keyring` row state the refusal; `test_init_keyring.py` tests it. Matches ruling §7. **Closed.** |

**Blocking findings left: 0.** Two tests from the ruling are not on the branch yet. Both are qa's, and neither blocks the build:
- the KP21 e2e: linking off and a stale step-up, Unlink shows Confirm it's you;
- the replace → retire → return case in `tests/db/credential-keys.test.ts`.
