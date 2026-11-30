# POLY-91 — Architecture look at aa9acdf5

Read: `0028_role_raise_refusal.sql`, `definers.json`, `migrations-check.ts` (diff from b558693f) against the ruling and Addendum 1; ARCH 1.38.3 against the build. No run.

**No blocking finding.**

| Rule | Built | Result |
|---|---|---|
| R1 | UPDATE early return only when `NEW.role = 'viewer'` or rank does not rise; manager → owner reaches the check | matches |
| R3 | accept, `INSERT … ON CONFLICT DO NOTHING`, rank-guarded UPDATE, else `invitation.accepted` `no_change` audit; never lowers; re-ask on `revoked_at` kept | matches |
| R3 (sign-up) | `accept_invitations` claims/accepts before the viewer INSERT; no `ON CONFLICT` | matches |
| R4 | both broad policies dropped; `membership_seat_invited` / `membership_raise_invited` with the `accepted_at = now()` predicate | matches |
| R5 / AD1–AD3, AD6 | `membership_govern_own_read` own rows; column-exact SELECT, `UPDATE (role)`; `app.founder_seat_open` poly_authz, STABLE, EXECUTE poly_govern only, one `definers.json` entry; no `entity` grant | matches |
| AD4, AD5, AD7 | exemption regex exactly AD4's, applied before quote normalisation, so `SET "role" =` on membership is still refused; quoted `role`/`set_config` normalised; `U&"` setting and `U&"…"(`/`.` refused; non-literal `set_config` name refused | matches |

Backend's two readings, both accepted:
- `no_change` audit: actor `'user'`, actor and subject the claimant, role the invitation's. The definer runs only with a marker user (it returns early without one), and its one caller is that user's own enrolment, so `'user'` is the value `audit_membership` would derive. Payload carries `role`, which the ruling's form also names.
- Inline `array_position` rank: two sites in one file, the same literal array; a shared helper would be a new definer for no gain.

Non-blocking notes (no action this loop):
- `membership_raise_invited` admits any UPDATE to the invited role, a lowering included; only the definer's rank guard stops a lowering. Known in the ruling; a future definer reusing the policy must keep the guard.
- Lock order on the seat path is user (held since `sync_second_step` updated it) → entity → invitation → membership; on `apply_change` (POLY-112) it is entity → user. They do not meet on one user and entity in two orders today; POLY-112's ruling should check against this path.

ARCH 1.38.3 matches the build (§3.1c guard, seating, seating policies, `founder_seat_open`, the migration-check sentence). No change needed.
