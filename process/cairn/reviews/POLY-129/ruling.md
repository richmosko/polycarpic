# POLY-129 Part 1: build ruling (architect)

Basis: flow v4 (`flow-proposal.md`), seceng `design-conditions.md` and `design-review.md` @ de6ccd46, DESIGN §5.17 and `styled-screens/entities-access.html` @ 9a704190 (states only-person, new-entity, new-entity-error, setup-first, entities, switcher, row-menu, lower-confirm, remove-confirm, multi-owner, multi-owner-owner-row), `inventory.md`. Scope: create an entity, entity cards, members list, lower a role, remove a member, the top-bar switcher, the create control's enrolment gate, OpenAPI. Invitations, offers, pending rows, offer lines and every email belong to POLY-174 (§7). Claims about the tree were read at 9a704190. Performance claims are unmeasured, and none of them gates the build.

## R1. Database: one migration, one definer, no new grant

`packages/db/migrations/0029_entity_members.sql` (custom, `generate --custom`; journal entry included). It contains only this:

| Object | Owner | EXECUTE | Body |
|---|---|---|---|
| `app.my_entity_members() RETURNS TABLE (entity_id uuid, user_id uuid, name text, role text, founder boolean)` | `poly_authz` | `poly_app` only (REVOKE FROM PUBLIC) | `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''`. The rows of every membership `m` on an unpurged entity where the marker user holds a membership `me`, filtered `me.role IN ('manager','owner') OR m.user_id = me.user_id`. `name` = `left(regexp_replace(u.name, '[[:cntrl:]]', '', 'g'), 80)`. `founder` = `m.user_id = e.founding_owner_user_id`. It returns nothing when there is no marker. Order: entity_id, then role rank descending, then name. |

- poly_authz already reads `membership` (all rows, 0003), `entity` (id, founding_owner_user_id, purged_at; 0007, 0013, 0023) and `user` (id, name; 0015). **No grant changes.** poly_app keeps no read on `user` (0017).
- Nothing else changes in SQL. Create, lower and remove use poly_app's existing grants and policies (`entity_insert`, `membership_update`, `membership_delete`) and the existing triggers: `entity_check`, `seat_creator`, `membership_05_second_step`, `_10_gate_owner_changes`, `_15_own_person_owner`, `_20_keep_an_owner`, `_80_owner_transition`, `_91_founder_holds_owner`. The lock order is the triggers' own: `gate_owner_changes` locks the entity row first.

## R2. Package commands (`packages/tenancy/src/entities.ts`; run on the caller's `Tx`)

| Function | SQL (as poly_app with the session marker) | Refusals → error code |
|---|---|---|
| `CREATABLE_TYPES` | `['person','trust','business','household','holding']` (DECISIONS 2026-12-01). The Zod enum, the dialog's cards and the command all read it. | — |
| `TAX_BY_TYPE` | trust → trust_grantor \| trust_non_grantor; business → business_pass_through \| business_c_corp; household → parent_joint_filers \| parent_pass_through; holding → parent_pass_through; person → individual (the trigger enforces the same) | — |
| `listMyEntities(tx)` | `entity ⋈ membership(me) ⋈ entity_type`: id, name, system_key, tax_classification, my role, `founding_owner_user_id = me`, `self_user_id = me`, `app.owner_count(id)`. Own Person first, then by name. | — |
| `myEntityMembers(tx)` | `SELECT * FROM app.my_entity_members()` | — |
| `createEntity(tx,{name,type,tax})` | (1) Name taken: any unpurged entity where the caller holds a membership with `lower(btrim(name))` equal → `name_taken`. (2) `INSERT INTO public.entity (type_id, name, tax_classification) SELECT t.id, … FROM entity_type t WHERE t.system_key = $type`, with no `self_user_id` and no RETURNING (the reason is in `provisionPerson`'s comment). (3) Read the id back in a second statement: `founding_owner_user_id = me AND self_user_id IS NULL AND created_at = now() AND name = $name`. Exactly one row, or throw. | 42501 `second_step_required` → `second_step_required`; 23514 → `invalid` |
| `lowerMember(tx,{entity,user,role})` | `UPDATE membership SET role = $role WHERE entity_id = $e AND user_id = $u AND user_id <> app.current_user_id() AND rank(role) > rank($role)`. Zero rows → `not_found`, which also covers a non-owner (RLS), a raise, the same role and your own row. | gate message "governance path" (42501) → `multi_owner`; 23514 "founding owner must hold owner" → `founder`; 23514 "keeps at least one owner" → `last_owner` |
| `removeMember(tx,{entity,user})` | `DELETE … WHERE entity_id = $e AND user_id = $u AND user_id <> app.current_user_id()`. Zero rows → `not_found`. | as lowerMember |

- **Own Person vs. a created Person.** "My own Person" is `self_user_id = app.current_user_id()` and nothing else: never the type, never "a Person I own" or "a Person I founded". A created Person has `self_user_id` NULL. It is a shared entity: its creator's owner seat needs MFA, and it is never own-Person exempt (`own_person_exempt`, `keep_own_person_owner` and `landingEntity` already key on `self_user_id`). `ownPerson`, the "own Person first" order, the only-person state and the held label read `self_user_id` only. The create route never sets `self_user_id`. Handing a created Person over to the person it describes is POLY-175.
- Refusals are mapped by SQLSTATE **and** message. Anything else is rethrown (a 500).
- The name-taken check can race with a concurrent create. That is accepted: the harm is two entities with the same name and the same owner (unmeasured; no constraint).
- Session wrappers go in `packages/auth/src/web.ts` (`withSession`), following the `myLandingEntity` pattern: `listMyEntities`, `myEntityMembers`, `createMyEntity`, `lowerMyMember`, `removeMyMember`.

## R3. /api/v1 routes (`apps/web`; Zod 4 in apps/web only; thin wrappers over R2)

| Route | Request | Response |
|---|---|---|
| `GET /api/v1/entities` | — | 200 `EntitySummary[]` (id, name, type, taxClassification, role, founder, ownPerson, ownerCount) |
| `POST /api/v1/entities` | `{name: trimmed string, 1–80 chars, no control characters; type ∈ CREATABLE_TYPES; taxClassification ∈ TAX_BY_TYPE[type]}`, strict (extra keys 400) | 201 `{id}`; 400 `invalid`; 403 `second_step_required`; 409 `name_taken` |
| `GET /api/v1/entities/{id}/members` | uuid param | 200 `Member[]` (userId, name, role, founder, me); 404 when the caller is not a member |
| `PATCH /api/v1/entities/{id}/members/{userId}` | `{role: 'viewer' \| 'manager'}`, strict | 200 `Member`; 404 `not_found`; 409 `multi_owner` \| `founder` \| `last_owner` |
| `DELETE /api/v1/entities/{id}/members/{userId}` | — | 204; 404; 409 as PATCH |

- **Every /api/v1 route except health:** `hooks.server.ts` answers 401 `{code:'unauthenticated'}` for a missing or dead handle, and 403 `{code:'second_step_required'}` while the sign-in gate holds. The pages keep their 303 redirects. Responses carry `cache-control: no-store`. An error body is `{code}` only: no message text, no SQL.
- **Changing methods require JSON:** POST, PATCH and DELETE with a body refuse any content type other than `application/json` with 415, and refuse a cross-origin `Origin` with 403. Kit's own CSRF check stays on. This is the POLY-134 forged-form test (SECURITY C-06), and it lands here.
- **OpenAPI:** each route registers `{method, path, request, responses}` in `apps/web/src/lib/api/registry.ts`, and health is included. `apps/web/scripts/openapi.ts` builds OpenAPI 3.1 from the registry with `z.toJSONSchema` (no other library) and writes `apps/web/openapi.json`, deterministically (sorted keys). A pair goes in `infra/ci/generated.json`, so the existing `Generated-output freshness` step fails on a stale file. A unit test fails when a `+server.ts` under `routes/api/v1` has no registry entry.

## R4. Screens (to the drawn states; the page load calls R2 wrappers directly, and changes go through R3 by fetch, then `invalidateAll()`)

- `/entities`: one card per membership (name, type, your role), with the members list from `myEntityMembers`: avatar initial, name, role badge, Founder. A viewer sees only their own row plus "Owners and managers see the full members list."
- **Row menu: owners only, never on your own row.** Lower to each role below the member's, and Remove from <entity>, each behind the drawn confirm. A non-owner gets no menu (criterion 4). When `ownerCount ≥ 2`, the actions on another owner's row show `aria-disabled` with the drawn reason. Lower and Remove on viewer and manager rows stay live.
- **New entity:** Name, Type as cards from `CREATABLE_TYPES` (a radiogroup), and Tax from `TAX_BY_TYPE`. `name_taken` shows the drawn text. **With no MFA, Create opens the set-up-first dialog**, keeps the entered values in memory only, and POSTs once set-up finishes. `SecondStepSetup` gains an `onfinish` callback.
- **Top bar:** `+layout.server.ts` adds `entities` (id, name) for a signed-in, unheld session. `TopBar` passes them to `EntitySelector`, which lists every entity, ends with "Manage entities" (`/entities`) and navigates to `/dashboard?entity=<id>`. The held label is unchanged.
- **Not rendered in Part 1:** Invite member, Offer a role, pending rows, offer lines. **The only-person line drops "Invite someone, or"**, so it reads "Only you. Create a Trust, Business, Household or Holding to share.". ux to confirm this one line. The set-up note's wording on `/entities` is unchanged.

## R5. Acceptance criteria, restated for Part 1

1. An enrolled user creates a Person, Trust, Business, Household and Holding from the Entities screen through `POST /api/v1/entities` (Zod, strict). The creator holds owner and is the founder. The card and the switcher entry appear. A name the user already has answers 409 with the drawn text. The same holds for a Person: it is created with `self_user_id` NULL, the creator's sign-up Person stays the only own Person (`ownPerson` true on that card alone), and an unenrolled creator is refused as for any shared entity.
2. Entity cards list every membership. Owners and managers see every seated member with name, role and Founder; a viewer sees only their own row; a non-member gets 404 from the members route.
3. An owner lowers or removes a viewer or manager after the drawn confirm. The API refuses a raise, the same role, your own row, and any change by a manager or viewer (404). Those users see no row menu (old criterion 4, the invite half to POLY-174).
4. On a two-owner entity, the actions on another owner's row are unavailable with the drawn reason, and the API answers 409 `multi_owner`. Viewer and manager rows stay available.
5. An unenrolled user who presses Create is taken through set-up first, and the entity is created afterwards from what they entered. The API answers 403 `second_step_required` (old criterion 5, the invite half to POLY-174).
6. The switcher lists every entity, ends with Manage entities, and opens the chosen entity's dashboard.
7. `openapi.json` regenerates from the registry, CI's freshness step fails when it is stale, and every /api/v1 route is registered.
8. /api/v1 answers 401 and 403 as JSON, and refuses a forged cross-origin form post (403) and a non-JSON body (415).

## R6. Builders and paths

| Builder | Paths |
|---|---|
| backend | `packages/db/migrations/0029_entity_members.sql`, `packages/db/migrations/meta/**`; `packages/tenancy/src/{entities.ts,entities.test.ts,index.ts}`; `packages/auth/src/web.ts`; `apps/web/src/routes/api/v1/entities/**`; `apps/web/src/lib/api/{registry,schemas,respond}.ts` (+ tests); `apps/web/scripts/openapi.ts`; `apps/web/openapi.json`; `apps/web/src/hooks.server.ts`; `apps/web/package.json`, `pnpm-lock.yaml` (zod); `infra/ci/generated.json` |
| frontend | `apps/web/src/routes/entities/+page.{server.ts,svelte}`; `apps/web/src/lib/entities/*.svelte` (EntityCard, MembersList, NewEntityDialog, RowMenu, ConfirmDialog); `apps/web/src/lib/shell/{TopBar,EntitySelector}.svelte`; `apps/web/src/routes/+layout.server.ts`; `apps/web/src/lib/second-step/SecondStepSetup.svelte` |
| qa | `tests/db/entity-members.test.ts` (definer: a viewer gets their own row, a manager gets all, another user's entity, a purged entity and no marker each get nothing, a name is stripped and capped; catalog pin of owner, prosecdef, search_path and ACL); `tests/db/helpers/grants.ts` (snapshot line); `tests/db/gate-check.test.ts` (an RC row: revoke from poly_app → red); `tests/db/entities-api.test.ts` (R3 routes on a real DB, every refusal asserting its status **and** code, each with a positive case); `infra/ci/changes.mjs` (DB_AREAS entries for both new files); `apps/web/tests/e2e/entities.spec.ts` (create, including a Person → card → switcher; lower; remove; viewer view) |

Tests go red first, on one thin slice (create + list) before the rest. Every new tests/db file needs its DB_AREAS entry. No container suite runs in parallel.

## R7. What seceng reviews (at this ruling, before the build)

1. `app.my_entity_members()`: what a manager and a viewer learn (other members' display names, roles, the founder flag); the strip-and-cap; poly_authz as the owner with no new grant.
2. The /api/v1 posture: a cookie session, JSON only, the Origin refusal, 401/403 as JSON, no-store, and `{code}`-only errors. 404 for a non-member and a nonexistent entity alike.
3. **The direct-raise backstop:** the database still admits an owner's direct raise of an enrolled member through poly_app's `membership_update`; Part 1 is lower-only at the API alone. Should the database refuse a raise by poly_app outright? It cannot land without rewriting POLY-91's tests that raise as poly_app. Recommendation: in POLY-174, together with the offers.
4. The name-taken check reads only the caller's own memberships, so it is not an oracle.
5. A created Person (`self_user_id` NULL) is a shared entity, needs MFA, and is never own-Person exempt. qa pins this: a created Person's owner seat is refused without MFA, a create body carrying `self_user_id` is refused by the strict schema (400), and the create leaves the user's sign-up Person as the only row with their `self_user_id` (`entity_self_user_id_unique` backs this).

## R7a. Not blocking POLY-174

- **A2.4 (lower/remove withdraws offers)** is POLY-174's to add, because no offer can exist before it. Recommended form: an AFTER UPDATE OF role / DELETE trigger on `membership`, owned by poly_govern, that revokes the member's unaccepted owner-issued invitations on that entity under the existing `invitation_govern_transition_revoke` policy, so every path obeys it. The confirm text that names the withdrawn offer comes with it.
- R2's error codes, R3's error body and auth posture, and the registry are the contract POLY-174's routes extend. Nothing in Part 1 renders a control POLY-174 must remove except the only-person line, which it restores.

## Amendment A1 (architect, 2026-12-01: S13 step-up, as built at 12224fe3 and 0fc25d9f)

- **R2:** `lowerMyMember` and `removeMyMember` (`packages/auth/src/web.ts`) run `SELECT app.recent_auth_ok()` as the first statement of the write's own transaction. When it is false they throw 403 `step_up_required` before reading the target. `createMyEntity` and every read need no step-up.
- **R3:** PATCH and DELETE on `/api/v1/entities/{id}/members/{userId}` can also answer 403 `step_up_required`. The order of checks is: body (400), then step-up (403), then target (404/409). The registry and `openapi.json` list the code. The page opens Confirm it's you and sends the request once more.
- **R3, codes left open earlier:** 403 `cross_origin` for a missing or foreign Origin, and 415 `unsupported_media_type`. The OpenAPI output is `apps/web/openapi/openapi.json`, and the gate-check EXECUTE set for poly_app includes `app.my_entity_members()` (lead amendments on POLY-129).
