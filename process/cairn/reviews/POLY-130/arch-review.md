# POLY-130 architecture build review (architect, POLY-130b)

Read `packages/secrets/**`, `packages/config/src/{registry.ts,loader.test.ts}` and `pnpm-lock.yaml` at origin ac6e800a, against `ruling.md` @ 1145d336 and ARCH 1.45.0. This is a reading only: I ran no package tests (the gate is qa's and backend's).

**Verdict: go.** No must-fix.

## Against R1 to R3
| Item | Result | Evidence (ac6e800a) |
|---|---|---|
| R1 module table | met | Seven modules. The index imports `aad`, `errors`, `suite` and `types`. `keyring` imports `node:fs`, `aad` and `errors`, and only `open` imports it. `suite` is the only importer of `@hpke/core`. |
| R2 index exports | met | `BindingInvalid`, `PlaintextInvalid`, `PublicKeyInvalid`, `seal`, plus types `Binding`, `Opener`, `Recipient`, `Sealed`. |
| R2 `./open` exports | met | `KEYRING_PATH`, five errors, `createOpener`, `open`. `BindingInvalid` is not re-exported. |
| R2 seal | met | `deserializePublicKey` and `suite.seal({ recipientPublicKey, info: INFO }, pt, aad)`, both in one catch that throws `PublicKeyInvalid` with no cause. A string is encoded into one buffer, which is zeroed; a caller's bytes are passed as is. |
| R2 use | met | S4.2 order, then `UnknownKeyId`. The `try` wraps `suite.open({ recipientKey, enc: sealed.enc, info: INFO }, …)` alone. `fn` gets `new Uint8Array(out)`, a view with no copy, which is zeroed in a `finally`; an error from `fn` propagates unchanged. |
| R2 opener | met | Frozen, `#binding` held by value, `#keyring`, and `[opener]` for `toString`, `toJSON` and the inspect hook. |
| R3 keyring | met | `openSync` + `fstatSync(fd)` + `readSync` on one descriptor. Mode, size and regular-file refusals come before the read. The line regex excludes CR, tab, padding and blank lines. The base64url is re-encoded to check it is canonical. Duplicates are reported at the second line. The PKCS#8 prefix matches R3, the import is non-extractable, and the scalars, the PKCS#8 buffer and the file buffer are zeroed in a `finally`. |
| Lockfile | met | `@hpke/core@1.10.1` and `@hpke/common@1.13.0` are both pinned; there is no `@hpke/dhkem-x25519`. |

## Against R4 and R7 (qa's tests)
- **Walker** (`tests/module-graph.ts`): `walk(entry, self)` uses `preProcessFile` and `referencedFiles`, handles the `.ts`/`.js`/extensionless spellings, and builds the self map from `exports`. An unmapped `@poly/secrets/…` specifier throws. Met.
- **Fault trees** are written to `mkdtemp` at run time; none is committed. There are 17 cases: every S9.4 case, the `.js`, extensionless and `/// <reference>` spellings, and the self-reference (static, dynamic, and through a helper). Positive cases cover the real index, `open.ts` reaching the keyring and `node:fs`, a non-empty clean walk, and unmapped and unresolvable imports throwing. Met.
- **Type test:** `tests/types/surface.ts` imports only `../../src/index.ts`. `surface.test.ts` compiles it with the package's own tsconfig options and also strips the directives to show that every negative fires. Met.
- **R7.17 to R7.24:** each is present. That covers the exact export lists (R7.18), the buffer `fn` received being zero (R7.21), frozen and non-extensible (R7.22), the suite opening with and without `INFO` (R7.23), and an error from `fn` coming back as the same object with the buffer zeroed (R7.24). The R7.19 to R7.20 keyring cases are in `keyring.test.ts`.

## Rulings asked for
1. **`Opener` is the `interface` R2 writes.** qa's opener test casts through a form that accepts an interface, so the source follows the ruling. A type alias with the same single `use` member would be the same structural type for every consumer, and the type test passes with either form. So whichever form is on the tree at the gate, this axis is met.
2. **`@types/node` 26.6.6 as a devDependency, with `types: ["node"]`: accepted.** It is types only, with no runtime code and no install script. It is the same pin `packages/config`, `packages/db` and `packages/mail` carry, and `packages/db` and `packages/mail` set the same `types`. It is needed because `keyring.ts` imports `node:fs`. R5's list is narrower than it should have been.
3. **Registry row: met.** It is `{ var: 'CREDENTIAL_KEYRING_FILE', services: [], required: false, shape: 'text' }`. `loader.test.ts` carries exactly the three S6.1 edits (a) to (c), and the empty-file case is unchanged.
4. **ARCH matches what was built**, with one wording made exact in this commit: `seal(…)` and `createOpener(…)` now read `→ Promise<…>` (ARCH 1.45.1). The library line, AAD, callback-only plaintext, module-graph check, keyring path and format, and the unchanged config sentence all match.

## Noted, not blocking
- `readKeyring` turns the whole file into one latin1 string before parsing it. That is the S6.4 residual (a JS string cannot be zeroed), widened from one key to the whole file. Parsing the `Buffer` line by line would narrow it to each base64 substring. This is a hardening option for seceng to weigh, not a ruling breach.
- A short read (the file shrinks during the read) reports `KeyringInvalid … empty`. That fails closed; the text is merely approximate.
