# POLY-166 — Architect's pre-registered review checklist

Written before the build, against `ruling.md` @ 5f41c69c and decision 10 (@ 16293a3d). The verdict reads every row; a row unmet is
a fail with its evidence sha. Two halves: what the test must assert, so a wrong build cannot pass it (A), and what the diff must
show, read from the tree, not from a report (B).

## A. Per test: the assertion that would pass a wrong build, and what is required instead

| T | Weak assertion | Wrong build it passes | Required |
|---|---|---|---|
| T1 | "a locked member reads 0 rows" on a table with no seeded rows | R3 missing; table was empty | rows seeded for the entity and read by an enrolled member first (positive), then 0 for the locked one; the table list is read from `pg_policies` (14), not typed out |
| T1 | probes a locked **manager** only | lock left at manager/owner rank (decision 1) | viewer, manager and owner each |
| T2 | expects any error | a CHECK or FK refusal, not RLS | 42501 and `new row violates row-level security policy for table "<t>"` per group |
| T2 | the locked fixture also lacks the membership row | non-member refused, lock never exercised | the same user's row exists and an enrolled twin on the same entity passes |
| T3 | INSERT refused by `journal_entry_insert`'s policy | the stamp trigger's check removed | the policy is satisfied (or bypassed as `poly_journal` path) so the 0042:341 message is the one raised |
| T4 | own Person checked by a read only | lock applied to writes on the exempt Person | one write per group passes on the exempt Person with no factor |
| T5 | shared Person tested with a second member only | exemption ignores live invitations | also a live unexpired invitation, and an expired one (stays exempt) |
| T6 | pending reset tested on a shared entity | `reset_pending` term dropped from R1 | the exempt own Person, locked while the reset row exists, open after enrolment |
| T7 | `issue_invitation` refused with step-up absent | lock check missing (step-up refuses first) | the answer is P0001 `not_found`, never `step_up_required`; a planted `member_role`-only body goes red |
| T7 | `entity_invitations`/`my_notices` "return nothing" with no rows seeded | R5 filter missing | rows exist and an enrolled owner of the same entity sees them |
| T8 | count tested by `owner_count` value only | gate counts differ from the definer | the co-owner's invite refused 42501 with the governance-path message |
| T9 | count compared with a fixed number on one fixture | counts every seat, or unpurged only by luck | a locked seat, an unlocked seat, a purged locked entity, another user's locked seat: count = 1; columns pinned to one `integer`; a wrapped call raises 42501 with the ruled message |
| T10 | enumeration of `poly_app` only | a `poly_worker` policy with no guard | both roles; a planted `USING (true)` policy goes red |
| T11 | function list compared by count | one function swapped for another | the 12 names, exactly |
| T12 | AC4 tested with a user who is not locked | lock missing, no redirect needed | the same unenrolled member: reset row present → 303/403; reset row removed by fixture → no redirect and T1/T2 refusals; red with R2/R3 reverted |
| T13 | route walk over a typed list | a new `entities/[id]` route uncovered | list from the route manifest; status **and** body compared, locked vs never-held |
| T14 | "no rows written" for a reset linker | job scheduled, ran, failed each hour | `job_schedule` omits the connection; mid-run: `failed` = 1 and a second call in the run does not occur |
| T15 | verifier run on an entity with no locked owner | `has_role` planted in a verifier policy | the owner is locked in the fixture; results equal the unlocked run |
| T16 | `landingEntity` checked with no shared entity | own-row clause not changed | a newer locked seat exists; the answer is the own Person; `membership` SELECT shows no locked row |
| T17 | set-up page reached on a fresh account | R7 missing (no hidden Person) | a reset member whose own Person is hidden: 200, one Person row, no 23505 in logs |
| T18 | offer filter checked with no offer on a locked seat | R5 `my_offers` term missing | an offer on the locked seat (absent) and an invitation to a non-member (present) |
| T19 | invariant checked after reset only | enrolment leaves the reset row | both directions |
| hot path | timed on empty tables, or one run | anything | seeded rows, two warm-ups, 7-run median, both schemas, same machine, lid open; ≤ 1.25× each |

Every refusal: SQLSTATE and message. Every guard: an enrolled positive on the same entity. Each security test shown red on its
fault (the reverted rule named in the row), with the red sha recorded by qa.

## B. Diff checks (read from the tree at the build sha)

1. `0043_per_entity_lock.sql` is the only new migration; journal entry present; no applied migration edited.
2. `seat_locked`: plpgsql STABLE definer, `poly_authz`, `search_path = ''`, EXECUTE `poly_govern` only; enrolled read first, then
   `reset_pending(p_user)`, then the 2-arg exemption; NULL user → false; missing user row → locked.
3. No other function body copies the exemption or reads `app.reset_code` for the lock (grep `reset_code`, `self_user_id` in 0043).
4. `has_role`: still `LANGUAGE sql STABLE`, the K36 term kept, CASE ordering, the three grantees unchanged.
5. `visible_entities`: same grant (`poly_app`), lock per membership row.
6. `membership_select`: TO `poly_app` only; the own-row clause with `has_role(entity_id, 'viewer')`.
7. 1-arg `own_person_exempt` and 0-arg `reset_pending` are wrappers; owners, volatility and grants as before.
8. The six R5 bodies equal 0031/0032 bodies plus exactly the ruled change (diff each against its source); the target-user
   `member_role` calls (0031:201, :227, :431; 0032:29) untouched.
9. `my_locked_count`: exact-call check first, ruled message, one `integer`, purged excluded, 0 with no marker.
10. `own_person_present`: boolean only; `provisionPerson` returns `personId: null` with no INSERT when present but hidden.
11. `second_step_required` = `reset_pending()` with the NULL-user raise kept; `second_step_needed` untouched.
12. `job_targets` gains exactly the ruled term; no worker TypeScript changed.
13. `definers.json` and `tests/db/helpers/definers.ts`: exactly five new entries, no grant changed; `gate-check.sql` gains two.
14. `hooks.server.ts`: the redirect branch unchanged in text; `my_locked_count` read as its own statement only when not held;
    nothing in web decides the lock.
15. Web renders only decision 10's rows: selector count row + set-up item, Entities banner, the nothing-usable prompt, the redraw
    after set-up. No `#reset` banner, no locked-link page, no "Included under". No loader fetches entity data and hides it.
16. User-facing words: "multi-factor authentication (MFA)" glossed on first use, cover a viewer seat ("shared entities", not "own
    or manage"), name no entity, no reset detail.
17. `infra/ci/changes.mjs` lists both new test files; the `db` job time from the PR run is read against its 900 s cap.
18. C-85 scan passes on 0043 unchanged; `pnpm pre-pr` green on the combined tip.
