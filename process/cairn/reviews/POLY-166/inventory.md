# POLY-166 — Inventory (architect, stage 1)

Read at `440059d4` (feature branch tip). Not the ruling. Tags: **[code]** read from the file and line named; **[ruling]** read
from a review record; **[guess]** not measured or not read. I ran no test and no container.

## 1. What exists today

### 1.1 The functions

| Piece | Where | What it does [code] |
|---|---|---|
| `app.has_role(uuid, text)` | body `0038_import_rules.sql:26-39` (first 0003:23) | SQL, STABLE, SECURITY DEFINER, owner `poly_authz`. True when a `membership` row for `current_user_id()` on the entity ranks ≥ the asked role, and (K36) under a job marker only for the job's entity. **Reads no second-step state.** EXECUTE: `poly_app`, `poly_worker`, `poly_journal` (`definers.json:3`; pgTAP `04_tenancy.sql:32-39` pins STABLE/definer/owner and the three grantees). |
| `app.visible_entities()` | `0003:35` | Every entity the user holds a seat on, any role. Feeds `entity_select` and most tenant SELECT policies. Reads no second-step state. EXECUTE `poly_app` (revoked from worker, 0038:41). |
| `app.owner_count(uuid)` | `0003:43` | Owner rows on the entity, NULL for a non-member. Used by `gate_owner_changes`, `keep_an_owner`, `listMyEntities`. Counts rows, not `has_role`. |
| `app.effective_owner_count(uuid)` | `0023:117` | Owner rows, whoever asks; `poly_govern` (used by `owner_transition`). Identical count to `owner_count` today. |
| `app.gate_owner_changes()` | `0003:160`, triggers `membership_10…`, `invitation_10…` | Invoker. `poly_app` cannot raise, remove another owner, or invite while `owner_count ≠ 1`. |
| `app.keep_an_owner()` | `0003:~196`, trigger `membership_20…` | Invoker. Last owner cannot leave or be lowered. |
| `app.own_person_exempt(uuid)` | `0013:65` | SQL VOLATILE definer, owner `poly_authz`, EXECUTE `poly_govern`. True when the entity is the marker user's own Person, has no other member, and no unrevoked, unaccepted invitation that is claimed or unexpired. **This is the own-Person exemption.** |
| `app.second_step_needed()` | `0027:478` | Any seat (viewer included, seceng V1) on a non-exempt entity. |
| `app.second_step_required()` | `0027:488` | `reset_pending() OR (second_step_at IS NULL AND second_step_needed())`. EXECUTE `poly_app`. **Only caller: `apps/web/src/hooks.server.ts:30`.** |
| `app.reset_pending()` | `0027:105` | A `reset_code` row exists for the user (operator reset, read-out code not yet confirmed). EXECUTE `poly_authz` only. |
| `app.require_second_step_for_role()` = `membership_05` | body `0028:66`; trigger `0013:769` | BEFORE INSERT OR UPDATE OF role: any seat insert or rank raise for an unenrolled user is refused 42501 `second_step_required`, own exempt Person excepted. |
| `app.refuse_last_method()` | `0019:418` → `check_factor_removal` | Refuses deleting the last factor while the user needs one (reads `second_step_needed`). `poly_govern` and superuser pass (operator reset path). |

Consequence [code + ruling POLY-91 §4]: the only route into "holds manager/owner on a shared entity with no MFA" is an operator
`reset-mfa`. Seats, raises and last-factor removal are all refused without MFA. A **reset viewer** reaches the same state.

### 1.2 The redirect (POLY-150)

`apps/web/src/hooks.server.ts:25-35` reads `second_step_required()` in the session transaction; `:143-150` answers `/api/v1/*`
with 403 `second_step_required` and every other non-public path with 303 to `/settings/second-step?setup=1&next=…`, except exactly
that page and its `__data.json`. `+layout.server.ts:17-18` loads no entity data while held. Fails closed (a raise in `enter` throws).
**It holds three populations today:** unenrolled manager/owner on a shared entity, unenrolled **viewer** on a shared entity (V1),
and **anyone with a pending reset code**, own-Person-only users included (0027 R6).

### 1.3 Every caller of `has_role` — 38 policies, 4 definers, 1 TypeScript read [code; no caller is dropped by a later migration]

| Group | Callers | Behaviour if `has_role` refuses a locked user's manager/owner rights |
|---|---|---|
| Tenancy (0003:264-288) | `entity_update`, `membership_update`, `membership_delete`, `invitation_insert`, `invitation_update`, `invitation_select` (owner); `membership_select`, `audit_event_select` (OR self clauses) | Locked owner cannot rename, change members, invite, **read invitations**, or **read the entity's audit log** (keeps rows they acted in). `membership_select` keeps the own row. Intended. |
| Members definer `app.my_entity_members()` (0029:28) | manager predicate | Locked manager sees only their own row. Intended; the card body is not drawn anyway. |
| Ledger (0034:26-34; 0036:15-17; 0040:16-34) | 4 + 2 + 6 write policies at manager | Writes refused 42501 with the RLS text. Intended. |
| Ledger definers `journal_entry_stamp` (0042:341), `journal_line_open_entry` (0034:228) | manager | Refused with the policy's own text. Intended. |
| Import, web (0038:58-86) | 7 policies, incl. `raw_transaction_payload_select` (a **read** at manager) | Intended. |
| Import, worker (0038:91-131) | 11 `poly_worker` policies, `has_role(entity,'manager')` under a job marker whose user is the **linker** (`enter_job` 0038:~213; `job_targets` checks the linker's role by row at 0038:164, not via `has_role`) | **Unexpected:** a reset linker's scheduled `import_poll` on a shared entity still resolves a principal and enters, then every read returns nothing and every write is refused. See D-6. |
| `app.mint_job_grant` (0038:263) | manager | Locked manager cannot link. Intended. |
| `packages/posting/src/reads.ts:10` `roleOf` | viewer and manager | Locked manager reads as viewer → review list read-only. Depends on D-4. |

Not callers, unaffected by a `has_role` change [code]: `owner_count`, `effective_owner_count`, `gate_owner_changes`,
`keep_an_owner`, `owner_transition`, the seating definers, `audit_event` and `notification` writes (`poly_govern`, `WITH CHECK
(true)`), the offers definers (0031), the verifier (reads as its own role). Approvals do not exist (POLY-112, backlog).

### 1.4 Web's entity lists [code]

- `listMyEntities` (`packages/tenancy/src/entities.ts:92`): entity ⋈ own membership, through `entity_select` (`visible_entities`).
  Used by `+layout.server.ts` via `myShell` (`packages/auth/src/web.ts:103`) → switcher, `current`, cluster; `/entities`
  (`routes/entities/+page.server.ts:11`); `/dashboard`; `/` (entity hint); `GET /api/v1/entities`.
- `resolveEntity` (`lib/shell/shell-data.ts`) picks `current` from `?entity=`, the hint cookie, or the first entry; pages
  (`custodial-accounts`, `transactions`) read only `current` and the switcher's role.
- `landingEntity` (`packages/tenancy/src/invitation.ts:84`): **newest non-own membership** — would land a locked user on a locked entity.
- **Roll-up map:** not built. No map or graph on `/entities` (`+page.svelte` has cards only); "roll-up" in web is the custodial
  accounts' totals (`lib/custodial/view.ts`). Criterion 3's map part has nothing to grey today [code, grep].

## 2. What earlier rulings designed and left open [ruling]

- **seceng-per-entity-gate.md (c):** `has_role` returns false for manager/owner where `own_person_exempt` is false and the user has
  no MFA; one narrow definer for locked names (id, name); own Person through the exemption; redirect can go once (c) holds. Left
  open: invisible / viewer-only / name-only; hot-path cost ("qa should measure"); reset sole owner leaves no effective owner.
- **POLY-91 comment 2026-11-19:** `has_role` **and `visible_entities`** answer only for the own-Person exemption while held;
  `enter_session` computes the held flag once onto the marker; the permission matrix gains a held actor across every tenant table.
  (Written for the held-raise design, since dropped; still the only text naming `visible_entities`.)
- **POLY-91 ruling §4:** nobody holds manager/owner without MFA except after a reset; no `pending_*` state;
  `effective_owner_count` = owner rows; **checks inside `has_role` read, never lock**; lock order entity → user → invitation/membership.
- **POLY-90 §F:** if an unenrolled owner stops counting as effective, the gate's `owner_count` and `effective_owner_count` become one.
- **Designer, POLY-91 2026-11-20:** selector rows disabled with lock icon + outline badge + aria text; pinned set-up row; Entities
  cards collapse to header; roll-up map dashed outline; deep link → shell empty state. Wording now must say MFA, not "second step".

## 3. Acceptance criteria

| # | State | To build | Who, where |
|---|---|---|---|
| 1 `has_role` refuses, own Person usable | **open** | `CREATE OR REPLACE app.has_role` adding the lock after the rank test; per D-4 also `visible_entities`; per D-6 `job_targets` | backend-lead: `packages/db/migrations/0043_per_entity_lock.sql` + `meta/` journal; `definers.json` only if a grant changes |
| 2 decided and recorded | **open** | D-1, D-2, D-3 below | lead on the issue; seceng position |
| 3 greyed state | **open** (map: nothing to grey) | a `locked` flag per entity from the database; selector, Entities cards, shell empty state on a deep link, landing skips locked | backend-lead: the locked-list read (D-5) in `packages/tenancy/src/entities.ts` + `packages/auth/src/web.ts`; frontend-lead: `lib/shell/{shell-data,entity-switcher,EntitySelector.svelte,EmptyState.svelte}`, `routes/+layout.server.ts`, `routes/entities/+page.svelte`, `lib/entities/EntityCard.svelte`, entity-scoped pages' empty state |
| 4 redirect removed with the lock, test both states | **part-met** (redirect exists) | remove/narrow hooks `:143-150` and the layout's held branch, same commit range as the migration; D-7 for reset-pending | frontend-lead: `hooks.server.ts`, `+layout.server.ts`; qa: the two-state test |

## 4. Open points (options · mechanics · recommendation)

**D-1 Name or count.** (a) id, name, type, role of each locked entity via a narrow definer; (b) a count only. Mechanics: under D-4
(b) the locked entity is invisible to `entity_select`, so either form needs one `poly_authz` definer. A password-only attacker learns
entity names and types the user already holds. **Recommend (a)**: the designer's state names the entity; names of one's own seats are
low value next to the confusion of "you lost access". seceng to weigh.

**D-2 Reset sole owner.** (a) counts stay rows: the entity has an owner row nobody can act on until enrolment; nothing else changes;
(b) owners without MFA stop counting. Mechanics of (b): on a two-owner entity with one reset owner the count reads 1, so
`gate_owner_changes` lets the other owner act alone — raise, remove or demote the reset co-owner without approval, which weakens
C-28 exactly when one owner is locked out. **Recommend (a)**; POLY-90 §F then needs nothing; state it in ARCH §3.1b.

**D-3 Shared own Person.** `own_person_exempt` is false once another member is seated or a live invitation is out, so the own Person
locks with the rest and the user has only Settings. (a) accept: sharing implies MFA; (b) always exempt `self_user_id`: a spouse
seated as manager gives password-only manager reach. **Recommend (a)**, with a web state for "nothing usable". Note [code]:
`invitation_insert` is `has_role(owner)` only, so an unenrolled user can invite onto their exempt own Person and thereby lock it.

**D-4 What a locked seat still reads (found).** (a) manager/owner refused, reads stay (viewer reach); (b) every role refused on a
non-exempt entity while unenrolled — `has_role` false at any rank, `visible_entities` drops it — names only through D-1's definer.
Mechanics: (a) is **weaker than today**: the redirect blocks reads, and a reset **viewer** would regain full read with a password
only. (b) matches today's strength per entity and makes a hand-typed URL safe by itself (RLS returns nothing). **Recommend (b)**; the
issue's wording ("manager and owner rights") then reads as a floor.

**D-5 The locked list for web (found).** (a) new definer `app.my_locked_entities()` → (id, name, type, role), STABLE, `poly_authz`,
EXECUTE `poly_app`; needs `definers.json`, `gate-check.sql` `app_execute`, pgTAP grants; (b) under D-4 (a) only: `locked = role IN
(manager, owner) AND NOT has_role(id, role)` in `listMyEntities`, no new definer. **Recommend (a)** (needed by D-4 (b)).

**D-6 Worker jobs of a locked linker (found).** (a) leave: jobs enter and fail every poll; (b) `job_targets` skips a linker who is
locked on that entity, so no job is scheduled until they enrol. **Recommend (b)**; it needs `job_targets` replaced with the same lock predicate
(`poly_authz` already reads `user.second_step_at`, 0013:18 [code]; that `job_targets` is `poly_authz`-owned is [guess]).

**D-7 Pending reset (found).** Today the redirect also holds an exempt user with a pending reset code (0027 R6: "the mailbox
holder reaches the set-up page and nothing else"). Removing the redirect drops R6. (a) keep a narrowed redirect for `reset_pending`
only (new `poly_app` read or `second_step_required` redefined to `reset_pending()`); (b) put `reset_pending` into the lock, own
Person included. **Recommend (a)**: it is account recovery, not per-entity; `second_step_required` has one caller.

**D-8 Hand-typed URL (found).** `resolveEntity` never returns an id outside the switcher, so `?entity=<locked>` falls back to
another entity silently [code]. **Recommend:** the switcher carries locked entries flagged; `current` may be a locked id; every
entity-scoped page renders the designer's empty state and loads nothing. The database still refuses under D-4 (b).

**D-9 Hot path (found).** `has_role` runs per row in SELECT policies (`audit_event_select`, `invitation_select`,
`membership_select`, `raw_transaction_payload_select`) and per inserted row. Adding a `user` PK lookup (and `own_person_exempt`'s
three subqueries for unenrolled callers only) is **(unmeasured)**. **Recommend:** live lookup, ordered after the membership test so an
enrolled caller pays one PK read; qa measures a 10k-row `audit_event` SELECT before/after; a marker-cached flag only if > 20 %.
Note: `has_role` is STABLE and `own_person_exempt` VOLATILE; inside a STABLE caller it reads the statement's snapshot. POLY-91 §4
says `has_role` reads, never locks, so that is acceptable; the ruling states it.

## 5. Standing guards the change trips [code, grep]

- `tests/db/pgtap/04_tenancy.sql:32-39` — `has_role`/`visible_entities` shape and grantees (STABLE kept; new definer is not in its list).
- `infra/postgres/gate-check.sql:95-98` — `app_execute` list for `poly_app`: a new definer needs an entry; `second_step_required` stays or goes with D-7.
- `packages/db/sql/definers.json` + `tests/db/helpers/definers.ts` — new definer entries (D-5, D-6 if `job_targets` grants change).
- `packages/tenancy/permission-matrix.json` + `tests/db/matrix.test.ts` — a held actor (POLY-91 comment) across tenant tables.
- `apps/web/src/hooks.server.gate.test.ts`, `routes/layout.server.test.ts`, `routes/second-step-boundary.test.ts`,
  `routes/second-step-rc.test.ts`, `web-boundary.test.ts`, `vocabulary-source.test.ts` — assert the redirect and the held layout.
- `tests/db/second-step-gates.test.ts`, `second-step-reset.test.ts`, `auth-second-step.test.ts`, `import-policies.test.ts`,
  `import-enter-job.test.ts`, `entity-members.test.ts`, `entities-api.test.ts` — fixtures with reset users may change outcome.
- `packages/db/src/migrations-check.ts` (C-85 scan) runs on 0043. `infra/ci/changes.mjs` `DB_AREAS.tenancy.tests` needs the new file.

**Assertions that would pass a wrong build (first list, for qa):**
1. "a locked manager's INSERT fails" without SQLSTATE 42501 and the RLS message — passes when the entity simply is not visible, or the user was never a manager.
2. Tests only on manager/owner rights — pass under D-4 (a) when (b) was ruled; add a reset-viewer read case.
3. Lock tested on one table — passes a build that patched one policy instead of `has_role`; probe one table per group of §1.3 plus `roleOf`.
4. Own Person usable, tested only with no invitation — misses D-3; add a live-invitation and a second-member case.
5. Lock lifted after enrolment tested in a new transaction only — fine; but also assert an enrolled user's rights are unchanged (positive case), and an owner who never had MFA reset is unaffected.
6. Redirect removal tested with a user who is not locked — passes with the lock missing; criterion 4 needs the same unenrolled manager, redirect gone, every write refused at the database.
7. Pending-reset user (D-7) — a test that only checks shared entities passes a build that dropped R6.
8. Hot-path: a timing test on an empty table measures nothing; seed rows.
9. Worker: `import_poll` for a locked linker asserted by "no rows written" passes even if the job ran and failed; assert `job_targets` omits it (D-6 (b)).

## 6. Cost and CI

- **Size [guess]:** one migration (has_role, visible_entities, one or two definers, maybe `job_targets`), web hooks/layout/shell/
  Entities/empty state, ~1 new db test file, ~6 web test files rewritten, matrix actor. Comparable security-heavy loops ran
  $120–180. **Estimate $110–170, 4–6 h**; the issue's $45–80 is low. Cut to hold cost: D-6 (a) and D-8 minimal.
- **CI, last full green run** (`47806461913`, POLY-109, 2026-12-07): `db` 779 s of a 900 s cap (DB battery 707 s) — **~120 s
  headroom**, and a new migration runs every `tests/db` file; `deploy-real` 772/900; `backup` 704/1200; `lint` 356/600; e2e shards
  255 and 205. A new db test of ~30–60 s [guess] leaves the `db` job within ~60 s of its cap; qa should time the new file locally and
  the lead should consider the cap before the PR.

## 7. Check of seceng's main finding (on the lead's request)

All [code], counted by script over every `CREATE POLICY` not later dropped, and every definer `poly_app`/`poly_worker` may execute
(`definers.json`), at `1add7f2b`.

**Policies of `poly_app` / `poly_worker` / `poly_journal`, by the function they use (81):**

| Command | `has_role` | `visible_entities` | neither |
|---|---|---|---|
| SELECT | 9 (`membership`, `invitation`, `audit_event`, `raw_transaction_payload`; 5 worker) | **14** (`entity`, `ledger_account`, `journal_entry`, `journal_line`, `entity_journal_counter`, `custodial_account`, `provider_connection`, `provider_account`, `import_batch`, `raw_transaction`, `draft`, `draft_line`, `rule`, `journal_chain`) | 12 (`notification`, `entity_type`; 10 `poly_journal` reads, trigger-guarded) |
| INSERT | 17 | 0 | 5 (`entity`, `entity_type`; 3 `poly_journal`) |
| UPDATE | 9 | 0 | 3 (`notification`; 2 `poly_journal`) |
| DELETE | 3 | 0 | 1 (`poly_journal`) |

The 38 `has_role` policies match §1.3. **Confirmed: every tenant read of ledger, custodial, import and posting data goes through
`visible_entities()` (any role).** A lock in `has_role` alone leaves a locked manager or owner reading all 14 tables with a password
only. That is D-4: (b) is required, not a preference.

**Definers that check the caller's authority through `app.member_role` (0031:78; STABLE, `poly_authz`, reads membership rows, no
MFA state) — missed by §1.3:**

| Definer | Where | Effect for a locked owner today if only `has_role` changes |
|---|---|---|
| `issue_invitation` | 0031:177, check :190 | Refused today by step-up: `recent_auth_at`'s one writer, `complete_step_up`, needs `second_step_at` (0019:2, :171), and `require_enrolled_inviter` (0013:413) backs the INSERT. **Corrected: no takeover path; an earlier version of this row said otherwise.** The member_role check alone would not refuse. |
| `issue_offer` | 0031:208, check :221 | Can offer a raise to an existing member. |
| `withdraw_invitation` | 0031:245, checks :255, :259 | Can withdraw invitations. |
| `entity_invitations` | 0031:465, :474 | Reads the entity's invitations (addresses). |
| `my_notices` | 0032:12, :45 | Reads invitation notices with addresses and entity names. |

**Confirmed for the three seceng named.** `issue_invitation` and `issue_offer` are held by step-up today, as seceng said; the lock check ahead of it is a second barrier. The other
`member_role` uses are about a *target* user, not the caller, and must stay unlocked: `issue_invitation:201` (already a member),
`issue_offer:227` (the member's current role), `my_offers` 0031:431, `my_notices` 0032:29. So the fix is not a lock inside
`member_role`; it is the caller checks (:190, :221, :255, :259, :474, 0032:45) moving to `has_role(entity, 'owner')` or a lock-aware
twin. Other `poly_app` definers reading membership: `my_entity_members` (has_role + visible_entities, covered), `accept_offer`
(the caller is the invitee; R1's trigger needs MFA for the raise), `owner_count` (counts, D-2). `verify_chain` (`poly_worker`)
notifies every owner row, locked owners included: harmless, the notice is the recipient's own.

**Guards (add to §5):** `tests/db/offers.test.ts`, `offers-api.test.ts`, `offers-signup.test.ts` exercise these definers; the
assertions list gains: 10. a locked owner's `issue_invitation` refused, asserting SQLSTATE and message, with a recent password
sign-in (`recent_auth_ok` true), else the test passes on `step_up_required`; 11. `entity_invitations()` / `my_notices()` return no row
for a locked owner while returning rows for the same owner once enrolled.
