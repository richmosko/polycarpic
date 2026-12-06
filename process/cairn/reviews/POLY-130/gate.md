# POLY-130 gate (qa-engineer, POLY-130c)

Build under test: `cfed77cf` (backend's `ac6e800a` plus my two test casts) with one test fix of mine on top (below). No container suite.

## Commands run
| Command | Result |
|---|---|
| `pnpm --filter @poly/secrets test` | 10 files, 178 cases, all pass |
| `pnpm --filter @poly/config exec vitest run src/loader.test.ts` | 198 pass |
| `pnpm --filter @poly/secrets typecheck` | `tsc --noEmit` exit 0 |
| `pnpm lint` | exit 0 (layers, eslint, check-migrations) |

One test fault of mine found on the real build: the type test passed `types: ["node"]` from the package tsconfig but resolved it from the process cwd, so it failed when vitest ran from another directory. It now sets `configFilePath` to the package tsconfig.

## Planted-fault pass
Each mutant is one source edit (two where the fault spans seal and open), run against the whole package suite, then reverted. Script and mutant list are scratch, outside the repo. 63 mutants: 58 killed, 2 are unchanged-source controls that rightly survive, 3 survive for reasons below.

| Item | Mutant | Result |
|---|---|---|
| S13.1 | AAD by `JSON.stringify`; AAD by delimiter join | killed (golden bytes) |
| S13.2 | AAD omits key_id; omits alg_version | killed (golden bytes) |
| S13.3 | `use` gains a third binding argument and uses it | killed (A-vs-B + `use.length`, type test) |
| S13.4 | open builds the AAD from a fixed row binding | killed (A-vs-B) |
| S13.5 | keyring read at import, thrown and swallowed | killed (`import-effects`: no `openSync` at import) |
| S13.6 | missing keyring deferred to first `use` | killed (35 cases) |
| S13.7 | lenient parser skips a bad line | killed |
| S13.8 | error text echoes the line; `OpenFailed` chains a cause | killed |
| S13.9 | `DecapError` mapped to a different class | killed |
| S13.10 | no zero when `fn` throws; no zeroing at all | killed |
| S13.11 | extractable import; `deserializePrivateKey`; `@hpke/dhkem-x25519` imported | killed (spy on `importKey`, structure test, load failure) |
| S13.12 | upper-case UUID folded | killed |
| S13.13 | alg_version `"1"` accepted at encode; unchecked at open | killed (spy: no `suite.open` call) |
| S13.14 / R7.17 | walker: no `referencedFiles`; no `.js` to `.ts`; package name as a leaf; no dynamic; no re-exports | killed (each by its own tree) |
| S13.14 | real index imports `./open`; `node:fs`; `@poly/secrets/open` by name | killed (real-graph test) |
| S13.15 | `statSync(path)` instead of `fstatSync(fd)` | killed (structure test only; a race is not testable by outcome) |
| S13.16 | each refusal has a positive beside it | by construction; the controls survive and the positives kill the "refuse everything" mutants (e.g. 6, 7) |
| R7.18 | stray `open` export on the index; stray `BindingInvalid` on `./open` | killed (exact key lists) |
| R7.19 | mode check 0o020 only; 0o002 only; removed | killed (0620 and 0602 cases) |
| R7.20 | non-canonical base64url accepted | killed |
| R7.21 | `fn` gets a copy; zero a copy not the handed buffer | killed |
| R7.22 | opener unfrozen; own writable `use` | killed |
| R7.23 | `info` dropped on both sides | killed (suite opened directly) |
| R7.24 | `try` wraps `fn` as well as `suite.open` | killed |
| extra | plaintext cap 8193; empty accepted; caller buffer zeroed; unknown key_id as `OpenFailed`; enc unchecked; ciphertext minimum 16; check order swapped; binding stored by reference; inspect hook removed; duplicate key_id; PKCS#8 buffer unzeroed; too-large limit 65537; AES-128; INFO v2; error text altered; low-order key unmapped | all killed |

## Survivors
- **Controls (2):** an edit that changes no source survives, as it must (3b, 17).
- **Seal's own 32-byte public key length check removed:** equivalent. The KEM refuses a wrong-length key and `seal` maps that to `PublicKeyInvalid`, so the outcome is identical. Not a test gap.
- **Raw keyring file buffer not zeroed; decoded scalars not zeroed:** no seam. They are internal buffers and the ruling fixes no allocation API to observe them through; the PKCS#8 buffer (the key handed to WebCrypto) is observed through the `importKey` spy and is killed. This is the S6.4 residual. A reviewer reads `keyring.ts` `finally` blocks.

## Not testable by outcome (written reasons)
S13.15 race (structure test reads for `openSync` + `fstatSync` + `readSync` only); zeroing of the UTF-8 buffer for a string plaintext at seal; keyring base64 string residue; seal's reads of no file and no environment is asserted by outcome and by graph, not by observing syscalls.

## Verdict
Acceptance criteria 1 to 5 each have a green test with a killed planted fault; criterion 6 (library decision) is seceng's, recorded in SECURITY §6.3. Signed off on the tests. Gate 3 for the build: the commands above, then pre-pr's own run by the lead.

## Build review must-fixes (seceng B1, B2)
- **B1** (`structure.test.ts`): the refusal is now one predicate, `wrongReads`, that adds `\bl?stat\(`, promises `open(`, and exactly one `openSync(` in `keyring.ts`. Nine planted texts are asserted caught (`statSync`, `fs.statSync`, `lstatSync`, `readFileSync`, `await stat`, `await lstat`, `fs.promises.stat`, a second `openSync` after `fstatSync`, promises `open`) beside a positive (the good shape passes). On the real `keyring.ts`, three edits (second `openSync`, `await stat(path)`, a `stat(path)` call) are each killed by the suite.
- **B2** (`opener.test.ts`): prototype and class frozen; assigning `use`, `defineProperty` on `use`, adding a member to the constructor and replacing `toString` each throw `TypeError`; a second opener and the first still open. Red on the build as it stood (`Object.isFrozen(proto)` false). With both freeze lines added in a scratch edit: green. With only the prototype frozen: red (class not frozen). So the test asks for both lines.

## Final gate on 47fa79a1 (the build with B2)
Measured on `47fa79a1` (tracker commit 99f7241d on top changes no package file).
| Command | Result |
|---|---|
| `pnpm --filter @poly/secrets test` | 10 files, 189 cases pass |
| `pnpm --filter @poly/secrets typecheck` | exit 0 |
| `pnpm --filter @poly/config test` | 8 files, 441 pass |
| `pnpm --filter @poly/config typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| `vitest run tests/layers --exclude '.claude/**'` (no `.svelte-kit` present) | 13 files, 1251 pass |

Mutants, each run with only the named test file:
- B1, `structure.test.ts` alone: a second `openSync(path)` for the read, `stat(path)` from `node:fs/promises`, and a `stat(path)` call are each killed by "S13.15: the file is read as openSync + fstatSync(fd) + readSync on one descriptor, with no path-based stat or second open". (An earlier `await stat` form was a syntax error and proved nothing; the valid form is the one counted.)
- B2, `opener.test.ts` alone: both freeze lines removed, the prototype line only, and the class line only are each killed by "the prototype and its constructor are frozen; assigning or defining on them throws TypeError; a second opener still opens". The build as pushed is green.

## Guard change: check-config R1 (seceng ruling @ 062352c0)
`tests/config/check-config.test.ts`, the one case, renamed "secrets stays allow [] and reads no environment variable; only src/keyring.ts reads a file (R1, POLY-130 S6.1)": `process.env`, `import.meta.env` and `readFile` refused in every walked file; `node:fs` and bare `fs` or `fs/promises` refused in every file but `keyring.ts`; positive: the fs-importing files equal exactly `['packages/secrets/src/keyring.ts']` and it matches `from 'node:fs'`. No other case in the file changed.
Red on a mutant, each reverted: `import { openSync } from 'node:fs'` appended to `aad.ts` (fs refusal); the same with bare `'fs'` (the specifier the old pattern missed); `keyring.ts`'s fs import removed (positive: `[]` is not `[keyring.ts]`); `process.env` added to `keyring.ts`. (A first plant with `readFileSync` tripped the `readFile` refusal and did not isolate the fs one, so the plants above use `openSync`.)
Run: `pnpm exec vitest run -c tests/config/vitest.config.ts`: 5 files, 99 pass, 15 skipped. `pnpm --filter @poly/secrets test`: 189 pass. `pnpm lint`: exit 0.
