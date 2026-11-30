# POLY-91 — red run (qa, stage 1)

Tree: 24fa90a2 plus the tests; migration 0028 absent (head 0027). Command (this file only):
`pnpm vitest run -c tests/db/vitest.config.ts tests/db/role-raise-refusal.test.ts`
Result: **82 tests, 57 red, 25 green.** No test was red or green against expectation. `tests/ci/db-areas.test.ts` and
`db-filter-imports.test.ts`: 115 pass with the new file listed in the `tenancy` area.

## Red, for the fault

| Tests | Count | What failed today |
|---|---|---|
| T2; T10c manager → owner under `SET ROLE poly_app`; T10c manager → owner on own Person | 3 | the raise applies (R1 gap, 0027 early return) |
| T5; T6b manager/viewer seat, owner/viewer and owner/manager seat; T6b two claims, viewer first | 5 | the lower seat is kept and the invitation marked accepted (N4) |
| T7 (viewer and manager seat) | 2 | same: no raise, so no transition revocation |
| T6; T6b equal-or-higher seat (6 of the matrix) | 7 | accepted with no `invitation.accepted` / `no_change` audit row (N2) |
| T8: INSERT viewer/manager/owner × none, unaccepted, accepted earlier, role, revoked, other entity | 18 | the row is inserted (`rows: 1`) (broad 0003/0007/0013 policies) |
| T10b founder clause; T10b no-other-member clause | 2 | the owner row is inserted (R5) |
| T11: broad policies; policy list; column grant | 3 | catalog is 0027's |

## Red only because `poly_govern` has no UPDATE grant today

All fail with `42501 permission denied for table membership`. They do not show a fault in 0027; they show the grant and the
UPDATE policy are absent, and they discriminate once 0028 adds them.

| Tests | Count |
|---|---|
| T9 refusals (manager, owner × six invitation faults) | 12 |
| T9+ positives | 2 |
| T10 UPDATE of another user's seat (expects 0 rows) | 1 |
| T10c under `SET ROLE poly_govern`, both raises (expects `second_step_required`) | 2 |

## Green today, expected (pins and positive cases)

| Tests | Count | Why green |
|---|---|---|
| T1 (both targets) | 2 | 0027 already refuses a raise out of viewer |
| T3 (three raises), T4 (two) | 5 | enrolled raises and lowering already work |
| T6b no seat (three), two claims with manager first | 4 | a fresh seat already works; the later lower claim is ignored |
| T6c (two) | 2 | the loop already re-reads `revoked_at` |
| T8+ (three), D4 (three) | 6 | positives; the second-step trigger already refuses an unenrolled seat |
| T10 INSERT of another user's seat | 1 | every current policy binds `user_id` to the marker |
| T10b+ (two) | 2 | the founder's seat and `seat_creator` work |
| T10c `poly_app` viewer → manager, switched role and own Person | 2 | 0027 covers a raise out of viewer |
| T11 no held-raise objects | 1 | never built |

## Second run: seceng Addendum 1 (AD1–AD3, AD6)

13 tests added after 157842ed. Tree: ec0d324c's documents, migration 0028 still absent. Same command.
Result: **95 tests, 69 red, 26 green.** All 82 above kept their result; none was red or green against expectation.

| AD test | Where | Red today because |
|---|---|---|
| (a) own rows only; no row with no marker | `AD(a)` (2) | `permission denied for table membership`: no read grant exists |
| (b) founder refused while another user holds a seat; creation seats the founder | T10b "founder while another member holds a seat" (red above: the row is inserted), T10b+ creation (green) | already in the first run |
| (c) one SELECT policy and its predicate; the exact column privileges | `AD(c)` (2) | no policy, no grant |
| (c), AD6: no `entity.founding_owner_user_id` read | `AD(c), AD6` (1) | **green today, expected** (never granted) |
| (d) an enrolled raise and a claimed invitation's raise still apply | T3 (green), T5 (red above, N4) | already in the first run |
| (e), AD6: signature, EXECUTE list, `poly_app` refused, true once, false five ways | `AD(e)` (8) | the function does not exist |

The "five ways" are: a member seated (own or another's), another user's entity, a purged entity, no marker. The purged case
cannot isolate the definer's `purged_at` conjunct: `entity_founder_tombstone_check` (0022) gives a tombstone no founder.
Pinned by predicate, not by name: the read policy (AD1 names it `membership_govern_own_read`).
AD4–AD6 scanner tests are backend's; their red is reproduced from backend's first sha at stage 2.

## Scanner red states (AD4, AD5, AD7; backend's tests, reproduced by qa at stage 2)

`packages/db` checked out at each test-first sha, then `pnpm --filter @poly/db exec vitest run src/migrations-check.test.ts`.

| Sha | Result | What was red |
|---|---|---|
| 0a36b4ae | 20 red, 14 green | the seven AD4 forms that must pass; twelve AD5 forms that must be refused; "the migration folder has no problems" |
| a1c52538 | 5 red, 37 green | the five AD7 quoted, qualified and escaped `set_config` calls |
| aa9acdf5 (built) | 44 green | none |

## Notes

- The act under test in T8–T10b runs as session `poly_migrator` (not a superuser) with `SET LOCAL ROLE poly_govern`; the helper
  asserts both. T10c's two `SET ROLE` cases use a superuser session that has switched role, because D5 asks for exactly that.
- No P case "invitation claimed by another user, accepted in this transaction": no non-superuser transaction can build it
  (`poly_govern` accepts only the marker user's claim). T10 covers the seat for another user. For the same reason T10's INSERT
  case does not isolate the `user_id` conjunct.
- T6 asserts the `no_change` audit payload's `role` is the invitation's role (ruling R3; the ruling does not say "invitation's").
- T12 and the catalog snapshots 0028 changes (`pgtap/04_tenancy.sql` counts three `poly_govern` INSERT policies;
  `helpers/grants.ts` and `pgtap/09_*` may follow) are stage 2.
