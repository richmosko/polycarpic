# POLY-174: red run and test changes (qa)

## 1. Red before the build

| Sha | What ran | Result |
|---|---|---|
| cb6a8fee | thin slice: `offers.test.ts`, `offers-api.test.ts` | 10 red: `app.issue_invitation` does not exist; no `invitations/+server.ts` |

## 2. Security tests shown red by the fault

To be filled from the mutation run on the gate sha.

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
