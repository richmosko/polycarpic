# POLY-166 — seceng's build review

I read the branch tip 04ce163d: migration 0043 at d64edc63, R7 in `packages/tenancy/src/index.ts`, and web at ada9e4ff (hooks, layout, `app.d.ts`, `SettingsNav`, the set-up page). The checks are against `seceng-conditions.md`, `ruling.md` with Addenda 1–3, and addendum 2's four conditions on `setUp`. I read the case lists of `tests/db/per-entity-lock.test.ts`, `tests/db/locked-routes.test.ts` and `apps/web/src/routes/layout.server.test.ts`. I ran nothing: no container suite, no mutant run.

**Verdict: pass, conditional.** Every rule I check is built as ruled. Nothing fails. The verdict becomes final only when these four land and I have read each sha:
1. qa's full gate, green.
2. The mutant runs, each named test shown red on its fault.
3. `hot-path.md`, within the 1.25× threshold.
4. Frontend's fix of the Playwright seeds: a held user made through the real reset path, not a fixture.

## Database (0043)

| Rule | Result | How (0043 at d64edc63) |
|---|---|---|
| R1 `seat_locked` | pass | plpgsql. The order is: NULL user → false; `second_step_at` set → false (one primary-key read); `reset_pending(p_user)` → true; otherwise `NOT own_person_exempt(p_entity, p_user)`. A missing user row reads as locked. Owner `poly_authz`, `REVOKE … FROM PUBLIC`, EXECUTE `poly_govern` only. |
| R1a `own_person_exempt(uuid, uuid)` | pass | 0013's body with `p_user` in all three places. VOLATILE, no grant. It reads `entity`, `membership` and `invitation` through `poly_authz`'s `USING (true)` policies (0007:14, 0003:266, 0013:20), so the check is right for a user other than the caller (`job_targets`). The one-argument form wraps it, with its grant kept. |
| R1b `reset_pending(uuid)` | pass | Owner `poly_govern`, which reads `app.reset_code` through `reset_code_govern USING (true)` (0027:31), so it is right for another user. EXECUTE `poly_authz` only. The caller-bound form wraps it. |
| R2 `has_role` | pass | The CASE puts the membership test first, so a non-member pays nothing more. The K36 job term is kept. Every role is covered, viewer included. |
| R3 `visible_entities` | pass | `AND NOT app.seat_locked(m.entity_id, m.user_id)`. |
| R4 `membership_select` | pass | `TO poly_app`, `(own AND has_role viewer) OR has_role manager`. |
| R5 member_role callers | pass | `issue_invitation` and `issue_offer` refuse with P0001 `not_found` ahead of step-up. `withdraw_invitation` checks before and again under the entity lock. `entity_invitations`, `my_notices` and `my_offers` gain the term. Target-user uses are unchanged. |
| R6 `my_locked_count` | pass | Exact-call check (42501). A count of membership rows on unpurged entities. 0 with no marker. Integer only. EXECUTE `poly_app`. |
| R7 `own_person_present` | pass | One boolean about the caller's own row. `provisionPerson` returns `personId: null`, with no INSERT, when the row exists but is hidden. |
| R8 `second_step_required` | pass | Returns `reset_pending()`. The NULL-user 42501 is kept. |
| R9 `job_targets` | pass | `AND NOT app.seat_locked(c.entity_id, c.linked_by_user_id)`. Owner `poly_authz`, the same as `seat_locked`. |
| AD1 own-row policies | pass | `audit_event_select`, `notification_select` and `notification_update` gain `(entity_id IS NULL OR NOT app.seat_locked_self(entity_id))`. `seat_locked_self` is EXECUTE `poly_app` only. |
| AD2 `my_offer_by_token` | pass | The second branch gains the term. |
| AD3 no reach to the two-argument forms | pass | `REVOKE … FROM PUBLIC` on all three; T22 pins it and goes red on a planted grant. |
| R10 unchanged | pass | The counts, `verify_chain`, purge and the backfill policies are not touched by 0043. |
| R11 / AD grants | pass on the diff | `definers.json` +6; `gate-check.sql` gains the three caller-bound functions. Whether the pins are green is qa's gate. |
| File hygiene | pass | It ends with `REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern`. Writes no rows. |

**Nit (no change to behaviour):** the comment in `issue_invitation` still says "the step-up is the first statement … nothing of the target is read before it". It is now the second statement. For a locked caller, `seat_locked` reads the target's membership and invitations first. That reveals nothing, because a locked caller gets `not_found` for every entity except their exempt own Person (D5). The comment should say so the next time the function is touched. It is not a blocker.

## Web

| Item | Result | How |
|---|---|---|
| W1 redirect | pass | `hooks.server.ts:150-151` is unchanged, and fires only on `second_step_required()`, which is now a pending reset. |
| The count | pass | `SELECT app.my_locked_count()` as its own statement, read only when the user is not held, into `locals.lockedCount`. If the read throws, `enter` throws and nothing is served (fails closed). |
| Layout | pass | Held: returns early, with no read. Otherwise: `locked` next to a `switcher` that the database has already filtered. No loader filters. |
| Addendum 2 (1): two fields, field by field | pass | `({ resume: s.step, hasPassword: s.hasPassword })`, no spread. `layout.server.test.ts:130-133` pins the object and that no email, passkey, `resetCodeNeeded` or `invitationsWaiting` appears. |
| (2) only when locked > 0 and not held | pass | `:136` (none locked: no key, no read); `:144` (held with a count: neither). |
| (3) own transaction, not in `enter` | pass | It goes through `mySecondStep(handle)` → `withSession`, in parallel with `myShell`. |
| (4) the keys test | pass | `:57`/`:63` exact key set. frontend's note named `layout-set-up.server.test.ts`. The tests are in `layout.server.test.ts` instead, which is fine. |
| W2 hand-typed id | pass on the case list | T13 walks every `entities/[id]` route and method from the manifest, and every page with `?entity=` (AD4): identical status and body or HTML, never a 500. |
| W3 what web shows | pass on the diff | The locked card, the selector row and the empty state read `locked` and `setUp` only. |
| R7 at runtime | pass on the case list | T17: 200 on `/settings/second-step`, still one Person, no unique violation logged. |

## Tests against my conditions

All of T1–T11, T14–T16 and T18–T22 are present by name in `per-entity-lock.test.ts`. T12, T13 and T17 are in `locked-routes.test.ts`. Each title names its fault, and the ones I read assert the planted fault is found: T10, T11 and T22. My numbered tests 1–15 map onto these. Whether each one is red on its fault is the mutant-run evidence I am waiting for.

## The Sessions tab on the held set-up page (ux-166's point)

What happens: `SettingsNav.svelte` always renders Sign-in and Sessions. A held user (pending reset) who follows Sessions gets a 303 from `hooks.server.ts:151` to `/settings/second-step?setup=1&next=/settings/sessions`, because only the set-up page and its `__data.json` are exempt. They land back on the page they left. After they finish, `next` takes them to Sessions. Nothing of the Sessions page is served while they are held.

Security answer: **this is not a leak, and the exemption must not be widened to make the tab work.** My POLY-91 rule 1 says exactly one route is exempt. The Sessions page would also be useless to a held user: the reset already revoked every session, and revoking needs a step-up they cannot complete.

**The tab should go while held.** Hide it when `data.held` is true, for example with a `held` prop on `SettingsNav`. That is a UX fix, not a security blocker: a link that bounces back looks broken. The lead's call, with ux-166.

## Outside the lock

`+error.svelte`'s ring style moved to `app.css` (frontend). That has no security effect.

## SECURITY doc

I will edit after the final verdict, per my conditions §4 as updated in `ruling-review.md`. No R- entry is needed.

## Follow-up: Addendum 4 and the e2e seeds (branch at 9d292257 / 449f8d90)

**Addendum 4 (create the Person, return `personId: null`): agree, no objection.** A held user gets an empty own Person with their founder seat, the same row every user gets on first sign-in. The seat passes `membership_05` through the one-argument exemption: the user's own entity, no other member, no invitation. Nothing is seated on a shared entity, no data is written, and the lock hides the row until enrolment (R1, pending reset). It reaches nothing a password-only holder could use. Keeping the throw when `own_person_present()` is false is right: an insert that wrote nothing is still a fault.

**Fourth condition (held users made by the real reset path): met except for `rita`.**
- Met. `serve.ts:81-85` and `viewer-gate.spec.ts:170-172, 222-224, 273-275` make held users with `polycarpic cli user reset-mfa` as `poly_operator` (`reset-fixtures.ts` `operatorReset`), after `ownPerson`. That is the real path: factors deleted, sessions revoked, outbox notice, audit row, and the reset row from the definer.
- Not met: `rita` (`passkey-fixtures.ts:51-53`) is still a reset row written by a superuser. For the lock alone she is a faithful stand-in: she never enrolled, so `second_step_at` is NULL and the reset row is all `seat_locked` reads. Her spec (`setup-dialog-states.spec.ts:100`) is titled "after an operator reset", though, and the real path is already built.
- The fix: make her by `operatorReset('rita@e2e.test')` in `serve.ts`, before her sign-in. Her code goes through the existing `resetCodes` map, and the spec reads it instead of `READ_OUT`.
- I ask for it before the PR. It is not a security fault, so if the lead prefers to file it, the verdict does not hang on it.

## Addendum 6 as built (5d66452e)

**Pass.** The diff matches Addendum 6 line for line.
- `has_role` is back to R2's `THEN NOT app.seat_locked(…)`, so there is one copy of the lock again, and the Addendum 5 cross-comments are gone with AF1.
- `app.role_entities(text)` is has_role's predicate in set form: rank, the `job_entity_id` rule, and `NOT seat_locked`. It is a `poly_authz` sql definer with `search_path = ''`, `REVOKE … FROM PUBLIC` and EXECUTE `poly_app` only. An unknown role gives `'{}'`.
- `audit_event_select` reads it once per statement, as an InitPlan with the `::uuid[]` cast. The actor arm keeps `seat_locked_self`.
- `definers.json` has one more entry, and `gate-check.sql`'s `app_execute` names it.
- In the tests, T10 accepts `role_entities` and shows that a policy guarded by it alone is not flagged. AG-eq covers every caller state, an invalid role and a job marker.

Cosmetic only: the policy text has `OR(actor_user_id` with no space.

The verdict is unchanged: a pass, conditional on qa's gate, mutants and hot path on this commit.

## Final verdict (gate.md, red-run.md and hot-path.md @ 6db7a8fe; code at 5d66452e)

**Unconditional pass.** All four conditions are met.

1. **qa's full gate: green** at tip 575e245a (code at 5d66452e). `tests/db` 3297 passed with one existing skip, e2e 293, unit 2139, `tests/config` 106. The one `pre-pr` miss is this Mac's Compose 5.8.1 against the 5.7.1 pin, which the branch does not touch.
2. **Mutants: 30 planted, 30 killed** on the final migration. All 15 of my numbered tests are covered:
   - 1: viewer rank. 2: `visible_entities`. 3: the pending reset. 4 and 5: the exemption and a shared Person.
   - 6: the five `member_role` definers. 7: the owner count. 8: the count's three faults. 9: T10's own plant.
   - 10: the redirect gone with R2/R3 reverted (AC4). 11: the planted route. 12: "the gate holds nobody".
   - 13: `job_targets`, and T14 under the `has_role` mutant. 14: the verifier's policy. 15: T3 under the `has_role` mutant.
   - The addenda's mutants (AD1, AD2, Addendum 6) are killed too.
   - One note: the `notification_update` mutant is caught only by the policy-text assertion. That is enough. An UPDATE also passes the SELECT policy, which hides the same rows, so the update changes 0 rows with or without the term. The text pin is what notices if someone drops it.
3. **Hot path within 1.25×:** (a) 0.045×, (b) 1.22×, (c) 1.02×.
   - (b) has little room (one round read 1.25), so any later change to the journal path's policies should be measured again.
   - The rounds are three, against §6's seven runs. I accept that, because the margin is decided by (b)'s rounds agreeing with each other.
4. **Playwright seeds: met, `rita` included.** `serve.ts:185` resets her with `operatorReset` before her sign-in at `:186`, and the spec reads her code with `readOutFor`. Every held user is now made through the real operator path.

The follow-ups I asked for (notifying co-owners of a reset, and the silent stop of a locked linker's imports) are filed on POLY-200. The nit about the `issue_invitation` comment stands for the next time that function is touched.
