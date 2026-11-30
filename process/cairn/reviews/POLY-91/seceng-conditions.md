# POLY-91 — seceng conditions (refusal, not held)

Read against origin b558693f (migrations 0003, 0007, 0013, 0023, 0027). Each condition: what must be true → the test that shows it red without the fix. Every refusal test asserts SQLSTATE **and** message; every guard has a positive case. No test runs as a superuser session.

## Facts the ruling must start from

- **F1. The approval path is not built.** No migration creates `change_request`, `change_approval` or `app.apply_change`; they are POLY-112 (backlog, POLY-1.0). At ≥ 2 owners, `app.gate_owner_changes()` (0003) refuses `poly_app`'s raise and invitation outright, so today no raise can happen on a multi-owner entity at all. POLY-91 cannot test the approval-path criterion. Conditions A1–A5 are therefore requirements **on POLY-112**, to be recorded there; POLY-91 ships D1–D6, N1–N5, P1–P3.
- **F2. Two permissive INSERT policies already admit more than `membership_seat_claimed`.** `membership_seat` (0003: own user, `owner`, any entity) and `membership_accept_viewer` (0007: own user, `viewer`, any entity) are ORed with it. Narrowing `membership_seat_claimed` alone changes nothing for an owner or viewer seat.
- **F3. "Unaccepted" cannot be the literal predicate.** Since 0023, `seat_claimed_invitations()` writes `accepted_at` *before* the membership INSERT (so the 1 → 2 revocation fired by that INSERT never matches the row being seated). At policy-check time the invitation is already accepted. Criterion 4's wording needs the form in P1.
- **F4. N4 is reachable today only at sign-up**: one new user holding two live invitations to the same entity (e.g. viewer then manager). The loop seats the first, the second hits `ON CONFLICT DO NOTHING` and is still marked accepted. POLY-129 will add existing-account claims and widen it.

## Direct path (D)

- **D1.** `poly_app` UPDATE viewer → manager and viewer → owner for a user with `second_step_at IS NULL` raises 42501 `second_step_required`; the row is unchanged (re-read after), and no `audit_event` or `notification` row was written by the statement (count before/after). Exists in 0027; the test pins it. Positive: the same UPDATE for an enrolled member applies and writes one `membership.updated` audit row.
- **D2. Manager → owner for an unenrolled member is refused too.** Today `require_second_step_for_role()` returns early whenever `OLD.role IN ('manager','owner')`, so a reset manager can be made owner with no second step — an owner counts toward `owner_count`, fires the 1 → 2 revocation and becomes a required approver. The early return must apply only when the role does not rise (rank NEW ≤ rank OLD). Red: on the 0027 body, `UPDATE … SET role='owner'` of an unenrolled manager succeeds.
- **D3. Lowering stays allowed.** owner → manager / manager → viewer of an unenrolled member passes the second-step guard (subject to the existing owner rules). Positive case only; it guards against D2 over-reaching.
- **D4. INSERT of any role for an unenrolled user is refused** (0027 behaviour), except the own-Person exemption. Test kept/extended per role.
- **D5. Bypasses stay as narrow as they are.** The superuser pass holds only for a superuser `session_user` with `role = 'none'`; a test under `SET ROLE poly_app` / `poly_govern` from a superuser session is refused. The own-Person pass holds only for `NEW.user_id = app.current_user_id()` on an exempt Person; a test where an owner raises *another* user on their own Person (which un-exempts it anyway) is refused.
- **D6. Nothing claims a raise outside the transaction.** Any server code path that performs a raise writes its audit and notification only through the database triggers, never before the UPDATE or in a separate transaction; a refusal returns a fixed answer to the raiser ("member must set up multi-factor authentication first"), nothing about methods or reset timing. (No web raise route exists today; this binds whoever builds it, POLY-129/POLY-112.)

## Approval path (A) — requirements on POLY-112

- **A1. Check before write.** For `kind = 'role_raise'`, `apply_change` locks the entity row, then the target user row `FOR SHARE`, then reads `second_step_at`. If NULL (or rising manager → owner per D2): `status = 'declined'`, reason `second_step_required`; no `membership` write. It must not rely on the D-trigger's exception: a rollback would leave the request pending and apply later on stale approvals.
- **A2. Declined is terminal.** The status trigger refuses `declined → *`; a new raise needs a new request and fresh approvals. Red: UPDATE status back to pending/applied is refused 42501.
- **A3. Exactly one `audit_event` (`change.declined`, reason, request id, target) and one notification each to requester and member**, in the same transaction; none if the raise applies normally (positive case: enrolled member, request `applied`, role raised).
- **A4. Timing.** (a) Approved while enrolled, reset before the last approval/apply → declined at apply. (b) Reset after apply → role stays, as any reset leaves existing roles (the gate-only limit, §4.1). (c) A fully-approved request re-confirmed after a tombstone re-runs A1. Attacker gain: a stolen password for a reset member gets the set-up page only; the request is never parked for them to collect.
- **A5.** The D-trigger stays as a backstop: a test that forces the membership UPDATE inside `apply_change` past A1 is refused 42501.

## Invitation seating (N4 → N)

**Ruling: apply-as-raise, never lower, never a way round approval.** An invitation still live at seating carries the authority the issuer had: issued directly by a sole owner (who could raise directly), or — once POLY-112 exists — applied through approval. Every direct invitation is revoked at 1 → 2 (0023), and `poly_app` cannot issue one at ≥ 2 owners (0003 gate). Refusing the claim instead is equally safe but leaves a dead invitation and asks the owner to redo it; I do not recommend it.

- **N1. Raise when the invitation's role ranks above the seat held:** the definer UPDATEs the role under the entity lock it already takes, re-asking `revoked_at IS NULL` at the write. Red: viewer seat + manager invitation → role still viewer and invitation accepted (today).
- **N2. Never lower.** Invitation role ≤ seat held → the invitation is accepted with no membership change and an `invitation.accepted` audit row recording `no_change`. Red: an owner holding a viewer invitation keeps owner.
- **N3. Enrolled only.** Seating runs in the enrolling transaction or for an enrolled user; an unenrolled user's claim stays claimed-unaccepted (the POLY-169 wait, not a held raise). The D-trigger backstops the UPDATE.
- **N4. Approval not bypassed.** Two owners, a live direct invitation is impossible (revoked at 1 → 2): test that a claim against an invitation revoked by the transition seats and raises nothing. An owner-role invitation raise fires `owner_transition` like any owner write.
- **N5. Accepted ⇔ effect.** After the loop, every invitation it marked accepted has a membership row at ≥ its role for that user and entity. Assert across viewer/manager/owner × no seat/lower seat/equal/higher seat.

## Seating policies (P)

- **P1. One predicate for invitation seats**, replacing `membership_seat_claimed` **and** `membership_accept_viewer`, on INSERT (and a matching UPDATE policy for N1) to `poly_govern`:
  `user_id = app.current_user_id() AND EXISTS (SELECT 1 FROM public.invitation i WHERE i.entity_id = membership.entity_id AND i.claimed_user_id = membership.user_id AND i.role = membership.role AND i.revoked_at IS NULL AND i.accepted_at = pg_catalog.now())` — accepted in *this* transaction (F3). `invitation_set_once()` stops a past acceptance being rewritten to now. The architect may substitute an equally tight in-transaction marker; "accepted_at IS NULL" plus reordering is acceptable only if the 1 → 2 revocation provably cannot hit the row being seated.
- **P2. `membership_seat` narrowed** to the creator's seat: `user_id = app.current_user_id() AND role = 'owner' AND EXISTS (entity e WHERE e.id = entity_id AND e.founding_owner_user_id = app.current_user_id()) AND NOT EXISTS (membership m WHERE m.entity_id = membership.entity_id)`.
- **P3. Red for each:** as `poly_govern` with a marker user, INSERT viewer / manager / owner on an entity with no matching invitation → 42501 RLS violation; owner on an entity they did not found / that has members → refused. Positive: a matching invitation seats; entity creation seats its founder.

## Dead or misleading after the refusal

- 0013 comment on `membership_seat_claimed` ("manager or owner") and 0007's "Viewers only (S6)" — both policies go (P1).
- 0027's comment on `require_second_step_for_role` ("role early return applying to UPDATE only") — wrong after D2.
- ARCH §3.1c and §3.1b: `pending_role`/`pending_*`, `hold_unenrolled_role`, `promote_held_roles`, "applied here and held", the held-raise test list — none built; architect's.
- SECURITY (below). `permission-matrix.json`: confirm no held actor/column was added (grep is clean in code and tests).

## SECURITY items that change (stage 2)

- §4.1 MFA: "A raised role waits for enrolment" block and its edges (held raise cancelled at 1 → 2, held owner ineligible for founder transfer) → the refusal, D2, N1–N2.
- §4.1 "The gate-only limit": "database-held form … must be built first" → points at the per-entity lock (POLY-166).
- §4.1 list of what requires set-up: "having a raise … take effect (held, below)".
- §4.x audit list: "cancelling a held raise".
- T-81 mitigation column; C-03 row ("held in `membership.pending_role`"); C-28 test text ("promote a held row", "held raise cancelled / approved one kept") → D1–D2, A1–A5, N, P3.
- OQ-34 and the ARCH-assumption index row citing A-25 (A-25's text is ARCH's; SECURITY cites it).
- Version: minor bump.

## For the Principal

1. Move criterion 2 (approval path) to POLY-112 as A1–A5. **Recommend yes**: nothing exists to test, and at ≥ 2 owners no raise is possible today.
2. N4: apply-as-raise (recommended) vs refuse the claim.

## Addendum 1 — `poly_govern`'s reads for R3–R5

Supersedes P2's inline `NOT EXISTS (… membership …)` form; P1, P3 and D/N stand. Basis: `poly_govern` has no read on `membership` before 0028; it already reads `entity` (0014 `SELECT (id, self_user_id)`, 0023 `entity_govern_lock_read USING (true)`); `poly_authz` already reads `entity.founding_owner_user_id, purged_at` (0023) and every `membership` row (0003 `membership_authz_read`).

- **AD1. Own rows only.** `GRANT SELECT (entity_id, user_id, role) ON public.membership TO poly_govern`; `CREATE POLICY membership_govern_own_read ON public.membership FOR SELECT TO poly_govern USING (user_id = app.current_user_id())`. Never `USING (true)`: every `poly_govern` definer, the sign-in ones included, would read the whole member graph. R3's UPDATE needs only the marker user's own row.
- **AD2. No new `entity` grant to `poly_govern`.** The founder fact is read by AD3, not by `poly_govern`.
- **AD3. One `poly_authz` definer answers R5.**
  ```sql
  CREATE FUNCTION app.founder_seat_open(p_entity uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
    AS $$ SELECT app.current_user_id() IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = p_entity AND e.purged_at IS NULL
                          AND e.founding_owner_user_id = app.current_user_id())
            AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.entity_id = p_entity) $$;
  ALTER FUNCTION app.founder_seat_open(uuid) OWNER TO poly_authz;   -- or created under SET ROLE poly_authz, as 0023 does
  REVOKE EXECUTE ON FUNCTION app.founder_seat_open(uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION app.founder_seat_open(uuid) TO poly_govern;
  ```
  `membership_seat` becomes `FOR INSERT TO poly_govern WITH CHECK (user_id = app.current_user_id() AND role = 'owner' AND app.founder_seat_open(entity_id))`. `definers.json` gains `{ "function": "app.founder_seat_open(p_entity uuid)", "owner": "poly_authz", "execute": ["poly_govern"] }`. It answers a boolean only, about the marker's own founding; it takes no lock.
- **Tests.**
  (a) As `poly_govern` with marker U, `SELECT … FROM membership` returns U's rows and none of another user's on the same entity.
  (b) U founded the entity and another user holds a seat on it: U's owner INSERT as `poly_govern` is refused, 42501 `new row violates row-level security policy for table "membership"`. Red against an inline `NOT EXISTS` under AD1. Positive: creating an entity seats its founder.
  (c) Catalog: exactly one `poly_govern` SELECT policy on `membership`, with qual `user_id = app.current_user_id()`; `poly_govern`'s column privileges on `membership` are exactly SELECT (entity_id, user_id, role), UPDATE (role), INSERT; no `poly_govern` SELECT on `entity.founding_owner_user_id`.
  (d) The ruling's T3 and T5 (an enrolled raise, a claimed invitation's raise) still apply.
  (e) `app.founder_seat_open` is owned by `poly_authz` and executable by `poly_govern` alone (`poly_app` refused 42501 permission denied); it returns false for an entity another user founded, a purged entity, and with no marker.

**AD4. The migration scan (C-85, `packages/db/src/migrations-check.ts`) and R3's column update.** Today `UPDATE public.membership m SET role = r.role` trips three checks (`function-role-clause`, `role-target` "cannot be read", `last-role-not-owner`). Quoting the column to dodge the scan is refused (rightly).
- *Exemption, exact form:* before every other check, blank out (replace with spaces, keeping offsets) only matches of
  `/\bUPDATE\s+public\.membership(?:\s+(?:AS\s+)?(?!SET\b)[A-Za-z_][A-Za-z0-9_]*)?\s+SET\s+role\s*=/gi`. The span ends at `=`; the expression after it is still scanned. No other table and no other form (`SET role TO`, `SET (role) =`) is exempt.
- *Tests (migrations-check.test.ts):* pass: R3's form with alias, with `AS m`, with no alias, upper and lower case, across line breaks, inside a `$fn$` body. Still refused, each with its existing check: bare `SET role = 'poly_app'`; `SET role TO poly_app`; a `CREATE FUNCTION … SET role = poly_app` clause; `UPDATE public.invitation SET role =`; `UPDATE public.membership SET role = 'x'; SET ROLE poly_app;` (the second statement flags `role-target` and `last-role-not-owner`). Every existing test unchanged.

**AD5. Quoted and computed role names: closed in this loop** (same file; a missed `SET "role" TO poly_app` clause makes a definer run as another role, which is what C-85 exists to stop). Postgres reads setting names case-insensitively, so:
- `function-role-clause` and the role-switch scan match `role` written bare, double-quoted in any case (`"role"`, `"ROLE"`), or as `U&"…"` (any `SET [SESSION|LOCAL] U&"` is refused outright: fail closed), after `SET`, `SET SESSION` and `SET LOCAL`.
- `set-config-role` also refuses any `set_config(` whose first argument is not a plain single-quoted literal (`'ro' || 'le'`, `E'role'`, a variable). No migration on the branch passes anything else (`set_config('app.user_id', …)` only).
- *Tests:* each of `SET "role" TO poly_app`, `SET "ROLE" = poly_app`, `SET SESSION "role" poly_app`, `SET LOCAL "Role" TO x`, `SET U&"\0072ole" TO x`, `set_config('ro' || 'le', 'x', false)`, `set_config(E'role', …)` refused, shown red on the current scan first; `UPDATE t SET "col" = 1` and `set_config('app.user_id', …)` still pass.

**AD6. Confirmed: no `entity` grant to `poly_govern`** (AD2). The definer qa pins is exactly `app.founder_seat_open(p_entity uuid) RETURNS boolean`, `LANGUAGE sql STABLE SECURITY DEFINER`, `search_path = ''`, owner `poly_authz`, EXECUTE `poly_govern` only (AD3).

**AD7. Quoted and qualified `set_config`: closed in this loop, as part of AD5.** A call is treated as `set_config` — and AD5's rules apply (the first argument must be a plain single-quoted literal, and `'role'` in any case is refused) — when its name is written bare, double-quoted in any case (`"set_config"`, `"SET_CONFIG"`: refusing the case-variant Postgres would not resolve is harmless fail-closed), and with or without a `pg_catalog.` / `"pg_catalog".` qualifier, whitespace allowed around the dot and before `(`. Any `U&"…"` identifier immediately followed by `(` or `.` is refused outright (fail closed).
- *Tests, each red on the current scan first:* `"set_config"('role', 'poly_app', false)`; `pg_catalog.set_config('role', …)`; `"pg_catalog"."set_config"('ROLE', …)`; `pg_catalog . "SET_CONFIG" ('role', …)`; `"set_config"(v_name, …)` (non-literal); `U&"set\005fconfig"('role', …)`. Still pass: `pg_catalog.set_config('app.user_id', …)` and `set_config('app.user_id', …)`.
- Anything outside this family (other ways to change the role setting, e.g. a dynamic `EXECUTE`) goes on POLY-134.
