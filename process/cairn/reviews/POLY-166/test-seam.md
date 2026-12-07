# POLY-166 — test seam (qa-engineer)

Basis: `ruling.md` @ d220646f with Addendum 1; `review-checklist.md` Part A. Expected texts come from the ruling.

## Test files (qa writes all of these)

| File | Holds | `DB_AREAS` |
|---|---|---|
| `tests/db/per-entity-lock.test.ts` | T1–T11, T14–T16, T18–T22 | `tenancy` |
| `tests/db/locked-routes.test.ts` | T12, T13 (with AD4), T17, against the built web app | `ops`, and `SERIAL` in `tests/db/vitest.config.ts` |
| `tests/db/pgtap/04_tenancy.sql` | shape of `seat_locked`, `seat_locked_self`, `my_locked_count` | |
| `apps/web/src/hooks.server.gate.test.ts`, `routes/layout.server.test.ts`, `routes/second-step-boundary.test.ts` | `locals.lockedCount`, layout `locked`, the kept redirect | |
| the `provisionPerson` unit test in `packages/tenancy` | R7: `personId: null`, no INSERT | |

`locked-routes` differs from the ruling §3 list: it needs the fixed port 3000, so it must be `SERIAL`, and `tests/ci/db-areas.test.ts`
allows a `SERIAL` file in `migrate` or `ops` only. Component and SSR tests of the drawn states are frontend-lead's.

## Names the tests use (the ruling's; a build that differs is a failing build)

- `app.seat_locked(uuid, uuid)`, `app.seat_locked_self(uuid)`, `app.own_person_exempt(uuid, uuid)`, `app.reset_pending(uuid)`,
  `app.my_locked_count()` (one `integer`), `app.own_person_present()`.
- `provisionPerson` → `{ personId: string | null; created: boolean }`.
- `locals.lockedCount: number` (set by `enter` only when not held, from `SELECT app.my_locked_count()` as its own statement);
  layout data `locked: number` beside `switcher`.

## Fixtures (`tests/db/helpers/locked.ts`)

- **Locked-only member:** `lockOnly(db, userId)`: superuser, triggers off; no factor, `second_step_at` NULL, no reset row.
- **Reset member:** `operatorReset(db, email)`: the real `app.reset_second_step($1)` as `poly_operator`.
- **The count's text is exact:** web must send `SELECT app.my_locked_count()` with no alias; the result column is
  `my_locked_count`. Any other text is refused (`ON_ITS_OWN`).
- `company(db)`: a Business with its sole enrolled owner. `sharedEntity(db)`: a Business with an enrolled founder and, per role, `locked[role]` (to be locked) and `twin[role]` (enrolled,
  the positive case). `member(db)` / `seatAs(db, entity, user, role)` / `enrolAgain(db, user)`.
- `seedBooks(db, entity, owner)`: a row in every `visible_entities` table. `visibleTables(db)`: that list from `pg_policies`.

## How a refusal is named

`expectRefusal(tryAs(db, user, sql, values), WANT)`: refused at the statement with exactly `{code, message}`.

| Constant | SQLSTATE | Message | Used by |
|---|---|---|---|
| `RLS(t)` | 42501 | `new row violates row-level security policy for table "<t>"` | T2, T3, T5 |
| `NOT_FOUND` | P0001 | `not_found` | T7 |
| `ON_ITS_OWN` | 42501 | `an identity definer must be called on its own` | T9 |
| `GOVERNANCE` | 42501 | `owners and invitations change through the governance path while an entity has several owners` | T8 |

## One gap in the ruling's T2 wording

T2 asks for "one INSERT per write group (… tenancy)". `poly_app` holds no tenancy INSERT that a `has_role` policy guards: the
`invitation` INSERT grant was revoked by 0031 and `membership` never had one. The tenancy group is therefore asserted as the owner
writes that policy does guard, `UPDATE public.entity` and `UPDATE`/`DELETE public.membership`: **0 rows, row unchanged**, with the
enrolled twin changing the same row. No refusal message exists for it.
