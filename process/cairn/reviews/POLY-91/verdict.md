# POLY-91 — qa verdict on aa9acdf5

2026-11-30. **Code and tests: PASS. Criterion 5: NOT MET (one DESIGN sentence).** Not ready to close until the open line below
is fixed or the Principal accepts it. Documents re-searched at df6dcc6a; no code changed since aa9acdf5, so the runs stand. Full CI (dispatch 46488459056) is not part of this verdict. The security review
(ecde0764, approved) and the architecture look (940d0d01, no blocking finding) landed while it was written; neither covers the
DESIGN line below.

## Acceptance criteria

| # | Criterion | Result | Proving tests (`tests/db/role-raise-refusal.test.ts` unless named) |
|---|---|---|---|
| 1 | Direct path: every raise without MFA refused, nothing written | pass | T1, T2; D5 bypasses T10c; D4 insert; enrolled positive T3; lowering T4 |
| 2 | Approval path | not built; deferred to POLY-112 (unticked) | none |
| 3 | A claimed higher invitation applies; never accepted without effect | pass | T5, T6 (never lowers), T6b (3 × 4 matrix and two claims), T6c, T7 |
| 4 | Narrow seating policies | pass | T8, T8+, T9, T9+, T10, T10b, T11, AD(a), AD(c), AD(e) |
| 5 | No held-raise objects; ARCH, SECURITY, DESIGN describe the refusal | **fail** | objects: pass (T11). Documents: below |
| 6 | SQLSTATE and message per refusal, a positive case per guard | pass | the file: exact `{code, message}`; positives T3, T4, T8+, T9+, T10b+, AD(e)+. T10's UPDATE of another user's seat is not an error: it asserts 0 rows |

### Criterion 5: what still describes a held raise

| Where | Text | Owner |
|---|---|---|
| ~~`docs/DESIGN/styled-screens/entities.html` 107, 184–185~~ | **cleared at df6dcc6a** (DESIGN 0.24.2): the waiting row, the notices and the Cancel raise dialog (thumbnail changed in the commit, not viewed) | ux-designer |
| ~~`docs/DESIGN/design-system-spec.md` 943~~ | **cleared at df6dcc6a** (the search below no longer matches) | ux-designer |
| **`docs/DESIGN/design-system-spec.md` 665 (open)** | "Accepting a raise reaches the same block from the **Role raise waiting** notice." That notice belongs to the held raise; the ruling §5 drops it. It was there at aa9acdf5; my first search missed it | ux-designer |
| ~~`docs/SECURITY/index.html` 626~~ | **cleared at f245386b** (SECURITY 1.28.2, read in the diff): was "A raised owner still waiting for enrolment …" | seceng |

Also seen, outside the criterion: ARCH §3.1c's section hint still quotes PRD §5 "a viewer promoted to manager or owner enrols
before the new role takes effect". The quote does not say held; PM's and architect's call.

Re-search at df6dcc6a (ARCH, SECURITY, DESIGN; held-raise names, "raise" near waits/waiting/held/parked/promote, "accept a
raise", "raise waiting"): the other matches are the refusal itself, the rejected alternative (ARCH §3.1c), the test line that
says no `pending_*` object exists (SECURITY C-03), the anchor id `held-role`, and unrelated approval or invitation waits.
It is a phrase search, not a read of the three documents.

## Runs (qa's own, on aa9acdf5 unless said)

| Run | Result |
|---|---|
| `role-raise-refusal.test.ts` | 95 pass (also inside the 59 below); 69 red / 26 green without 0028 (`red-run.md`) |
| 59 of 71 `tests/db` files, by path, T12 `auth-signup-invite` included | 58 pass (1752 tests); `web-server` then lacked the web build, and passed alone after it (32 tests): 1784 pass, 0 fail |
| `tests/ci`, 29 files by path | 922 pass |
| `packages/db/src/migrations-check.test.ts` | 44 pass; red states reproduced (`red-run.md`) |

**The 12 db files not run:** `auth-client-ip`, `auth-refresh`, `auth-routing-pool`, `auth-service-main`, `enter-session-slide`,
`ops-status`, `ops-hardening`, `session-handle-attach`, `session-handle-definers`, `session-handle-pins`, `web-server-start`,
`web-server-limits`. None names membership, invitation, enrolment, a factor table or the second step (grep), none is in the
`tenancy` or `migrate` area, so 0028's functions, policies and grants and the scanner are outside what they assert. They do
apply the migration chain, which the 59 exercise. The full CI run covers them.

## Existing tests changed, and why

| File | Change | Required by |
|---|---|---|
| `tests/db/pgtap/04_tenancy.sql` | `poly_govern` INSERT policies on `membership`: 3 (`membership_seat`, `membership_accept_viewer`, `membership_seat_claimed`) → 2 (`membership_seat`, `membership_seat_invited`); now pinned by name | R4, R5 |
| `tests/db/pgtap/05_invitation.sql` | same count 3 → 2; "one is limited to role = viewer" (1) → "both bind `app.current_user_id()`" (2); the manager-insert refusal kept, its message restated: no invitation, no seat | R4 |
| `tests/db/helpers/grants.ts` | `poly_govern` gains `membership` SELECT (`entity_id`, `user_id`, `role`), UPDATE (`role`), EXECUTE `app.founder_seat_open(uuid)` (R9 and A8 snapshots, three tests) | R4, AD1, AD3 |
| `tests/db/second-step-gates.test.ts` P3 | both users now hold a claimed invitation accepted in the inserting transaction; both expectations unchanged | R4 |
| `tests/db/auth-second-step.test.ts` K5 | the "before 0027" journal drops every entry from 0027 on, not 0027 alone | harness: a later migration cannot stay without 0027 |
| `tests/ci/db-areas.test.ts`, `infra/ci/changes.mjs` | `role-raise-refusal` listed in the `tenancy` area | ruling §3 |

AD1 has no `pg_policies` effect on the INSERT counts: its read policy is SELECT, pinned by `AD(c)`.

## Limits

- **AD(e), purged entity:** `entity_founder_tombstone_check` gives a tombstone no founder, so the founder test already answers
  false. The test pins the answer; no row can isolate `founder_seat_open`'s `purged_at` conjunct.
- No case for an invitation claimed by another user and accepted in the same transaction: `poly_govern` accepts only the marker
  user's claim. So no test isolates the `user_id` conjunct of the INSERT predicate; T10 covers the refusal.
- T10c's two switched-role cases run from a superuser session, as D5 asks. The other new acts under test as `poly_govern` run
  from session `poly_migrator`. The edited P3 keeps its file's earlier helper (superuser session, `SET LOCAL ROLE poly_govern`).
- No lock-order or concurrency test of the new raise was added; the existing founder and owner-transition race tests pass.
- R2 (approval path) has no test here; it is POLY-112's.
