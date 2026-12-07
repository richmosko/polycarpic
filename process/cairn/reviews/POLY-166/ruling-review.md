# POLY-166 — seceng's review of the ruling

I reviewed `ruling.md` @ 5f41c69c (the ruling's tip; only §0.2 differs from da30e0f7), with the decisions through decision 10 @ 16293a3d, against `seceng-conditions.md` @ 65eb39bd. Code was read at 16293a3d. Tags: **[code]** read (file:line), **[guess]** not read. I ran nothing.

**Verdict: builders may start on R1–R11 as written.** None of them needs changing. Two additions are MUSTs: D1 and D3, small and both in `0043`. They extend the decision-8 rule to two more own-row reads, so they land as an addendum alongside R4, not as edits to R1–R11. The other deltas are SHOULDs or test additions.

## §0.1 against my wording

My conditions were wrong on one point. The code agrees with the ruling's reading. `app.reset_code` is deleted only in the statement that sets `second_step_at` (0027:271-273), and `confirm_reset_code` records the session without deleting the row [code]. So a reset stays pending until enrolment, not until the read-out code is entered.

My preamble ("after an operator `reset-mfa` and the read-out code") and my message to the lead ("the read-out code not yet entered") described a locked-only state that real use can reach. Only a fixture can reach it. L4 as worded ("a pending reset locks every entity") is unaffected.

What follows: my password-only attacker is held by the redirect for as long as they lack the mailbox. The database lock is the layer that holds if web's check fails, or for a second reader. That is decision 10's reading, and I agree with it.

## Conditions

| Mine | Result | Note |
|---|---|---|
| L1 one predicate | met | `seat_locked(p_entity, p_user)` (R1). The order is fixed in plpgsql. A missing user row fails closed. T11 counts the functions that read `second_step_at` (12 after R1/R8). |
| L2 `has_role` | met | R2. The CASE order spares non-members. The grantees are kept. |
| L3 `visible_entities` | met | R3. T1 covers each table from `pg_policies`. |
| L3 enumeration | met, see D1 | T10 accepts a policy that names `current_user_id`. Two such own-row policies still expose locked entities (D1). |
| L4 pending reset | met | R1's `reset_pending(p_user)` term and T6. §0.1 corrects my reading of how long it lasts (above). |
| L5 member_role definers | met, see D2 | R5 covers all six, `my_offers` included (W4). `my_offer_by_token`'s second branch is left (D2). |
| L6 counts | met | R10 and T8. |
| L7 verifier, purge, journal, founder seat | met | R10 and T15. |
| L8 worker | changed, accepted | R9: `job_targets` drops a locked linker. A mid-run reset ends as one log line and a `failed` count, with nothing written. My `principal_invalid` and its audit row were a guess, and the code has neither [code `import-poll.ts:21-44` as the ruling reads it]. A shared entity's imports then stop silently until the linker enrols. That is availability, not a security fault. I ask that the co-owner-notice follow-up (A1) cover it. |
| L9 narrow definer | changed to count, met | R6 per decision 2: an integer, exact-call check, 0 with no marker, purged entities excluded, T9 pins it. |
| L10 hot path | met | §6 sets a 1.25× median threshold at which the ruling reopens. It is tagged (unmeasured) until qa's file lands. |
| W1 redirect | met | R8: `second_step_required()` = `reset_pending()`. The hooks branch is kept word for word. T12 covers both builds. |
| W2 hand-typed id | met, see D4 | The API and `[id]` routes go through RLS and R5. T13 needs the page routes' `?entity=` too (D4). |
| W3 web shows | met | The count comes from `locals.lockedCount` only. Nothing loads data and then hides it. The empty state is the set-up prompt. |
| W4 user-scope routes | met | Sessions: revoking needs step-up (0015:180). Offers per R5. |
| A1 audit | met | No row per refusal. Notifying co-owners goes to a follow-up issue. |
| S1 step-up column | met | Nothing in R1–R11 adds a step-up path. `issue_*` answer `not_found` ahead of step-up (R5, T7), and §0.2 settles that this is the third layer. |

## What the ruling adds that I did not ask for

- **R4, `membership_select` rewrite: agree.** `(user_id = me AND has_role(entity_id,'viewer')) OR has_role(entity_id,'manager')` hides a locked seat's own row, and an exempt own Person stays visible. The policy is `poly_app` only since 0038:139 [code], so recreating it `TO poly_app` is right. No self-leave path exists, and owner removals read through `has_role(manager)`. T16 needs its positive case: an enrolled member of the same entity still sees every row.
- **R7, `own_person_present`: agree, and it is needed.** Without it every request of a reset user answers 500 (§0.3). It returns one boolean about the caller's own row, so nothing leaks. The `personId: string | null` type change makes every caller handle null at compile time. T17 must assert that no second Person row exists afterwards.
- **R8: agree.** Its one caller is `hooks.server.ts:30`. I found no other caller in apps/ or packages/ [code grep at 440059d4].
- **R9's outcome:** accepted; see L8 above.

## Deltas (one batch)

**D1 (MUST, decision 8): the two remaining own-row reads.** `audit_event_select` is `has_role(entity_id,'owner') OR actor_user_id = app.current_user_id()`. `notification_select` is `recipient_user_id = app.current_user_id()`. Both are `poly_app` since 0038:141-142 [code]. Both tables carry `entity_id` and `payload` (0002:71-74) [code].

A locked user's own audit rows (`rule.created`, `provider_account.mapped`, invitation and membership events they made) and their notifications still return the locked entity's id and payload through RLS. No web code reads either table today [code grep], so this is not reachable through web. Decision 8 says count-only holds in the database, though, and these two policies are where it does not.

The fix: both policies gain `AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id))`. `app.seat_locked_self(uuid)` is a one-argument `poly_authz` definer, EXECUTE `poly_app`, returning `seat_locked($1, app.current_user_id())`. It must be a separate function because the two-argument `seat_locked` must never be executable by `poly_app` (D3). For an enrolled caller it is false, so nothing changes for them. For a locked caller it hides every entity-bound row except the exempt own Person's.

It adds a sixth definer to R11's list and to `gate-check.sql`. Test T20: a locked user sees none of their own audit and notification rows on a locked entity, and the enrolled positive case does see them. It goes red with the term removed.

**D2 (SHOULD, decision 8): `my_offer_by_token`.** The second branch (0031:457-460) returns `joined_entity = i.entity_id` for an accepted invitation the caller claimed [code], so a locked user holding an old link gets a locked entity's id. That branch gains `AND NOT app.seat_locked(i.entity_id, app.current_user_id())`. The definer is `poly_govern`'s, which already holds EXECUTE. Test T21 covers it. It needs the old mailed token, which is why it is a SHOULD and not a MUST.

**D3 (MUST, test): no `poly_app` EXECUTE on the two-argument forms.** With `seat_locked(p_entity, p_user)`, `reset_pending(p_user)` or `own_person_exempt(p_entity, p_user)` executable, `poly_app` could ask whether any user has a pending reset or a shared Person. R11 pins the grants through `definers.json`. T22 states this plainly: `has_function_privilege('poly_app', …)` is false for each of the three, and the test goes red on a planted grant.

**D4 (test): T13 covers page routes too.** For every page route that takes `?entity=`, a locked id and a never-held id give identical rendered output and status. The page then opens on another entity or on the empty state, never as a 500.

**D5 (note, no change): `seat_locked` true for non-members.** For a locked caller, `seat_locked` is true on every entity they are not seated on. R5 and D1 rely on this to make "locked" answer like "never held", and it means the function reveals nothing about whether an entity exists. Keep it. qa should not "fix" it to false for non-members.

## SECURITY changes after the build (my §4, updated)

- §4.1, the gate-only limit and the edge paragraph: the database refuses every shared seat while locked, and a reset holds the user at set-up until enrolment.
- C-03: the redirect now fires on a pending reset only. The "per-entity lock … manager and owner rights" sentence covers every role. The Tested-by line names T1–T22.
- §4.2.1, these rows: membership list (R4), audit rows (D1), withdraw, offers (R5).
- §4.2.2: a locked owner stays in the approver set.
- §4.6: the reset wording.
- T-81's mitigation.
- No R- entry: nothing decided needs one.
