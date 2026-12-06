# POLY-130 security review (seceng, POLY-130a)

## Ruling review: `ruling.md` @ b9570310

Against `security-conditions.md` @ 4fb39f3e (S1 to S13, S6.1 in the `services: []` form). **Verdict: four must-fixes (M1 to M4), then go.** Q5 is now right: the registry row stays with `services: []`, and R5 lists exactly the three `loader.test.ts` edits of S6.1. The wrong-build additions 17 to 22 are accepted as written.

### Must fix before qa's red tests

**M1. `info` and `enc` are missing from the HPKE calls (R2).** R2 shows `suite.seal({ recipientPublicKey }, pt, aad)` and `suite.open({ recipientKey }, ct, aad)`. S2.3 fixes `info = INFO`, and open needs the encapsulated key. Write both calls in full:
- `suite.seal({ recipientPublicKey, info: INFO }, pt, aad)`;
- `suite.open({ recipientKey, enc: sealed.enc, info: INFO }, sealed.ciphertext, aad)`.

A build that leaves `info` out on both sides passes every round-trip test. Add wrong-build item 23: seal through the package, then open with `suite` directly. The `info: INFO` case opens. The case with `info` omitted throws.

**M2. Self-reference by package name gets past the walker (R4).** R4 records a bare specifier as a leaf. Node resolves a package's own name through its `exports` map, so an `index.ts` that imports `'@poly/secrets/open'` reaches `src/open.ts`, and the walker reads that as a leaf. The walker therefore resolves the package's own names from `packages/secrets/package.json` `exports` (`@poly/secrets` → `src/index.ts`, `@poly/secrets/open` → `src/open.ts`) and keeps walking. Every other bare specifier stays a leaf. Add a fault fixture in which the index imports `'@poly/secrets/open'`. Whether the layer lint refuses that import inside the package itself is (unmeasured); the graph check holds either way.

**M3. Only the library call becomes `OpenFailed` (R2, use).** "Every throw from the library … becomes one `OpenFailed`": the catch wraps `suite.open` alone. A throw from `fn` propagates as the same object, after the buffer is zeroed. Add wrong-build item 24: a `try` around `fn` that turns an adapter's own error into `OpenFailed`. Test: `fn` throws `new Error('adapter')`. `use` rejects with that same object (`toBe`), and the captured buffer is all zero.

**M4. Zero the library's buffer, not a copy (R2, use).** `suite.open` returns an `ArrayBuffer`. The value handed to `fn` is `new Uint8Array(thatArrayBuffer)`: a view, never `slice()`, `Uint8Array.from` or `Buffer.from` of it. The `finally` then zeroes the only plaintext the package holds. Item 21 tests the reference `fn` received. The build review also reads the code between `suite.open` and `fn` for a copy.

### The points the lead asked about
1. **Clarification (1), `BindingInvalid` from the index only: go.** `worker` may import the index, so it can catch the class. One module instance means `instanceof` holds. The index's exact runtime list (`BindingInvalid`, `PlaintextInvalid`, `PublicKeyInvalid`, `seal`) is S10.1's.
2. **R3, canonical re-encode and the PKCS#8 prefix: go.**
   - The re-encode check is stricter than S6.3. Without it, two spellings of one key would both pass.
   - The prefix `302e020100300506032b656e04220420` is the one I measured in S1: imported with it, the CFRG `skRm` opened the vector.
   - The non-extractable import and the `#private` `Map` match S6.4.
3. **R4, the walker: go once M2 is fixed.**
   - `ts.preProcessFile` with both flags covers the forms S9.1 names, and `referencedFiles` covers `/// <reference path>`.
   - Bare specifiers as leaves are right for third-party names. The package's own names are the exception (M2).
   - A computed `import()` is fairly left to `poly/no-computed-import`, which `generate.mjs` sets to error for every package. `createRequire`, `module` and `node:module` are already refused there too.
4. **Graph fixtures under `packages/secrets`: go, with one preference.** The repo already keeps lint fixtures out of lint (`tests/layers/fixtures/**` is in the eslint `ignores`). `packages/secrets/tests/fixtures/graph/**` is not, and the package's `tsc --noEmit` may also read the trees (unmeasured).
   - **Preferred:** each graph-fixture tree is written by the test into a `mkdtemp` directory and walked there. Then neither lint nor typecheck reads it, and no ignore is ever proposed.
   - **If they stay on disk:** qa runs `pnpm lint` and `pnpm --filter @poly/secrets typecheck` on the red commit. Any refusal comes to the lead. An eslint `ignores` or tsconfig `exclude` entry for them needs seceng's written ruling, because it narrows what a guard reads.
5. **R2, seal zeroes only its own buffer: go.** The UTF-8 encoding of a string is the package's own buffer: it is what `suite.seal` receives, and the `finally` zeroes it. A caller's `Uint8Array` belongs to the caller, and mutating it would surprise the caller. The web route that receives the token owns that buffer's lifetime (POLY-77). Any throw from `deserializePublicKey` or `suite.seal` maps to `PublicKeyInvalid` with no `cause`. An all-zero key deserializes and fails only at `suite.seal`, as measured in S1.

### Re-read: ruling amendment @ c8e76fea
**All met; go.** The item numbers are this file's M1 to M4. (The lead's M1 to M5 counted the keyring row first, and that was already met at b9570310.)
- **M1:** both calls are written in full, `info: INFO` on both and `enc: sealed.enc` on open. Item 23 is added.
- **M2:** `walk(entry, self)` resolves the package's own names through an `exports`-derived map, and an unmapped `@poly/secrets/…` specifier fails the walk. The self-reference fault tree is added.
- **M3:** the `try` wraps `suite.open` alone, and a throw from `fn` propagates as the same object after zeroing. Item 24 is added.
- **M4:** `new Uint8Array(out)` is a view, and the ruling names the forbidden copies. Item 21 is extended.
- **Seal:** it zeroes only its own encoded buffer, and any throw maps to `PublicKeyInvalid` with no `cause`. Both match point 5.
- **Fixtures:** the graph fault trees are written into a `mkdtemp` directory at run time; none is committed and no ignore or exclude entry exists. `tests/types/surface.ts` stays on disk, outside the package tsconfig's `src`.

## Build review: origin @ ac6e800a

Against the ruling (c8e76fea and its last amendment 10f76eff), S1 to S13, and qa's `red-run.md`. **Verdict: two must-fixes (B1, B2), then go.** Everything else below is read and accepted.

Run in this worktree on ac6e800a: `pnpm install --frozen-lockfile` passed. `pnpm --filter @poly/secrets test`: 10 files, 178 passed. `pnpm --filter @poly/secrets typecheck`: clean. `pnpm --filter @poly/config test`: 8 files, 441 passed. `eslint packages/secrets packages/config` and `scripts/layers/check.mjs`: no findings.

### Must fix

**B1. The S13.15 structure test misses two wrong reads (qa, `structure.test.ts`).** I ran its refusal regex against mutants of `keyring.ts`:
- Caught: `statSync(path)`, `fs.statSync(path)`, `lstatSync(path)`, `readFileSync(path)`.
- Not caught: `await stat(path)` from `node:fs/promises`, and a second `openSync(path)` for the read after an `fstatSync` on the first descriptor. Both reopen the swap race.

Fix:
- add `\bl?stat\(` to the refusal pattern;
- assert `keyring.ts` contains exactly one `openSync(`;
- add one planted case for each, shown caught.

The code itself is right (see 2).

**B2. Freeze the opener's prototype and class (backend in `open.ts`, qa in `opener.test.ts`).** The opener instance is frozen, but `BoundOpener.prototype` is not. Code in `worker` that holds one opener can reach the prototype through `Object.getPrototypeOf(opener)` and replace `use` for every opener in the process. That can happen by accident too, from a test double or a monkey-patch.

Requirement: at module load, right after the class, run `Object.freeze(BoundOpener.prototype)` and `Object.freeze(BoundOpener)`. The `Keyring` class needs nothing: only `open.ts` imports it, and its instances sit in `#private` fields that nothing outside can reach.

The test asserts, with an opener built from a good keyring:
- `Object.isFrozen(Object.getPrototypeOf(opener))` and `Object.isFrozen(Object.getPrototypeOf(opener).constructor)` are both true;
- in strict mode, `Object.getPrototypeOf(opener).use = () => 1` throws `TypeError`;
- `Object.defineProperty(Object.getPrototypeOf(opener), 'use', { value: () => 1 })` throws `TypeError`;
- after those attempts, a second opener from the same keyring still opens a good blob to the expected plaintext (the positive case);
- planted fault: with the `Object.freeze(BoundOpener.prototype)` line removed, the assignment case fails. Show it red once and record that in `red-run.md`.

### The points the lead asked about
1. **Lockfile: go.** The `@hpke/core@1.10.1` and `@hpke/common@1.13.0` integrity hashes in the hunk equal the `npm view … dist.integrity` values I took on 2026-12-05 (S1). The importer entry pins `@hpke/core` `1.10.1` exactly. `@types/node@26.6.6` was already in the lockfile, and its hash equals the registry's. A real `pnpm install --frozen-lockfile` here passed. Hand-editing to keep eslint and vitest out of this diff is accepted: the result is what a frozen install verifies.
2. **S13.15 by reading: go.** `readKeyringBytes` makes one `openSync(path, 'r')` and one `fstatSync(fd)`. Then `readSync` loops on that same descriptor up to `st.size`, and a short read zeroes the buffer and refuses. `closeSync` runs in `finally`. The rename from `readFile` only stops the helper's name from matching the test's `readFile\(` refusal. The test still catches a path-based `statSync` (mutants above), and B1 covers the two it misses.
3. **M3 and M4 by reading: go.**
   - In `use`, the `try` wraps only `await suite.open({ recipientKey, enc: sealed.enc, info: INFO }, sealed.ciphertext, aad)`.
   - `const plain = new Uint8Array(out)` is a view. Nothing sits between it and `fn(plain)`: no `slice`, `from` or spread.
   - `fn`'s throw propagates unchanged after `plain.fill(0)`.
   - seal passes `info: INFO`.
   - Opening the binding: the opener holds a copy of it (`{ ...binding }`), so a caller mutating the original after `createOpener` cannot rebind it.
4. **`@types/node` 26.6.6 and `types: ["node"]`: go.** It is a devDependency, type-only, MIT, the same exact pin as `packages/config`, `db` and `mail`, and it does not reach the prod install. `types: ["node"]` narrows the ambient globals the package sees to Node's alone.
5. **`tests/types/surface.ts`: go.** It imports the index only. Its ten negatives cover:
   - `Opener` used as a value;
   - `open` and `createOpener` on the index;
   - `use` with three arguments, and with no callback;
   - `keyring` and `binding` members;
   - `alg_version: 2`.

   The test also strips the directives and checks that each one fires.
6. **`red-run.md`'s not-testable-by-outcome items, confirmed by reading:**
   - seal's string plaintext is one `TextEncoder` buffer, passed to `suite.seal` as is and zeroed in `finally`.
   - In the keyring, each decoded scalar, each PKCS#8 buffer and the file buffer are zeroed in `finally`.
   - Keys are imported `extractable: false` with `['deriveBits']` only, and no library key import is used.
   - seal touches no file and no environment.
   - Residuals (S6.4, R-43): the whole keyring text passes through one `latin1` string, and the library may copy plaintext internally.

### Keyring held as one string while it is parsed: accepted, residual restated
`readKeyring` decodes the whole file into one `latin1` string. The regex captures are views of that string, so every private key sits in a V8 string that cannot be wiped until it is garbage-collected. That is wider than the residual S6.4 stated (one short-lived string per key, made while base64 is decoded). **Ruled: accepted, no change.**

Parsing the `Buffer` line by line would still make one base64 string per key, so every key would still pass through a string. Avoiding strings entirely would need a hand-written base64url decoder. That is more code in the one module that handles private keys, for no gain in reach.

The reach is the same as R-43's: someone who can read `worker`'s memory or a core dump of it. The imported `CryptoKey`s keep the same scalars in native memory for as long as the opener lives, and the same reader gets those anyway.

**The residual, restated:** while the keyring is parsed, the file's whole text, every key included, is held in one JS string that cannot be wiped. Within one process it is no more exposed than the imported keys themselves. The core-dump hardening that R-43 points to (POLY-165) narrows both.

### Not blocking (follow-ups, for the lead to place)
- **N1.** Every `openSync` failure maps to `KeyringMissing`, including `EACCES`. That fails closed, but an operator whose `worker` user cannot read a root-owned 0400 file is told the file is missing. Proposal for POLY-77, the first real use: `ENOENT` and `ENOTDIR` give `KeyringMissing`, and every other error gives `KeyringInvalid` with a new reason, `unreadable`. That changes S8's text, so it is a conditions change, not a fix here.

### Final: B1 and B2 @ 47fa79a1
**Go on 47fa79a1** (with 7b72de89, 406cdc3a and 47fa79a1 read). `pnpm --filter @poly/secrets test` passes 189 of 189 on the rebased tip, and `typecheck` is clean.
- **B1 met.** `wrongReads` refuses path-based sync calls, `l?stat(` and a promises `open(`, and requires exactly one `openSync(`. The test plants nine wrong reads beside one good read, and `gate.md` records three edits to the real `keyring.ts`, each caught by the suite.
- **B2 met.** `Object.freeze(BoundOpener.prototype)` and `Object.freeze(BoundOpener)` run at module load. The test asserts both are frozen, and that assigning, `defineProperty` and replacing `toString` each throw `TypeError`. Both openers still open after those attempts. It was red on the build without the lines and red again with only the prototype frozen, so it requires both lines.
- **`interface Opener`:** restored, as the ruling writes it. That has no security bearing.
- **`keyring.ts` `finally` blocks, read by eye:**
  - Each decoded scalar is pushed to `scalars` before its length and canonical checks, so a rejected key is zeroed too.
  - Each PKCS#8 buffer is zeroed in its own `finally`.
  - `scalars` and the file buffer are zeroed in the outer `finally` on every path.
  - A short read zeroes the buffer before refusing.
- **N3, not blocking, for POLY-77 with N1:** if `readSync` throws in the middle of the read (an I/O error), the partly filled buffer is not zeroed, and the raw `fs` error escapes instead of a named one. Its message carries the path, never key bytes. The fix belongs with N1's error-mapping change.

## Guard change: check-config R1
`tests/config/check-config.test.ts`, "secrets stays allow [] and reads no environment variable or file (R1)", refuses `/process\.env|node:fs|readFile/` in every non-test `.ts` under `packages/secrets/src`. It was written for the design POLY-85 ruled: the worker hands the keyring bytes from config. S6.1 replaced that design with one reader, `src/keyring.ts`. S6.1 said this file stays unchanged; that was my miss, because I did not search the repo's tests for guards on `packages/secrets`.

**Ruled:** qa edits that one case and nothing else in the file. The new case:

- **Name:** "secrets stays allow [] and reads no environment variable; only src/keyring.ts reads a file (R1, POLY-130 S6.1)".
- **Kept:** `expect(layers().secrets.allow).toEqual([])`, and the same walk over non-test `.ts` files in `packages/secrets/src`.
- **Every walked file, `keyring.ts` included:** not `/process\.env|import\.meta\.env|readFile/`. The `readFile` refusal is kept, since the reader uses `openSync`, `fstatSync` and `readSync`.
- **Every walked file except `packages/secrets/src/keyring.ts`:** not `/node:fs|['"]fs(?:\/promises)?['"]/`. This also adds the bare `fs` specifier, which the old pattern missed.
- **Positive:** the files the walk finds that match that fs pattern equal exactly `['packages/secrets/src/keyring.ts']` (repo-relative), and that file matches `from 'node:fs'`. So a renamed or emptied reader fails the test, rather than leaving an exemption that covers nothing.
- **Not duplicated here:** that `open.ts` alone imports the keyring module is held by `packages/secrets/src/structure.test.ts`.

**Run:** `pnpm exec vitest run -c tests/config/vitest.config.ts` on the edit. Show the case red once with a planted `import { readFileSync } from 'node:fs'` in `src/aad.ts`, and once with `keyring.ts`'s fs import removed.

**Matching lines elsewhere:**
- **SECURITY 1.39.1 (this commit):** §6.3 gains "Keyring reader", stating the one reader, its path, and that nothing in the package reads the environment.
- **ARCH, the architect's:** the line "`packages/secrets` stays the user-credential vault; it reads no environment and no file" (§7 secrets-as-files bullet) becomes "it reads no environment; its keyring module reads one file, the keyring (SECURITY §6.3)".
- **POLY-85's `ruling.md`:** not edited. It is a review record of that loop, and POLY-130's S6.1 supersedes its R1 on this point.
