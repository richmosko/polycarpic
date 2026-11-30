# POLY-129: what exists (architect inventory, read from the tree)

Read from migrations 0000–0028 (`packages/db/migrations/`; a function's current body is its latest CREATE OR REPLACE), `packages/tenancy`, `packages/auth`, `packages/mail`, `apps/web/src/routes`, `apps/web/src/lib/shell`, `apps/auth`, `apps/worker`. Not ARCH. "Unverified" marks anything not traced to a body.

## 1. Entities

| Piece | What exists | Where |
|---|---|---|
| Create own Person | Built. Sign-up's after-hook calls `app.provision_person()` (poly_auth definer); `provisionPerson(tx,name)` also inserts directly as poly_app | 0014; `packages/tenancy/src/index.ts`; `packages/auth/src/user-hooks.ts` `userCreateAfter` |
| Create Trust/Business/Household/Holding | **No definer, no route, no UI.** The database allows it: poly_app `INSERT (type_id,name,tax_classification,self_user_id)` on `entity` under policy `entity_insert` (any marker user); `founding_owner_user_id` defaults to `app.current_user_id()` (0024); trigger `entity_check` validates type and tax class (0003); `entity_seat_creator` → `app.seat_creator()` writes the founder's owner seat, admitted by `membership_seat` + `app.founder_seat_open()` (0028) | 0003, 0024, 0028 |
| MFA on create | `membership_05_second_step` → `app.require_second_step_for_role()` refuses the creator's owner seat with 42501 `second_step_required` unless enrolled or own-Person-exempt; so an unenrolled create of a non-Person entity fails in the database | 0028 |
| Custom entity types | poly_app may insert its own `entity_type` (`entity_type_insert`); no UI | 0003 |
| List entities | **No reader.** RLS `entity_select` (via `app.visible_entities()`) exists; no package function or route selects entities | 0003 |
| List members | **No reader.** RLS `membership_select`: own rows, or every row of an entity where caller is manager+. A viewer sees only their own row, so "sees the members list" (criterion 2) needs a decision | 0003 |
| Entities screen | `/entities` renders `EmptyState` plus the "set up MFA" note and `SecondStepSetup` dialog; load reads `mySecondStep` only | `apps/web/src/routes/entities/+page.{server.ts,svelte}` |
| Shell selector | `EntitySelector` takes a list, but `TopBar` passes `entities={[]}`; it shows "No entity", or the held user's `<name> (Person)` label | `apps/web/src/lib/shell/{TopBar,EntitySelector}.svelte` |
| Landing | `/` redirects to `/dashboard?entity=<landingEntity>` (first shared membership, else own Person) | `apps/web/src/routes/+page.server.ts`; `tenancy/invitation.ts` `landingEntity` |
| /api/v1 + OpenAPI | Only `/api/v1/health`. No OpenAPI generator or staleness check found in the tree (grep `openapi`: nothing) | `apps/web/src/routes/api/v1/` |

## 2. Invitations, by step

| Step | What exists | Where |
|---|---|---|
| Issue, owner | **No definer, route or UI.** poly_app may `INSERT (entity_id,email,role,inviter_user_id,token_hash,expires_at)` under `invitation_insert` (owner, inviter = marker). Triggers: `invitation_05_second_step` → `require_enrolled_inviter()` (inviter enrolled, else 42501 `second_step_required`); `invitation_10_gate_owner_changes` → refuses while the entity's owner count ≠ 1. Any role viewer/manager/owner. Token helpers exist: `newInvitationToken()`, `hashInvitationToken()`, `invitationLink()` → `<origin>/sign-up?invitation=<token>` | 0003, 0013; `tenancy/invitation.ts` |
| Issue, operator | Built: `app.issue_operator_invitation(email,hash,bootstrap)` (poly_worker/poly_operator), CLI `polycarpic cli user invite`; link printed on stdout, **not emailed**; rows `issued_via` operator/bootstrap, no entity, viewer | 0009, 0010; `apps/worker/src/cli/user-invite.ts` |
| Existing vs no-account address | Nothing distinguishes them at issue. An invitation to an address that already has an account is **unclaimable today** (see claim) | — |
| Email | **No entity-invitation email.** `mail_outbox` kinds: method_added/removed, backup_codes_replaced/used, password_changed, provider_linked/unlinked, second_step_reset (0026). `mail_outbox.user_id` is NOT NULL, FK to `user`, unique `(user_id,kind,tx)`; only poly_govern definers write it; worker `jobs/mail.ts` switch renders by kind via `@poly/mail` templates; Resend adapter + `RecipientCap` (10/h/address) exist. Wording in DESIGN 5.16 | 0020, 0026; `packages/mail/src/`; `apps/worker/src/jobs/mail.ts` |
| Claim, no user in context | `app.claim_invitations(hash,email)`: token required; **refuses if a marker user exists**; locks entities (KEY SHARE, id order) then invitations. Called from `route-policy.ts` (`/sign-up/email`) and `user-hooks.ts` `userCreateBefore` (every user insert: email, provider callback with verified address, magic link) | 0025; `packages/auth/src/{route-policy,user-hooks}.ts` |
| Accept at sign-up | `app.accept_invitations(hash)`: only for a user **created in this transaction** (`signup_txid`); marks claimed; an enrolled viewer is accepted+seated at once, everyone else stays claimed-unaccepted. Called from `userCreateAfter` | 0028; `user-hooks.ts` |
| Seat at enrolment | `app.seat_claimed_invitations()`: called from `app.sync_second_step()` when `second_step_at` is first set; locks entities `FOR UPDATE` in id order, then invitations; accepted_at before the membership write; a higher role raises an existing seat, same/lower records `invitation.accepted` `no_change` | 0027 (caller), 0028 (body) |
| Accept, signed-in existing user | **Not built.** No definer takes a token with a marker user present; no route | — |
| Decline | **Not built** (no column, definer or route) | — |
| Revoke | **No definer, route or UI.** poly_app `UPDATE (revoked_at)` under `invitation_update` (owner) is possible; `invitation_20_set_once` makes it set-once. The automatic revoke exists: `owner_transition()` revokes every outstanding direct invitation at 1→2 owners and notifies the inviter | 0003, 0023 |
| Pending list for owner | **No reader.** poly_app's column grant on `invitation` omits `claimed_user_id`, `claimed_at`, `issued_via`, `token_hash`: an owner can see email/role/expiry/accepted/revoked but **cannot tell "claimed, waiting on MFA" from "not yet claimed"** | 0003 |
| Waiting page | `/passkey-offer` titles "An invitation is waiting for you" / "N invitations…" from `my_second_step().invitations_waiting` (count of claimed, unaccepted, unrevoked entity rows); dashboard banner the same. No names | 0027; `routes/passkey-offer/+page.svelte`, `routes/dashboard/` |
| `app.my_waiting_invitations()` | Approved 2026-11-30, **not built** (grep: no match) | — |
| Token → names for the sign-up line | Not built; `app.invitation_live(hash)` returns a boolean only (poly_auth) | 0025; `packages/auth/src/handler.ts` |

## 3. Status per criterion and per the Principal's seven points

| Item | Status | What is missing |
|---|---|---|
| C1 create each type via /api/v1, creator owner + founder | Partly (DB only) | Route, Zod schema, package fn, form; founder/seat already automatic |
| C2 invite existing user as viewer; sees exactly that entity | Not built | Issue path, existing-user accept, entity/member readers; battery has no viewer row; viewer sees own membership row only |
| C3 no-account invite issues POLY-87's invitation | Partly | Sign-up claim/accept built; issue path and email not |
| C4 viewer/manager see no control; API refuses | Partly (DB) | `invitation_insert`/`entity_update` policies refuse; UI and route not built. Manager *can* create a new entity (any marker user can) |
| C5 unenrolled create/invite → enrolment | Partly (DB) | DB refuses (42501 `second_step_required`); `/entities` shows the set-up note; route-level redirect not built |
| C6 OpenAPI regenerates, CI staleness passes | Not built | No generator or check exists; this issue would create both (unverified that another issue owns it) |
| P1 sending an entity invitation | Not built | Definer/route/UI; operator path is the only issuer |
| P2 invitation email | Not built | Outbox kind, template, worker case; outbox shape assumes a user recipient |
| P3 new person: link → sign-up → waiting → enrol → seat | Built except names | Waiting page shows a count; names wait on `my_waiting_invitations()` |
| P4 existing user with MFA | Not built | No token-taking definer for a signed-in user |
| P5 existing user without MFA | Not built | Same, plus it must leave the row claimed-pending (POLY-169) |
| P6 accept / decline as a choice | Not built | Sign-up with the link is the only consent; no decline |
| P7 owner's pending view and revoke | Not built | Reader (needs a claimed/pending signal) and revoke route |
| Refused-raise message (POLY-91) | DB built | Route mapping of 42501 `second_step_required` to the owner's message |

## 4. Constraints the design must respect

| Constraint | Source |
|---|---|
| Every claim needs its token, every role, every path; never email match alone | DECISIONS 2026-11-28; `claim_invitations`/`accept_invitations` refuse a null hash (0025) |
| Existing-user acceptance: token + explicit consent action; a membership write under POLY-90's rules | SECURITY R-22; POLY-129 comment 2026-11-27 |
| Lock order: entity rows (id order) first, invitation marked accepted before the membership write, revoked rows refused under the lock | POLY-90 ruling §F / R7; `seat_claimed_invitations` (0023, 0028) |
| No seat before the invitee has MFA; enrolled user seated at claim; unenrolled stays claimed-pending, seated in the enrolling transaction | POLY-169 (DECISIONS 2026-11-30; seceng A2/P1); 0027 |
| Inviter must be enrolled to issue | `require_enrolled_inviter()` (0013) |
| A raise to manager/owner without MFA is refused (42501 `second_step_required`), never held; a claimed higher-role invitation applies as a raise | POLY-91 (DECISIONS 2026-11-30); 0028 |
| Seats/raises by poly_govern only for a row accepted in this transaction (`membership_seat_invited`/`_raise_invited`) | 0028 |
| While an entity has ≠ 1 owner, direct invites and owner raises are refused; at 1→2 every outstanding direct invite is revoked | `gate_owner_changes()` (0003), `owner_transition()` (0023); governance path is POLY-112 |
| Email: fixed wording, inviter display name + entity name as plain text (control chars stripped, length capped, never linked), says MFA will be asked, only link is the invitation link | seceng-169 (POLY-129 comment 2026-11-29); DESIGN 5.16 |
| Names before seating only via `my_waiting_invitations()`: poly_govern, poly_app-only, ≤80 chars, ≤10 rows, no ids/role | Principal approval 2026-11-30 |
| Token never in page data; sign-up sends no-referrer, no-store | `routes/sign-up/+page.server.ts` (POLY-87 S9) |
| Forged-form test lands no later than this issue | POLY-134 criterion; POLY-129 comment 2026-11-24 |

## 5. Open questions (with recommendation)

1. **Existing-user acceptance mechanism.** None exists. Recommend a new poly_govern definer `app.accept_invitation(hash)` called with a session marker from an authenticated POST: token + email match to the marker user's address, entity lock first, mark claimed (and accepted + seat if enrolled; else claimed-pending), refuses with no marker. One definer for P4 and P5.
2. **Where an existing user lands from the link.** `/sign-up` is a public route and does not branch on a session (unverified beyond the load). Recommend a separate `/invitation?token=` page (design-first, carries the consent button), with the email link pointing there for every address so the email does not reveal whether an account exists.
3. **Decline.** Recommend a definer that sets `revoked_at` (no new column) and records `invitation.declined` in audit; the owner sees it as declined. Needs seceng on whether decline must require MFA (recommend no: it removes access).
4. **Owner's pending view.** poly_app cannot see the claim state. Recommend an owner-only definer returning (email, role, state ∈ sent/waiting-for-MFA/accepted/revoked/expired) rather than widening the column grant.
5. **Revoke path.** Direct poly_app UPDATE takes no entity lock (R7 order); recommend a definer that locks the entity first, for symmetry with seating (unmeasured whether the direct UPDATE can deadlock with `seat_claimed_invitations`).
6. **Email via outbox.** `mail_outbox.user_id` is NOT NULL and unique per `(user_id,kind,tx)`; a no-account invitee has no user. Recommend outbox row keyed on the inviter with the invitation id in the payload and the uniqueness widened, or a dedicated invitation outbox; the token must reach the worker without being stored in clear (open: issue-time send vs outbox carrying the raw token). Needs seceng.
7. **What a viewer sees of "members".** RLS shows a viewer only their own row; criterion 2 says "its members list". Recommend the PM confirm: viewer sees own row only, or a definer exposes names+roles.
8. **Manager creating entities.** Any marker user may create; criterion 4 says a manager sees no "create-for-entity" control. Recommend reading it as "create on behalf of that entity" (none exists in M1) and keeping top-level create open to every enrolled user.
9. **Token → names on the sign-up line (POLY-88 note).** Recommend not building it: the email already names both, and `my_waiting_invitations()` covers the post-sign-up page.
10. **OpenAPI tooling.** No generator exists; criterion 6 makes this issue build one. Recommend confirming scope with the lead before the ruling (cost not in this issue's estimate, unmeasured).
