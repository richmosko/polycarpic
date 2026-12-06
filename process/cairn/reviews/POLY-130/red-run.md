# POLY-130 red run (qa-engineer, POLY-130c)

Command: `pnpm --filter @poly/secrets test` (vitest run in the package) and `pnpm --filter @poly/config exec vitest run src/loader.test.ts`, on the red commits. No container suite. Texts and names come from `security-conditions.md` S8 and `ruling.md` only.

## Files and why each is red

| File | Covers | Red because |
|---|---|---|
| `src/aad.test.ts` | S3.4 golden bytes (95), S3.3 validators with exact `BindingInvalid` texts, S13.1/2/12/13 | `src/aad.ts`, `src/errors.ts` absent (import fails) |
| `src/surface.test.ts` | S10.1, R7.18: exact sorted keys of both entries; `./open` has no `BindingInvalid` | stub index still exports `name`; `seal` and every `./open` export absent |
| `src/kat.test.ts` + `tests/fixtures/rfc9180-test-vector-…json` | S11.2/3: CFRG vector opens through `suite`; INFO bytes; ALG_VERSION; negatives show the vector is not vacuous | `src/suite.ts` absent |
| `src/keyring.test.ts` | S6.2/6.3/6.5/6.6, S13.5-8, R7.19, R7.20; `importKey` spy: pkcs8, X25519, extractable false, deriveBits, result refuses `exportKey`; PKCS#8 buffer zeroed (S6.4) | `createOpener`, `seal`, `KeyringInvalid`, `KeyringMissing` absent |
| `src/seal.test.ts` | S4.4, S5, S3.3 at seal, single-shot only (spy: one `suite.seal`, no `createSenderContext`) | `src/suite.ts` absent |
| `src/opener.test.ts` | criteria 1 and 2, A-vs-B with `use(sealedB, fn)` only, key_id and alg_version in the AAD (same key under two labels), S8 one `OpenFailed` (class, text, no cause, no leak), S4.2 order, S7.3 zeroing (exact buffer; fn throws; async; returns the buffer), R7.21/22 frozen opener and member list | `src/suite.ts` absent |
| `src/structure.test.ts` | S11.1, exact dependencies, library imported by `suite.ts` alone, no extractable import path, no `process.env`, `openSync`+`fstatSync`+`readSync` only (S13.15), eight classes distinct and extending `Error` | `src/errors.ts` absent |
| `tests/module-graph.test.ts` + `tests/module-graph.ts` + 15 fixtures | S9, S13.14, R7.17: every S9.4 case plus `.js`, extensionless, `export {…} from` and `/// <reference path>`; positive walks | 3 of 20 red: positive walks need the real modules |
| `tests/types.test.ts` + `tests/types/surface.ts` | S10.2, criterion 3: zero diagnostics; stripped of directives, each negative yields its own diagnostic | `seal`, `createOpener`, `open`, `Opener` types absent |
| `packages/config/src/loader.test.ts` (S6.1 a, b, c) | worker refuses `CREDENTIAL_KEYRING_FILE`; optional list loses the worker row; auth and operator refusals | (a) red: the registry row still has `services: ['worker']`; (b) and (c) are green now and guard the change |

Counts, last run on the red commit: `@poly/secrets` 71 cases counted (52 failed, 19 passed) in 10 files, all 10 failing; files that cannot import (aad, kat, opener, seal, structure, import-effects) count no cases until the modules exist; config: 198 cases, 1 red.

## Green on the red commit, and why that is not a defect
- `tests/module-graph.test.ts`: the 14 fault fixtures, the clean fixture and the unresolvable-import case pass now, because they test the walker against fixtures, not the build. They are the proof the walker catches each S9.4 fault. "The real index graph passes" is green against the stub; its non-vacuity is the red positive walk (suite.ts, aad.ts, `@hpke/core`, open→keyring→`node:fs`).
- `src/surface.test.ts` "./open does not re-export BindingInvalid" and `keyring.test.ts` "importing ./open reads no file": vacuous against the stub, real once `open.ts` has content.

## Not testable by outcome (S13 / R7 items with a written reason)
- S13.15 (`statSync` then read race): asserted structurally only, by `structure.test.ts` (`openSync`, `fstatSync`, `readSync`, none of `statSync`, `readFileSync`, `existsSync`).
- Zeroing of the UTF-8 buffer a string plaintext is encoded into at seal (R2): the buffer is internal and its allocation path (`TextEncoder`, `Buffer.from`) is not fixed by the ruling; not asserted. Residual named in S6.4 and S7.3.
- `seal` reading no file or environment: asserted by outcome (works with the Compose path absent) and by the graph (index reaches no `fs`), and by the structure test (no `process.env`).
- Keyring decode string residue (S6.4): cannot be observed.

## Repo checks on the red commit
- `pnpm lint`: exit 0 (layer check, eslint over `packages/` including `tests/fixtures/graph/**`, check-migrations). The fixtures needed no ignore.
- `pnpm --filter @poly/secrets typecheck`: reds are the missing modules (expected) and **`Cannot find name 'Buffer'` / `node:fs`: the package has no `@types/node`**. The build needs `"devDependencies": {"@types/node": "26.6.6"}` in `packages/secrets/package.json` (as `packages/config` has) plus the lockfile; `keyring.ts` needs it too. Fixtures and `tests/types/surface.ts` are outside the tsconfig `include` (`src` only), and `tests/support.ts` is reached by import from `src/*.test.ts`; no exclude is needed.
- gitleaks on the vector commit (4e098e4b): no leaks.

## Tests checked against a throwaway reference build (not committed)
A scratch implementation of R1 to R3 (outside the repo; `@hpke/core` 1.10.1 unpacked into an ignored `node_modules`) turned all 9 files green (169 cases + `import-effects.test.ts`). That run fixed four defects in my own tests before they could reach backend-lead: a `createSenderContext` spy (the library calls it inside single-shot `seal`, so the spy cannot tell; it is a structure check now), a spy that leaked across loop turns, a `delete` that does not throw on a prototype method, and a wrong expected set on the `open.ts` walk. Then 33 planted mutants against it: every one is killed except these, which are not testable by outcome or are mutant defects: the library-text-in-cause mutant (its constructor takes no `cause`; every case asserts `cause === undefined`), and zeroing of the raw keyring file buffer (an internal buffer, no seam; S6.4 residual).
Killed include: use zeroes a copy; no zero when fn throws; fn gets a copy; lenient parser; extractable import; non-canonical base64url; mode check reduced to either bit; shallow-frozen opener; alg_version and enc and ciphertext checks removed or shifted; DecapError mapped apart; AAD without key_id; key_id fixed at open; index importing open; upper-case folded; `"1"` accepted; keyring read at import (thrown, and swallowed: the second needed `import-effects.test.ts`); missing keyring deferred to use; error echoing the line; opener exposing binding or showing under inspect; low-order key unmapped; seal without binding check; duplicate key_id; PKCS#8 buffer left unzeroed; INFO changed; AES-128.

## Amendments applied (ruling @ 7f548908 and 1145d336; seceng review M1 to M4)
- R4: no graph fixture is committed. `tests/module-graph.test.ts` writes 17 fault trees plus clean, self-index, unmapped and leaf cases into `mkdtemp` directories at run time; the walker is `walk(entry, self)` with the self map built from the package `exports`; `@poly/secrets/open` by package name (static, dynamic, via helper) is refused. The committed `tests/fixtures/graph/**` are removed.
- Type test moved to `tests/types/surface.test.ts`; `surface.ts` imports only `../../src/index.ts`; options are parsed from the package tsconfig. `surface.ts` is outside the tsconfig `include` (`src` only), so `pnpm --filter @poly/secrets typecheck` does not read it; `pnpm lint` reads it and passes.
- Item 23 (`info`): `seal.test.ts` seals through the package and opens with `suite` directly: `info: INFO` opens; `info` omitted, another `info`, or another key_id AAD each throw.
- Item 24 and M5 were already asserted: `fn` throwing (sync and async) rejects `use` with the same object and the buffer `fn` received is all zero; the reference zeroed is the one `fn` received.
- Rechecked against the scratch build: 178 cases, all green except the dependencies pin (the builder's `package.json`).
