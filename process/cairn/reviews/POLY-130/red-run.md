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

Counts, last run on the red commit: `@poly/secrets` 69 cases in files that load (50 failed, 19 passed) plus 5 files that fail to import (aad, kat, opener, seal, structure; their cases do not count until the modules exist); config: 198 cases, 1 red.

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
