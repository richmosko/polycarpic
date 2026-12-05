# POLY-130 inventory (architect, POLY-130b)

Counted against `feature/poly-130-secrets-seam` @ 82354285. Facts only; no ruling.

## 1. `packages/secrets` today
- `package.json`: `@poly/secrets`, exports `.` → `src/index.ts`, `./open` → `src/open.ts`; `dependencies: {}`; scripts `test` (vitest run), `typecheck`.
- `src/index.ts`: `export const name = '@poly/secrets'`. `src/open.ts`: `export {}`. `src/index.test.ts`: one stub test on `name`.
- Declared as a dependency by `apps/web`, `apps/worker`, `packages/import`. No source file outside the package imports it.
- No `@hpke/*` in `pnpm-lock.yaml`. npm today: `@hpke/core` 1.10.1, `@hpke/dhkem-x25519` 1.8.1, both MIT, no install script, both depend on `@hpke/common` `^1.13.0` (a caret range; the lockfile pins it). Node here is 26.13.1; `node:crypto` has no native HPKE.

## 2. What the docs already fix
- SECURITY §6.3: HPKE base mode, DHKEM(X25519, HKDF-SHA256) / HKDF-SHA256 / AES-256-GCM; library "e.g. `@hpke/core` or an equivalent over `node:crypto`", pinned in the package design with SecEng sign-off; no home-rolled construction.
- AAD: canonical encoding of (`connection_id`, `entity_id`, `provider`, `key_id`, `alg_version`). The encoding itself is not specified.
- Stored shape: `enc`, `ciphertext`, `key_id`, `alg_version`. ARCH §2.2: `seal(plain, aad) → {enc, ciphertext, key_id, alg_version}`; `open(sealed, aad)` on `./open`, which "also builds an opener bound to one connection"; `Opener` a type-only index export.
- Flows (§6.3): open inside one call frame, never cached or module-held; `import` never imports open; worker builds the opener for the job's one connection and passes it into `ingest`.
- Keyring: X25519 private keys by `key_id` at `/etc/polycarpic/secrets/credential_keyring` (§6.2 table), worker only; public keys go to `web` "as non-secret config". Rotation (§6.4, C-35) is out of scope.
- C-30 tests: unit round trip; swapped AAD, tampered ciphertext, unknown `key_id` fail closed; integration "web container has no keyring file"; lint (exists); web bundle scan (ARCH §7.6, Vercel path, not built).
- A-39 is cited (§6.3, C-30, C-41, and the index row "A-39's per-connection opener test is POLY-130's") but has no definition row of its own in SECURITY.
- ARCH §2.2 `ImportAdapter` methods take `cred` (`listAccounts(cred)`, `fetchTransactions(cred, …)`, `revoke(cred)`), not an `Opener`. POLY-64 owns that interface.
- ARCH §2.2 says `packages/config` "does not read the HPKE keyring", yet `packages/config/src/registry.ts` has `CREDENTIAL_KEYRING_FILE` (worker only, optional, shape `text`) and loader tests read it.

## 3. POLY-82 ruling (library)
- Item 4: `@hpke/core` + `@hpke/dhkem-x25519`, proposed; SecEng signs off in the M2 secrets design. Lint bans `hpke-js` and `@hpke/*` outside `packages/secrets`, so the ban does not depend on the pick.

## 4. Layer lint today (`layers.json`, `scripts/layers/generate.mjs`, `tests/layers`)
- `layers.json`: secrets is L1, subpath `./open`, allow `[]`. `import` and `web` allow `secrets` (index only). Only `worker` allows `secrets/open`.
- Generated rules outside secrets: `@hpke/*` and `hpke-js` refused (static, `import()`, `require()`); `crypto`/`node:crypto` named imports only, with `createCipheriv`, `createDecipheriv`, `publicEncrypt`, `privateDecrypt`, `subtle`, `webcrypto` refused; `poly/no-webcrypto-members` refuses `subtle.encrypt/decrypt/wrapKey/unwrapKey`. Every `@poly/*/*` not on the allow list is refused. Inline disables are inert (`noInlineConfig`), and a disable comment naming these rules is an error.
- Fixtures: `09-secrets-open` (8: open in web and in import fail, open in worker passes, HPKE outside fails ×3, HPKE in secrets passes, index in web passes), `10-crypto-imports` (24), `11-webcrypto-members` (9), plus open-subpath cases in `14`, `15`, `16`.
- Not enforced: anything inside `packages/secrets` (lint sees no intra-package import). A module-graph check must add: a walk of the resolved import graph from `src/index.ts` (static, re-export and dynamic; whether type-only imports count is to be ruled), asserting it reaches neither `src/open.ts` nor the keyring reader module; and a planted fixture where the index imports open, which fails it. Existing tooling: `typescript` (root devDep) and the `tests/layers/tsc/` type-test pattern (`db-index.ts`); esbuild only via vite in `apps/web`. No graph tool (dependency-cruiser, madge) is installed.

## 5. Infra and the keyring file
- Compose mounts it already: `prod.yml` and `staging.yml` give worker `credential_keyring__worker` → `/run/secrets/credential_keyring`, sourced from `/etc/polycarpic/secrets/worker/credential_keyring` and `/etc/polycarpic/staging-secrets/worker/credential_keyring`. `infra/lint/policy.json` grants it to worker only; `tests/infra/lint.test.ts` fails it in web.
- Neither compose file sets `CREDENTIAL_KEYRING_FILE` in worker's environment; only the mount exists.
- No public-key config exists for web: no registry row, no compose variable, no file.
- `infra/ops/lib/secrets.py` names `init-keyring` as the writer of `credential_keyring`; no `init-keyring` command exists under `infra/ops/commands/`. The keyring file format is nowhere specified (a loader test uses `k1:aaa` as filler).

## 6. CI
- Package tests run in the `unit` job (`turbo run test --affected`, each package from its own dir), triggered by the `node` key (`^packages/`). A new `src/*.test.ts` needs no `changes.mjs` edit.
- `packages/secrets/package.json` also triggers `layers`. A new dependency changes `pnpm-lock.yaml`, which is in `DB_SHARED`: every db area runs in CI on that push.
- A test under `tests/layers/` (a graph or type test there) runs in the `layers` job, already keyed on `^tests/layers/`.
- `apps/web/bundle-packages.txt` is an exact list; it changes only if web imports `seal` (out of scope here).

## 7. Open questions for the ruling
1. Library: `@hpke/core` + `@hpke/dhkem-x25519` (+ transitive `@hpke/common`), or HPKE over `node:crypto` primitives? (seceng decides; §6.3 records it.)
2. AAD encoding: (a) length-prefixed fields in fixed order; (b) canonical JSON; (c) TLV. Field types: UUID as text or bytes; `alg_version` integer or string?
3. Sealed blob type: (a) `{enc, ciphertext}` as `Uint8Array`; (b) base64 strings; (c) bytes with codecs. Is `key_id` only inside the AAD, or also matched against the stored column before open?
4. Keyring file format: (a) one line per key `key_id:base64(sk)`; (b) JSON; (c) JWK set. Which `key_id` seals (the active key): highest, a marked line, or a separate public-key file?
5. Who reads the keyring file: (a) `packages/secrets` by the fixed path `/run/secrets/credential_keyring`; (b) by `CREDENTIAL_KEYRING_FILE` (unset in compose today); (c) `packages/config` reads it and hands bytes in (contradicts ARCH §2.2). Under (a) or (b), does the registry row stay or go?
6. Public keys for seal(): (a) passed in by the caller; (b) a non-secret config file or variable (new registry row and a compose change, out of scope unless unavoidable); (c) caller-supplied now, config later. Does seal() take an explicit public key + `key_id`?
7. Opener shape: (a) `makeOpener(connectionAad) → (sealed) => Promise<Uint8Array>`; (b) an object with `use(sealed, fn)` that scopes the plaintext to a callback ("one call frame"). How does it refuse connection B: compare AAD fields before decrypt, rely on the AEAD failure alone, or both, with one named error?
8. Named errors: one error class with codes, or distinct classes (keyring missing, unknown key_id, open failed, opener mismatch)? Do tamper and wrong-AAD share one error (no oracle)?
9. Module-graph check: (a) a test in `packages/secrets` walking imports with the TypeScript API; (b) a `tests/layers` test; (c) esbuild metafile; (d) a new dev dependency. Do type-only imports count? Is the keyring reader a separate module that only `open.ts` imports?
10. Type test "index exports neither `open` nor a runtime opener": in `packages/secrets` (unit job) or `tests/layers/tsc/` beside `db-index.ts` (layers job)?
11. Missing keyring: fail at opener-factory call, at load of `./open`, or at first open? Absent, empty and unparseable file: one error or three?
12. Does A-39 need a definition row in SECURITY (seceng), and does ARCH §2.2's `cred` in `ImportAdapter` become `Opener` now or in POLY-64?
13. The `init-keyring` command named in `infra/ops/lib/secrets.py`: this issue or a follow-up (scope says no infra)?
