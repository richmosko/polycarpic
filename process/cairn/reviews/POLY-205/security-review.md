# POLY-205 — security review of the build (seceng)

Read at 66093776 against `security-conditions.md` (KP1–KP21) and the ruling @ 7203c5e1. Code and tests read; nothing run (qa-205 holds the container slot). Line numbers are at 66093776.

**Result: 2 blocking findings (B1, B2), 4 not blocking.**

## Conditions

| # | Result | Where | Proved by |
|---|---|---|---|
| KP1 | **met in code, test short (B1)** | `infra/ops/lib/keypair.py` `public_of`: `/usr/bin/openssl pkey -pubout`, the key as PEM on stdin, stderr discarded; `ctx.run` builds a fixed env (`ctx.py:205`) and `_real_run` raises `TimeoutError(argv[0])` only; `init_keyring.py` prints paths, owners, `k1` and the fingerprint | `test_init_keyring.py:151` (no scalar in out/err in three encodings, argv exact, not in env); `:252` openssl failing writes nothing |
| KP2 | **met in code, no test (B1)** | `init_keyring.py` `_write`: `O_CREAT|O_EXCL|O_NOFOLLOW` 0440 under the dir fd, `chown` and `fchmod` before `os.write`, fsync, rename, fsync dir | none |
| KP3 | met | `provision-check.sh` `files_for web` gains `credential_public_key`; H6's owner/mode check covers it; directories checked by `init_keyring._open_dir` (root, gid, 0750) | `host.test.ts:376` (keyring wrong group FAILs H6); `test_init_keyring.py:237,247` |
| KP4 | met | `infra/compose/{staging,prod}.yml`: web gains `credential_public_key__web` and its `_FILE` variable; worker unchanged, no `CREDENTIAL_KEYRING_FILE`; `policy.json` web only | `lint.test.ts` (`credential_public_key in worker`, in staging worker; `credential_keyring in web` :210); `check-config.test.ts` (worker refuses `CREDENTIAL_KEYRING_FILE`) |
| KP5 | met | `lib/secrets.py` `refused_by` | `test_init_keyring.py:259`, `test_set_secret.py` |
| KP6 | met | `init_keyring._run`: `invalid` keyring or public file → exit 1, untouched, fixed text; valid pair → exit 0 "nothing changed"; valid keyring + `none` public → public line only | `test_init_keyring.py:169,178,197,207,217,225,231` |
| KP7 | met | `keyring.ts`: the private `KeyObject` lives in one expression and only `.x` leaves it; the PKCS#8 view is zeroed in `finally`; keys stay non-extractable; `open.ts` `loadPublicKeys` returns `publicKeys()` and keeps no `Keyring`; N1 (`ENOENT` → missing, else `KeyringUnreadable`), N3 (throwing read zeroes `buf`) | `keyring-public.test.ts:36–80,124`; `publish-keys.test.ts:102–116` (planted scalar in an error's message and cause absent, with positive control) |
| KP8 | met | `recipient.ts:14` exact `none`; `keyring.ts` `none` after the file checks; `status/11_keypair.py` WARN both off, RED one half, malformed, placeholder or key_id disagreement | `recipient.test.ts` (`none` unset; `None`, `none `… invalid); `keyring-public.test.ts:86–104`; `check-config.test.ts` (web starts on `none\n`); `test_status_keypair.py` |
| KP9 | met | 0048: owner `poly_authz`, `plpgsql VOLATILE SECURITY DEFINER`, `search_path ''`, EXECUTE revoked from PUBLIC, granted to `poly_worker`; `definers.json`, `gate-check.sql` | `credential-keys.test.ts:82,233`; pgtap 15 |
| KP10 | met | 0048 call-text check and shape check before any write | `credential-keys.test.ts:43–74` (eleven cases, SQLSTATE and text, table unchanged; 64 accepted) |
| KP11 | met | 0048 grants; no-truncate trigger `credential_public_key_91_no_truncate`, ENABLE ALWAYS | `credential-keys.test.ts:82,94,243,255,262`; pgtap 02 (four exemptions), 11, 15 |
| KP12 | met | 0048 step 5 | `credential-keys.test.ts:171` (two entities, `flagged = 2`, revoked/unlinked/k2 untouched, `job_targets` omits) |
| KP13 | met | `audit_credential_key_replaced`, trigger `credential_public_key_50_audit` ENABLE ALWAYS, EXECUTE revoked from `poly_owner` | `credential-keys.test.ts:114,132,142,151,238`; `restore-lib.sh` lists both triggers |
| KP14 | met | 0048 `mint_job_grant` `FOR SHARE` after `step_up_fresh()`; `link.ts` maps 55000 + exact text from the mint statement only | `import-enter-job.test.ts` k, l, m |
| KP15 | met | `FOR SHARE`; definer VOLATILE, one statement per step; route transaction is READ COMMITTED (`withSession` without the option, `context.ts:221`), so the re-check sees a committed replace | `import-enter-job.test.ts` n (b), o (a), waits read from `pg_locks` |
| KP16 | met | `+server.ts` POST: body → fake → limit → `recipientState()` not ok 503 before any transaction → `linkFake`: `keyState` first, then `recent_auth_ok`; second `keyState` after the mint | `import-link-post.test.ts:207` (viewer, non-member, unknown, non-uuid, stale step-up, manager: same body, zero rows incl. `connection.linked` audit), `:249,:350,:361` (A3, fault shown parked before the replace) |
| KP17 | met | signed-out 401 in `withHandle` first; GET's `connectionsPage` returns null before `keyState` for a non-member | `connections-list-route.test.ts` (non-member 404, no `linkOn`, key on or off); `import-link-post.test.ts:350` (no reason in any 503) |
| KP18 | met | `credential-key.ts`: one SELECT, `timingSafeEqual` after a length check, no cache | `import-link-post.test.ts:326` |
| KP19 | met (N1) | worker lines in `publish-keys.ts`; web `link.key_state` in `+server.ts:18–23`; `log.schema.json` pins `key_id`, `key_ids`, `replaced` to key_id grammar, `state` to the enum, counts to integers: key bytes cannot pass the filter | `log-seceng.test.ts` (base64url, hex and free text dropped, positive beside); `publish-keys.test.ts:106,116` |
| KP20 | met | test keys generated at run time (`serve.ts`, helpers); only 64-hex RFC 7748 §6.1 vectors are fixed | `tests/ci/no-key-lines.test.ts` (planted positives; tree clean) |
| KP21 | met | `+page.svelte` hides New connection; `+page.server.ts` reads the second step only when `canLink && linkOn` | `connections.spec.ts` (owner, viewer, no step-up request, no key words on the page); `page.server.test.ts:26,32`; `link-off.ssr.test.ts` |

## Points named by the lead

- **KP1, PEM on stdin: accepted.** PEM is the same scalar in base64 as DER; it is on a pipe, not argv, env or a file, and openssl's stderr is discarded. Python `bytes` cannot be zeroed; `del` is the best the language gives (N2).
- **The status test's whole-scalar check:** `test_status_keypair.py:96–99` checks the four whole encodings in each unrendered `Line` as well as the 12-character prefix on the screen. Met.
- **R10 by content:** `host.test.ts:559` reads every file and drops `none` and empty lines with `grep -vxe none -e ""`; no name exclusion remains. Met.
- **Route order and the second `keyState`:** met (KP16, KP15, A3 test parked by an advisory lock, shown to fire).
- **Reason log:** met by the schema filter, which is stronger than a per-test grep.
- **Nothing key-like tracked:** met; a grep of the added lines for 43-character base64url and 64-hex literals finds only the four RFC 7748 vectors.

## Findings

### B1 (blocking, test only): `test_init_keyring.py` lacks three assertions KP1 and KP2 name

The code is right; nothing would catch a regression.
1. **KP2:** patch `os.write` in `init_keyring` to `fstat` the fd at the write and assert mode 0440 and owner `root:<gid>` for both files; a version that writes before `fchmod` must fail it.
2. **KP1, files:** after `make_pair`, walk the box root and assert the scalar (three encodings) is in no file but the keyring.
3. **KP1, stderr:** in `test_openssl_failing_writes_nothing`, assert `"no such algorithm"` is absent from `out.err` and `out.out`.

### B2 (blocking, one predicate): a replaced key's connections are restored after a later retire and return

- **Mechanism.** Step 6 restores every `key_unavailable` connection whose grant's key_id is in `v_unretired`. Sequence: `k1` replaced X→Y (connection C flagged, its grant sealed to X); later the keyring is missing at a start (k1 retired; C already flagged); the mount is fixed and Y is published again (k1 un-retired) → C is set back to `ok`. Its grant still cannot open.
- **Effect.** The page shows a broken connection as healthy and the poll resumes, failing every hour with `OpenFailed`. No leak. It breaks ruling §5.2 step 6, "A replaced key is never restored", and the loud signal P2 was accepted on. `credential-keys.test.ts:195` covers replace then the old bytes again, not replace → retire → return.
- **Fix.**
  - Step 1 sets `published_at = pg_catalog.clock_timestamp()`, not `now()`.
  - Step 6 restores only when `g.created_at > k.published_at`, joining `app.credential_public_key k ON k.key_id = g.key_id`.
  - Un-retire leaves `published_at` alone, so a grant minted before the last replace is never restored. The clock time also excludes a grant whose mint held the row while the replace waited. A good grant whose transaction started before the replace committed stays flagged: the safe direction.
  - Test: replace → empty publish → republish Y leaves C flagged and `restored = 0`. Insert → retire → return still restores, the existing positive.

### Not blocking

- **N1.** No route test shows `link.key_state` is emitted on a change of state (the schema filter covers its content). Add one: key unpublished → one warn line with `state: 'unpublished'`, `key_id: 'k1'`; a second request writes no second line.
- **N2.** `init-keyring` holds the scalar as Python `bytes`, which cannot be zeroed; the process is short-lived and root-only. Accepted; I'll note it in SECURITY.
- **N3.** `status` compares key_ids, not bytes, between the two halves; a hand-edited public line reads OK while link fails closed (`mismatch`, logged). Already ruled acceptable.
- **N4.** For INFRA RB-4 (devops): a lost keyring with web's line still valid makes `init-keyring` refuse until web's file is moved aside. The runbook must say so.

## Deltas

- **c1cb266f: B1 met.** `test_init_keyring.py` asserts mode 0440 and a recorded chown at the first key byte of both files (KP2), the scalar in four encodings in no file under the root but the keyring, with no temp file left (KP1), and openssl's stdout and stderr not echoed on failure, with the fixed text present (KP1). devops reports each shown red by a scratch fault.
- **a768c9cc: B2 met in code; its test is owed.** Step 1 stamps `published_at` with `clock_timestamp()`; step 6 joins the key row and restores only when `g.created_at > k.published_at`. Still owed by qa: replace → empty publish → republish the same new bytes leaves the connection flagged and `restored = 0`, beside the existing insert → retire → return positive. N5 done: `readKeyring(path, withPublic)` derives public keys only for `loadPublicKeys`; openers make no private `KeyObject`.
- **094f7d0c: gitleaks.** Two `private-key` hits in b6027a05 (`infra/ops/lib/keypair.py:79`, `tests/infra/ops/test_init_keyring.py:275`) are PEM header and footer literals around values built at run time; no key. Both fingerprints are in `.gitleaksignore` with the reason. The branch scan over `origin/main..HEAD` is clean.
