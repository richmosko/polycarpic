# Password minimum length: 8, 10, 12 or 15?

Analysis for a decision. Author: seceng. Date: 2026-11-28. Question from the Principal: is the 12-character minimum (O17 in `seceng-conditions.md`) excessive, would 10 do, and what does "within reach of attack" mean?

## Summary

1. **10 is acceptable.** The stored hash is slow (scrypt, about 70 ms per guess here). Cracking one randomly made 10-character password costs millions of dollars or more, so 10 against 12 makes no practical difference.
2. My earlier ruling overstated the case. "8 is within reach" is true only for short passwords drawn from a small set of characters, and for human-chosen ones. It gave no numbers, and 12 is not what protects users.
3. What decides real risk is the human-chosen password. About 1 in 11 human passwords falls in the first million guesses, which costs about 4 cents per account offline. A length minimum of 8 to 12 barely changes that (Shay et al. 2016). A check against a list of common and breached passwords does.
4. Two gaps matter more than the length. There is no blocklist (NIST requires one). There is no limit on wrong passwords per account: the only limit is 5 a minute per IP address (NIST requires at most 100 consecutive failures per account).
5. Recommendation: **10 for everyone, plus a blocklist check on every password set, plus a per-account limit on wrong passwords.** Viewers without a second step would sit below NIST's 15 for password-only accounts; that is a risk for the Principal to accept, or viewers can be nudged to add a second step.

The number that most drives the answer: **about 3,600 guesses per second per high-end GPU against our hash (estimate), or about $39 per billion guesses.**

---

## 1. "Within reach of attack", defined

Two separate attacks. Each needs something different in the attacker's hands first.

### 1(a) Online guessing: typing passwords at our sign-in page

**What the attacker needs:** the account's email address, and network access to the sign-in page. Nothing else.

**What we built (read from code):**

- `packages/auth/src/options.ts` line 20: `LIMITED` includes `/sign-in/email`. Line 21 sets each limited path to `{ window: 60, max: 5 }`: 5 requests a minute per client IP address and path.
- SECURITY C-04: the limit is keyed on IP and path only. "A per-email sign-in limit is not built." IPv6 addresses are grouped by /64 (`options.ts`, `ipv6Subnet: 64`).
- There is no lock on wrong passwords. The only lockout in the code is the second-step lock (C-88; `packages/auth/src/lock-band.ts`), which counts wrong codes, not wrong passwords.

**Guesses per day:**

- One IP address: 5 a minute × 60 × 24 = **7,200 guesses a day**.
- A botnet or a pool of proxies with 1,000 addresses: 7.2 million a day. With IPv6, one /48 network holds 65,536 /64 groups, so one rented server block can act as tens of thousands of addresses.
- The ceiling is then the server itself (estimate). Each wrong guess costs our box one scrypt run, about 70 ms of one core (measured below). The staging box is a 4-vCPU Hetzner cx33, so it manages roughly 40 to 60 checks a second, or about 3.5 to 5 million a day. That figure is scaled from this Mac's speed and the box's core count; the box's per-core speed was not measured, so it could be off by a factor of two either way. At that rate the box is also down for everyone, which would be noticed.

**Threshold for online:** an account is within reach if a likely password falls inside what a botnet can send before anyone notices, say a week: 7,200 × 1,000 × 7 ≈ 50 million guesses (estimate of attacker scale).

### 1(b) Offline cracking of stolen password hashes

**What the attacker needs:** a copy of the `account` table, where each password is stored as a salted hash. Ways to get it:

- **A database compromise:** the operator's superuser, the `poly_backup` login (REPLICATION, BYPASSRLS, reads every row; SECURITY T-89, C-79), or code execution in the sign-in service, which reads that table to check passwords.
- **Root on the box.** The disk is LUKS-encrypted (C-72), but a running box has it unlocked.
- **A backup.** Backups are encrypted on the box to an age public key; the private key is on no box and the operator holds it. The read key for the B2 bucket is also off the box (C-73). A stolen bucket object alone is unreadable. A restored copy on the operator's own machine, during a restore or the monthly drill, is readable.

**The hash in use (read from the installed library):**

- `better-auth` 1.7.18, `dist/crypto/password.mjs` lines 1 and 9: re-exports `hashPassword` from `@better-auth/utils/password`.
- `@better-auth/utils` 0.5.1, `dist/password.node.mjs` lines 3 to 8: **scrypt with N = 16384, r = 16, p = 1**, 64-byte output, a random 16-byte salt per password (line 23). Each guess needs 128 × N × r = **32 MiB** of memory.
- We do not override it: `options.ts` sets no `emailAndPassword.password.hash` or `verify` (grep of `packages/auth/src`).

The per-password salt matters: the attacker has to crack each account on its own. A cost below is **per account**.

**Measured on this machine** (Apple M1 Max, 10 cores, Node 26.13.1; script at the scratchpad, run twice):

| Run | Result |
|---|---|
| one hash at a time | 67.5 to 69.3 ms per hash |
| 400 hashes in parallel, 10 threads | 116.5 hashes a second |

**Attacker speed (cited, then scaled):**

- Public benchmark: hashcat 6.2.6 on one RTX 4090, mode 8900 (scrypt, N = 16384, r = 8, p = 1): **7,126 hashes a second** (Chick3nman's benchmark gist, 14 Oct 2022, https://gist.github.com/Chick3nman/32e662a5bb63bc4f51b847bb422222fd).
- Our r is 16, not 8. scrypt's work and memory both grow in proportion to N × r, so one guess costs twice as much: 7,126 ÷ 2 ≈ **3,563 guesses a second per GPU (estimate)**. How it could be wrong: the 32 MiB per guess may fit fewer parallel guesses into the card's 24 GB, which only makes it slower; a newer card (RTX 5090) is perhaps 1.5 to 2 times faster (estimate). As a sanity check, 3,563 is about 30 times this Mac's 116, which is plausible for a top GPU against a laptop CPU.
- Rental price: an RTX 4090 on Vast.ai has a floor of $0.27 and a median of $0.50 per GPU-hour (Markaicode review of Vast.ai pricing, 16 Nov 2026, https://markaicode.com/pricing/vast-ai-pricing/). I use $0.50.
- So: 3,563 × 3,600 = 12.8 million guesses per GPU-hour, and $0.50 ÷ 12.8 million = **$3.9 × 10⁻⁸ per guess, or about $39 per billion guesses**. A thousand rented GPUs go a thousand times faster at the same total cost.

**Threshold for offline:** expected cost to crack one chosen account, on rented GPUs:

- **Within reach (targeted): under $100,000.** This is a wealth-management app, so a household could be singled out. A criminal group that expects access to a family's email and bank logins could spend that much. Above it, phishing, malware on a laptop, or a fake support call costs less and works better.
- **Within reach (mass): under $100 per account.** That is what pays when an attacker cracks a whole dump to try the passwords on other sites.
- **Out of reach:** above $10 million per account. Every random password of 10 or more characters in the table below is above that by a wide margin, so the threshold's exact level does not change the answer.

"Expected cost" is half the search space, because on average the right password turns up halfway through.

---

## 2. The table the decision needs

### Offline cracking, per account (attack 1(b))

Arithmetic: search space = (characters in set)^length. Expected cost = search space ÷ 2 × $3.9 × 10⁻⁸. GPU-years = search space ÷ 2 ÷ 3,563 ÷ 31.5 million seconds.

**Uniformly random from the 95 printable characters** (what a password manager makes):

| Length | Search space | Expected cost | One GPU | Verdict |
|---|---|---|---|---|
| 8 | 6.6 × 10¹⁵ | $130 million | 29,500 years | out of reach |
| 10 | 6.0 × 10¹⁹ | $1.2 trillion | 270 million years | out of reach |
| 12 | 5.4 × 10²³ | $10¹⁶ | 2.4 × 10¹² years | out of reach |
| 15 | 4.6 × 10²⁹ | $10²² | 2 × 10¹⁸ years | out of reach |

**Uniformly random lowercase letters and digits** (36 characters):

| Length | Search space | Expected cost | One GPU | Verdict |
|---|---|---|---|---|
| 8 | 2.8 × 10¹² | $55,000 | 12.6 years | **within targeted reach** |
| 10 | 3.7 × 10¹⁵ | $71 million | 16,300 years | out of reach |
| 12 | 4.7 × 10¹⁸ | $92 billion | 21 million years | out of reach |
| 15 | 2.2 × 10²³ | $4 × 10¹⁵ | 10¹² years | out of reach |

**Human-chosen passwords.** Search-space arithmetic does not apply: people pick predictable passwords, and cracking tools try the likely ones first. The best measurement I found is Shay et al., "Designing Password Policies for Strength and Usability", ACM Transactions on Information and System Security, December 2016 (Carnegie Mellon; about 13,751 passwords in study I, collected April to June 2013). Their Table I gives the share of passwords guessed by a state-of-the-art guesser after 10⁶ and 10¹⁴ guesses:

| Policy in the study | Guessed by 10⁶ | Guessed by 10¹⁴ |
|---|---|---|
| comp8: 8 characters, all four character types, dictionary check | 2.2% | 50.1% |
| basic12: at least 12 characters, nothing else | 9.1% | 52.0% |
| basic16: at least 16 characters | 7.9% | 29.7% |
| 3class12: 12 characters, three of four character types | 3.2% | 36.8% |

Against our hash those guess counts cost, per account: 10⁶ guesses = **$0.04** (5 GPU-minutes); 10¹⁰ = $390; 10¹⁴ = **$3.9 million**.

What this means:

- **A 12-character minimum alone left 9.1% of passwords guessable for 4 cents each.** Those are passwords like `passwordpassword` and `123456789012`. The study does not test a 10-character minimum; I expect it to sit between basic12 and an 8-character rule (estimate). No length minimum in the 8-to-12 range removes this cheap tail.
- At the high end, a 12-character minimum alone did no better than the 8-character complex rule (52.0% against 50.1% by 10¹⁴ guesses). So length 12 did not buy much against a $4-million-per-account attacker either.
- What does work on the cheap tail is refusing common and breached passwords. In the same paper's second study, a blocklist requirement "succeeded in leading users to create significantly stronger passwords" without hurting recall (section 1 of the paper).
- Under the thresholds above: the ~9% of human passwords in the first million guesses are within **mass** reach at any minimum length; roughly half are within **targeted** reach only at around $4 million each, which is beyond the $100,000 line.

### Online guessing (attack 1(a))

At 7,200 guesses a day per IP address:

| Password kind | 8 | 10 | 12 |
|---|---|---|---|
| Random, 36 characters, 1,000 IP addresses | 537 years | 700,000 years | 900 million years |
| Random, 95 characters | longer still: out of reach at every length | | |
| Human-chosen, the 9% in the first 10⁶ guesses | 139 days from one IP address; **3.3 hours** from 1,000 | same | same |

Online, length makes no difference to the real risk. A weak human password falls to a botnet in hours at any minimum length, because nothing limits wrong guesses per account. What protects owners and managers there is the second step (C-03): the password alone does not sign them in.

---

## 3. How likely is the edge case

**Who can realistically get the hashes**, for one self-hosted box serving one household with invite-only sign-up:

- Someone with root on the box or code execution in the sign-in service. That needs an exploited bug in our code, a dependency, Caddy or the OS, or a stolen operator credential (T-88).
- Someone who steals a decrypted backup from the operator's machine after a restore or a drill.
- A stolen encrypted backup alone gives nothing without the age private key.

**What they already hold at that point:** the whole database. That is the household's finances, every entity, every transaction, and the session tokens (stored in the clear, R-12). So cracking a password adds little *inside* the app at the moment of theft. What it adds:

1. **Reuse on other sites.** If a member uses the same password for their email, the attacker can reset everything else they own, including bank logins. For a wealth-management user this is the real prize, and the only one that makes cracking worth paying for.
2. **Access after the hole is closed.** After a restore or a patch, an attacker with a cracked password can still sign in, unless everyone resets their password. The hash in a 35-day backup stays crackable for as long as the person keeps that password.
3. **Acting as the member** inside the app, with their name in the audit trail.

**What a cracked password gives:**

- **Owner or manager** (second step required, C-03): nothing in the app by itself. The attacker also needs the TOTP device, a backup code or a passkey. The password is still worth cracking for reuse elsewhere.
- **Viewer without a second step:** full read access to every entity shared with them, that is, a household's finances, for as long as the password stands.

**Verdict on likelihood:** the hash theft is a low-likelihood event (the same "L" rating as T-61 and T-89). It is not negligible, though: it is the event every backup and box control exists for, and reuse makes its damage reach past this app. The Principal's instinct is right on length: 10 versus 12 is the edge case. The cheap tail of common passwords is not an edge case: it is about 1 in 11 human passwords.

---

## 4. What the published guidance says

**NIST SP 800-63B-4**, *Digital Identity Guidelines: Authentication and Authenticator Management*, final, published July 2025 (CSRC record, https://csrc.nist.gov/pubs/sp/800/63/b/4/final; text read at https://pages.nist.gov/800-63-4/sp800-63b.html, section 3.1.1.2). My fetch tool returns excerpts, so the quotes below are exact phrases with gaps marked:

- Single-factor: "Verifiers and CSPs SHALL require passwords that are used as a single-factor authentication mechanism … to be a minimum of 15 characters in length."
- With a second factor: "Verifiers and CSPs MAY allow passwords that are only used as part of multi-factor authentication processes to be shorter … SHALL require them to be a minimum of eight characters in length."
- Blocklist: "verifiers SHALL compare the prospective secret against a blocklist … known commonly used, expected, or compromised passwords."
- Composition: "Verifiers and CSPs SHALL NOT impose other composition rules".
- Maximum: "SHOULD permit a maximum password length of at least 64 characters." (We allow 128.)
- Rate limit: "Verifiers SHALL implement a rate-limiting mechanism that effectively limits the number of failed authentication attempts that can be made on the subscriber account", and section 3.2.2: limit consecutive failures on one account "to no more than 100".

**OWASP ASVS 5.0**, V6 Authentication (read from the ASVS repository's `5.0/en/0x15-V6-Authentication.md`, master branch, 2026-11-28):

- 6.2.1 (level 1): "passwords are at least 8 characters in length although a minimum of 15 characters is strongly recommended".
- 6.2.4 (level 1): passwords are "checked against an available set of, at least, the top 3000 passwords which match the application's password policy".
- 6.2.12 (level 2): "passwords submitted during account registration or password changes are checked against a set of breached passwords".
- 6.3.1 (level 1): "controls to prevent attacks such as credential stuffing and password brute force".

**Where we stand against them**, as built:

| Requirement | Built? |
|---|---|
| 8 minimum with a second factor (NIST) | yes (12) |
| 15 minimum for password-only accounts (NIST) | **no**: viewers without a second step have 12 |
| Blocklist on set (NIST SHALL; ASVS 6.2.4 level 1) | **no** |
| No composition rules | yes |
| At most 100 consecutive failures per account (NIST SHALL) | **no**: per-IP only |

At 12 we already miss the NIST single-factor number. The blocklist and the per-account limit are both SHALLs that we miss at every length.

---

## 5. Options

The tests that pin 12 (from the POLY-88 gate record, rows 12 and 17):

- `packages/auth/src/options.test.ts` line 124: expects `[12, 128]`.
- `tests/db/provider-routes.test.ts` lines 123 to 173: 11 refused and 12 accepted on `/sign-up/email`, `/reset-password` and `/change-password`, and a shorter old password still signs in.
- `apps/web/src/auth-pages-137.test.ts` line 72: the reset page says "Use at least 12 characters."
- Copy: `apps/web/src/routes/sign-up/+page.svelte` line 223 (`minlength={12}`, "At least 12 characters"), `apps/web/src/routes/sign-in/reset/+page.svelte` line 44, DESIGN's copy, SECURITY O17's text.

| Option | Residual risk (section 1 terms) | Cost to users | Change needed |
|---|---|---|---|
| **A. 12 as built** | Random passwords: out of reach. Human: ~9% within mass reach (4 cents each). Online: weak passwords fall in hours to a botnet; owners and managers are saved by the second step, viewers are not. Misses NIST 15 for viewers and the blocklist. | Longest to type on a phone. | None. |
| **B. 10 for everyone** | Random 10: out of reach ($71 million for the weakest set). Human: about the same as A (estimate: a slightly larger cheap tail). Same gaps as A. | Two fewer characters. | One number in `options.ts`; the three tests above and the copy move 12 → 10 and 11 → 9. Small. |
| **C. 10 with a second step, 15 without** (the NIST shape) | Meets NIST's numbers. Viewers' passwords are the longest, which helps the accounts that rely on the password alone. | Viewers type 15, or add a second step. | BetterAuth has one global minimum. Needs our own before-hook on the three set paths that knows the account's role and second step; a rule for a viewer who adds a second step and then removes it; tests for each. Medium, and a new seam to get wrong. |
| **D. 10 plus the breached-password check** (`haveIBeenPwned` plugin) | Removes most of the cheap tail: passwords known from breaches are refused. Meets the NIST blocklist and ASVS 6.2.12. Online guessing of common passwords mostly stops paying. | A refused password now and then, with a clear message. | Add the plugin; it wraps the library's `hash` on the set paths (`dist/plugins/haveibeenpwned/index.mjs` lines 50 to 74). Tests for refusal and for the outage case. Small. |

**About option D's costs**, read from the plugin source (lines 28 to 43):

- **Privacy:** it sends the first 5 hex characters of the password's SHA-1 to `api.pwnedpasswords.com`, with padding on. The service learns that someone set a password at that time from our server's IP address. It learns 20 bits of the hash: which of about a million buckets the password falls in. Each bucket holds hundreds of known breached passwords and countless unknown ones, so the service does not learn the password.
- **Availability:** it fails closed. If the service cannot be reached, sign-up, reset and change answer 500 "Failed to check password". Nobody is locked out of signing in, but nobody can set a password during an outage.
- The sign-in service already calls Google, GitHub and the mail provider. I found no outbound allowlist for it in SECURITY or INFRA by grep (unmeasured), so one more host is not a new kind of exposure.
- An alternative with no outside call: a bundled list of the most common passwords (for example the top 100,000), checked locally. It covers ASVS 6.2.4 and most of the cheap tail, and has no privacy or outage cost. It misses rarer breached passwords.

**Separate from length, and missing under every option:** a per-account limit on wrong passwords (NIST: at most 100 consecutive failures, then disable that authenticator). C-04 records it as not built. This should be its own issue; it is what stops a botnet from working through the common-password tail.

### Recommendation

**Option D with 10 characters, plus a per-account wrong-password limit as a separate issue.**

- **The Principal's 10 is acceptable.** Against our scrypt settings, every random 10-character password costs at least $71 million to crack, and human passwords crack about the same at 10 as at 12. 10 is acceptable without conditions *relative to 12*: nothing in this analysis makes 12 materially safer.
- What 10 does **not** fix, and 12 did not fix either: common passwords. The blocklist is the control that addresses them. I recommend it alongside the change to 10, whichever list is used. If the Principal prefers no outside call, use the bundled local list.
- Viewers without a second step stay below NIST's 15 for password-only accounts, at 10 as at 12. I do not recommend option C's extra code for a one-household app. That gap goes in Open Risks with the Principal as approver, and the viewer invite page can suggest a second step.
- **My earlier ruling overstated the case.** "8 characters is within reach of a stolen-hash attack, 12 is not" gave no numbers. With our hash, 8 is within reach only for random passwords from a small set of characters ($55,000 for lowercase and digits) and for weak human ones. Choosing 12 bought little over 10. The two missing controls, the blocklist and the per-account limit, matter more than the length, and the ruling did not name them.

### How these numbers could be wrong

- The GPU speed is a 2022 benchmark scaled by r. A newer card or a better kernel could be 2 to 3 times faster. Every random row at 10 or more characters is a million times or more above the threshold, so no factor of that size changes a verdict. The one row near a line, 8 random lowercase and digits at $55,000, could drop to about $20,000; it is within targeted reach either way.
- Human-password shares come from a 2013 study of research participants, who may choose differently from real members protecting real money. Real cracking tools and wordlists have improved since, so the cheap tail is more likely larger than 9% than smaller.
- The server-side ceiling for online guessing is scaled, not measured on the box.
