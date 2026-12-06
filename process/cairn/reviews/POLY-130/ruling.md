# POLY-130 ruling (architect, POLY-130b)

Against `inventory.md` @ 1ae8c4ce and `security-conditions.md` @ b1320a6d. Given: seal() takes the public key and key_id from its caller (no new config row, no Compose change); the `CREDENTIAL_KEYRING_FILE` registry row stays with `services: []` (S6.1), so config reads the keyring in no service and ARCH §2.2's "packages/config does not read the HPKE keyring" stands as written; `cred` → `Opener` is POLY-64's; `init-keyring` is a follow-up; the library is `@hpke/core` 1.10.1 alone, as a dependency, not vendored.

**S1 to S13 are adopted whole, with no override.** Where this ruling adds detail, it narrows a condition and never widens it. Two clarifications that are not overrides: (1) S8's "exported from the module that throws them": `createOpener` also throws `BindingInvalid`, and the worker imports that class from the index (which it may import), so `./open` does not re-export it; (2) S7.5: `open()` stays, because criterion 1 names it, and it is `createOpener(...).use(...)` with nothing added.

## R1. Modules (all under `packages/secrets/src/`)

| File | Holds | Imports |
|---|---|---|
| `types.ts` | types only: `Binding`, `Recipient`, `Sealed`, `Opener` | nothing |
| `errors.ts` | the eight S8 classes and their exact texts | nothing |
| `aad.ts` | `encodeAad(binding, key_id, alg_version): Uint8Array` and the S3.3 validators (internal) | `errors.ts` |
| `suite.ts` | `export const suite` (the S2.1 `CipherSuite`), `export const INFO` (S2.3 bytes), `export const ALG_VERSION = 1`. The only module that imports `@hpke/core`. | `@hpke/core` |
| `index.ts` | `seal`, re-exports | `types.ts`, `errors.ts`, `aad.ts`, `suite.ts` |
| `keyring.ts` | `readKeyring(path): Promise<Keyring>` (internal; only `open.ts` imports it) | `node:fs`, `errors.ts`, `aad.ts` (key_id grammar) |
| `open.ts` | `createOpener`, `open`, `KEYRING_PATH`, re-exports | `keyring.ts`, `suite.ts`, `aad.ts`, `errors.ts`, `types.ts` |

`index.ts` loses the stub `name` export and its stub test. No module holds a module-level keyring, opener or plaintext.

## R2. Exports by name and signature

Index `@poly/secrets` — runtime keys, exactly: `BindingInvalid`, `PlaintextInvalid`, `PublicKeyInvalid`, `seal` (S10.1's list).
```ts
type Binding   = { connection_id: string; entity_id: string; provider: string };
type Recipient = { key_id: string; publicKey: Uint8Array };          // 32 bytes
type Sealed    = { enc: Uint8Array; ciphertext: Uint8Array; key_id: string; alg_version: 1 };
interface Opener { use<R>(sealed: Sealed, fn: (plain: Uint8Array) => Promise<R> | R): Promise<R> }
function seal(plain: Uint8Array | string, binding: Binding, recipient: Recipient): Promise<Sealed>;
export type { Binding, Recipient, Sealed, Opener };
```
`@poly/secrets/open` — runtime keys, exactly: `KEYRING_PATH`, `KeyringInvalid`, `KeyringMissing`, `OpenFailed`, `SealedInvalid`, `UnknownKeyId`, `createOpener`, `open`.
```ts
const KEYRING_PATH = '/run/secrets/credential_keyring';   // the Compose mount target; keyringPath is for tests only
function createOpener(binding: Binding, keyringPath?: string): Promise<Opener>;
function open<R>(sealed: Sealed, binding: Binding, fn: (plain: Uint8Array) => Promise<R> | R, keyringPath?: string): Promise<R>;
```
- seal: validate binding (S3.3) and recipient (S5.2), check plaintext length (S4.4), build the AAD with `recipient.key_id` and `ALG_VERSION`, then `const recipientPublicKey = await suite.kem.deserializePublicKey(recipient.publicKey)` and `suite.seal({ recipientPublicKey, info: INFO }, pt, aad)`. Any throw from `deserializePublicKey` or `suite.seal` becomes `PublicKeyInvalid`, with no `cause`. `pt` is one buffer: for a string, `new TextEncoder().encode(plain)`, passed to `suite.seal` as is and zeroed in a `finally`; for a `Uint8Array`, the caller's buffer, passed as is and never mutated. No other copy of the plaintext is made.
- createOpener: validate the binding, then `readKeyring(keyringPath ?? KEYRING_PATH)` (rejects with `KeyringMissing`/`KeyringInvalid`), then return a frozen opener holding `#binding` and `#keyring`, whose `toString`, `toJSON` and `[Symbol.for('nodejs.util.inspect.custom')]` return `[opener]` (no `node:util` import).
- use: S4.2 checks in order (`SealedInvalid`), then `UnknownKeyId`, then, inside a `try` that wraps this one call and nothing else, `const out = await suite.open({ recipientKey, enc: sealed.enc, info: INFO }, sealed.ciphertext, aad)`, with the AAD from `#binding` + `sealed.key_id` + `sealed.alg_version`. Any throw from `suite.open`, of any class, becomes one `OpenFailed`. Then `const plain = new Uint8Array(out)`, a view over the library's buffer and never a copy (no `slice()`, `Uint8Array.from`, `Buffer.from` or spread between `suite.open` and `fn`), and `try { return await fn(plain) } finally { plain.fill(0) }`. A throw or rejection from `fn` propagates unchanged, the same object, after the zeroing (S7.3).

## R3. Keyring file format
- One key per line: `<key_id> <key>\n`, one ASCII space, the final newline optional. `key_id` matches `^[a-z0-9][a-z0-9-]{0,31}$`. `key` is the 32-byte X25519 private scalar as base64url without padding: matches `^[A-Za-z0-9_-]{43}$`, **and** decodes to 32 bytes that re-encode to the same 43 characters (this refuses non-canonical last characters, which `Buffer.from(…, 'base64url')` would otherwise accept).
- No active-key marker: seal takes its key from the caller. Rotation (§6.4) adds lines.
- Every S6.2/S6.3 refusal is `KeyringInvalid` with S8's text. Reading is `openSync` + `fstatSync(fd)` + `readSync` into a `Buffer` on the same descriptor (S6.2).
- Import: PKCS#8 = the 16 fixed bytes `302e020100300506032b656e04220420` followed by the scalar, into `crypto.subtle.importKey('pkcs8', …, { name: 'X25519' }, false, ['deriveBits'])`. The scalar, the PKCS#8 buffer and the file buffer are zeroed in a `finally` (S6.4). The keyring holds `CryptoKey`s in a `#private` `Map`.
- This format is recorded by comment on the `init-keyring` follow-up (S12.2), so that tool writes it.

## R4. Module-graph check (S9): home and method
- **Home: `packages/secrets/tests/`**, run by the package's own `vitest run` in the `unit` job, so any `packages/` change runs it and no `infra/ci/changes.mjs` edit is needed. `tests/layers` would miss a change confined to `packages/secrets/src` (the `layers` key matches only `packages/*/package.json`).
- Walker `packages/secrets/tests/module-graph.ts`: `walk(entry, self) → Set<string>` of resolved files and bare specifiers. It reads each file with `ts.preProcessFile(text, true, true)` (root devDependency `typescript`, imported by name) and adds `referencedFiles`. It resolves relative specifiers by path, with `.ts`/`.js`/no extension all landing on the `.ts` file (S9.3). The package's own name is not a leaf: `walk(entry, self)` takes a map from `@poly/secrets` and each `@poly/secrets/<sub>` to a source file, built for the real package from the `exports` map in `packages/secrets/package.json` and given by each fixture tree for its own files, and it keeps walking through them; an `@poly/secrets/…` specifier missing from the map fails the walk. Every other bare specifier is a leaf. Measured: on TypeScript 6.0.3, `preProcessFile` returns static, `import type`, `export *`, `export {…} from`, `import()` (also with a template literal), `import x = require()` and `node:fs` specifiers (temp script, architect, 2026-12-05). A computed `import()` is invisible to it, and the existing `poly/no-computed-import` lint already refuses one in `packages/`.
- Assertion: `walk('src/index.ts')` contains none of `src/open.ts`, `src/keyring.ts`, `fs`, `node:fs`, `fs/promises`, `node:fs/promises` (S9.2).
- Fault trees: none is a file in the repo. `packages/secrets/tests/module-graph.test.ts` writes each tree at run time into its own `fs.mkdtemp(join(os.tmpdir(), 'poly-secrets-graph-'))` directory (removed in `afterAll`), with its own self map, and walks it there. So neither the layer lint nor the package typecheck reads them, and no ignore or exclude entry exists. One tree per S9.4 case (`index.ts`, `open.ts`, `keyring.ts`, and `helper.ts` where the case needs it), plus one where the index imports `'@poly/secrets/open'` by package name. Each must fail the same assertion. Positive cases: the real index passes, and `walk('src/open.ts')` contains `src/keyring.ts` and `node:fs` (S9.5).
- Type test (S10.2): `packages/secrets/tests/types/surface.ts` stays on disk. It imports only `../../src/index.ts`, by relative path, which is the file the `.` export maps to. The package's `tsc --noEmit` does not read it, because `packages/secrets/tsconfig.json` includes `src` only and nothing under `src` imports `tests/`. A vitest case in `packages/secrets/tests/types/surface.test.ts` compiles it instead: `ts.createProgram([surface.ts], options)`, with `options` parsed from `packages/secrets/tsconfig.json` (`ts.readConfigFile` + `ts.parseJsonConfigFileContent`), and expects zero `getPreEmitDiagnostics`. The layer lint does read it, as it reads every file under `packages/secrets/`. Negatives use `// @ts-expect-error` (an unused one is itself a diagnostic): `Opener` used as a value; `import { open } from '../../src/index.ts'`; `import { createOpener } from '../../src/index.ts'`; `use` called with three arguments. qa runs `pnpm lint` and `pnpm --filter @poly/secrets typecheck` on the red commit; any refusal comes to the lead, never a disable or an ignore.

## R5. Who builds what
- **qa-engineer (POLY-130c), first, red:** `packages/secrets/src/*.test.ts` (unit, KAT, keyring, opener, errors, export list, structure checks S11.1 and exact dependencies), `packages/secrets/tests/module-graph.ts`, `packages/secrets/tests/module-graph.test.ts` (fault trees written to `mkdtemp` at run time, none committed), `packages/secrets/tests/types/surface.ts` and `packages/secrets/tests/types/surface.test.ts`, the CFRG vector fixture `packages/secrets/tests/fixtures/rfc9180-test-vector-x25519-sha256-aes256gcm.json` (S11.2, trimmed; gitleaks run on that commit), and exactly the three `packages/config/src/loader.test.ts` edits of S6.1: (a) the first case of the `text secrets (CREDENTIAL_KEYRING_FILE, worker)` block becomes "CREDENTIAL_KEYRING_FILE is refused in worker, even with a good multi-line file", asserting `vars('worker', …)` contains the name, and its empty-file case stays as written; (b) `['worker', 'CREDENTIAL_KEYRING_FILE']` leaves the `optional` list; (c) one case beside the web and migrate refusals: refused in `auth` and `operator`. No other `packages/config` or `tests/config` test changes.
- **backend-lead (POLY-130d), after qa's red sha:** the seven `src/` modules of R1; `packages/secrets/package.json` `dependencies` exactly `{"@hpke/core": "1.10.1"}`; `pnpm-lock.yaml`; in `packages/config/src/registry.ts`, the `CREDENTIAL_KEYRING_FILE` row becomes `{ var: 'CREDENTIAL_KEYRING_FILE', services: [], required: false, shape: 'text' }` (the row stays; `shape: 'text'` stays). No `scripts/layers`, `layers.json` or `eslint.config.js` change is expected; one would come to the lead first.
- **architect (POLY-130b), after seceng's review of this ruling:** ARCH edits (R6). **seceng (POLY-130a):** SECURITY §6.3 library line, the A-39 row, C-30's Tested by (S12.1).
- No container suite. CI: the lockfile change runs every db area on that push (inventory §6).

## R6. ARCH edits (architect)
- §2.2 `packages/secrets` row: library `@hpke/core` 1.10.1 alone (exact pin; SecEng signed off, SECURITY §6.3), the `@hpke/dhkem-x25519` mention removed; interface column replaced by R2's signatures (`seal(plain, binding, recipient)`, `createOpener(binding, keyringPath?)`, `Opener.use(sealed, fn)`, `open(sealed, binding, fn, keyringPath?)`); inputs column: "public keys passed in by the caller (web); keyring file at `/run/secrets/credential_keyring` (worker)".
- §2.2 `packages/config` sentence: unchanged. `ImportAdapter`: unchanged (POLY-64). Version bump, no history.

## R7. Assertions that would pass a wrong build (qa)
S13.1 to S13.16 stand verbatim. Added:
17. A walker that drops `referencedFiles`, or never resolves `.js` to `.ts`: caught by S9.4's `./open.js` fixture and a `/// <reference path>` fixture (add one).
18. Runtime export list checked with `toContain` instead of exact equality: a stray `open` export passes. Assert `toEqual` on the sorted keys, both entries.
19. A test keyring written with mode 0644 by default: the mode check is then never exercised as a pass. Write good fixtures at 0600 and 0440, and the bad one at 0620 and 0602.
20. Base64url check by regex only: a non-canonical last character passes. Include a key whose 43rd character differs only in the unused bits → `KeyringInvalid … line 1`.
21. `use` that zeroes a copy rather than the buffer handed to `fn`: capture the exact reference `fn` received and assert it is all zero after `use` settles. The build review also reads for any `slice()`, `Uint8Array.from`, `Buffer.from` or spread between `suite.open` and `fn`.
22. An opener frozen shallowly while its methods close over mutable state: assert `Object.isFrozen(opener)` and that assigning `opener.use` throws in strict mode.
23. `info` dropped on both sides: every round trip passes. Seal through the package, then open with the internal `suite` directly: with `info: INFO` it opens; with `info` omitted it throws.
24. A `try` that wraps `fn` as well as `suite.open`: an adapter's own error becomes `OpenFailed`. `fn` throws `new Error('adapter')`; `use` rejects with that same object (`toBe`), and the buffer `fn` received is all zero.
