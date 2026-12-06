# POLY-130 security conditions (seceng, POLY-130a)

Reconciled with `inventory.md` @ 1ae8c4ce. The ruling meets every numbered item, or says which one it overrides and why; seceng reviews the ruling against this list. Inventory open questions answered here: Q1 (S1), Q2 (S3), Q3 (S4), Q4 constraints (S6), Q5 (S6.1), Q6 (S5), Q7 (S7), Q8 (S8), Q9 (S9), Q10 (S10), Q11 (S6.5), Q12 (S12). Q13 is not this issue (S12).

## S1. HPKE library: decision

**Confirmed with a change: `@hpke/core` 1.10.1 alone. `@hpke/dhkem-x25519` is dropped.**

Measured on this Mac, Node v26.13.1 (the version CI pins at `node-version: "26"`), from the registry tarballs, no install:

| Candidate | Facts (looked up 2026-12-05) | Verdict |
|---|---|---|
| `@hpke/core` 1.10.1 | MIT. Maintainer dajiaji alone (1717 of the repo's commits; next is dependabot at 35). 37 releases since 2023-07; 1.10.1 published 2026-11-08. One dependency, `@hpke/common` `^1.13.0` (MIT, same maintainer, no dependencies). No install, preinstall or postinstall script in either. npm registry signature and SLSA provenance attestation on both. Advisory GHSA-73g8-5h73-26h4 (CVE-2025-64767, critical): concurrent `seal()` on one `SenderContext` reused the AEAD nonce; affects ≤ 1.7.4, fixed in 1.7.5. Ships its own `DhkemX25519HkdfSha256` over WebCrypto (`XCurveNativeDhkemPrimitives`, `crypto.subtle` X25519 `deriveBits`), plus `HkdfSha256` and `Aes256Gcm` over WebCrypto. The repo's core test suite loads the CFRG `test-vectors.json` format (`packages/core/test/testVector.ts`). | **Chosen.** |
| `@hpke/dhkem-x25519` 1.8.1 | Same maintainer and licence, no install script. Its X25519 is `@hpke/common`'s vendored pure-JS port of noble-curves, not WebCrypto: the private scalar sits in a JS `Uint8Array` and the ladder runs in JS. Adds nothing over core's native KEM on Node 26. | **Dropped.** The POLY-82 pick predates core's native X25519 KEM. |
| `hpke-js` 1.8.1 | Umbrella of the same packages; also pulls X448 and ChaCha20-Poly1305 modules we do not use. | Rejected: wider tree, same code. |
| `hpke` (panva) 1.1.10 | MIT, zero dependencies, one file, maintainer panva (author of `jose`), 42 stars, provenance attested, no advisories, no install script. Tracks draft-ietf-hpke-hpke-06 (the RFC 9180 revision) and adds PQ KEMs; tested against its own `test/vectors.json`. | Credible alternative, not chosen: also single-maintainer, so no supply-chain gain, and switching means rewriting the HPKE lint ban (`@hpke/*`, `hpke-js` do not cover `hpke`) and the POLY-82 fixtures. |
| HPKE hand-built over `node:crypto` | `node:crypto` has no HPKE. Building the KEM, labeled-HKDF key schedule and nonce handling ourselves is the "home-rolled construction" §6.3 forbids. | Rejected. |
| A different sealed box (libsodium `crypto_box_seal`, age, JWE ECDH-ES) | libsodium: native/WASM addon, and its sealed box has no AAD, so T-32's binding would need a second construction. age: no AAD. JWE ECDH-ES+A256GCM via `jose`: workable, but AAD binding through the protected header is indirect and §6.3 already names RFC 9180. | Rejected. |

Measurements (`@hpke/core` 1.10.1 + `@hpke/common` 1.13.0, scratch copies, script outside the repo):
- CFRG vector mode 0, suite (0x0020, 0x0001, 0x0002): 257 of 257 encryptions open to the expected plaintext. No polyfill: `crypto.subtle` X25519, HKDF and AES-GCM are native.
- Single-shot `suite.seal` / `suite.open` round-trip; wrong AAD, wrong key, one flipped ciphertext bit, one flipped `enc` bit, wrong `info` each throw `OpenError`. All-zero public key: `EncapError` at seal. All-zero `enc`: `DecapError`. 31-byte `enc`: `DeserializeError`.
- The library's own `deserializePrivateKey` and `generateKeyPair` return **extractable** keys. A key we import ourselves (`importKey('pkcs8', …, {name:'X25519'}, false, ['deriveBits'])`) is non-extractable, `exportKey` refuses it (`InvalidAccessError`), and `suite.open` with it still matches the CFRG vector.

Pin: `packages/secrets/package.json` `dependencies` is exactly `{"@hpke/core": "1.10.1"}` (no caret). `@hpke/common` is held at 1.13.0 by `pnpm-lock.yaml` with its integrity hash; CI installs with `--frozen-lockfile`. Renovate's 3-day minimum release age applies to both. Each future bump of either package is a seceng review (read the diff of `src/kems`, `src/aeads`, `src/cipherSuite*`, `senderContext`, `recipientContext`).

## S2. Construction
1. Suite: `new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() })`, all three imported from `@hpke/core`. Base mode only (no PSK, no auth mode).
2. Single-shot only: `suite.seal(...)` and `suite.open(...)`. No `createSenderContext` / `createRecipientContext` and no context kept between calls (the GHSA-73g8 class). No `export()` / exporter secret.
3. `info` is the fixed UTF-8 string `polycarpic credential v1` (hex `706f6c796361727069632063726564656e7469616c207631`), tied to `alg_version` 1. It is a constant, never caller-supplied.
4. `alg_version` 1 means exactly S2.1–S2.3 plus the S3 encoding. Any other value fails closed before any crypto (S8 `SealedInvalid`).

## S3. AAD binding and its exact encoding
1. Fields, in this order: `connection_id`, `entity_id`, `provider`, `key_id`, `alg_version`.
2. Encoding: one byte `0x01` (encoding version), then for each field `u16 big-endian byte length || UTF-8 bytes`. `alg_version` is written as decimal ASCII with no leading zero. No JSON, no delimiter join (both admit ambiguity or key-order drift).
3. Validation before encoding; a failure throws `BindingInvalid` (S8) and never normalises:
   - `connection_id`, `entity_id`: `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$` (lower-case, as Postgres prints a `uuid`). Upper-case is refused, not folded, so one id has one encoding.
   - `provider`: `^[a-z][a-z0-9-]{0,31}$`.
   - `key_id`: `^[a-z0-9][a-z0-9-]{0,31}$`.
   - `alg_version`: the integer `1` (a `number`; the string `"1"` is refused).
4. Golden vector the ruling carries verbatim and qa asserts byte-for-byte: (`00000000-0000-4000-8000-000000000001`, `00000000-0000-4000-8000-000000000002`, `simplefin`, `k1`, 1) encodes to 95 bytes, hex
   `01002430303030303030302d303030302d343030302d383030302d303030303030303030303031002430303030303030302d303030302d343030302d383030302d303030303030303030303032000973696d706c6566696e00026b31000131`.
5. The encoder is one internal function used by seal and by every open path. No caller hands in AAD bytes.

## S4. Sealed blob format
1. `Sealed = { enc: Uint8Array /* 32 bytes */, ciphertext: Uint8Array /* ≥ 17 bytes: ≥1 plaintext + 16 tag */, key_id: string, alg_version: 1 }`, matching the four stored columns. Bytes at the seam; the `bytea` codec is the caller's (POLY-64/77).
2. Before any crypto, open checks in this order and throws `SealedInvalid` with the named field: `alg_version` (S2.4), `key_id` grammar (S3.3), `enc` length exactly 32, `ciphertext` length 17 to 8208.
3. `key_id` is both the keyring lookup and an AAD field, so a relabelled `key_id` column fails as `UnknownKeyId` or `OpenFailed`, never opens.
4. Plaintext limits on seal: 1 to 8192 bytes, else `PlaintextInvalid`. Input is a `Uint8Array` or a string (UTF-8 encoded inside seal).

## S5. seal()
1. Signature: `seal(plain, binding: { connection_id, entity_id, provider }, recipient: { key_id, publicKey: Uint8Array }) → Promise<Sealed>`. The public key is passed in (inventory Q6 (a)); where `web` gets it is a later issue, and this issue adds no registry row or Compose variable.
2. `publicKey` is exactly 32 bytes; anything else, or a key the KEM refuses (all-zero, low-order), throws `PublicKeyInvalid`.
3. seal reads no file, no environment, no keyring, and holds no module-level state. Two seals of the same input give different `enc` and `ciphertext`.

## S6. Keyring file
1. **One reader (Q5, ruled).** Only a keyring module in `packages/secrets` (separate from `open.ts`, imported only by it) reads the file. Nothing in `packages/secrets` reads `process.env`. The path is the exported constant `KEYRING_PATH = '/run/secrets/credential_keyring'`, which is where Compose already mounts `credential_keyring__worker` in both `prod.yml` and `staging.yml` (`target: credential_keyring`); the factory takes an optional path argument, used by tests only. No Compose change.
   - **The registry row stays, with no service:** `{ var: 'CREDENTIAL_KEYRING_FILE', services: [], required: false, shape: 'text' }`. Keeping the name registered keeps every existing refusal: the plain `CREDENTIAL_KEYRING` stem is still refused in every `APP_ENV` (S-2 in `seceng.test.ts`, `registryStems` in `loader.test.ts`), and `check.ts:225` now refuses the `_FILE` form in **every** service, worker included, so config can never read the keyring into a `Secret`. Removing the row instead would drop the stem from the registry and let a plain `CREDENTIAL_KEYRING` pass in development: a loosening, so not allowed.
   - **Test changes allowed, exactly these** in `packages/config/src/loader.test.ts`: (a) the `text secrets (CREDENTIAL_KEYRING_FILE, worker)` block's first case becomes "CREDENTIAL_KEYRING_FILE is refused in worker, even with a good multi-line file", asserting `vars('worker', …)` contains the name; its "an empty keyring file refuses" case stays as written; (b) `['worker', 'CREDENTIAL_KEYRING_FILE']` leaves the `optional` list; (c) one case added beside the web and migrate refusals: refused in `auth` and `operator`. Every other test in `packages/config` and `tests/config/check-config.test.ts` stays unchanged and green. If no other row uses `shape: 'text'`, the shape stays (unused, harmless); removing it is not this issue.
   - This touches `packages/config/**`, outside 130's sub-issue paths: the lead adds the path to POLY-130d before the build. ARCH §2.2's "config does not read the HPKE keyring" is then true as written.
2. **Reading.** Open the file once (`fs.openSync(path, 'r')`), `fstat` that descriptor, read from the same descriptor into a `Buffer` (no encoding argument), close it. Refuse before reading when: not a regular file; mode has any of `0o022` (writable by group or others); size 0; size > 65536.
3. **Grammar** (constraints the ruling's format must meet; recommended format: one key per line, `<key_id> <base64url, no padding, 43 chars = 32 bytes>\n`): every line parses or the whole file is refused; `key_id` per S3.3; key exactly 32 bytes; duplicate `key_id` refused; CR, tab, leading or trailing spaces, blank lines and comments refused; a final newline is optional. The staging placeholder (one base64 line, no `key_id`) is refused as `KeyringInvalid`.
4. **Memory, as far as Node allows.** Each raw key is decoded into a `Uint8Array`, imported with `crypto.subtle.importKey('pkcs8', …, { name: 'X25519' }, false, ['deriveBits'])` (non-extractable; never through the library's `deserializePrivateKey`, which imports extractable), then the raw bytes, the PKCS#8 buffer and the file `Buffer` are `fill(0)`-ed in a `finally`. The keyring object holds only `CryptoKey`s, in a `#private` `Map`. No module-level keyring singleton. Residual: base64 decoding passes the key through a short-lived JS string, which cannot be zeroed.
5. **Absence and failure.** Importing `./open` touches no file. The opener factory (and `open()`) reads the keyring at call time: no file → `KeyringMissing`; any S6.2/S6.3 refusal → `KeyringInvalid`. seal() works with no file present.
6. **Never logged.** No error message, `toString`, `toJSON` or `util.inspect` of the keyring, the opener or any error includes key bytes, file content or a line's text; a parse error names a line number only. Our errors never set `cause` to a library or `fs` error.

## S7. The opener: what it may and may not expose
1. `createOpener(binding: { connection_id, entity_id, provider }, keyringPath?) → Promise<Opener>` on `./open`. The binding is validated (S3.3) and stored in `#private` fields at creation.
2. `Opener` has exactly one method: `use<R>(sealed: Sealed, fn: (plain: Uint8Array) => Promise<R> | R) → Promise<R>`. `use` takes no AAD, connection, entity or provider argument; the AAD is built from the stored binding plus `sealed.key_id` and `sealed.alg_version`. An opener for connection A given connection B's blob fails with `OpenFailed` (the AEAD is the guard; the blob carries no connection id to compare).
3. The plaintext buffer is `fill(0)`-ed in a `finally` after `fn` settles, whether it resolves or throws. No path returns plaintext outside `fn`. Residual: `fn` can copy it (e.g. into a string for an HTTP header); that copy cannot be zeroed.
4. The opener exposes no keyring, `CryptoKey`, raw open, binding getter, rebind or AAD override. It is frozen; `toString`, `toJSON` and `util.inspect` give `[opener]`.
5. If `open()` stays a `./open` export (criterion 1), it has the same callback shape: `open(sealed, binding, fn, keyringPath?)`. No export anywhere returns plaintext as a value.
6. The index exports `Opener` as a type only.

## S8. Named errors and their exact texts
Distinct classes, each `extends Error`, `name` equal to the class name, no `cause`. Exported from the module that throws them (`BindingInvalid`, `PublicKeyInvalid`, `PlaintextInvalid` from the index; the rest from `./open`). Tests assert class, `name` and the exact message.

| Class | Message (exact; `<…>` is one of the listed values) |
|---|---|
| `BindingInvalid` | `the credential binding is invalid: <connection_id\|entity_id\|provider\|key_id\|alg_version>` |
| `PublicKeyInvalid` | `the sealing public key is invalid` |
| `PlaintextInvalid` | `the credential plaintext is empty or too long` |
| `SealedInvalid` | `the sealed credential is malformed: <alg_version\|key_id\|enc\|ciphertext>` |
| `KeyringMissing` | `the credential keyring file is missing` |
| `KeyringInvalid` | `the credential keyring file is invalid: <not a regular file\|writable by group or others\|empty\|too large\|line N>` (N is the 1-based line number; a duplicate key_id reports its second line) |
| `UnknownKeyId` | `no credential key for key_id <key_id>` (key_id has passed S3.3 first) |
| `OpenFailed` | `the sealed credential did not open` |

Wrong AAD, wrong connection, wrong key, tampered `ciphertext`, tampered `enc`, wrong `info` and a library `DecapError` / `DeserializeError` all map to one `OpenFailed` with that one text: no oracle on which part was wrong.

## S9. Module-graph check
1. A walk of the resolved import graph from `packages/secrets/src/index.ts`, following static imports, `import type`, re-exports (`export … from`, `export * from`) and `import()`. Type-only imports count (keep `Opener` in a types module both sides import).
2. It fails if the graph reaches `src/open.ts`, the keyring module, or any of `fs`, `node:fs`, `fs/promises`, `node:fs/promises`.
3. Resolution normalises `./open`, `./open.ts`, `./open.js` to one file.
4. Fault fixtures, each shown to fail: index imports open statically; `export * from './open.ts'`; `import('./open.ts')`; index → helper → open (transitive); index imports the keyring module; index imports `node:fs`; `import type { Opener } from './open.ts'`; the `./open.js` spelling.
5. Positive cases, so a walker that finds nothing cannot pass: the real index passes; the walk from `src/open.ts` does reach the keyring module and `node:fs`.

## S10. Export surface
1. Runtime: `Object.keys(await import('@poly/secrets')).sort()` equals an exact list the ruling states, with no `open`, `createOpener` or any opener value.
2. Type test: `Opener` imports as a type from the index; using it as a value fails to compile; `open` and `createOpener` are not exported names of the index.

## S11. Repo rules
1. No lint rule, fixture or guard loosened. `@hpke/core` stays importable only inside `packages/secrets` (existing ban). No test or source file under `packages/secrets` calls `createSenderContext`, `createRecipientContext` or imports `@hpke/dhkem-x25519` (a structure test).
2. No real key material. Test keys are generated at test time. The one fixture allowed is the public CFRG vector for (0x0020, 0x0001, 0x0002) mode 0, trimmed to `skRm`, `pkRm`, `enc`, `info` and the first encryption, in a file whose name says it is the RFC 9180 test vector; `gitleaks` is run on that commit before its sha is sent.
3. A known-answer test opens that vector through the same suite the package builds (with the vector's `info` and AAD, via an internal helper that is not exported).

## S12. Docs and follow-ups
1. seceng writes into SECURITY now: §6.3's library line (S1) and the A-39 definition (inventory Q12). After the build review: C-30's "Tested by" for the tests this issue builds. ARCH §2.2's library line is the architect's.
2. `ImportAdapter`'s `cred` → `Opener` is POLY-64's. `init-keyring` (writer of the format S6.3 fixes, and the public-key output for `web`) is a follow-up (lead's pick; POLY-165 F13 names it); the ruling records the chosen format there by comment so the two match.

## S13. Wrong builds that pass naive tests (qa)
1. AAD built by `JSON.stringify` or a delimiter join: round trips pass. Caught only by asserting the S3.4 golden bytes.
2. AAD omits `key_id` or `alg_version`: every round trip passes. Caught only by the golden bytes.
3. Opener whose `use` accepts a binding or reads it from the blob: an A-vs-B test that passes A's binding passes. The test calls `use(sealedB, fn)` on A's opener with no other argument, and the type test shows `use` takes two parameters.
4. Opener checks fields but decrypts with AAD from the stored row: caught by the A-vs-B test.
5. Keyring read at `./open` import time: the round trip passes. Caught by importing `./open` with no file present.
6. Missing keyring reported at first `use` instead of at `createOpener`: caught by asserting `createOpener` rejects.
7. Lenient parser that skips a bad line: passes with an all-good file. Caught by one good line plus one bad line → `KeyringInvalid … line 2`, and the good key not usable.
8. Error text that echoes the line or chains `cause`: caught by a bad line containing a key-shaped value; assert the exact message, `cause === undefined`, and that `util.inspect(err)` lacks the value.
9. Different classes or texts for tamper vs wrong AAD vs wrong key vs wrong `enc`: assert the same class and identical message for all four.
10. Plaintext not zeroed when `fn` throws: capture the buffer in `fn`, throw, assert all zero. Also when `fn` returns the buffer itself.
11. `@hpke/dhkem-x25519` used, or keys imported through the library (extractable): every functional test passes. Caught by S11.1, an exact-dependencies test, and a keyring-import unit test asserting `extractable === false` and `exportKey` refusal.
12. Upper-case UUID folded to lower-case: round trip passes. Assert `BindingInvalid … connection_id`.
13. `alg_version` `"1"` accepted, or an unknown version reaching the library: assert `BindingInvalid` / `SealedInvalid … alg_version` and that no HPKE call ran (a spy on `suite.open` sees zero calls).
14. A graph walker that follows static imports only, or resolves nothing: caught by S9.4's dynamic, re-export and type fixtures and S9.5's positive case.
15. Mode checks done with `fs.statSync(path)` then a separate read (swap race): not testable by outcome; the build review reads for `openSync` + `fstatSync(fd)`.
16. Each refusal test has a positive case beside it (a good keyring loads; a valid blob opens), and each planted fault asserts the fault fired (the mutant actually reached the guard).

## S14. Risks for the Principal to accept (not decided here)

**R-A. One person publishes the HPKE code.** *Mechanism:* `@hpke/core` and `@hpke/common` are published by one maintainer. A hijacked account or a bad release could, once installed, read plaintext tokens in `web` at link time and private keys in `worker`. *Reach:* every stored bank credential, after a bump lands. *What holds today:* exact pin, frozen lockfile, Renovate's 3-day wait, npm provenance on every release, and a seceng diff review on each bump (S1). *Stronger option:* vendor the reviewed `@hpke/core` + `@hpke/common` files into `packages/secrets` and drop the dependency; cost: we own upstream security fixes (GHSA-73g8 was one) and review 58 built files (5,635 lines of ESM, measured on the 1.10.1 / 1.13.0 tarballs) once, then each upstream fix by hand. Recommendation: accept with the pin and per-bump review.

**R-B. Plaintext credentials cannot be wiped from Node memory.** *Mechanism:* the opener zeroes its buffer, but an adapter turns the token into a JS string for an HTTP request, and V8 strings are immutable and garbage-collected at an unknown time. A heap snapshot or core dump of `worker` can hold recent tokens. *Reach:* someone who can read `worker`'s memory, which already means root on the box or code execution in `worker`, both of which also hold the keyring. So the added reach is small: a core file left on disk and copied later. *Stronger option:* set `ulimits: core: 0` on `worker` in both Compose files and refuse `--inspect` / `--heapsnapshot-*` flags at worker start; cost: a Compose change (outside this issue; INFRA and the compose policy test), and no core dumps for debugging worker crashes. Recommendation: accept for this issue, file the `ulimits` change against INFRA.
