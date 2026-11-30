---
id: POLY-169
title: Passkey sign-in, second step for all
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: backend-lead
labels: [auth, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/172
created: 2026-11-29
updated: 2026-11-30
---

The Principal's decisions of 2026-11-29 (`process/DECISIONS.md`): every account needs a second step, viewers included; a passkey can be the whole sign-in; signing in offers passkey set-up; a session ends after one day without use. User-facing pages go design-first: ux-designer styles the sign-in button, the set-up offer and the viewer invitation wording before the build.

## Acceptance criteria

- [x] An invitee to someone else's entity as viewer holds no membership on it until they have a second step: the invitation stays claimed and pending, they keep their own account with no forced set-up, and they are seated in the transaction that enrols their first method. A viewer already seated who has no second step (after an operator reset) is sent to the set-up page from every page, and gets through after enrolling; a user with only their own unshared Person is not sent there. The same holds after a Google or GitHub sign-up or sign-in. — `tests/db/second-step-gates` "A2: a viewer invitation waits for the second step" (P1 to P5) and V1; `tests/db/provider-signup` "POLY-169 A2"; `viewer-gate.spec` V3 (password, Google, GitHub; own Person and pending claim open); getting through: `viewer-gate.spec` "AC 1: a seated viewer whose second step the operator reset"
- [x] A viewer cannot remove their last second-step method. — `tests/db/last-method-guard` "POLY-169 V4"
- [x] The sign-in page has a "Sign in with a passkey" button. A registered passkey of any type signs the person in with no password and no further step; the session counts as having passed the second step. — `tests/db/auth-route-policy` "AC 3: a verified assertion signs its owner in"; `sign-in-passkey.spec` (internal and USB authenticators, `/dashboard` 200)
- [x] A hardware key registered through our set-up works with that button without typing an address first (seceng rules the registration options; existing keys that cannot are named in the ruling). — `tests/db/auth-route-policy` K1, K2, K3, "B1, K6"; `sign-in-passkey.spec` "a usb ctap2 resident-key authenticator signs in with no address typed" (virtual); existing keys: `seceng-conditions.md` K7
- [x] The passkey button tells an unknown passkey, a cancelled prompt and a held method apart only as far as the ruling allows, and does not say whether an account exists. — `tests/db/auth-route-policy` B3, B4 and "the sign-in's fault list"; `sign-in-passkey.spec` B2, "B3, B4 as the page shows them", A5.6
- [x] After a sign-in on a device that used no passkey, the person is offered passkey set-up without visiting Settings. seceng rules which proofs that offer needs for a first method and for an added one; a password alone never enrols a first method. — `passkey-offer.spec` (the offer, Not now, O1, O3); `tests/db/second-step-flow` "POLY-169: a password alone never enrols a first method" (O2, with its planted fault)
- [x] A session with no request for one day is refused; a session in daily use stays signed in up to the 30-day absolute limit, which is shown by a test. "Use" is any request that carries the session; no page keeps a session alive by itself, and a test pins that. — `tests/db/enter-session-slide` "AC7" (both), I3, I5; `keepalive.spec` I6; `apps/web/src/keepalive-source.test`
- [x] The viewer invitation says a second step will be asked for before the invitee accepts. — `sign-up.spec` "A5: a password sign-up with an entity invitation … after saying what follows"; `providers.spec` Sign up "from the link". Limit: met on Sign up, the only invitation surface built; the invitation email, the inviter's dialog and an existing user's acceptance are POLY-129
- [x] SECURITY C-03 and §4.1, PRD and DESIGN say the same; the gate-only limit and its dependency on a second client are recorded in C-03. — no test (documents): SECURITY `6566842e` (C-03 "The gate-only limit"), PRD `8b040406`, DESIGN `03068ba6`, `2b25bec6`, `7888fa15`, ARCH `593076e8`
- [x] Added by comment (2026-11-30): the first enrolment after an operator reset needs the read-out code as well as the mailed one. — `tests/db/second-step-reset` "POLY-169 R1", "R2"; `tests/db/second-step-challenge` R3, R4; `tests/db/auth-route-policy` "R4: POST /second-step/confirm-reset-code"; `setup-dialog-states.spec` "after an operator reset"; `tests/infra/ops/test_cli.py` (R8)
- [x] Added by comment (2026-11-30): user-facing text says "multi-factor authentication", never "second step". — `apps/web/src/vocabulary-source.test` (pages, web lib modules, mail templates); `packages/mail/src/mail.test`; `apps/worker/src/jobs/jobs.test`; `tests/db/worker-mail-jobs`, `second-step-reset`

## Comments

### @team-lead — 2026-11-29

From POLY-170: the Settings "Set up a second step" dialog says "Owners and managers of shared entities need one." That becomes untrue when this issue makes a second step required for every account; reword it here. Also: this issue's passkey sign-in route must be checked against POLY-170's ticket rule (routes that run a password hash are marked `hashes: true`; a passkey sign-in runs none).

### @team-lead — 2026-11-29

Prerequisite found on 2026-11-30: `polycarpic-ops cli user reset-mfa` is refused by the ops tool until it has its own security review (INFRA §7.5). So there is no working operator reset of a second step on a box today. A second step for every account (this issue) needs that reset reviewed and enabled first, or a person who loses their only method is locked out. Also carry POLY-155's dialog defect (password step on a password-less account) into this issue's design, since a viewer who signed up with a provider will meet it.

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-169-passkey-sign-in-second-step`. Stage order agreed with the Principal on 2026-11-29: the security review and enabling of `polycarpic-ops cli user reset-mfa` (from POLY-155's comment of 2026-11-22) comes first, then the design, then the build.

### @team-lead — 2026-11-29

Added by the Principal's decision of 2026-11-30 (`process/DECISIONS.md`): this issue builds the read-out enrolment code. An operator reset prints a one-time code on the operator's terminal; the first enrolment after a reset needs that code as well as the mailed one, so someone who holds only the mailbox cannot enrol. Source: seceng's P1 in `process/cairn/reviews/POLY-171/seceng-conditions.md` §3 (a hashed code and check in the enrolment path, one new EXECUTE for the sign-in role, a field on the set-up page; $60–120 as its own loop, unmeasured). The architect confirms at this issue's ruling whether it is cheaper here; INFRA §7.5's procedure gains the read-out step. Treat it as an acceptance criterion.

### @team-lead — 2026-11-29

Rulings in: seceng's conditions `process/cairn/reviews/POLY-169/seceng-conditions.md` @ 5e8762c8, the architect's ruling `process/cairn/reviews/POLY-169/ruling.md` @ 5d5f90b3 (conditions folded in by id; no disagreement). Shape: one PR in three slices (database, sign-in service, screens), the lead's call on the architect's recommendation. The architect's estimate is $170–260 for the whole loop and confirms the read-out code is cheaper here by about $15–25. Design (POLY-169c) is in progress; the screens are not built before the Principal has seen it. Put to the Principal: seceng P1 (R-37's narrower residual) and the gated viewer with no way out (ruling, "For the Principal" 3). Sub-issues 169d to 169h filed with paths from ruling R4.

### @team-lead — 2026-11-29

The Principal chose option B on 2026-11-30 (`process/DECISIONS.md`): a viewer invitation stays claimed and pending until the invitee has a second step; they are seated in the enrolling transaction; the ruled gate stays as the backstop for a seated viewer after an operator reset. Criterion 1 is reworded to match. Also approved the same day: R-37's narrower residual (seceng P1). The architect and seceng each add an addendum; qa's held viewer-gate tests (b2e0b7b1) are revised from it.

### @team-lead — 2026-11-29

Decided by the Principal on 2026-11-30 (`process/DECISIONS.md`): user-facing text says "multi-factor authentication", not "second step", everywhere (screens, dialogs, Settings, emails, DESIGN, PRD), spelled out, with the plain gloss at first meeting; internal names are unchanged. Also from the Principal's design review the same day: the passkey button stays at the top of Sign in; one signed-out message for both limits; Sign up was redesigned after their review (design @ 240644d0) and awaits their approval. Treat the vocabulary change as an acceptance criterion of this issue.

### @team-lead — 2026-11-29

Design gate: the Principal approved the design's layout on 2026-11-30 (screens @ 240644d0, Sign up as redesigned after their review). The wording changes once more with the vocabulary decision ("multi-factor authentication"); ux-169's pass and its string inventory are the last design commit. frontend-169 starts on structure now and takes strings from the inventory.

### @team-lead — 2026-11-30

Staging data checked before the merge, read-only, by the team-lead with the Principal's go-ahead (2026-11-30, about 09:50Z; `BEGIN TRANSACTION READ ONLY` as postgres in the staging stack, rolled back). This is seceng's M1 and the verdict's "0027 has not been applied to staging's data".
- `public.passkey`: 0 rows, so 0 duplicate `credential_id`; K5's unique constraint will apply. No registered key exists for K7 to affect.
- One user: no multi-factor authentication set, no passkey, no TOTP row, no credential password; two accounts, `github` and `google` (the provider-only case, O4).
- One entity, the user's own Person; one membership, owner on it, sole member; so `own_person_exempt` holds and V1/P3 change nothing for it.
- No invitation pending. `public.session`: 0 rows, so the one-day clamp shortens nothing.
- 27 migrations applied (through 0026); 0027 is next.
Expected at the merge: the box's timer deploys within minutes and 0027 applies cleanly. Not shown by this check: the deploy itself.

### @team-lead — 2026-11-30

Validate passed; merging via PR #172 under the Principal's delegation of 2026-11-30 ("Drive the rest of the Issue… merge when everything is complete"). Gates: seceng conditions 567692c0 (A1 to A5); ruling d90b1397 (A1 to A5); design approved by the Principal, final 240644d0 and the vocabulary pass 03068ba6; tests red in slices (85a9ac6f, ac7aee54) and by plant for the cases written after the build; builds 8a20b465, c0b19b76 and d701f5f8 (backend), a2ecf089 to 93f57e4e (frontend), 91cce5c2 (gate pins); seceng's build review approved with nothing open (4a3436aa, last delta d6e54c5a); architect's review, no blocking finding (593076e8); verdict 857ab4f4 on head d7c0b566, pass. PR CI on 7a0d143f: run 46400863838, 10 of 10 green; its db job failed once on the known port flake in `tests/db/auth-service-main.test.ts` (EADDRINUSE 0.0.0.0:41620; POLY-155's comment of 2026-11-25) and passed on a rerun of that job alone, same commit. Web e2e step 8.8 min. Head-match PASS against d7c0b566. Finish gate: the cairn Python suite failed one file, `test_otel_receiver_watchdog_attribution.py`, in the full serial run and passed alone (POLY-143). Loop cost by the scorecard at the PR: $228.14. The staging box deploys this merge within minutes and applies migration 0027.
