# POLY-166 — Ruling: the per-entity MFA lock

Architect. Basis: the lead's decisions on POLY-166 (@ 870c3af1, decision 8 as corrected @ 87ab5c21), seceng's conditions
(`seceng-conditions.md` @ 65eb39bd), the inventory (`inventory.md`), migrations through `0042`. Tags: **[code]** read at
`87ab5c21` (file:line); **[count]** counted by script over the latest definition of every policy and function at that sha;
**(unmeasured)** a claim no one has measured. Frozen once pushed; changes come only as an addendum on the lead's request.

## 0. Three facts the ruling rests on

1. **A pending reset lasts until enrolment.** `app.reset_code` rows are deleted only by `sync_second_step` in the statement that
   sets `second_step_at` (0027:273) and replaced by a later reset (0027:96) [code]; there is no purge and `reset_pending()` reads
   no expiry (0027:105). So every reset user is "pending" until they enrol, and decision 5 keeps the full redirect for all of them.
   The invariant **reset row ⇒ `second_step_at IS NULL`** holds by the same two writes; §2 relies on it and qa tests it (T19).
2. **A locked owner cannot reach `issue_invitation` or `issue_offer` today** (settled with seceng from the code). A new session
   has `recent_auth_at` NULL (0013:618). It is stamped only by a first TOTP grant used in that transaction (0013:277-291), a first
   passkey enrolment (0013:268), or `complete_step_up`, which needs `second_step_at` (0021:318). Every stamp an unenrolled user can
   get ends the lock in the same transaction. Both calls fail at `recent_auth_ok()` (0031:186, :217), and the BEFORE INSERT trigger
   `invitation_05_second_step` (0013:772, `require_enrolled_inviter`) refuses `issue_row`'s INSERT (0031:156) with 42501
   `second_step_required`. R5's lock check in front of both is a third layer. The inventory's earlier "takeover path" was wrong
   and is corrected there.
3. **The own Person can be hidden.** Under the lock, `entity_select` hides the user's own Person while a reset is pending or once
   it is shared. `provisionPerson` (`packages/tenancy/src/index.ts:33-46`), run by `hooks.server.ts:29` on every signed-in request,
   would then INSERT a second Person, hit `entity_self_user_id_unique`, retry once and throw: **every request of a reset user,
   the set-up page included, would answer 500** [code]. R7 closes it.

## 1. The rules (migration `packages/db/migrations/0043_per_entity_lock.sql`)

**R1 — One predicate (seceng L1).** New `app.seat_locked(p_entity uuid, p_user uuid) RETURNS boolean`, plpgsql, STABLE, SECURITY
DEFINER, owner `poly_authz`, `SET search_path = ''`, EXECUTE `poly_govern` only. Body, in this order (plpgsql, so the order holds):
`IF p_user IS NULL THEN RETURN false` (no marker: every caller's own membership test already fails); read `"user".second_step_at`
for `p_user`; **set → `RETURN false`** (one primary-key read for an enrolled user); `IF app.reset_pending(p_user) THEN RETURN
true` (every entity, own Person included: decision 5, L4); `RETURN NOT app.own_person_exempt(p_entity, p_user)`. A missing user
row reads as not set: locked (fails closed). Nothing else reads the exemption or the reset row for the lock.
- **R1a** `app.own_person_exempt(p_entity uuid, p_user uuid)`: new, 0013:65's body with `p_user` for every `app.current_user_id()`,
  VOLATILE, `poly_authz`, no EXECUTE grant. The 1-argument form is `CREATE OR REPLACE`d to `SELECT app.own_person_exempt(p_entity,
  app.current_user_id())`; owner, volatility and grant (`poly_govern`) kept, so `membership_05`, `second_step_needed` and
  `check_factor_removal` follow unchanged.
- **R1b** `app.reset_pending(p_user uuid)`: new, owner `poly_govern` (it reads `app.reset_code` through `reset_code_govern`,
  0027:31), STABLE, EXECUTE `poly_authz`. The 0-argument form becomes `SELECT app.reset_pending(app.current_user_id())`, grants kept.
- STABLE `seat_locked` calls the VOLATILE exemption: it reads the calling statement's snapshot and takes no lock, which is POLY-91
  §4's rule for checks inside `has_role`. Stated, not a defect.

**R2 — `has_role` (L2).** `CREATE OR REPLACE`, still `LANGUAGE sql STABLE SECURITY DEFINER`, owner and the three grantees kept
(pgTAP 04:32-39 stays green): `SELECT CASE WHEN EXISTS (<0038:31-37 unchanged, K36 term included>) THEN NOT
app.seat_locked($1, app.current_user_id()) ELSE false END`. CASE fixes the order, so a non-member pays nothing more. Every role,
viewer included. The 38 policies [count; inventory §7], `journal_entry_stamp` (0042:341), `journal_line_open_entry` (0034:228),
`mint_job_grant` (0038:263), `my_entity_members` (0029:28) and `roleOf` (`packages/posting/src/reads.ts:10`) follow with no edit.

**R3 — `visible_entities` (L3).** `CREATE OR REPLACE`, same shape and grant: `… WHERE m.user_id = app.current_user_id() AND NOT
app.seat_locked(m.entity_id, m.user_id)`. The 14 SELECT policies that use it [count] follow with no edit.

**R4 — Own membership rows (decision 8 corrected).** `DROP POLICY membership_select` and recreate it `FOR SELECT TO poly_app` (its
role list since 0038:139) `USING ((user_id = app.current_user_id() AND app.has_role(entity_id, 'viewer')) OR
app.has_role(entity_id, 'manager'))`. A locked seat's own row is then invisible; no new grant. What read one's own row [code]:
`landingEntity` (`invitation.ts:84-90`) — now skips locked entities, no edit; `listMyEntities` and `createEntity`'s name check
(`entities.ts:108`, `:140`) — already filtered through `entity_select`; `lowerMember`/`removeMember` exclude the caller's own row.
No self-leave path exists (`membership_delete` is owner-only, 0003:272). The count definer (R6) reads as `poly_authz`, unaffected.

**R5 — The `member_role` caller checks (L5, decision 6).** Each `CREATE OR REPLACE`d with its 0031/0032 body and one change; the
target-user uses of `member_role` (0031:201, :227, :431; 0032:29) stay as they are.

| Definer | Change | Answer for a locked caller |
|---|---|---|
| `issue_invitation` (0031:177) | first statement: `IF app.seat_locked(p_entity, app.current_user_id()) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'` | P0001 `not_found`, before step-up |
| `issue_offer` (0031:208) | the same first statement | P0001 `not_found`, before step-up |
| `withdraw_invitation` (0031:245) | both checks (:255, :259) gain `OR app.seat_locked(v_entity, v_uid)` | P0001 `not_found` |
| `entity_invitations` (0031:465) | WHERE gains `AND NOT app.seat_locked(i.entity_id, app.current_user_id())` | no row |
| `my_notices` (0032:12) | WHERE gains the same term | no row |
| `my_offers` (0031:422; W4) | WHERE gains `AND (app.member_role(i.entity_id, u.id) IS NULL OR NOT app.seat_locked(i.entity_id, u.id))` | no row for an offer on a locked seat; an invitation to a non-member is listed as today |

For a locked caller `seat_locked` is true on every entity but an exempt own Person, member or not, so "locked" and "never held"
give the same answer (W2). `decline_offer` and `my_offer_by_token` are unchanged: they act on the caller's own offer and return
ids only; an offer on a locked seat is no longer listed.

**R6 — The count (L9, decision 2).** New `app.my_locked_count() RETURNS integer`, plpgsql, STABLE, SECURITY DEFINER, owner
`poly_authz`, `search_path = ''`, EXECUTE `poly_app` only. First statement: exact-call check against `SELECT app.my_locked_count()`,
else `RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501'`. Returns `count(*)::int` of the
marker user's membership rows on entities with `purged_at IS NULL` where `app.seat_locked(m.entity_id, m.user_id)`; **0 with no
marker**. No other column, no id, name, type or role. The own Person counts when it is locked.

**R7 — The own Person's presence.** New `app.own_person_present() RETURNS boolean`, sql, STABLE, SECURITY DEFINER, owner
`poly_authz`, `search_path = ''`, EXECUTE `poly_app`: `EXISTS (SELECT 1 FROM public.entity e WHERE e.self_user_id =
app.current_user_id())` (purged rows included, as the unique constraint is). `provisionPerson` reads the visible row first as
today; if none, calls it; true → returns `{ personId: null, created: false }` with no INSERT (`personId: string | null`); false →
inserts as today. One boolean about the caller's own row; no id leaves.

**R8 — `second_step_required()` holds a pending reset only (W1, decision 5).** `CREATE OR REPLACE`, same owner, grant and NULL-user
42501 raise; it returns `app.reset_pending()`. Its one caller is `hooks.server.ts:30` [code]. `second_step_needed()` is unchanged
and still serves `check_factor_removal` and `my_second_step`.

**R9 — The worker (L8, decision 7).** `job_targets` (0038:156) gains `AND NOT app.seat_locked(c.entity_id, c.linked_by_user_id)`,
so `job_schedule` (0038:238) no longer lists a locked linker's connection and nothing runs. A reset during a run, from the code
[code `apps/worker/src/jobs/import-poll.ts:21-44`]: the next guarded statement refuses (42501) or reads nothing; `ingest`'s
transaction rolls back; `recordFailedBatch`'s `enter_job` raises P0002 `job import_poll resolved no single principal` (0038:211),
which `.catch(() => undefined)` drops; the run logs one `import_poll.target` error and counts `failed` once; the next hourly run
does not schedule it. No retry loop exists. **seceng's `principal_invalid` and its audit_event do not exist in the code**: the
outcome is the log line, nothing written. No worker code changes. Rule auto-post (`auto_post_by_user_id`) is not built [code grep].

**R10 — Unchanged (L6, L7).** `owner_count`, `effective_owner_count`, `keep_an_owner`, `gate_owner_changes`, `owner_transition`,
the seating definers and `founder_seat_open` count and read role rows: a locked owner still counts (decision 3). `poly_verify`
(`verify_chain` reads its own policies, 0042:121-178), `poly_purge`, `poly_journal`'s backfill policies: untouched.

**R11 — Grants and catalog.** `definers.json` + `tests/db/helpers/definers.ts`: exactly five new entries — `app.seat_locked(p_entity
uuid, p_user uuid)` (poly_authz, [poly_govern]), `app.own_person_exempt(p_entity uuid, p_user uuid)` (poly_authz, []),
`app.reset_pending(p_user uuid)` (poly_govern, [poly_authz]), `app.my_locked_count()` (poly_authz, [poly_app]),
`app.own_person_present()` (poly_authz, [poly_app]); no existing entry's grants change. `infra/postgres/gate-check.sql` `app_execute`
(:95-98) gains `app.my_locked_count()` and `app.own_person_present()`. The migration ends on `poly_owner` with CREATE on `app`
revoked, as every migration does; the C-85 scan must pass on it unchanged.

## 2. Web (data seam ruled; rendering waits for DESIGN)

- **hooks** (`hooks.server.ts`): `enter` reads `second_step_required()` (now a pending reset) as today; when false, it reads
  `SELECT app.my_locked_count()` as its own statement into `locals.lockedCount`. The redirect branch (:145-150) is kept word for word
  and now fires for a pending reset only. A user who is only locked is not redirected; nothing in web checks the lock.
- **layout** (`+layout.server.ts`): the held branch stays; otherwise it returns `locked: locals.lockedCount` next to the switcher.
  Locked entities are absent from `switcher` because the database hides them; no loader filters.
- **No usable entity** (shared own Person; W3): `switcher` is empty, `resolveEntity` returns null (`shell-data.ts:21`), and every
  entity-scoped page shows its empty state with the set-up prompt.
- **Hand-typed id (W2, decision 8):** no route changes. Every `entities/[id]` route reads through RLS or R5's definers, so a locked
  id gives the non-member answer. Page routes take `?entity=`; `resolveEntity` already ignores an id outside the switcher.
- **W4:** `/settings/sessions` reachable; revoking another session needs step-up (0015:180), so it is unavailable to a locked
  user. `/api/v1/me/offers*` and `/api/v1/me/notices` per R5. `/invitation`, `/passkey-offer`: user-scope, unchanged; a seat still
  needs MFA (0027). Dashboard reads `listMyEntities` (filtered); `/reports` has no server load.
- **Rendering:** DESIGN's variant B (`docs/DESIGN/styled-screens/entities-locked.html` @ 08dfc708), walked below. Rows marked
  **conflict** are not built until the lead rules; everything else is buildable from `locked` and `switcher` alone.

| DESIGN state | Route | Data source | Verdict |
|---|---|---|---|
| `#selector-b`: one disabled row "4 more entities", Set up MFA, Manage entities | every signed-in page (shell) | layout `locked` (R6 via `locals.lockedCount`) | buildable |
| `#entities-b`: banner with the count; one card "4 more entities" | `/entities` | layout `locked` through `parent()` | buildable |
| `#entities-b`: the Person card's Included under "2 locked entities" | `/entities` | none: R6 returns a total, and parent links of a locked entity are hidden by R3 | **conflict**: needs a second number the count decision does not give; drop the line |
| `#entities-b` map circle "4 more entities" | — | — | not built (no map; criterion 3) |
| `#link-b`: a typed URL shows "this entity is locked" | `?entity=<id>` on any page | none: web cannot tell a locked id from an unknown one (decision 8, W2) | **conflict**: unbuildable by design; the answer is the never-held one (the page opens on another entity) |
| `#reset`: "Your MFA was reset, so 4 of your entities are locked … Your own Person works as usual" | `/entities` | — | **conflict**: decision 5 redirects a pending reset to `/settings/second-step` and locks the own Person, and §0.1 makes every reset user pending until enrolment, so this screen is never reached |
| `#unlocked`: Done reloads data in place, status line with the old count | `/entities`, any page | `invalidateAll()`; the count read before set-up | buildable |
| wording "owner or manager … You own or manage them" | all | — | **conflict**: decision 1 locks viewers too; the words must cover a viewer seat |
| the held set-up page (removed from DESIGN: `second-step-required.html` deleted) | `/settings/second-step` under the redirect | today's page | **conflict**: decision 5 keeps that page for every reset user; DESIGN must keep its drawing |

- **A1:** no audit row per refusal; web logs a locked refusal under its route's usual code, with no entity name.

## 3. Who builds what

| Role | Files |
|---|---|
| backend-lead | `packages/db/migrations/0043_per_entity_lock.sql` + `meta/_journal.json` (+ `0043_snapshot.json` if the generator writes one); `packages/db/sql/definers.json`; `tests/db/helpers/definers.ts`; `infra/postgres/gate-check.sql`; `packages/tenancy/src/index.ts` (R7) |
| frontend-lead | `apps/web/src/hooks.server.ts`, `apps/web/src/app.d.ts` (`lockedCount`), `apps/web/src/routes/+layout.server.ts`; rendering files after DESIGN's addendum |
| qa-engineer | `tests/db/per-entity-lock.test.ts` (new; add `'per-entity-lock'` to `DB_AREAS.tenancy.tests`, `infra/ci/changes.mjs:31`); `tests/db/locked-routes.test.ts` (new, web server; same list); `tests/db/pgtap/04_tenancy.sql` (shape of `seat_locked`, `my_locked_count`); updates to `second-step-gates`, `second-step-reset`, `offers*`, `import-policies`, `import-enter-job`, `entity-members`, `entities-api` where outcomes change; `apps/web/src/hooks.server.gate.test.ts`, `routes/layout.server.test.ts`, `routes/second-step-boundary.test.ts`; `packages/tenancy/src/entities.test.ts` or the provisionPerson test for R7; `process/cairn/reviews/POLY-166/hot-path.md` |

The permission matrix gains no locked actor this loop: T1–T3 probe every policy group and `pg_policies` enumeration covers new
ones, and a new actor across every tenant table costs `db` job time the cap does not have (779 s of 900 s).

## 4. Tests (each refusal asserts SQLSTATE and message; each guard has an enrolled positive case on the same entity)

Fixtures: the **reset member** is made by the operator path (`reset_second_step`); the **locked-only member** (unenrolled, shared
seat, no reset row) can only be built by a superuser fixture, since no path reaches it [code]; tests then run as `poly_app`.

| # | Case | Expect | seceng |
|---|---|---|---|
| T1 | locked-only viewer, manager, owner: SELECT on each of the 14 `visible_entities` tables | 0 rows; red with R3 reverted (one assertion per table, list from `pg_policies`) | 1, 2 |
| T2 | locked manager/owner: one INSERT per write group (ledger, custodial, import, posting, tenancy) | 42501 `new row violates row-level security policy for table "<t>"`; red with R2 reverted | 1 |
| T3 | locked manager: `journal_entry` INSERT | 42501, 0042:341's message | 15 |
| T4 | own exempt Person, no factor: read and write | pass | 4 |
| T5 | own Person with a second member, and with a live invitation | locked as T1/T2 | 5 |
| T6 | pending reset: own exempt Person | locked; red with `reset_pending` dropped from R1 | 3 |
| T7 | each R5 definer for a locked caller | the table's answer; red on a planted `member_role`-only body; `issue_*` answer `not_found`, not `step_up_required` | 6 |
| T8 | locked co-owner on a two-owner entity: the other owner invites | 42501 governance-path message; red on a planted count that skips locked owners | 7 |
| T9 | `my_locked_count()`: columns and type pinned; 0 with no marker; counts locked seats only; purged entity not counted; called inside a larger statement | `integer`; 42501 `an identity definer must be called on its own` | 8 |
| T10 | every `poly_app`/`poly_worker` policy names `has_role`, `visible_entities` or `current_user_id` | true; red on a planted `USING (true)` policy | 9 |
| T11 | catalog: functions whose body reads `second_step_at` are exactly the 12 ruled (§5) | true; red on a planted thirteenth | L1 |
| T12 | AC4: reset member → every page 303, API 403; locked-only member → no redirect, T1/T2 refusals hold | as stated; red on the removed-redirect build with R2/R3 reverted | 10, 12 |
| T13 | every `entities/[id]` route (from the manifest) with a locked id and a never-held id | identical status and body | 11 |
| T14 | linker reset: `job_schedule` omits it; mid-run reset: one `failed`, nothing written, no second attempt in the run | as stated; red with R9 reverted | 13 |
| T15 | verifier and purge on an entity whose owner is locked | results identical to unlocked | 14 |
| T16 | `membership_select`: locked user sees no own row of a locked entity; `landingEntity` returns the own Person | as stated | dec. 8 |
| T17 | R7: reset member's request reaches `/settings/second-step` with 200 | no 500, no second Person | — |
| T18 | `my_offers` for an offer on a locked seat; an invitation to a non-member | no row; listed | W4 |
| T19 | after `reset_second_step`, `second_step_at IS NULL` and a reset row exists; after enrolment, neither | as stated | §0.1 |

## 5. Catalog numbers [count]

- Policies of login roles by function: 38 `has_role`, 14 `visible_entities`, 21 neither (16 `poly_journal`; the 5 of `poly_app` all name `current_user_id`); R4 rewrites
  one, still `has_role`; Addendum 1 D1 rewrites three more (`audit_event_select`, `notification_select`, `notification_update`),
  which keep their function and gain `seat_locked_self`.
- Functions whose body reads `second_step_at` today: 12 (`accept_offer`, `begin_step_up`, `complete_step_up`,
  `consume_passkey_grant`, `enrol_proof`, `fresh_sign_in`, `my_second_step`, `require_enrolled_inviter`,
  `require_second_step_for_role`, `second_step_required`, `set_two_factor_enabled`, `sync_second_step`). After R1 and R8: the same
  less `second_step_required`, plus `seat_locked` = 12 (`seat_locked_self` reads it only through `seat_locked`: still 12).
- New definers: 6 (R11 and Addendum 1 D1). Replaced in place: `has_role`, `visible_entities`, `own_person_exempt(uuid)`,
  `reset_pending()`, `second_step_required`, `job_targets`, the six of R5 and `my_offer_by_token` (D2) = 13. Policies dropped and
  recreated: 4 (R4, D1).

## 6. Hot path (L10, decision 9)

(unmeasured) An enrolled caller pays one `"user"` primary-key read per `has_role` call that passes the membership test, and one per
membership row in `visible_entities`. qa measures once, locally, not in CI, on one container with the lid open: as an enrolled owner,
(a) SELECT 10,000 `audit_event` rows of one entity (per-row `has_role`), (b) one journal entry with 200 lines (per-row policy and
trigger), (c) SELECT 10,000 `journal_line` rows (`visible_entities`). Seven runs after two warm-ups, median, at 0042 and at 0043.
**Threshold: each median at 0043 ≤ 1.25 × at 0042.** Above it, the build stops and the ruling reopens (a per-transaction flag on the
marker). Results go to `process/cairn/reviews/POLY-166/hot-path.md`.

## 7. Docs (after the build)

ARCH (architect): §3.1b/§3.1c the lock, `membership_select`, the five definers, the redirect's scope. SECURITY (seceng): its §4 list.
DESIGN (ux-designer): the count-only states.

## Addendum 1 — seceng's review (D1–D4) and the web rendering (lead's request; review @ 58a5b19f, DESIGN @ d05849e2)

R1–R11 stand. D1, D2, D3 and D4 are all taken (lead, 2026-12-07). D5 is kept as written: `seat_locked` is true for a locked
caller on every entity they are not seated on, so "locked" answers like "never held"; qa does not change it.

**AD1 (D1) — the two remaining own-row reads.** New `app.seat_locked_self(p_entity uuid) RETURNS boolean`, `LANGUAGE sql STABLE
SECURITY DEFINER`, owner `poly_authz`, `SET search_path = ''`, EXECUTE `poly_app` only; body `SELECT app.seat_locked(p_entity,
app.current_user_id())`. In `0043`, each `DROP POLICY` and recreate it `TO poly_app` (its role list since 0038:141-142) with the term
`(entity_id IS NULL OR NOT app.seat_locked_self(entity_id))` (both columns are nullable, 0002 [code]):
- `audit_event_select` `FOR SELECT USING ((app.has_role(entity_id, 'owner') OR actor_user_id = app.current_user_id()) AND <term>)`
- `notification_select` `FOR SELECT USING (recipient_user_id = app.current_user_id() AND <term>)`
- `notification_update` `FOR UPDATE USING (recipient_user_id = app.current_user_id() AND <term>) WITH CHECK (recipient_user_id =
  app.current_user_id())`, so a row hidden from SELECT cannot be marked read either.
An enrolled caller pays one `"user"` primary-key read per row on these two tables (§6 covers `audit_event` already).

**AD2 (D2) — `my_offer_by_token`.** `CREATE OR REPLACE` with 0031:445's body; the second branch (0031:457-460) gains `AND NOT
app.seat_locked(i.entity_id, app.current_user_id())`. Owner `poly_govern`, which holds EXECUTE on `seat_locked` (R1); grant
unchanged. A locked caller with an old link gets no row, as for a token they never held.

**AD3 (D3) — no `poly_app` reach to the two-argument forms.** `seat_locked(uuid, uuid)`, `reset_pending(uuid)` and
`own_person_exempt(uuid, uuid)` carry no EXECUTE for `poly_app`, `poly_worker`, `poly_journal` or PUBLIC (each created with `REVOKE
EXECUTE … FROM PUBLIC` first). Only the caller-bound forms are `poly_app`'s: `seat_locked_self`, `my_locked_count`,
`own_person_present`.

**AD4 (D4) — T13 covers the page routes.** Every page route that reads `?entity=` (from the route manifest: today `/`,
`/dashboard`, `/transactions`, `/custodial-accounts`, `/entities` and any layout-driven page) gives identical status and rendered
HTML for a locked id and a never-held id; never a 500.

**Grants and catalog (R11, amended).** `definers.json` + `tests/db/helpers/definers.ts`: six new entries, R11's five plus
`app.seat_locked_self(p_entity uuid)` (poly_authz, [poly_app]). `gate-check.sql` `app_execute` gains three: `app.my_locked_count()`,
`app.own_person_present()`, `app.seat_locked_self(uuid)`. §5 is updated in place.

**Tests added.**

| # | Case | Expect | seceng |
|---|---|---|---|
| T20 | a locked user's own `audit_event` and `notification` rows on a locked entity; rows with `entity_id` NULL; an enrolled member's own rows on the same entity | SELECT 0 rows for the locked entity's rows, NULL-entity rows visible; UPDATE of a hidden notification updates 0 rows; enrolled sees them; red with the term removed from each policy | D1 |
| T21 | `my_offer_by_token` with the hash of a claimed, accepted invitation, caller locked on that entity; same caller enrolled | no row; one row with `joined_entity`; red with AD2 removed | D2 |
| T22 | `has_function_privilege(r, f, 'EXECUTE')` for r in `poly_app`, `poly_worker`, `poly_journal`, PUBLIC and f the three two-argument forms | false for every pair; red on a planted grant | D3 |
| T13 | extended per AD4 | identical status and HTML | D4 |

**Web rendering (DESIGN @ d05849e2; decision 10).** The lock is read live: `seat_locked` reads `"user".second_step_at` on every
call and nothing caches it (no marker flag). Every page load and `__data.json` request runs `handle` → `enter` in a new transaction,
which reads `second_step_required()` and `my_locked_count()` afresh. Enrolment commits `second_step_at` in the set-up dialog's own
transaction (`sync_second_step`, 0027:270-275) before Done, so `invalidateAll()` after Done reruns the layout load against the
committed state: the entities appear in `switcher`, `locked` reads 0, and the page redraws with no reload.

| DESIGN state | Route | Data source | Build |
|---|---|---|---|
| `#selector`: the Person; one `aria-disabled` row "N locked entities" / "Set up MFA to open them" / "Locked"; Set up multi-factor authentication (closes the list, opens the dialog); Manage entities | shell, every signed-in page | layout `locked` (> 0) from `locals.lockedCount`; `switcher` as today | `EntitySelector.svelte`, `+layout.server.ts` |
| `#entities`: `role="note"` banner with N and Set up MFA; the Person card as today; one dashed locked card "N locked entities" + Set up MFA | `/entities` | `data.locked` (layout data merged into the page's) | `routes/entities/+page.svelte`, one locked-card component in `lib/entities/` |
| map line "N more entities are locked" | — | — | not built (no map) |
| `#nothing`: selector "No entity" (disabled); every entity page the status block "Your entities are locked" + Set up MFA | shell and every entity-scoped page | `switcher` empty and `locked > 0` → `current` null (`shell-data.ts:21`) | the selector, and one shell-level empty-state variant (`lib/shell/EmptyState.svelte`), chosen in the shell, never per loader |
| `#unlocked`: Done → `invalidateAll()`; `role="status"` line "Multi-factor authentication is on. Your N locked entities are open." takes focus, with Dismiss | the page the dialog opened on | N held client-side from before Done; the reloaded data after | the set-up dialog's Done handler (`lib/second-step/`) |
| typed or stale link to a locked entity | `?entity=` pages; `/api/v1/entities/<id>/…` | none | no build: a page opens on a usable entity (`resolveEntity`); the API answers 404 `not_found`; nothing says the id is locked (T13, AD4) |
| pending reset: `second-step-required.html` | `/settings/second-step` via the kept redirect | `second_step_required()` = `reset_pending()` (R8) | no change; its words cover a viewer seat |
| New entity opens set-up first | `/entities` | `secondStepOff` as today | no change |

Copy is DESIGN's, word for word, for N = 1 and N > 1.

**Who builds what (rows changed).**

| Role | Adds to §3 |
|---|---|
| backend-lead | AD1–AD3 in `0043_per_entity_lock.sql`; the sixth `definers.json` / `tests/db/helpers/definers.ts` entry; the third `gate-check.sql` line |
| frontend-lead | `apps/web/src/lib/shell/EntitySelector.svelte`, `lib/shell/EmptyState.svelte`, `routes/entities/+page.svelte`, a locked card in `lib/entities/`, the Done handler in `lib/second-step/`; their unit and SSR tests beside them |
| qa-engineer | T20–T22 in `tests/db/per-entity-lock.test.ts`; AD4's page routes in `tests/db/locked-routes.test.ts`; `tests/db/pgtap/04_tenancy.sql` gains `seat_locked_self`'s shape |

## Addendum 2 — the layout's set-up state (lead's request; seceng-166 agrees, conditions below)

`+layout.server.ts` returns `setUp: { resume: 'password' | 'email_code' | 'factor'; hasPassword: boolean }` so the set-up dialog
opened from the selector or the nothing-usable block starts at the right step and asks no password of a password-less account
(POLY-169 O4). Source: `mySecondStep` (`packages/auth/src/web.ts:67` → `web/second-step.ts:43`); existing definers, no new SQL.
- Exactly two fields, built one by one from `SecondStep.step` and `.hasPassword`; never a spread of `SecondStep`. `resetCodeNeeded`
  is not sent: `locked` is read only when not held, and held means a reset is pending, so it is always false here.
- Present only when `locked > 0` and the user is not held; absent (no key) otherwise.
- Its own transaction, beside `myShell`; never inside `enter` (the hook gains no second-step read).
- Test (frontend, `routes/layout.server.test.ts`): the key set is exactly `{resume, hasPassword}` when locked and not held; no
  `setUp` key when held or when `locked = 0`.
Both fields are the caller's own account state, name no entity, and the pages are `no-store` (R10): not a widening.

## Addendum 3 — qa's two test deviations (`test-seam.md` @ fe28cf1b; lead's request)

**T2, tenancy group: 0 rows accepted, on the membership writes only.** `poly_app` has no tenancy INSERT guarded by `has_role`
[code: 0031 revoked the `invitation` INSERT; `membership` never had one], so an owner write filtered by its USING clause answers 0
rows, not 42501. Checklist A: `UPDATE public.entity` alone would pass a wrong build, because `entity_select` (R3) hides the row
before `entity_update`'s `has_role` (R2) is reached: R2 reverted, 0 rows still. The `membership` policies do not use
`visible_entities`, so they discriminate. Required: as the locked owner, `UPDATE public.membership SET role = 'viewer'` on another
member's manager row and `DELETE` of another member's viewer row, each 0 rows and the row unchanged (read as superuser); the enrolled
twin changes the same rows; **shown red with R2 reverted and R3 intact**. The entity UPDATE may stay as an extra row, not as T2's
tenancy evidence.

**`locked-routes.test.ts` in `ops`, SERIAL: accepted, with ops' paths widened.** A tenancy-only change does **not** run it today:
`ops.paths` (`infra/ci/changes.mjs:51`) covers `apps/web/src` and `packages/db` (shared) but not the packages T12, T13 and T17 depend
on: `packages/tenancy` (R7's `provisionPerson`, `landingEntity`, `listMyEntities`), `packages/auth/src/web*` (`myShell`,
`mySecondStep`) and the packages the `entities/[id]` routes call. qa adds to `DB_AREAS.ops.paths`: `/^packages\/tenancy\//`,
`/^packages\/auth\/src\/web/`, `/^packages\/(ledger|posting|import|secrets)\//`, and reports the `ops` area's time in the PR run.
`tests/ci/db-filter-imports.test.ts` and `db-areas.test.ts` must stay green.

## Addendum 4 — R7 when no own Person exists yet (qa-166 @ 9d292257)

A user with a pending reset and no own Person (an account whose Person was never provisioned) gets one inserted by
`provisionPerson`; the lock then hides it (R1: a pending reset locks the own Person), so the read-back finds nothing and the function
throws, and every page, the set-up page included, answers 500 [code `packages/tenancy/src/index.ts:42-50`].
**Ruled: create it, return `personId: null`.** The insert stays (every signed-in user keeps a Person, the invariant the rest of web
assumes; the founder seat passes `membership_05` through the 1-argument exemption, as today). After the INSERT, when the read-back
finds no row, call `app.own_person_present()`: true → `{ personId: null, created: true }`; false → throw as today (an insert that
wrote nothing is still a fault). Not skipping: a skipped insert would leave the user with no Person after enrolment until a later
request, and two code paths for one invariant.
- **Cause, confirmed from the code:** the INSERT passes `entity_insert` (0003:261) and the founder seat passes `membership_05` through
  `own_person_exempt(uuid)` (no other member); the read-back goes through `entity_select` → `visible_entities` → `seat_locked`, which
  is true under `reset_pending` (0043:61-62), so the row is hidden and `index.ts:49` throws; the transaction rolls back, so the next
  request repeats it. The frontend run's reading (`frontend-166-e2e-changes.md`) is right.
- **Real paths to "reset pending, no Person":** every account the sign-in service creates gets its Person in the sign-up transaction
  (`packages/auth/src/user-hooks.ts:111`, `provisionOwnPerson`, since POLY-152, 2026-11-17) [code]; a purged Person keeps its row,
  so `own_person_present()` is true. What is left: an account created before POLY-152 that never made a web request, then reset;
  and fixtures that create users outside the service [code for both kinds; whether such an account exists on staging is unknown].
  Rare, but the outcome is a lock-out with no way to enrol, so it is fixed in this loop.
- **Who builds:** backend-lead, `packages/tenancy/src/index.ts` only, after qa's red sha.
- **Test (qa, red first), at the database level** (frontend's fixtures now give those users a Person): in `tests/db/per-entity-lock.test.ts`,
  a user with no Person row and a reset made by `reset_second_step` as `poly_operator`; under that user's session marker call
  `provisionPerson` → `{ personId: null, created: true }`, no throw; afterwards exactly one `entity` row with `self_user_id` = that
  user (superuser read), and a second call returns `{ personId: null, created: false }`. Red on the current code with the message
  `provisionPerson: the Person is not visible after insert`. A unit case in `packages/tenancy` for the throw when
  `own_person_present()` is false. In `locked-routes.test.ts`, the same user's `/settings/second-step` → 200 (T17 extended).

## Addendum 5 — §6 reopened: the hot path (hot-path.md @ facc3f3f)

(a) read 2.07× at 0043 against the 1.25× limit. qa split it: `has_role`'s `seat_locked` call and AD1's `seat_locked_self` term each cost
one `app.seat_locked` call per row, about 18 µs each. That is mostly the cost of calling a SECURITY DEFINER plpgsql function with its
own `search_path`, not the primary-key read. Two changes, both in `0043`; nothing else in R1–R11 or AD1–AD4 changes.

**AF1, `has_role`'s enrolled path inline.** In the `THEN` arm, replace `NOT app.seat_locked($1, app.current_user_id())` with
`CASE WHEN (SELECT u.second_step_at FROM public."user" u WHERE u.id = app.current_user_id()) IS NOT NULL THEN true
ELSE NOT app.seat_locked($1, app.current_user_id()) END`. This is `seat_locked`'s own first branch: when `second_step_at` is set,
`seat_locked` returns false, so the answer is the same for every input, and an enrolled caller no longer makes the nested call. A
locked or unenrolled caller still goes through the one predicate. `seat_locked`, `visible_entities` and `seat_locked_self` are
unchanged.

**AF2, `audit_event_select` reordered.** `USING (app.has_role(entity_id, 'owner') OR (actor_user_id = app.current_user_id() AND
(entity_id IS NULL OR NOT app.seat_locked_self(entity_id))))`. It equals AD1's `(H OR A) AND T` because H implies T: `has_role` is
true only when `seat_locked(entity, caller)` is false, and it is false when `entity_id` is NULL. Owner rows skip the term; the actor
branch keeps it. The notification policies are unchanged; they are bounded by one user's rows.

**Live reads.** Nothing is cached and the flag on the marker is not used. Each call reads `second_step_at` in the calling statement's
snapshot, as `seat_locked` does, so a statement after enrolment in the same transaction sees the entities, and a reset takes effect at
the next statement.

**Expected cost (unmeasured):** (a) under 1.25×. Owner rows pay a sub-select on the `"user"` primary key in place of two definer
calls. (b) also drops, since its per-line `has_role` takes the same path. qa measures (a), (b) and (c) again as §6 describes. If (a)
is still above 1.25×, the ruling reopens once more, with the per-statement form (an InitPlan in the policy) as the next candidate.

**Re-run:**
- T1, T2, T3, T6, T7, T8, T12, T16 and T20: every `has_role` and `audit_event` refusal.
- T11: the catalog list of bodies reading `second_step_at` becomes 13, with `has_role` added.
- The equivalence test (new, qa, `tests/db/per-entity-lock.test.ts`): `has_role(e, r)` equals `EXISTS(seat at ≥ r) AND NOT
  seat_locked(e, caller)` over enrolled, unenrolled-exempt, unenrolled-shared and reset callers, for every role. It is red on a fast path
  that tests `IS NULL`, or one that skips `reset_pending`. It also covers an enrolled caller who has a `reset_code` row (a fixture
  outside the invariant), so a later change to `seat_locked`'s branch order turns it red. T11 names `has_role` among the 13.
- Comments: the `has_role` and `seat_locked` bodies each carry one line naming the other and the equivalence test.
- Mutants:
  - `has_role` with the lock arm removed: red.
  - the fast path always true: red.
  - AF2 with the actor branch's term dropped: red, on T20's locked actor row.
  - AF2 with `has_role` dropped: red, on the owner rows.
- Hot path (a), (b) and (c).

**Who builds:**
- backend-lead: the two statements in `0043`, plus the T11 catalog count in gate-check if it pins one.
- qa: the equivalence test first, red against a planted wrong fast path, then the re-runs.
- architect: ARCH's "an enrolled caller pays one primary-key read" line, after the measurement.

seceng-166 agrees to AF1 and AF2 (2026-12-07): AF1 gives the same answer for every input, and AF2 equals AD1. Its two conditions are
written in above: the equivalence test covers an enrolled caller with a reset row and T11 names `has_role`, and the two bodies carry
the cross-comments. The read is live and nothing is cached.

## Addendum 6 — §6 settled: the owner read once per statement (supersedes Addendum 5's AF1 and AF2)

Measured by qa @ f08d2a72 (hot-path.md, three rounds, ratio to 0042, (a)/(b)/(c)):

| Form | (a) | (b) | (c) |
|---|---|---|---|
| AF1 + AF2 (Addendum 5, built) | 1.45 | 1.20 | 1.01 |
| C1 (the user row joined inside `has_role`) | 1.47 | 1.19 | 1.0 |
| **C2, `has_role` as R2** | **0.045** | **1.17** | **1.0** |
| C2, keeping AF1 | 0.045 | 1.14 | 1.0 |

**AG1 — `has_role` back to R2 as first built.** AF1 is removed: it gained 0.03 on (b), and it was the one copy of `seat_locked`'s
first branch. T11 stays at the 12 bodies of §5, and seceng's conditions on Addendum 5 lapse with AF1.

**AG2 — `app.role_entities(p_role text) RETURNS uuid[]`**, `LANGUAGE sql STABLE SECURITY DEFINER`, owner `poly_authz`,
`SET search_path = ''`, EXECUTE `poly_app` only. Body: `coalesce(array_agg(m.entity_id), '{}')` over `membership m` where
`m.user_id = app.current_user_id()`, rank ≥ `p_role` (`has_role`'s CASE), `has_role`'s `job_entity_id` rule, and
`NOT app.seat_locked(m.entity_id, m.user_id)`. It is the set form of `has_role`, as `visible_entities` is of viewer. It shows the
caller only their own unlocked entity ids, which `visible_entities` already does. It gets an entry in `definers.json` and a row in
the catalog pin of `poly_app`'s set.

**AG3 — `audit_event_select`** `FOR SELECT TO poly_app USING (entity_id = ANY (((SELECT app.role_entities('owner')))::uuid[]) OR
(actor_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id))))`. The cast is needed, or
the policy fails with 42883. This gives the same rows as AD1: the array holds exactly the entities where `has_role(e, 'owner')` is
true. The owner arm is one InitPlan per statement.

**Live reads.** Each statement evaluates the array afresh; nothing is cached and the flag on the marker is not used. A statement
after enrolment, or after a reset, in the same transaction sees the new state.

**Unmeasured.** A caller's own actor rows on entities they do not own still call `seat_locked_self` once per row. They are bounded
by the user's own actions.

**In use.** No screen, route or job reads `audit_event` through `audit_event_select` today: no file under `packages/` or `apps/`
names the table outside schema and tests [code]. The holds (0021, 0027) and the verifier (0042) read it as `poly_govern` and
`poly_verify` under their own policies. A future activity screen is the first reader. Row counts per entity are not known.

**Re-run:**
- T20 and T22, plus T22's catalog pin with `role_entities` added.
- AG-eq (new, qa, `tests/db/per-entity-lock.test.ts`): `e = ANY(role_entities(r))` equals `has_role(e, r)` for every role, over
  enrolled, unenrolled-exempt, unenrolled-shared and reset callers, and under a job marker. An invalid `p_role` gives `'{}'`, just as
  `has_role` gives false.
- T10: its list of guard names gains `role_entities`, so a policy that uses only `role_entities` counts as guarded.
- T-audit (new): a locked owner reads 0 `audit_event` rows that others wrote on the locked entity, and all of them once enrolled.
- Mutants:
  - `role_entities` without the lock term: red on T-audit and AG-eq.
  - AG3 with the actor term dropped: red on T20.
  - AG3 with the owner arm dropped: red on the owner rows.
  - `has_role` with the lock arm removed: still red, on T1 and T2.
- Hot path (a), (b) and (c).

**Who builds:**
- backend-lead: revert AF1, add AG2 and AG3 in `0043`, and the `definers.json` / gate-check entries.
- qa: AG-eq and T-audit red first.
- architect: ARCH §3.1c after the build.

seceng-166 agrees to Addendum 6 (2026-12-07). `role_entities` is not a widening, since it shows only the caller's own unlocked ids, as
`membership_select` and `visible_entities` already do. AG3 gives the same rows as AD1. Its two asks are written in above: AG-eq
covers an invalid `p_role`, and T10 names `role_entities`.
