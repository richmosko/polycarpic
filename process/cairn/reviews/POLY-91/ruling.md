# POLY-91 — Ruling: a raise without MFA is refused; N4 and the seating policy

Architect, 2026-11-30. Basis: the Principal's decision of 2026-11-30 (`process/DECISIONS.md`, "refused, not held"), the
migrations through `0027_passkey_sign_in.sql`, and seceng's conditions (`seceng-conditions.md`, this directory). Frozen once
pushed; changes come only as an addendum on the lead's request.

## 1. What exists today (read from the migrations)

| Piece | Where | State |
|---|---|---|
| Direct-path refusal | `app.require_second_step_for_role()`, trigger `membership_05_second_step` BEFORE INSERT OR UPDATE OF role; body in 0027 | INSERT of any role by an unenrolled user is refused (own exempt Person excepted). UPDATE: refused only when `OLD.role = 'viewer'` and `NEW.role` is manager or owner. **Gap:** manager → owner for an unenrolled (reset) manager returns NEW: the raise passes. Fixed in R1. |
| Multi-owner gate | `app.gate_owner_changes()` (0003), trigger 10 | `poly_app` cannot raise while the owner count ≠ 1; `poly_govern` and superuser pass. Correct; needs nothing. |
| Approval path | — | **Not built.** No `change_request`, `change_approval` or `app.apply_change` exists in any migration; ARCH describes them and they are POLY-112 (backlog, POLY-1.0). POLY-90 built none of it (its ruling, "Out"). See R2 and §5 Decide. |
| 1 → 2 revocation | `app.owner_transition()` (0023), trigger 80 AFTER INSERT OR UPDATE OF role | Locks the entity row, counts owners, revokes every unaccepted owner-issued invitation from two owners on. Correct. The POLY-90 note (cancel held raises under this lock) lapses: there are none. No change. |
| Seating at enrolment | `app.seat_claimed_invitations()` (0027), called by `app.sync_second_step()` when `second_step_at` is first set | Locks entity rows, then invitation rows; sets `accepted_at`, then `INSERT … ON CONFLICT DO NOTHING`. **N4:** an invitee already seated lower is marked accepted and keeps the lower role. Fixed in R3. |
| Seating at sign-up | `app.accept_invitations(bytea)` (0027) | Seats an enrolled viewer: INSERT first, then sets `accepted_at`, the reverse of POLY-90 R7's order. Same `ON CONFLICT DO NOTHING`. Fixed in R3. |
| Seating policies | `membership_seat` (0003, owner, `seat_creator`), `membership_accept_viewer` (0007, viewer), `membership_seat_claimed` (0013, manager/owner) | The last two let any `poly_govern` definer insert a row of that role for the marker's user on **any** entity. Replaced in R4. `membership_seat` is the same shape for owner rows; narrowed in R5. |
| `poly_govern` on `membership` | 0003 | INSERT only; no UPDATE. R3 needs `UPDATE (role)`. |

Already correct, tests only: the direct refusal of viewer → manager and viewer → owner, and the gate's refusal on a two-owner
entity.

## 2. The rules (migration `0028_role_raise_refusal.sql`)

**R1 — Direct path: any raise into manager or owner needs MFA.** `CREATE OR REPLACE app.require_second_step_for_role()`, same
owner, signature and grants. The UPDATE early return becomes: return NEW when `NEW.role = 'viewer'` or the rank of `NEW.role` is not
above the rank of `OLD.role` (rank viewer 1, manager 2, owner 3). Everything after is unchanged: lock `user` FOR SHARE, read
`second_step_at`, the own-Person exemption, else `RAISE EXCEPTION 'second_step_required' USING ERRCODE = '42501'`. A demotion of an
unenrolled member still passes. Nothing else writes on refusal: the statement aborts before the AFTER audit and transition
triggers.

**R2 — Approval path: declined at apply, refused at request.** Built by POLY-112 inside `app.apply_change`, ruled here so it builds
to this. For `kind = 'role_raise'` whose target role is manager or owner:
- *Order:* lock the entity row FOR UPDATE (the order `owner_transition` and every seating definer use), then the target `user` row
  FOR SHARE (as R1 does), then read `second_step_at`. Check before any approval count is acted on.
- *Unenrolled:* no exception (that would roll back the last approver's approval). Set `status = 'declined'`; one `audit_event`
  `change.declined`, entity = the request's, payload `{change_id, kind: 'role_raise', member_user_id, role, reason:
  'second_step_required'}`; one `notification` kind `role_raise.declined` to the requester and one to the member, payload
  `{change_id, entity_id, role, reason: 'second_step_required'}`, no email. The request never stays pending, and `declined` is
  terminal: the status trigger refuses `declined → *` (42501); a new raise is a new request with fresh approvals (seceng A2).
- *Same rule on rank:* manager → owner for an unenrolled member is declined too (R1).
- *At request:* the `change_request` INSERT check refuses a `role_raise` to manager or owner for an unenrolled target with 42501
  `second_step_required`, so the usual case never reaches approval.
- R1's trigger stays the backstop: if `apply_change` ever skipped the check, the UPDATE raises and nothing applies.
- *Any server raise route* (POLY-112, POLY-129) writes audit and notice only through these database writes, in the same
  transaction, and answers a refusal with one fixed sentence ("the member must set up multi-factor authentication first"), nothing
  about methods or reset timing (seceng D6).

**R3 — N4: a claimed invitation applies as a raise; never accepted without its effect.** In `seat_claimed_invitations`, per row,
after `accepted_at` is set (R7 order kept): `INSERT … ON CONFLICT (entity_id, user_id) DO NOTHING`; when no row was inserted, `UPDATE
public.membership SET role = r.role WHERE entity_id = r.entity_id AND user_id = v_uid AND rank(role) < rank(r.role)`. An existing
equal or higher role is left as is (never lowered): the invitation's effect already holds, and one `audit_event`
`invitation.accepted`, payload `{invitation_id, role, no_change: true}`, records it (seceng N2). The UPDATE fires R1 (the user is enrolled: this runs from
`sync_second_step` after `second_step_at` is set), the gate (passes `poly_govern`), the audit trigger, and `owner_transition`, which
revokes the entity's other direct invitations when this makes a second owner; the loop's existing re-ask (`AND revoked_at IS NULL`,
`CONTINUE WHEN NOT FOUND`) already handles that. `accept_invitations` sets `claimed_*`/`accepted_at` **before** its viewer INSERT and
drops `ON CONFLICT DO NOTHING` (a user created in this transaction holds no seat it could conflict with; a conflict must fail loudly).
*Why apply, not refuse:* it does not bypass approval. `gate_owner_changes` refuses a direct invitation INSERT while the owner count
≠ 1, and `owner_transition` revokes every unaccepted direct invitation when the count reaches 2, so an invitation live on a
two-owner entity can only be one an approved `invite` request wrote (POLY-112). On a sole-owner entity the inviter could raise the
member directly. Refusing would leave the invitee to ask again for a role already granted.

**R4 — One narrow seating policy per command.** `DROP POLICY membership_seat_claimed` and `membership_accept_viewer`; `GRANT UPDATE
(role) ON public.membership TO poly_govern`; create, both `TO poly_govern`, with `P` =
`user_id = app.current_user_id() AND EXISTS (SELECT 1 FROM public.invitation i WHERE i.entity_id = membership.entity_id AND
i.claimed_user_id = membership.user_id AND i.role = membership.role AND i.accepted_at = pg_catalog.now() AND i.revoked_at IS NULL)`:
- `membership_seat_invited FOR INSERT WITH CHECK (P)`
- `membership_raise_invited FOR UPDATE USING (user_id = app.current_user_id()) WITH CHECK (P)`
"Accepted in this transaction" (`accepted_at = now()`), not "unaccepted": both definers mark the invitation accepted before the
membership write (R3, POLY-90 R7), so at the write the row is already accepted. `poly_govern` already reads `invitation` (0007
`invitation_govern_read`). `invitation_set_once()` stops a past acceptance being rewritten to `now()`.

**R5 — The creator's seat narrowed (seceng P2).** Replace `membership_seat` with the same name and `WITH CHECK (user_id =
app.current_user_id() AND role = 'owner' AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = membership.entity_id AND
e.founding_owner_user_id = app.current_user_id()) AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.entity_id =
membership.entity_id))`. Where `poly_govern` cannot read a column the predicate needs, the builder adds a column-exact SELECT grant
and a role-targeted read policy, or one STABLE `poly_authz` definer answering the two facts (one `definers.json` entry); not a
wider grant.

## 3. Ownership and tests

- **backend:** `packages/db/migrations/0028_role_raise_refusal.sql` and its `meta/` journal entry; `packages/db/sql/definers.json`
  only if an entry's recorded body or grants change (no new definer, none dropped). `packages/tenancy` only if
  `permission-matrix.json` lists `poly_govern`'s membership privileges. No route, screen or TypeScript.
- **qa:** `tests/db/role-raise-refusal.test.ts` (new; add `'role-raise-refusal'` to `DB_AREAS.tenancy.tests` in
  `infra/ci/changes.mjs`); any catalog or grant snapshot test the new grant and policies change.

| # | Case | Expect |
|---|---|---|
| T1 | owner raises unenrolled viewer → manager; → owner | 42501 `second_step_required`; row unchanged; no new `audit_event` or `notification` |
| T2 | owner raises an unenrolled (reset) manager → owner | 42501 `second_step_required` (R1's gap) |
| T3+ | same raises for an enrolled member | applied; one membership audit row; → owner on a sole-owner entity revokes outstanding direct invitations |
| T4+ | owner demotes an unenrolled owner → manager and manager → viewer | applied |
| T5 | N4: user seated viewer, holding a claimed manager invitation (fixture-built), enrols | role = manager; invitation accepted; one audit row |
| T6 | N4: seated owner, claimed viewer invitation, enrols | role stays owner; invitation accepted; one `invitation.accepted` audit with `no_change` |
| T6b | N5 matrix: invitation viewer/manager/owner × no seat / lower / equal / higher seat | every invitation marked accepted has a seat ≥ its role |
| T6c | a claimed invitation revoked by the 1 → 2 transition, then enrolment | seats and raises nothing |
| T7 | N4 → owner on an entity with one owner and another direct invitation outstanding | role = owner; the other invitation revoked with its audit row and inviter notice |
| T8 | as `poly_govern` with the marker's user, INSERT manager/owner/viewer on an entity with no matching invitation; with a matching one not accepted this tx; with role mismatch; revoked | 42501 `new row violates row-level security policy for table "membership"` |
| T8+ | a matching invitation accepted in this transaction | INSERT passes |
| T9 | as `poly_govern`, UPDATE role with no matching accepted invitation | 42501 row-level security message; with one: passes |
| T10 | a definer seats for another user than the marker's | 42501 row-level security |
| T10b | R5: as `poly_govern`, owner INSERT on an entity the marker's user did not found; on one already holding a member | 42501 row-level security; positive: entity creation seats its founder |
| T10c | bypasses: `SET ROLE poly_app` / `poly_govern` from a superuser session raises an unenrolled member | 42501 `second_step_required`; an owner raising *another* user on their own Person likewise |
| T11 | catalog: `membership_seat_claimed`, `membership_accept_viewer` absent; no `pending_*` column on `membership`; no `app.hold_unenrolled_role` or `app.promote_held_roles` | true |
| T12+ | the existing sign-up viewer-seat tests (`auth-signup-invite`) after `accept_invitations` is reordered | still green |

R2's tests belong to POLY-112 (seceng A1–A5): request INSERT refused (42501 `second_step_required`); member reset before the last
approval → declined, one audit row, two notifications, no exception; `declined → pending/applied` refused 42501; reset after apply
leaves the role; a forced UPDATE past the check refused 42501; an enrolled member's request applies.
No test runs as a superuser session (seceng).

## 4. What POLY-166 can rely on

- Nobody holds manager or owner on a shared entity without MFA except a member an operator has reset; no write can raise anyone
  into either role without MFA (R1, R2), and no seat is taken without it (0027). No `pending_*` state exists to account for.
- `effective_owner_count` = owner rows; a reset owner still counts and still blocks the 1 → 2 revocation from re-firing. If
  POLY-166 makes an unenrolled owner non-effective, the gate's `owner_count` and `effective_owner_count` become one (POLY-90 §F).
- Lock order is entity row FOR UPDATE, then `user` FOR SHARE, then invitation and membership rows; POLY-166's checks inside
  `has_role` read, never lock.

## 5. Docs to change (not in this stage)

- **ARCH (architect):** §3.1c rewritten as the refusal (schema `pending_*` bullet, "The hold", the promotion, cancelling, held
  raises at 1 → 2, the approval flow, reads, the tests list); §3.1b "A raise waits for the second step" (line ~348) → declined at
  apply; §3.1b 1 → 2 paragraph: drop "a held role's promotion" and "a held raise does not trigger it"; tests list: drop held-owner
  cases; §2.4 Entities row: drop the held raise from `MembershipList`; §5 `notification` kinds: drop "Role raise waiting", add
  `role_raise.declined`; §3.5 `poly_govern` list: drop `app.promote_held_roles()`; seating policies per R4.
- **SECURITY (seceng):** A-25 and §4.1 "A raised role waits for enrolment" (~386–395), T-81, C-03, C-28, OQ-34, line ~459 "cancelling a held raise"; the list in `seceng-conditions.md`.
- **DESIGN (ux-designer):** the MFA flow chart near lines 591–618 (`raise --> held`, "a held raise or a waiting invitation") and
  the held-raise line in the members list, if any.

**Decided (lead):** the approval path is not built here; nothing it acts on exists. Criterion 2 moves to POLY-112, carrying R2
and seceng A1–A5 as requirements. POLY-91 closes on R1 and R3–R5. N4 is apply-as-raise, never lower, enrolled only (seceng N1–N3).
**Note:** 0007, 0013 and 0027 carry comments that are wrong after this ("Viewers only", "manager or owner", "UPDATE only");
applied migrations are not edited, so 0028's header states the current rule for each object it replaces.

## Addendum 1 — R5's form (lead's pick, seceng Addendum 1 @ 84779c74)

R5 is built as seceng's AD1–AD3, not as the inline predicate above. `poly_govern` reads only the marker user's own membership rows
(`GRANT SELECT (entity_id, user_id, role)`, policy `membership_govern_own_read USING (user_id = app.current_user_id())`), so the
founder-and-no-members check is `app.founder_seat_open(p_entity uuid)`: a STABLE `poly_authz` definer, EXECUTE `poly_govern` alone,
one new `definers.json` entry. `membership_seat` is `WITH CHECK (user_id = app.current_user_id() AND role = 'owner' AND
app.founder_seat_open(entity_id))`. No new `entity` grant to `poly_govern`. The builder note under R5 (a column-exact SELECT grant
or a definer, at the builder's choice) is replaced by AD1–AD3; seceng's tests (a)–(e) join §3's list.

**Addendum 1, continued — the migration scan (seceng AD4–AD6 @ 2a173967).** R3's `UPDATE public.membership … SET role = …` is a
column write; the C-85 scan (`packages/db/src/migrations-check.ts`) read it as a role switch. The scan blanks exactly AD4's match
(`UPDATE public.membership [[AS] alias] SET role =`, the expression after `=` still scanned) before every other check; no other table
or form is exempt. In the same change it closes AD5: the role setting written double-quoted in any case is matched like bare `role`;
any `SET [SESSION|LOCAL] U&"` is refused; a `set_config(` whose first argument is not a plain single-quoted literal is refused. AD6
pins `app.founder_seat_open` exactly. Ownership: backend owns `migrations-check.ts` and `migrations-check.test.ts` (packages/db),
with AD4's and AD5's pass and refuse cases, each refusal shown red on the current scan first.
AD7 (@ 1480e31b) joins it: a double-quoted or `pg_catalog.`-qualified `set_config` is read as `set_config`, and a `U&"…"`
identifier followed by `(` or `.` is refused; same owner and test file.
