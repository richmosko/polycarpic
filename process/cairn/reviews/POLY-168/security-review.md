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

## Build review @ 86bb2707 against P22.1–7

**Verdict: approved, no blocking finding.** I read the code and tests at 86bb2707 and ran no suites. One condition stands: qa-168 shows the reds listed below at the gate.

| P22 | Result | Where |
|---|---|---|
| 1. P1–P4 | Met. The generator pins commit `c205c36a…` and the upstream SHA-256 `424a3e03…`, refuses other bytes and uses the exported `normalise`. The output has 117,585 entries = my 117,572 + 13 context words, SHA-256 `7b793985…908b`, recomputed by me; it is pinned in `common-password.ts` and README and asserted by the unit test. `SECLISTS-LICENSE` matches the upstream SHA-256 `3dbdc93d…`. `image.sh` checks that the list and licence exist in the image. No fetch at build time; test asserted. | `packages/auth/data/*`, `common-password.test.ts` P1–P4 |
| 2. P5–P6 | Met. One `normalise` is shared by the generator, the loader's own-normalise check and the lookup. Case, spaces, full-width, locale, the whole value only, `123456789 `, and 5 emoji refused / 10 accepted on all three paths. | `common-password.ts` `refuse`; `provider-routes.test.ts` |
| 3. P7–P10 | Met. The `hash` wrapper is the only seam, keyed by `tryGetCurrentAuthEndpointContext()?.path` (S1) against `SET_PATHS`, which is derived from `setsPassword` on exactly three routes. The route-policy shape test, the library hash-site table (13 rows; `/set-password` is server-only and unmounted) and our own source scan (S1) each fail on drift. P8 holds for known, unknown and password-less sign-in; P10 is the restated twin (S2); P9 nothing is written on any path. | `route-policy.ts`, `common-password-sites.json`, tests |
| 4. P11–P14 | Met. The import list is asserted. The start load comes before the pool for missing, empty, altered and short lists, with a control. `check-config` is `runCheckConfig || checkCommonPasswordList`. The P13 throw. `web` imports only `@poly/auth/web`, which reaches no list code; the source test covers web, worker and migrate. The image greps the web build for an entry, with a control. | `apps/auth/src/main.ts`, `common-password-start.test.ts`, `infra/ci/image.sh` |
| 5. P15–P17 | Met. 400 `PASSWORD_TOO_COMMON`, with code and message asserted. The page line (`messages.ts`) gives the reason, echoes nothing, names no entry and sets no composition rule. A refusal logs `auth.password_refused_common` with `{ route }` only. The logger and console spy is on each path. A refusal never runs scrypt, and what is stored is the password as typed. | `common-password.ts`, `messages.ts`, `provider-routes.test.ts` |
| 6. P18–P19 | Met. The grep for `12 characters`, `minlength={12}`, `minlength="12"`, `[12, 128]` and `least 12` over `apps`, `packages`, `tests` and `docs` finds no password rule; it hits only the 512-character browser cut. A seeded listed password still signs in, and so does a short one. | grep at 86bb2707; `provider-routes.test.ts` |
| 7. Reds | Every new test carries a `[red if: …]` fault; refusals assert status, code and message. Shown red at the gate: see below. | qa-168 |

**Findings, by severity.**

1. **Low: the library hash-site scan sees only `password.hash(` and `password?.hash(`.** A future better-auth that calls hash another way, for example destructured or bracketed, would not appear as a new site. Accepted for now: `@better-auth/core` and `better-auth` are exact pins, and `dist-enumeration.test.ts` forces a review at every bump. Whoever does the bump re-reads the set paths. No change.
2. **Info: `deps.commonPasswordsPath` reaches only the start-time load.** The running check always uses the bundled list (`options.ts`). This is the safe direction, because a development path cannot weaken the check. It is development-only and refused elsewhere (tested). No change.

**Reds I want shown at the gate (qa-168), each with the named fault in place:**

- P8 sign-in sameness, with the `SET_PATHS` key removed so every hash is checked;
- P13, with the empty-set guard removed;
- P12, each of the four bad lists, with the start-time load removed;
- the 5-emoji refusal, with the code-point check removed;
- P17, with the password added to the log event's fields;
- the S1 source scan, with a planted `password.hash(` in a non-test file;
- P9 on `/reset-password`, with the wrapper off: the listed password is accepted and the token spent, so the test is red.

## Gate @ 07c9a695 (tested sha 085979b0)

**My reds are shown as asked.** `gate.md` shows each one red:

- P8, with the path key removed;
- P13;
- P12, all four lists, both in the tree and in the built image;
- the 5-emoji refusal;
- P17;
- the S1 own-source scan;
- P9 on `/reset-password`: the listed password answers 200 and spends the token.

**Ruling on gate.md's "not isolated" line: accepted as is; no new test required.** For P12 the digest check is the effective guard, and the empty, count and own-normalise checks are untested backstops.

- A file passes the SHA-256 pin only if it is byte-for-byte the committed file. The unit test proves that file is non-empty, holds exactly 117,585 entries and is sorted, unique and self-normalised. So no file that passes the digest can trip the other three; they are unreachable by construction.
- Removing the digest check is shown red ("one entry altered" loads).
- The one way past the pin is to change the file and the pinned constant together. That is a reviewed commit, and the committed-file unit test checks it in CI.
- Reaching the backstops in a test would need a way to give the loader a different expected digest. That is the very option P12 must not have, so I do not want one added.

POLY-168b is done; it can close at this commit.

## Auth memory headroom (deploy-real red)

Input: backend-168's measurements (hand-off `2026-11-29-backend-168-auth-memory.md`, not tracked). They are one run each, on arm64, against a stand-in with no pool or listener, so every figure is an estimate. The compose files say `auth` has `mem_limit: 192m` on staging and `256m` on prod, and `restart: unless-stopped`.

**1. Merge: yes, with only the helper fix.**

- The red is the test helper's second auth process sharing the 192 MiB container. A helper that calls the library's `hashPassword` directly fixes it and changes no product code.
- The crash at four hashes at once exists on `main` already. This branch takes about 3 to 15 MiB more and does not create that crash.
- The list path also saves memory: a listed password is refused before scrypt runs.
- What the branch does do: on staging, the margin at three hashes at once falls from about 24 MiB to about 8 (estimate). The real service, with its pool and listener, may already have no margin left there. Staging alone is exposed, and Docker restarts the container.
- So the merge is acceptable only if the new issue below is next work, and done before any production deployment.

**2. The existing issue: Medium. Anyone online can repeatedly knock out sign-in. Nothing leaks.**

- **Attack.** Four sign-in requests at the same moment, from one IP address, unauthenticated, with any email. An unknown email still runs scrypt (the timing hash), and a known one runs it in `verify`. The limit of 5 a minute per IP lets 4 through.
- **Effect.** The auth container is killed for running out of memory (it holds no more than about 3 hashes on staging). Docker restarts it, so sign-in, sign-up and reset fail for everyone for a few seconds. Requests in flight fail, and the attacker can repeat this every minute from each address.
- **Estimate.** Prod's 256m probably survives 4 at once, because libuv runs no more than 4 (unmeasured), but the margin is thin.
- **Not affected.** No data leaks and no check is bypassed.

**Remedy for the new issue:**

- **a. A cap on scrypt work in the process.** One semaphore around both `password.hash` and `password.verify` in `packages/auth`. The hash wrapper is already ours; `verify` gets the same wrapper. The cap is 2 at once. The wait queue is bounded (32, estimate), and a request beyond it gets 503 with no hash run. A request that has waited past a deadline (2 s, estimate) also gets 503. This bounds memory whatever the traffic.
  - Tests: a burst of N parallel sign-ins never has more than 2 scrypt runs active, shown red with the cap removed; and the queue overflow answers 503.
- **b. `UV_THREADPOOL_SIZE`: not the remedy.**
  - It caps every libuv job (file reads, `dns.lookup`, crypto), not only scrypt.
  - Its queue is unbounded, so a burst becomes an unbounded wait instead of a refusal.
  - It may be set as well, but it does not replace (a).
- **c. The memory limit is chosen by measurement, not raised blindly.** Measure on amd64 (CI), with the real service (pool and listener). `mem_limit` must leave at least 32 MiB spare at the cap from (a), on staging and on prod. A CI check that runs the burst against the image under each compose limit keeps it true.
- **d. Make the crash visible.** An out-of-memory kill or restart of `auth` raises the existing service-down alert (devops: confirm it does).
- **e. The per-account wrong-password limit stays its own issue** (it is in the length analysis, section 5). It addresses guessing, not this crash.
