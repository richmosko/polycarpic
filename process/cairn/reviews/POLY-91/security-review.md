# POLY-91 — seceng review of the built head aa9acdf5

Scope: `git diff main..aa9acdf5` over `packages/db/`, `tests/`, `infra/ci/changes.mjs`, against `seceng-conditions.md` (D, N, P) and Addendum 1 (AD1–AD7). A1–A5 and D6 are POLY-112's and POLY-129's (no request flow or raise route exists). I read the code; I did not run it (no containers). qa-91 owns the run, and CI on aa9acdf5 is the gate for the test column.

## Verdict: approved

No blocking findings. On the three points backend raised:

1. **`pg_catalog.set_config('role', …)` was already refused.** The old `set-config-role` regex has no word boundary before `set_config`, so it matched the qualified form. AD7 was wrong to list it as a gap. Five red tests plus one regression pin (a1c52538 → 1aacacaf) is the right record.
2. **The `U&"…" UESCAPE 'x'` refusal (c141ac04)** closes a real bypass of AD7's `U&"…"` rule: before it, a UESCAPE clause between the closing quote and `(`/`.` defeated the match. The mutation check counts as its red evidence. The pass case (`AS U&"d!0061ta" UESCAPE '!'`, not a call) shows it does not over-reach.
3. **Never-lower rests on the definer's WHERE, not on `membership_raise_invited`. Acceptable as built.**
   - The policy cannot carry it. WITH CHECK sees only the new row, and a rank test in USING can be met by a different invitation from the one WITH CHECK matches (two invitations accepted in one transaction).
   - A trigger refusing every `poly_govern` lowering would also block POLY-112's `owner_demote` through `apply_change`.
   - Reach of a faulty definer: the marker user's own row, lowered only to the role of an invitation on that entity accepted in the same transaction. `keep_an_owner` and `founder_holds_owner` still apply.
   - T6 and T6b pin the definer. No Principal acceptance is needed: this is a hypothetical definer fault inside the ruled design, not a new residual.

## Conditions → where met → test

| Cond. | Where met (aa9acdf5) | Proved by (`tests/db/role-raise-refusal.test.ts` unless named) |
|---|---|---|
| D1 viewer → manager/owner refused, nothing written | 0028 R1 body (trigger 05, BEFORE; audit and transition triggers are AFTER) | T1 (code, message, row, audit and notification counts) |
| D2 manager → owner refused | 0028 R1: early return only when `NEW.role = 'viewer'` or rank does not rise | T2 (red on 0027) |
| D3 lowering passes | same early return | T4 (owner → manager → viewer; equal rank) |
| D4 INSERT of any role refused unenrolled | R1 INSERT path unchanged | T8 D4 rows (with and without a matching invitation) |
| D5 bypasses narrow | superuser pass requires `current_setting('role') = 'none'`; own-Person pass requires `NEW.user_id = marker` | T10c (SET ROLE poly_app / poly_govern; another user on own Person) |
| D6, A1–A5 | not in scope: carried to POLY-112 / POLY-129 | — |
| N1 raise when higher | `seat_claimed_invitations`: INSERT … ON CONFLICT (entity_id, user_id) DO NOTHING, then UPDATE where rank(old) < rank(inv) | T5; T6b |
| N2 never lower; `no_change` audit | the same UPDATE's rank WHERE; audit insert when neither write hit | T6; T6b |
| N3 enrolled only | seating runs from `sync_second_step` after `second_step_at` is set; R1 backstops | T5 (enrol path); T8 D4 |
| N4 revoked claim does nothing; owner raise fires the transition | re-asked `revoked_at IS NULL` + `CONTINUE WHEN NOT FOUND`; the raise is `UPDATE OF role` | T6c; T7 |
| N5 accepted ⇔ effect | loop: every accepted row ends in an insert, a raise or a `no_change` record | T6b matrix + two-invitation order case |
| P1 seat/raise by invitation accepted this tx | `membership_seat_invited`, `membership_raise_invited`; `accept_invitations` now accepts before its INSERT, with no ON CONFLICT | T8/T8+, T9/T9+; pgTAP 05 S6; `second-step-gates` P3 |
| P2 founder's seat only | `membership_seat` → `app.founder_seat_open` | T10b, T10b+ (`seat_creator` path) |
| P3 negatives per role | as above | T8, T9, T10, T10b; T11 (exactly three INSERT/UPDATE policies, the two broad ones gone) |
| AD1 own-rows read, three columns | `membership_govern_own_read`; column grants | AD(a), AD(c); `helpers/grants.ts` snapshot |
| AD2 no `entity` grant to poly_govern | none in 0028 | AD(c)/AD6 |
| AD3 / AD6 the definer | `app.founder_seat_open(p_entity uuid)`: sql, STABLE, definer, `search_path = ''`, owner `poly_authz`, EXECUTE `poly_govern` only; `definers.json` entry | AD(e) (attributes, ACL, poly_app 42501, true/false cases incl. another user's seat, purged, no marker) |
| AD4 scan exemption | `MEMBERSHIP_ROLE_UPDATE` blanked before the other checks; ends at `=`; runs before quote folding, so `SET "role" =` on membership is not exempt | `migrations-check.test.ts` AD4 pass and refuse sets (0a36b4ae → 0e5850e1) |
| AD5 quoted / escaped / computed names | `"role"` folded to the bare word; SET [SESSION\|LOCAL] U&" refused; `set_config` first argument must be a plain literal | AD5 sets (same shas) |
| AD7 quoted / qualified `set_config`, `U&"…"` call or qualifier, UESCAPE | the same fold; the U&" … [UESCAPE 'x'] `(`/`.` rule | AD7 sets (a1c52538 → 1aacacaf; c141ac04) |
| T11 nothing held exists | catalog | T11 |
| CI wiring | `role-raise-refusal` in `DB_AREAS.tenancy` | `tests/ci/db-areas.test.ts` |

## Notes (non-blocking)

- Folding `"role"` to the bare word also refuses a legitimate `UPDATE <other table> SET "role" = …`. That fails closed and is acceptable; such a statement can use the bare name, and the refusal is not tied to membership.
- 0028's header states the current rule for each object it replaces (the 0007/0013/0027 comments are stale and applied migrations are not edited), as ruled.
- SECURITY 1.28.1 §4.1 matches what was built (seat and raise only by an invitation accepted in the transaction; the founder seat through `app.founder_seat_open`; own-rows read).
