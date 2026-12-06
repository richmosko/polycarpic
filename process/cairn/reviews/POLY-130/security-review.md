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
- **Fixtures:** they stay on disk. That is accepted on the terms of point 4: qa runs lint and typecheck on the red commit, and any ignore or exclude entry needs my written ruling.
