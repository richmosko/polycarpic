# POLY-168 — seceng security review

## Ruling @ ecc85d89 against P1–P22

**Verdict: approved with two corrections (S1, S2).** Neither changes the seam, the files or the paths. Everything else meets P1–P22 as written. That includes the judgment call to leave `/set-password` out of the checked set behind the `setPassword(` scan: P7 allows it, and I agree.

**S1. R1.3's "no path and passes" is wrong as written.** `getCurrentAuthEndpointContext()` throws when there is no endpoint context: "No auth context found…" (`@better-auth/core` 1.7.18 `dist/context/endpoint-context.mjs` lines 33–36). The wrapper must call `tryGetCurrentAuthEndpointContext()`. With no context it calls the original hash, which is what R1.3 intends.

That "no context" branch is a pass, so nothing of ours may hash a new password outside an endpoint. Extend R1.2's source scan: besides `setPassword(`, it fails on any `password.hash(` or `hashPassword(` call in `packages/**` and `apps/**` source, tests excluded. Test helpers that seed `PW` live in tests, so they are unaffected.

**S2. R1.3's P10 claim does not hold for our options, but P10 does.** `sign-up.mjs` line 200 (hash on an existing address) runs only when `shouldReturnGenericDuplicateResponse` is set. That needs `requireEmailVerification` or `autoSignIn: false` (`sign-up.mjs` line 155). `options.ts` sets neither. So for an existing address the library answers `USER_ALREADY_EXISTS` before any hash, whatever the password.

- That answer already tells the caller the address has an account. It needs a live invitation for that address, because our before-hook refuses every other case identically. It does not depend on the password.
- So the list adds no new signal, and P10 holds. P10's twin test changes:
  - an existing address gets the same answer with a listed password as with an unlisted one;
  - a new address with a listed password gets `PASSWORD_TOO_COMMON`, and the invitation stays unclaimed.
- The amended P10 is in `seceng-conditions.md`.

## gitleaks exemption (P4)

**Ruled: not a secret; one fingerprint added to `.gitleaksignore`.** The finding is `c9dc4296deebf1ea0bb11165a6bbd1dea5169c5b:packages/auth/src/common-password.ts:generic-api-key:23`.

- The flagged value is `COMMON_PASSWORDS_SHA256`. It equals `shasum -a 256 packages/auth/data/common-passwords.txt` (`7b793985…908b`), the checksum of a public list. Anyone can recompute it, and it opens nothing.
- It enters history once (`git log -S` over `origin/main..HEAD` finds only c9dc4296).
- `gitleaks git --log-opts=origin/main..HEAD` found exactly this one finding before the entry, and none after it. The list file scanned clean.
- No history rewrite.
