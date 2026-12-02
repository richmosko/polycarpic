# POLY-129 Part 1: architecture review of e86eb2a2

**Verdict: PASS.** The build matches the ruling and its amendments (A1 in `ruling.md`, and the lead's amendments on POLY-129). Five findings below, all low or informational, none gating. I read the code at e86eb2a2 and ran no suites (qa owns the full battery).

## Axis → result → evidence

| Axis | Result | Evidence (at e86eb2a2) |
|---|---|---|
| Migration 0029 and journal | pass | One definer: owner poly_authz, EXECUTE poly_app only, no table grant. The journal has idx 29. `0029_snapshot.json` equals 0028's apart from id/prevId, which is right for a custom migration. Listed in `packages/db/sql/definers.json`. |
| Members definer rule | pass | Rows admitted by `app.has_role` (the predicate of `membership_select`); control and bidi characters stripped, capped at 80; nothing without a marker (`tests/db/entity-members.test.ts`, 16 cases). |
| Deploy gate | pass | `infra/postgres/gate-check.sql` `app_execute` includes `app.my_entity_members()`. |
| Layering | pass | Zod only in `apps/web` (package.json, `lib/api/*`, `scripts/openapi.ts`). `packages/tenancy/src/entities.ts` imports only `@poly/db`. Session wrappers are in `packages/auth/src/web.ts`. Routes import `lib/` by relative path, with no `$lib`. |
| Own Person | pass | `own_person` = `e.self_user_id = <caller>`. `createEntity` sets no `self_user_id`. `entityLabel()` adds "(Person)" from `ownPerson` alone. `showsFounder` and `cardNote` read `ownPerson`, never the type. |
| Create (R5.1, R5.5) | pass | All five types (`CREATABLE_TYPES`). Name-taken trimmed and lower-cased over the caller's memberships. 403 `second_step_required` for each type when unenrolled (`entities-api.test.ts` it.each). The dialog opens with no type (`NewEntityDialog.svelte`, `type = null`). |
| Lower / remove (R5.3, R5.4) | pass | Lower-only WHERE; own row excluded; 404 for a non-owner, a raise, the same role, or a malformed id; 409 `multi_owner`/`founder`/`last_owner` mapped by SQLSTATE and message. The founder trigger is made IMMEDIATE so its refusal is named. |
| S13 step-up | pass | `requireStepUp` is the first statement of the write's own transaction (`app.recent_auth_ok()`); the order is body → step-up → target; covered by the 299 s/301 s, other-session, future-stamp and ordering tests. The client retries once after Confirm it's you (`lib/entities/api.ts`). |
| /api/v1 posture (R5.8) | pass | JSON 401/403; `cross_origin` before the session is read; 415 for non-JSON. A DELETE carrying a body is type-checked (`request.body !== null`), with a test at `entities-api.test.ts` "a same-origin DELETE with a text/plain body answers 415". |
| OpenAPI (R5.7) | pass | Registry ↔ handlers test; `scripts/openapi.ts` (z.toJSONSchema, sorted keys) writes `apps/web/openapi/openapi.json`; `generated.json` pair on the directory; `step_up_required` listed. |
| Switcher (R5.6) | pass | The layout load (signed in, unheld) gives `{id, name: entityLabel}`; `currentEntity` falls back to the first, the own Person; `/dashboard?entity=`. |

## Findings, by severity

1. **Low: dead clause in `hooks.server.ts`.** `!pathname.endsWith(DATA)` in the `api` test never fires, because Kit strips `/__data.json` from `event.url` before `handle` (qa's observation; consistent with `web-server.test.ts`, which gets 401 on an API `__data.json`). It is harmless, since no page lives under `/api/v1`. Fix: delete it, or use `event.isDataRequest`. The older `isPublic` DATA branch is probably dead for the same reason (unverified; pre-existing, out of scope).
2. **Low: `tests/db/vitest.config.ts` `oxc: { tsconfig: false } as never`.** It applies to every tests/db file, not only `entities-api`, and the `as never` hides the type check: a vitest upgrade that renames the key would drop it silently, and `entities-api` would fail on `$app/tsconfig`, loudly. Acceptable; better as a typed key or a comment pin in the upgrade checklist.
3. **Low (unmeasured): reads wider than needed.** `GET …/{id}/members` and `lowerMyMember`'s read-back call `app.my_entity_members()` for all of the caller's entities and filter in JS. The `/entities` load opens three `withSession` transactions in parallel, and the layout load runs `listMyEntities` again on every navigation, so four pool connections per Entities page load. Fine at M1 size. Revisit with an entity parameter on the definer, or one transaction per load, if the pool budget tightens.
4. **Info: step-up comes before authorization by design (S13).** A stale non-owner gets `step_up_required` rather than 404, and the page offers Confirm it's you to someone who will then get 404. No oracle results, because nothing of the target is read first.
5. **Info: the name-taken race is accepted (R2),** with no constraint; the worst case is two same-named entities for one owner.

## ARCH

ARCH 1.39.1 in this push describes S13 as built: §2.4 Entities (step-up on lower/remove, the order, the retry) and the `apps/web` posture (403 `step_up_required`, body before step-up).

## Re-check: e86eb2a2..232d48e2

**Verdict: PASS.** The four commits keep to the ruling. ARCH is unchanged: nothing it states changed (it names neither the layout's data key nor the create name pattern; the definer's stripping it describes is the same set).

| Commit | Result | Evidence |
|---|---|---|
| f330ec3d name schema | pass | `entityName` refuses Cc and U+202A–202E, U+2066–2069, the set the definer strips. The schema test covers all nine controls and five non-Latin positive cases. `openapi.json` carries the same pattern on all five create bodies (lines 175–286). |
| eef87102 0029 `\u` escapes | pass | In an ARE, `\` stays special inside a bracket expression and `\uwxyz` is a character-entry escape. With `standard_conforming_strings` on, the literal hands the backslash to the regex engine, so `[[:cntrl:]` plus the two ranges U+202A to U+202E and U+2066 to U+2069, each end written as a backslash-u escape, `]` is the same set as the old literal characters. Shown against the database by `entity-members.test.ts` "S5: the bidi control U+%s is removed" (it.each over the nine) and the API-level S5 case. Nothing pins the old text: no prosrc or hash pin of the function in `tests/db`, and no literal U+202A in tests, `packages/db/src` or `infra`. |
| b1c38acc switcher key | pass | The layout returns `switcher`, so the page's own `entities` on `/entities` no longer replaces it. `switcher-data.test.ts` merges both loads and expects "Mosko (Person)". |
| 232d48e2 ConfirmItsYou alternatives | pass | UI only (`AltMethods.svelte`, its test, one icon). No route, schema or step-up change. |

Two notes, neither gating:
- **0029 edited before merge.** The migrator lists applied rows by `created_at`, so a database that already ran the earlier 0029 keeps the earlier body and is not re-run. That affects only local or test databases built from this branch, which are rebuilt. Unverified that no shared environment applied it; it has not been merged or deployed.
- **The OpenAPI pattern needs Unicode mode.** `\p{Cc}` means "a Cc character" only with ECMAScript's `u` flag, and JSON Schema's `pattern` does not promise it. A client generator that compiles it without `u` would read `\p` as a literal "p". The server's own check is unaffected. The older `^\P{Cc}*$` had the same property. Recorded for native clients (POLY-122) rather than fixed here.

## Amendment: the layer pin test on overrides (relative-structure.test.ts:171)

**Ruling:** every value under `overrides` in the real `pnpm-workspace.yaml` is either `'-'` (removal) or an exact version matching `/^\d+\.\d+\.\d+$/`, and there is at least one override. The test adds a mutation case that sets one value to a range (`^7.1.2`) and one to a tag (`latest`) and expects each to fail.
Nothing else changes. Condition 16 in `scripts/layers/check.mjs` stays as it is: it already refuses `link:`, `file:`, `npm:` and `workspace:` values and passes an exact version. ARCH §2.1's indirection rule says the same and needs no new word. Where an exact version is pinned is a supply-chain rule, carried by the YAML comment and SECURITY, not by the layer map.
