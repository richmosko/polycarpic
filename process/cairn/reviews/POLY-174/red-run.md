# POLY-174: red run and test changes (qa)

## 1. Red before the build

| Sha | What ran | Result |
|---|---|---|
| cb6a8fee | thin slice: `offers.test.ts`, `offers-api.test.ts` | 10 red: `app.issue_invitation` does not exist; no `invitations/+server.ts` |

## 2. Security tests shown red by removing the guard

Run on b3133dd0 (E1 built). One fault at a time was put into the source, the named cases were run on a fresh database, and the file was restored byte for byte (`git status` showed no source file changed afterwards). "Key line" is the first assertion that failed.

| Guard (SC §7 / O / R8) | Fault put in | Cases (file) | Red | Key line |
|---|---|---|---|---|
| 7.1, S2, 8.5, 8.19 | `membership_03_raise_needs_offer` not created | offers | 1 | `manager: expected { at: 'none' … }` (the raise applied) |
| 7.2 | the trigger exempts nobody | offers | 1 | `error: raise_needs_offer` |
| 7.3, 8.8 | seating drops `consented_at IS NOT NULL` | offers | 1 | `expected 'viewer' to be ''` |
| 7.4 | `accept_offer` without `recent_auth_ok` | offers | 1 | `no stamp: expected { at: 'none' … }` |
| 7.5, 8.7 | `accept_offer` without the address match | offers | 1 | `fresh=true: expected { at: 'none' … }` |
| 7.6 | an unenrolled Accept goes on to seat | offers | 1 | refused at the statement, expected none |
| 7.7, 8.2 (send) | `issue_invitation` without `recent_auth_ok` | offers-api | 1 | `expected { status: 201 } … { status: 403 }` |
| 8.2 (offer) | `issue_offer` without it | offers | 1 | `expected { at: 'none' … }` |
| 7.8 | no `not_higher` refusal | offers | 1 | `same role: expected { at: 'none' … }` |
| 7.9 | poly_app keeps INSERT and UPDATE | offers | 1 | `insert: expected ['none'] … ['statement','42501']` |
| 7.10, 8.6 | `membership_85_withdraw_offers` not created | offers | 2 | the offer stays open |
| 7.11 sender | no sender cap | offers | 1 | `the 11th invite: expected { at: 'none' … }` |
| 7.11 entity | no live-per-entity cap | offers | 1 | `the 21st: expected { at: 'none' … }` |
| 7.11 address | address mail cap raised | offers | 1 | `nothing queued: … length of 3 but got 4` |
| 7.11 accounts, O5 | no new-account cap | offers-signup | 6 | `password: 200:` (a user row was created), and each other path |
| 7.11 race | the count without the inviter lock | offers-signup | 1 | `round 0: expected [200, 200] … [200, 403]` |
| 7.12, 8.9 | Accept's expiry exemption keys on `claimed_at` | offers | 1 | `claimed, not consented: expected { at: 'none' … }` |
| 7.13, 8.15 | the signed-out load returns the token | offers-api | 1 | the data contains the token |
| O3 | the signed-in load reads the token | offers-api | 1 | the data contains the token |
| 7.15, 8.3 | the owner list for any member | offers | 1 | `manager: expected [ … ] to deeply equal []` |
| 7.16, 8.14, A2 | the return takes any key | reauth-return-send (web) | 1 | `settings: expected { key: 'entities' } to be null` |
| 7.18 | Decline without the address match | offers | 1 | `a stranger: expected { at: 'none' … }` |
| O1 | no multi-owner refusal in the definers | offers | 1 | `invite: expected ['none'] …` |
| O2 | the replace runs before the mail decision | offers | 1 | the armed row is revoked |
| O4 | the note trusts its caller | offers-signup | 1 | rows changed under the cap |
| O4 grant | EXECUTE also to poly_app | offers-signup | 1 | `poly_app: expected … ['42501', …]` |
| O6 leftmost | the leftmost `x-forwarded-for` value is the key | offers-api | 1 | `expected [429] to deeply equal []` (the victim's bucket was spent) |
| C26 per account | limit 10 → 1000 | offers-api | 4 | `expected { status: 403 } … { status: 429 }` |
| C26 per address | limit 30 → 1000 | offers-api | 1 | `expected { status: 404 } … { status: 429 }` |
| N1 | notices trust the payload's ids | offers | 1 | the foreign notice is returned |
| N2 | no owner check on notices | offers | 2 | the notice still returned |
| M1 | names mailed as they are | offers-signup | 9 | the mail holds `https://evil.example/now` |
| R8.13 | the transition may revoke the accepted row | offers | 1 | `invitation_one_end` |
| R8.16 | the inviter's name queued as stored | offers | 1 | the payload keeps the marks |
| R8.11 | no `invitation_mail_sent` refusal | offers-signup | 1 | `expected ['42501', …] … 'invitation_mail_sent'` |
| set once | `consented_at` rewritable | offers | 1 | `expected ['none'] … ['statement','42501']` |
| seceng, 0031 grant | poly_govern's INSERT table-wide | offers | 1 | `accepted_at: expected … permission denied` |
| 7.17, B1 payload | a token-shaped plaintext string in the outbox payload at issue | offers-signup | 1 | `expected '(…' not to match /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}…/` |
| 7.17, B1 log | the worker writes the token to a log line | offers-signup | 1 | `no log line carries the token: expected '…' not to contain '…'` |
| 7.14, 8.10, B2 | a declined link is still found by the lookup | offers-api | 1 | `declined: expected { status: 200 } … { status: 404 }` |
| B3 | the dashboard treats an offer as a membership | viewer-gate.spec (browser) | 1 | `Expected pattern: not /You’ve joined…/` (the entity was drawn as joined) |
| D1 | accept_offer locks the entity before the address check (the unfixed build) | offers | 1 | `expected ['55P03', …] to deeply equal ['P0001', 'not_found']` (red before the fix; green after: see §1) |
| E1 | send-code asks a verified address again | offers-signup | 3 | `send-code: expected 403 to be 200` |

Security review B1, B2 and B3 are the rows above (7.17 payload and log, 7.14, the dashboard). Two cases did not go red on the first try, and both tests were changed:

- 7.16: no case had an unknown key with no action beside it, so a page-only form that took any key passed. The case was added.
- R8.11: the test checked the SQLSTATE only, and `invitation_set_once` refuses the same write with the same code. It now checks the message too.

### Not shown red by a planted fault

| Test | What stands instead |
|---|---|
| held press (offers.spec, on the network) | seceng's condition; the frontend's unit tests cover the module (`notifications/offer.test.ts`); no planted fault was run |
| O6 form B corpus (`packages/auth/src/client-ip-corpus.test.ts`) | red before the module existed (the node-only import case) |
| SC C5.3 the returned press asks Confirm it's you (offers.spec) | not planted; the database's own check is the 8.2 row above |

## 3. Existing tests: was / now (SC C2.1–C2.2)

No test is deleted. Where the old assertion can no longer be reached by the same statement, the new one is named, with the place the old guard is still pinned.

### Shared fixtures (`tests/db/helpers/`)

| Fixture | Was | Now |
|---|---|---|
| `invitation.ts` `seedInvitation`, entity rows | INSERT as poly_app under the owner's marker | superuser INSERT (poly_app holds no INSERT). The production write and the refused grant are pinned in `offers.test.ts`. `invitation_05_second_step` still fires |
| `invitation.ts` state `revoked` | sets `revoked_at` | sets `revoked_at` and `revoked_reason` |
| `founder.ts` `invite({claimedBy})` | claimed | claimed **and consented** (what Accept writes). `claimAsSuper` alone stays a claim without Accept |
| `founder.ts` `raise()` | poly_app's UPDATE of the role | the owner's offer, armed, accepted by the member; result must be `raised` |
| `founder.ts` `As` | poly_app on a session made for it | may name the session (with or without a step-up stamp) |
| `tenancy.ts` two seed invitations | INSERT as poly_app | superuser INSERT |
| `web-api.ts` | no client address | one `x-forwarded-for` per session; ten new routes |
| `grants.ts` | the POLY-169 snapshots | plus `OFFER_GRANTS` (poly_govern, poly_worker) and `AUTH_OFFER_GRANTS`, each line from ruling R1, A1 or seceng |

### Database suites

| File, case | Was | Now |
|---|---|---|
| `entities-api` DELETE member (every case) | 204, no body | 200 `{withdrawnOffer}` |
| `entities-api` PATCH member | the Member | the Member and `withdrawnOffer` |
| `tenancy` sole owner raises and invites | direct UPDATE and INSERT succeed | both are 42501; the offer and the send through the definers succeed |
| `tenancy` owner revokes | direct UPDATE of `revoked_at` | the UPDATE is 42501; a manager's withdraw is `not_found`; the owner's withdraws |
| `tenancy` membership audit events | a viewer raised, then removed | a manager lowered (poly_app cannot raise), then removed; the same four audit rows |
| `matrix` unlisted tables | fourteen | adds `app.instance_setting`, covered by the no-write case in `offers.test.ts` |
| `founder` T-R5a, owner revokes | direct UPDATE | `app.withdraw_invitation` |
| `owner-transition` T-R6a, T-R7b (i), (ii) | the raising transaction is the owner's UPDATE | it is the member's `app.accept_offer`; adds: the accepted offer is not revoked |
| `owner-transition` P6, T-R6c | revocation actor: the owner | the actor is the member who accepted; the notice still goes to the inviter |
| `owner-transition` T-R7b positive | two sign-ups on one entity do not queue | the two rows name two inviters: one inviter's sign-ups now queue on the inviter lock (R1, O5), pinned by the parallel cap case in `offers-signup` |
| `owner-transition` R5 | `REVOKE` is a poly_app UPDATE | `app.withdraw_invitation` |
| `role-raise-refusal` T1, T2 | poly_app raise: `second_step_required` | poly_app: `raise_needs_offer`; the same raise as poly_govern: `second_step_required` |
| `role-raise-refusal` T4 | lowering and equal-rank writes through `raise()` | through poly_app's own UPDATE (`write()`) |
| `role-raise-refusal` T10c (poly_app rows, own-Person rows) | `second_step_required` | `raise_needs_offer`; the poly_govern rows are unchanged |
| `second-step-gates` V1, P2, A2 fixtures | claimed | claimed and consented |
| `second-step-gates` C2 enrolled share, race 1 | INSERT as poly_app | `app.issue_invitation` |
| `second-step-gates` P1 pin | `accept_invitations` seats an enrolled viewer at sign-up | it claims only; the account's `accept_offer` seats at once |
| `second-step-gates` R1.3 manager seat | switched poly_app: `second_step_required` | `raise_needs_offer` (the second-step guard under a switched role: `role-raise-refusal` T10c) |
| `second-step-gates` R1.3 invitation | switched to poly_app | switched to poly_govern, the one role that inserts |
| `second-step-gates` N1 | poly_app's EXECUTE set | plus the nine offer definers |
| `second-step-flow` send-code, unverified address (E1) | 403, no mail, no challenge row | 200, one mail to the account's own address, one challenge row; `email_verified` stays false |
| `second-step-gates` race 1 | b's step-up stamp made after BEGIN | made before it (made after, it is in the future of the transaction's `now()`) |
| `web-server` signed-out route crawl | seven public ids | adds `/invitation`; `/invitation/[id]` stays guarded |
| `owner-transition` R5 twin, caps | the twin seats with no Accept | it is accepted before set-up; the fixture lifts the sender cap its superuser rows count toward |
| `role-raise-refusal` T8, T9 revoked | accept the revoked row, then the seat is refused by RLS | the accept itself is refused (23514 `invitation_one_end`, a new case); the seat is refused by RLS |
| `session-handle-pins` `recent_auth_ok` | EXECUTE poly_app | poly_app and poly_govern (accepted by seceng) |
| `auth-service-grants` R9 | poly_auth gains `confirm_reset_code` | and `note_new_account_cap` |
| `second-step-reset` R9 | base snapshot plus the reset grants | the base is `withOffers(...)` |

### pgTAP

| File | Was | Now |
|---|---|---|
| 02 | poly_app column allowlist holds invitation INSERT and `revoked_at` UPDATE | removed, so a re-grant fails |
| 04 | 20 truncate triggers; trigger order | 21 (`instance_setting`); `membership_03_raise_needs_offer`, `membership_85_withdraw_offers` |
| 05 | membership inserted by `accept_invitations`; poly_app updates 0 no-entity rows; length check as poly_app; poly_app reads the claim columns; INSERT held by poly_app and poly_govern; one inserting function | `accept_offer`; 42501; length check as superuser; 42501; poly_govern alone; `issue_operator_invitation` and `issue_row` |
| 06 | poly_govern inserts 5 columns; poly_app's row reads `issued_via = owner`; writers of `revoked_at` | exactly 8 columns; the default asked of a superuser row; adds `issue_row`, `withdraw_invitation`, `withdraw_offers_on_change` |
| 07 | nineteen marker functions | adds `accept_offer`, `decline_offer`, `withdraw_offers_on_change` |
| 08 | twenty-seven poly_auth functions | twenty-eight (`note_new_account_cap`) |
| 09 | poly_govern on entity | plus SELECT (`name`, `purged_at`) |
| 10 | login-role functions taking a bytea | two more exempt by signature: `my_offer_by_token`, `note_new_account_cap` (an invitation hash, never a session's) |
| 11 | poly_app's invitation column grants; twelve functions | INSERT, UPDATE and the claim-column SELECT removed; nine functions added |
| 12 | seven readers of `current_setting('role')` | and `raise_needs_offer` |
| 13_founder | poly_govern's column grants and three UPDATE policies | the 8 INSERT and 10 UPDATE columns; nine UPDATE policies |
| `pgtap.test` planted "extra column on entity" | plants SELECT (`name`), which R1 now grants | plants SELECT (`tax_classification`) |
| 13_provider_invitation | a revoked fixture sets `revoked_at` | and `revoked_reason` |

### CI, layers, web and browser

| File | Was | Now |
|---|---|---|
| `tests/ci/db-areas` and `infra/ci/changes.mjs` | — | `offers`, `offers-api` in tenancy; `offers-signup` in auth; tenancy paths add `routes/invitation/` |
| `seam-161` PUBLIC_ROUTES | seven paths | eight, with `/invitation` |
| `openapi-contract` | six routes by name | sixteen by name; adds: every new POST body is strict |
| `auth-pages-137` three titles | "· polycarpic" | "· Polycarpic" |
| e2e `entities-fixtures` second owner | poly_app raise | superuser statement |
| e2e `passkey-fixtures` pending invitee | claimed | claimed and consented |
| e2e `entities` | no invite or offer control for the owner; row menu without offers; DELETE 204 | Invite member shown (a viewer still has none); the menu lists the offer, unavailable on two owners; DELETE 200 |
| e2e `passkey-offer` pending invitee | the waiting state names nothing | it names inviter, entity and role, with Decline it |
| e2e `sign-up` entity invitation | lands on the waiting state | lands on `/invitation/<id>` (flow B4) |
| e2e `providers` sign in again | `/sign-in?next=…second-step` | `/sign-in` (the tab carries the return) |

## 4. Not run, or not clean, on the author's machine (e81d1f31)

CI run 46718364060 on e81d1f31 passed all 10 jobs and covers them.

| Check | Why it was not run or not clean here |
|---|---|
| `tests/infra/image/postgres.test.ts`, two secret-file permission cases ("web is refused a file in postgres's directory…", "a 0440 file in a service directory is refused to an unrelated uid") | Failed on Docker for Mac, where bind-mounted file ownership is not enforced; the file and the secret layout are untouched by this branch |
| the two Python suites (`tests/infra/operator`, `tests/infra/ops`) | The run guard refused the unittest command; not worked around |
| Trivy scans (app, Postgres, Caddy, tools images) | Not installed on the machine |
| actionlint | Not installed on the machine |
| backup, uploader, restore and drill container tests (`vitest.backup.config.ts`) | Not run; `infra/backup` is unchanged on this branch |
| deploy-real (T-real, first deploy and rollback on one box) | Changes the host; CI only |
