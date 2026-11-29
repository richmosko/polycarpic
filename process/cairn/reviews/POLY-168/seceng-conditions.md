# POLY-168 — seceng conditions (before the ruling)

Author: seceng. Date: 2026-11-29. Inputs: the Principal's decision (`process/DECISIONS.md`, "2026-11-29 — Password minimum is 10, with a bundled common-password list"), `process/cairn/reviews/POLY-88/password-length-analysis.md`, POLY-88 condition O17, better-auth 1.7.18 as installed (code-read below), and NIST SP 800-63B-4 §3.1.1.2 (read 2026-11-29 at https://pages.nist.gov/800-63-4/sp800-63b.html).

Each condition is numbered **P1…P22**. The ruling cites them by number; the build review checks every one (P22).

## The list

**P1. Source.** SecLists, `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt`, at SecLists commit `c205c36a445bff37f8e58a9ec829105cd4975c58` (the last commit to touch that file, 2025-05-08). This is Mark Burnett's 2015 "ten million passwords" set, ordered from most to least common, top 1,000,000.

- Measured: 1,000,000 lines, 8,557,632 bytes, LF line ends (no CR), SHA-256 `424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51`.

**P2. Why the top million and not the top 100,000 (this differs from what the Principal was told).** The Principal was told "roughly 100,000 entries before filtering". Measured: the top 100,000 of the same set holds only **2,343** entries of 10 or more characters. OWASP ASVS 5.0 6.2.4 asks for at least the top 3,000 passwords *that meet our policy*, so it fails that floor. The 3,000th entry of 10 or more characters sits at rank 117,320 of the million list. The top million filtered to 10 or more characters gives **118,544** entries, **117,572** distinct after the matching rule (P5). That is close to the "about 100,000" the Principal heard, but it is the count *after* filtering, not before. The file shipped is about 1.6 MB. The lead should tell the Principal this in one line; it changes no cost and no behaviour they chose.

**P3. Licence.** SecLists is MIT (`LICENSE` at the pinned commit: "Copyright (c) 2018 Daniel Miessler", SHA-256 `3dbdc93d5f8829de0941744841730a09c106d0732e5ae0e98ca1d77be7ded66c`). MIT allows redistribution if the copyright and permission notice ship with the copy.

- So the image must carry the SecLists `LICENSE` text next to the list, or in a third-party notices file shipped in the image. The repo copy carries it too.
- Upstream: Burnett said he released the set to the public domain (TechCrunch, 10 Feb 2015, quoting him). The Apache Software Foundation ships a SecLists top-100,000 copy under the SecLists MIT licence in Apache Traffic Control (commit "Update invalid_passwords.txt license to MIT"), which is precedent that the MIT grant is accepted for redistribution.
- **Not used:** the NCSC / Have I Been Pwned top 100,000 (`100k-most-used-passwords-NCSC.txt`). I found no licence statement for that file, so it is not shipped unless one is found and recorded.

**P4. Fetch, pin and generate.** The list is produced by a tracked generator script, never by hand and never at image build time.

- The script downloads the P1 file at the pinned commit, refuses to continue unless its SHA-256 equals P1's, applies P5's rule to every line, keeps entries whose normalised length is 10 to 128, removes duplicates, sorts, and writes one entry per line with LF ends.
- The generated file is committed, with its own SHA-256 and entry count stated in the script or a sibling file.
- A unit test reads the committed file and asserts its SHA-256 and its count (117,572 expected, or whatever the generator pins if the normalisation differs from my measurement; the builder reports the number and I check it).
- The image build copies the committed file. No network fetch during `docker build`.
- A short context list joins it through the same generator: the service's own name and its obvious variants (`polycarpic` and a handful like `polycarpic1`, `polycarpic123`, `polycarpic!`, `polycarpic2026`), kept to those of 10 or more characters. NIST §3.1.1.2 names context-specific words, "such as the name of the service", as blocklist content.
- gitleaks runs on the committed file before the push. If it flags entries, bring each finding to me; a path exemption for that one generated, checksum-pinned file is acceptable if I rule it, never a history rewrite.

## The matching rule

**P5. Normalise, then compare the whole value.** For the list and for each candidate, the same function: `s.normalize('NFKC').trim().toLowerCase()`.

- **Whole value only.** NIST: "The entire password SHALL be subject to comparison, not substrings or words that might be contained therein." No substring, prefix or edit-distance match.
- **Case.** NIST does not address case in blocklist matching. I rule case-insensitive: cracking tools try case variants of common passwords first, so `Password1234` is as weak as `password1234`. `toLowerCase()`, not `toLocaleLowerCase()` (locale must not change the result).
- **Surrounding whitespace.** Trimmed for the comparison. NIST allows removing leading and trailing whitespace as typing tolerance; here it stops `password12 ` slipping past the list. Inner spaces are kept.
- **Unicode.** NIST §3.1.1.2 says verifiers SHOULD apply NFC before hashing. For the *comparison* I rule NFKC, which folds more (full-width digits to ASCII digits, ligatures), so look-alike variants of a listed password are refused too. This is the comparison only.
- **What is hashed does not change.** The stored hash is still of the password exactly as typed. Changing what is hashed would need its own decision (P20).

**P6. Our own minimum: 10 Unicode code points, after trimming.** On the P7 paths our check counts the code points of the trimmed password as typed (`[...s.trim()].length`, before NFKC) and refuses fewer than 10 as too short (`PASSWORD_TOO_SHORT`, the same message as any short password).

- This meets NIST §3.1.1.2: "Each Unicode code point SHALL be counted as a single character when evaluating password length." So 5 emoji (10 UTF-16 units) are refused; 10 emoji are accepted unless listed.
- It also stops `123456789 ` passing the length rule and missing the list, because the list holds only entries of 10 or more.
- The library's `minPasswordLength: 10` (UTF-16 units) stays underneath. It is never stricter: 10 code points are always at least 10 units.
- The maximum stays 128 as the library counts it (UTF-16 units), so at least 64 code points always fit, which is NIST's SHOULD.
- The page's `minlength` counts UTF-16 units and may let 5 emoji through to the server, which refuses them. The server is the control; no page change is needed for this.

## Where it runs

**P7. Paths.** The check runs on `/sign-up/email`, `/reset-password` and `/change-password`, in the sign-in service, on the server. The page may give early help but is not the control. These are the only set paths reachable over HTTP:

- `/set-password` exists in better-auth 1.7.18 but is `createAuthEndpoint.serverOnly` (`api/routes/update-user.mjs` line 194). better-call's router skips server-only endpoints (`router.mjs` line 22).
- It is not in our route map (`packages/auth/src/route-policy.ts`), so the handle answers 404.
- No code in `packages` or `apps` calls `auth.api.setPassword` (grep at the branch head).
- The ruling may add `/set-password` to the checked set as a guard for a future server call; that is allowed, not required. If it is added, test it through `auth.api.setPassword`.
- What is required: a test that fails if code calls `setPassword` while the checked set leaves it out.

A new route that sets a password must get the check: the route-policy shape test is extended so a route whose body carries `password` or `newPassword` and sets one fails the test unless it is in the checked set.

**P8. Never on sign-in or a verify path.** better-auth 1.7.18 calls `password.hash()` on paths that do not set a password, to even out timing: `/sign-in/email` for an unknown email or a password-less account (`api/routes/sign-in.mjs` lines 320 and 327), and `checkPassword` (`utils/password.mjs` line 63). If the check sat inside `hash()` without a path allowlist, a common password typed at sign-in would get a different refusal for an unknown email than for a known one. That would tell an attacker which addresses have accounts. The check must be keyed to the three paths of P7 only. A test asserts `/sign-in/email` with a listed password gives the same `INVALID_EMAIL_OR_PASSWORD` for a known and an unknown email.

**P9. Before hashing and before anything is written.** On a refusal nothing changes:

- sign-up: no user, no account row, the invitation unclaimed;
- reset: the reset token not spent, the old password still signs in;
- change: the stored hash unchanged, no session revoked.

The library hashes before writing on all three paths (`sign-up.mjs` 214, `password.mjs` 160 before `consumeVerificationValue`, `update-user.mjs` 168), so either a before-hook or a path-gated hash wrapper meets this. The seam is the architect's call; these invariants are not.

**P10. The list adds no signal about accounts.** Whether a password is listed must not change what a caller learns about an account.

- With our options, sign-up for an address that already has an account answers `USER_ALREADY_EXISTS` before any hash (`sign-up.mjs` line 155: no generic duplicate response without `requireEmailVerification` or `autoSignIn: false`). That needs a live invitation for that address.
- Test: an existing address gets the same answer with a listed and an unlisted password; a new address with a listed password gets `PASSWORD_TOO_COMMON` with the invitation unclaimed.

**P11. No outside call.** The check reads only the in-memory set. The module imports no HTTP client and makes no DNS or network call; the `haveIBeenPwned` plugin is not installed. A unit test asserts the module's imports.

**P12. Missing, empty or corrupt list: the service does not start.** At start, the sign-in service reads the list file, checks its SHA-256 against the pinned value, checks the entry count, and builds the set. A missing file, an empty file, a changed file or a wrong count throws, and the process exits non-zero before it listens. Tested on the built entry point (or the image) for all four cases, each shown failing to start.

**P13. Fail closed at call time too.** The check function, if ever handed an empty or unloaded set, throws (500) rather than accepting. There is no code path where "no list" means "every password passes". Shown red with the guard removed.

**P14. Only the sign-in service loads it.** The list is not in the browser bundle, not served by `web`, and not loaded by `web`, `worker` or `migrate`. A build check asserts the client bundle does not contain a known list entry.

## The refusal

**P15. Code and message.** A refusal answers 400 with our own code (for example `PASSWORD_TOO_COMMON`); the page shows wording from ux-designer.

- NIST: the verifier "SHALL provide the reason for rejection". So the message says the password is too common or too easy to guess and asks for another.
- It may say the password is on a list of common passwords. It must not echo the password, name or hint at the matching entry, give its rank, or say whether case or spaces made the match.
- It does not suggest composition rules ("add a symbol"); NIST forbids them. Suggesting a longer phrase is fine.

**P16. Timing.** A listed password is refused without running scrypt, so the refusal is faster than an accepted set. This is acceptable: the list is public, and the timing reveals only whether the typed password is on it, not anything about an account. P10 is the timing property that matters.

**P17. Logging.** The password, its normalised form, any hash or prefix of either, and the request body are never logged, on refusal or acceptance.

- A refusal may log one event code (for example `auth.password_refused_common`) and the path, nothing else.
- The thrown error carries no password-derived value in its message, cause or fields.
- A test spies on the logger across a refused set on each path and asserts no log argument contains the password or its normalised form.

## 12 to 10

**P18. Every place O17 pinned 12 moves to 10, and 11 to 9.** Read from the tree at the branch head:

- `packages/auth/src/options.ts` line 68 (`minPasswordLength: 12`) and its comment on line 67;
- `packages/auth/src/options.test.ts` line 124 (`[12, 128]`);
- `tests/db/provider-routes.test.ts` from line 125: 11 and 129 refused, 12 and 128 accepted, on `/sign-up/email`, `/reset-password`, `/change-password`;
- `apps/web/src/auth-pages-137.test.ts` lines 72 to 76 ("Use at least 12 characters.");
- `apps/web/src/routes/sign-in/reset/+page.svelte` line 44;
- `apps/web/src/routes/sign-up/+page.svelte` line 223 (`minlength={12}`, placeholder);
- `apps/web/tests/e2e/providers.spec.ts` lines 156 and 160;
- `docs/DESIGN/index.html` line 724, and the seven placeholders in `docs/DESIGN/styled-screens/sign-up.html`;
- SECURITY C-02 and §4.1 (done on this branch).

The maximum stays 128. There is no change-password page in `web` today; the route is covered by the server tests. After the build, a grep for `12 characters`, `minlength={12}`, `minlength="12"` and `[12, 128]` over `apps`, `packages`, `tests` and `docs` returns nothing.

**P19. Existing passwords are untouched.** The list and the minimum apply only when a password is set. Sign-in does not check them, and no flag, banner or forced reset is added. Test: an account whose stored password is on the list (seeded directly) still signs in.

**P20. Not changed here.** Code-point counting is closed by P6. NIST §3.1.1.2's NFC normalisation before hashing is a SHOULD we skip: the hash is of the password as typed. That is not changed in this loop.

**P21. Out of scope, still open.** The online breached-password check (POLY-155) and the per-account wrong-password limit (the analysis's section 5) are not part of this loop.

## What I check at build review

**P22.** I check, against the built sha:

1. P1–P4: the generator's pinned commit and SHA-256; the committed file's SHA-256 and count, matched by the unit test; the licence text in the repo and in the image; no fetch in the Dockerfile.
2. P5–P6: the normalise function used identically by the generator and the check. Tests for `PASSWORD1234`-style case, surrounding spaces, a full-width variant, a substring that must *not* be refused (a listed entry inside a longer unlisted password), `123456789 ` refused as too short, 5 emoji refused as too short and 10 emoji accepted (each on all three paths, the 5-emoji refusal shown red with the code-point check removed).
3. P7–P10: refusal on all three paths with nothing written; the shape test red when a set route is added unchecked; sign-in with a listed password gives identical answers for known and unknown emails; sign-up identical for new and existing emails.
4. P11–P14: no network import; start refused for missing, empty, altered and short-count lists, each shown red with the guard removed; the empty-set call-time guard shown red; no list entry in the client bundle.
5. P15–P17: the message text against P15; the logger spy test on each path.
6. P18–P19: the grep returns nothing; the seeded listed-password account signs in.
7. Every refusal test is shown red on the fault it guards, with the status, error code and message asserted, not only "it failed".
