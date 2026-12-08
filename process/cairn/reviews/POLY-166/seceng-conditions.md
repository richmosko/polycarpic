# POLY-166: seceng's conditions, written before the ruling

Read at `440059d4`. Tags: **[code]** read from that sha (file:line), **[doc]** read from SECURITY at that sha, **[guess]** not read or measured. I ran nothing.

"Locked" below means: the marker user has `second_step_at IS NULL` and the entity is not their own-Person-exempt entity (`app.own_person_exempt`, 0013:65). "Password-only holder" is the attacker this loop is about: someone with the password (or a provider or magic-link sign-in) but no factor and no mailbox, after an operator `reset-mfa` and the read-out code. Without the mailbox they cannot finish a first enrolment (C-03 email anchor [doc]), so the lock is all that stands between them and the shared books.

## 0. Three findings that shape the ruling

**F1. The lock on `has_role` alone does not stop reads.** Every SELECT policy on the books uses `app.visible_entities()` (any membership, any role), not `has_role` [code]: `entity_select` 0003:262, `ledger_account_select`, `journal_entry_select`, `journal_line_select`, `entity_journal_counter_select` 0034:24-36, `custodial_account_select` 0036:13, `provider_connection/provider_account/import_batch/raw_transaction_select` 0038:55-80, `draft/draft_line/rule_select` 0040:14-32. If the redirect goes and only `has_role` changes, a password-only holder reads every shared entity's ledger, drafts, rules and imports. Today the redirect shows them nothing but the set-up page [code hooks.server.ts:145-151]. That would be a widening, not a lock.

**F2. Viewers are held today; the issue's wording would free them.** `second_step_needed()` counts any seat, viewer included (0027:478, seceng V1) [code], and C-03 requires MFA for every membership, viewer included [doc]. AC1 says "manager and owner rights". If the redirect goes and the lock covers only manager and owner, a reset viewer (or a reset manager reading at viewer level) gets full read with the password alone. SECURITY §4.1 "the gate-only limit" and C-03 already say the database must refuse "that user's shared-entity rights" [doc]; the "manager and owner" clause there is wrong and will be corrected.

**F3. Six poly_govern definers authorise by `app.member_role`, not `has_role`** (0031:78) [code]: `issue_invitation` 0031:190, `issue_offer` 0031:221, `withdraw_invitation` 0031:255/259, `entity_invitations` 0031:474, `my_notices` 0031:561 and 0032:45. The first two need `recent_auth_ok()` first, which a user with no `second_step_at` cannot get, and `require_enrolled_inviter` backs them (0013:413) [code]. The other three have no step-up: today a locked owner who got past the redirect could withdraw invitations (no step-up, 0031:244 comment [code]), list invitees' addresses and read their notices. A `has_role`-only change leaves them open.

## 1. Conditions (each testable)

**L1. One predicate, one place.** The lock is one `poly_authz` function, `app.entity_locked(entity)` or equivalent: `second_step_at IS NULL AND NOT own_person_exempt(entity)`, plus "or `app.reset_pending()`" (L4). `has_role` and `visible_entities` both call it; nothing copies its body. A catalog test lists every function whose body reads `second_step_at` and fails on a new one outside the ruled set.

**L2. `has_role` refuses every role on a locked entity**, viewer included (F2), so every write policy, the journal stamp trigger (0034:162, 0034:228, 0042:341), `mint_job_grant` (0038:263) and `my_entity_members` (0029:28) follow with no edit.

**L3. `visible_entities()` leaves out locked entities**, so every SELECT policy in F1 follows with no edit. A test enumerates every policy on `poly_app` and `poly_worker` from `pg_policies` and fails on any whose qual or check names neither `has_role` nor `visible_entities` nor `current_user_id` (no third path to entity rows).

**L4. A pending reset locks every entity, the own Person included.** This mirrors `second_step_required()`'s R6 (0027:488) [code] in the database, so a second reader gets the same answer web's gate gives. The web redirect stays in force, unchanged, while `reset_pending()` is true (see W1).

**L5. The member_role definers apply the lock to the caller.** `withdraw_invitation`, `entity_invitations` and `my_notices` refuse or return nothing for a caller locked on that entity, with the same answer as a non-owner (`not_found`, or no row). `issue_invitation` and `issue_offer` get the same check ahead of their step-up, so the refusal does not rest on the step-up alone. `member_role(p_entity, p_user)` stays a plain role read for *other* users (an offer's target); only the caller check changes. A test per definer, red on a planted `member_role`-only check.

**L6. Counts stay on the role column.** `owner_count` (0003:43), `effective_owner_count` (0023:117), `keep_an_owner`, `gate_owner_changes`, the §4.2.2 approver set and the 1 → 2 transition keep counting a locked owner as an owner (see open point 2). A locked owner cannot act or approve, because each act goes through `has_role` or L5.

**L7. Definers and roles that must not change.** `poly_verify` reads through its own `USING (true)` and `role = 'owner'` policies (0042:86-91) and calls neither function: unchanged, and its test suite must pass untouched [code]. `poly_journal`'s backfill and `poly_purge`'s policies are `USING (true)`: unchanged [code]. `poly_govern`'s `membership_govern_own_read` (0028) reads own rows only: unchanged. The founder seat (`founder_seat_open`, 0028) needs no members, so no lock applies [code]. A test runs the verifier and the purge path against an entity whose owner is locked and asserts the same result as unlocked.

**L8. The worker.** Under a job marker `has_role` checks the linker on every statement (0038:88 comment, C-60) [code], so a linker locked by a reset gets no rows. The ruling must name the outcome: the job ends as `principal_invalid` (as for a linker below manager), writes its audit_event, and is not retried in a loop [guess: the current code path for an empty policy read; architect to read]. Rule auto-post under `auto_post_by_user_id` stops the same way.

**L9. The narrow definer for web.** One `poly_authz` definer, `app.my_locked_entities()` or equivalent, EXECUTE `poly_app` only, `SECURITY DEFINER`, `search_path = ''`, exact-call check like `my_second_step` (0027). It returns rows only for the marker user's own memberships on entities that are locked now, and only `entity_id` plus what open point 1 rules: the name (cleaned of control and bidi characters, capped at 80, as `my_entity_members` 0029:22) or nothing but a count. Never: role, type, tax classification, parent links, member names, invitation rows, balances, `self_user_id`, `founding_owner_user_id`, `purged_at`. It returns nothing for a purged entity and nothing with no marker. Its column list is pinned by a catalog test.

**L10. Performance.** `has_role` runs per row on most write policies and `own_person_exempt` is three subqueries and VOLATILE. The lock check must short-circuit on `second_step_at IS NOT NULL` (one primary-key read) so an enrolled user pays one lookup. qa measures a policy-heavy read and a post before and after, on the same machine; the ruling states the threshold [unmeasured].

**W1. Removing the redirect.** In the same commit as L2-L4, never before: `hooks.server.ts:146` stops redirecting a user who is only locked, and keeps the 303 to set-up and the API's `403 second_step_required` while `reset_pending()` is true. That needs a second boolean from the database (`reset_pending` through a definer web may call, or `second_step_required()` split into two answers). AC4's test: an unenrolled manager of a shared entity cannot read or write it with the redirect present and with it removed (the test is run against both builds, shown red with L2 or L3 reverted).

**W2. The hand-typed URL.** `/entities/<locked id>`, its `__data.json`, every `/api/v1/entities/<locked id>/…` route and every form action answer exactly as for an id the user has never been a member of (the existing 404 `not_found` of §4.2.1, POST connections row [doc]), unless open point 1 rules names, in which case the page may show the locked state from L9 only. Never a partial page, a member list, a balance, a 500, or a different status between "locked" and "not found" on the API. A test walks every route with an `[id]` parameter (from the route manifest, so a new route is covered) with a locked id and asserts the answer.

**W3. What web may show.** The greyed-out state reads L9 only. No loader fetches entity data and then hides it. The empty state for a user whose only entities are locked (a shared own Person, open point 3) is the set-up prompt. The copy says the user must set up multi-factor authentication (MFA) to open the entity, and nothing about a reset, the methods they had, or who else is a member.

**W4. User-scope routes once the redirect goes.** These become reachable by a locked user and each needs a stated rule in the ruling: `/settings/sessions` (list; revoking another session needs step-up, so is unavailable [doc]), `/api/v1/me/offers*` and `/api/v1/me/notices*`, `/invitation`, `/passkey-offer`, dashboard and reports (must aggregate only `visible_entities`). Offers: Accept needs step-up and the raise guard refuses (0028:66) [code]; View and Decline must follow open point 1 (with count-only, `my_offers` must not name a locked entity). `/change-password` is in the sign-in service's open class (`packages/auth/src/route-policy.ts:42`) [code] and was never behind web's redirect: unchanged, not this loop.

**A1. Audit.** The lock is derived state, so no audit_event per refused statement (a refused statement rolls back). The reset already writes its audit row and owner notice [doc C-03]. Web logs a refusal on a locked entity as its route's usual refusal code, with no entity name. Asked of the lead, not a condition: whether co-owners of a shared entity should be notified when a member is reset [guess: not built today].

**S1. Step-up (Confirm it's you) column.** Confirm it's you needs `second_step_at` [doc C-03], so a locked user can complete no step-up anywhere; the first enrolment's stamp ends the lock in the same transaction. Every action the lock touches:

| §4.2.1 action | Step-up today | Locked shared entity | Own unshared Person |
|---|---|---|---|
| Read books, drafts, rules, cap table, consolidated totals | none | refused (L3) | allowed |
| Read membership list, audit rows | none | refused (L2, L3) | allowed |
| Save/post/reverse, chart of accounts, rules, upload, map account, sync, schedule, post/split/correct | none | refused (L2) | allowed |
| Link, relink, unlink connection | step-up | refused (L2); step-up unavailable anyway | refused until enrolment (R-7) |
| Set entity metadata, parent links | none | refused (L2) | metadata allowed; parent link forces enrolment (R-7) |
| Invite, offer | step-up | refused (L5, L2) | refused until enrolment (`require_enrolled_inviter`) |
| Withdraw invitation | none | refused (L5) | n/a (no invitation can exist while exempt) |
| Remove/demote members, own role, founder transfer, co-owner changes, cap-table edit, export, purge | step-up | refused (L2); step-up unavailable | export and purge force enrolment (R-7) |
| Accept an offer | step-up | refused (raise guard, step-up) | n/a |
| View, decline own offer | none | open point 1 | n/a |

No row gains a password-only step-up path; the ruling must not add one.

## 2. The three open points

### 1. Name or count for a locked entity

- **Mechanism.** L9 returns either `(entity_id, name)` per locked entity, or a count.
- **Attacker.** The password-only holder. With **name**: they learn the names of the shared entities the user belongs to ("Mosko Family Trust", a business name) and that the user is a member. With **count**: they learn a number. Neither gives a balance or a member. Today (the redirect) they learn nothing [code hooks.server.ts:146; `my_second_step` 0027 gives invitations only as a count "with no entity named", A2].
- **Stronger option: count**, the A2 precedent. Cost: the designer's per-entity greyed-out rows in the selector, Entities screen and roll-up map become one line ("2 shared entities are locked until you set up MFA"); the roll-up map shows no locked nodes; the user cannot tell which entity is which. The legitimate user knows their own entities.
- **Recommendation: count.** Name is a small widening of what a password-only session reaches compared with today, and per my standing rule a widening goes to the Principal as an R- entry, not under the lead's delegation. If the lead prefers name for usability, it needs a new Open Risk entry approved by the Principal: "a password-only session after a reset reads the names of the user's shared entities" (exposure through L9; source `hooks.server.ts:146` removal).

### 2. A reset sole owner leaves no effective owner

- **Mechanism.** L2 makes `has_role(owner)` false for them; L6 keeps the role row, so `owner_count` and `effective_owner_count` still say 1.
- **Under L6 (counts unchanged).** A sole owner's entity has nobody who can do owner acts until they enrol; managers keep working. Nothing is lost, nobody gains. In a multi-owner entity a locked owner is still in the approver set and cannot approve, so a change waits, declines or expires, and then the founder's force path applies as today [doc §4.2.2].
- **The alternative (a locked owner stops counting; the 2026-11-27 comment's "become one").** Attacker: a co-owner who wants a fellow owner out without their approval. They persuade the operator to reset that owner (impersonation on the call, the T- path INFRA §7.5 checks for), and during the lock `effective_owner_count` drops to 1: they become sole owner, can invite and offer without approval (0031:194, 0031:224 [code]) and remove the reset owner through the single-owner path. A sole-owner entity would also show 0 owners, which `keep_an_owner` and the gates treat as "entity not available" or refuse in ways nobody has tested [guess].
- **Stronger option: L6, counts unchanged.** Cost: an entity whose only owner is reset has no owner acts until they enrol (availability, fails closed); an owner-approval waits on a reset co-owner.
- **Recommendation: L6.** No risk acceptance needed: it is fail-closed. The comment of 2026-11-27 should be answered "no" on the issue.

### 3. A shared own Person

- **Mechanism.** `own_person_exempt` is false once the own Person has another member or a live invitation (0013:65) [code]. Under L1 a reset user's shared own Person is locked like any shared entity, and they may have no usable entity at all.
- **Option A (follow the exemption exactly).** Attacker reaches nothing on the shared Person. The user sees the set-up prompt only (W3), which is today's behaviour for them.
- **Option B (own Person always usable, shared or not).** Attacker: the password-only holder reads and writes books another member relies on (a spouse who is manager on the Person). The other member's data rights are then guarded by the victim's password alone, which C-03 forbids for every shared seat [doc].
- **Stronger option: A.** Cost: a reset user whose Person is shared does nothing until they enrol; no new entity, since creating one needs a second step [doc §4.2.1 "Create an entity"].
- **Recommendation: A.** One predicate (L1), no risk acceptance. B would need one, described from `own_person_exempt` 0013:65 and C-03.

## 3. Tests to be shown red on the fault (planted mutants)

1. `lock_has_role_viewer` — revert L2 to manager/owner only; a locked viewer's SELECT and a locked manager's viewer-level read must go red.
2. `lock_visible_entities` — remove the lock from `visible_entities`; every F1 table read by a locked manager must go red (one assertion per table, from `pg_policies`).
3. `lock_reset_pending_own_person` — drop the `reset_pending()` term; an exempt user with a pending reset reading their own Person must go red.
4. `lock_own_person_exempt_positive` — the exempt own Person stays readable and writable with no factor (positive case; red if the lock ignores the exemption).
5. `lock_shared_own_person` — a Person with a second member locks for its unenrolled owner.
6. `lock_member_role_definers` — for each of `withdraw_invitation`, `entity_invitations`, `my_notices`, `issue_invitation`, `issue_offer`: a planted body with only `member_role` goes red; assert SQLSTATE and message.
7. `lock_counts_unchanged` — a planted `effective_owner_count` that skips locked owners lets the co-owner invite alone; must go red.
8. `lock_narrow_definer_columns` — add a column (role, type) to L9's result; the catalog pin goes red. Also: a non-locked entity, another user's entity, a purged entity each return no row.
9. `lock_policy_enumeration` — plant a new `poly_app` SELECT policy with `USING (true)`; L3's enumeration goes red.
10. `lock_redirect_both_states` (AC4) — run against the redirect build and the removed-redirect build with L2/L3 reverted: red on the removed build.
11. `lock_hand_typed_routes` — plant a route under `entities/[id]` that loads through `public.entity` without RLS (a definer); the manifest walk goes red.
12. `lock_reset_pending_redirect` — remove W1's reset branch; a pending-reset session reaching any page but set-up goes red.
13. `lock_worker_linker` — reset the linker mid-job; the job ends `principal_invalid` once, not retried; red with L2 reverted (job writes).
14. `lock_verifier_untouched` — verifier and purge results identical with the owner locked; red on a planted `has_role` in a verifier policy.
15. `lock_stamp_trigger` — a locked manager's `journal_entry` INSERT refused by 0042:341's check with its SQLSTATE and message.

Each refusal asserts SQLSTATE and message; each guard has its positive case (an enrolled member of the same entity passes).

## 4. SECURITY changes (after the ruling)

- §4.1 "the gate-only limit" and the edge paragraph (reset holds the user at set-up): rewritten — the database refuses every shared seat while locked; web holds only a pending reset.
- §4.1 "A raise needs a second step": "the only member who can lack one" paragraph gains the lock.
- §4.2 intro and §4.2.1: rows for membership list, audit rows, withdraw, offers (View, Accept, Decline line about the reset member), and the "Enforced by" column naming the lock; a note that `visible_entities` carries it.
- §4.2.2: a locked owner stays in the approver set and cannot approve.
- §4.6: "reaches only the set-up page until they enrol" corrected.
- §7 C-03: the gate-only sentence, the set-up paragraph (redirect scope), the Tested-by viewers clause; possibly a new control for the lock predicate and L9, with its tests.
- §3.2 TB-3: T-81 mitigation names the lock; a new T- entry for the narrow definer's disclosure.
- §11: an R- entry only if the lead chooses name (open point 1) or Option B (open point 3).
