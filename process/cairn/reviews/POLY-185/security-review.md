# POLY-185 security review (seceng) of `3bceb36a`

Scope: `git diff origin/main...3bceb36a`, excluding the tracker and `process/cairn/reviews/POLY-110/design-compare.md`. Reading only; no suite run (no container suites; the worktree has no install).

**Verdict: approve.** No blocking items. Nothing here needs a risk acceptance.

| # | Axis | Result | Evidence |
|---|---|---|---|
| 1a | qa's finding: Kit strips the suffix before `handle` | Confirmed on the installed @sveltejs/kit 3.1.1 | `src/runtime/server/respond.js` `internal_respond`: `is_data_request = has_data_suffix(url.pathname)`, then `url.pathname = strip_data_suffix(…) + ('/' if x-sveltekit-trailing-slash=1) \|\| '/'`. The event's `url` is that object, so the hook sees the page path with `isDataRequest: true`. `src/pathname.js`: the suffixes are `/__data.json` and `.html__data.json` |
| 1b | Paths that become public, lose the session gate, the set-up gate or `no-store` | None | Every real data request reached the old code already stripped, so production behaviour is unchanged. The removed arms matched only raw suffixed paths |
| 1c | Request shapes that reach `handle` with the suffix intact | Fail closed in each case | Double suffix `/sign-in/__data.json/__data.json`: the hook sees `/sign-in/__data.json` → not public → 303 (the **old** code treated it as public and, while held, `/settings/second-step/__data.json/__data.json` as exempt; Kit then 404'd it with no route, so no exposure, but the change is stricter). Encoded `__data%2Ejson` / `%2F`: not stripped, not in the exact set → gated. Trailing-slash param: `/sign-in/` → gated. `.html__data.json`: becomes `/x.html` → gated. Upper-case: exact match fails → gated |
| 1d | Reroute, prerender, remote functions, catch-all routes | None present | No `reroute` hook, no `.remote.*` file, no `[...rest]` route; `second-step-rc.test.ts` bans prerender in `routes/**` |
| 1e | `/api/v1/health` data request | Same as before | Kit's `render_data` returns an empty 404 for a route with no page, with no endpoint run. That holds before and after the change |
| 1f | `api` flag no longer excludes `__data.json` | Stricter, not looser | No page lives under `/api/v1`, so a data request is only ever an API path if it names one, and then it gets the JSON 401 and the origin check |
| 2 | Pins lost | None that tested a real shape | The four removed cases fed the hook raw suffixed paths, which no real request produces. Their real equivalents are all pinned in `hooks.server.datarequest.test.ts`: the public set read from source served without a session; optional-session no-store and no-referrer; gated pages 303 to sign-in; signed-in no-store; the held exemption exactly one page; trailing-slash spellings gated; `/api/v1` data request 401. The gate test keeps `/settings/second-step/__data.jsonx` |
| 3a | Return list closed | Closed | `returnPath` writes every path; `export` → `/settings/export?entity=<uuid>`. `pendingOf` builds each item field by field; `read` refuses extra keys. Tests cover `path`, `next`, absolute and protocol-relative values, non-uuid entities and array keys |
| 3b | Entity id validated and lower-cased | Yes | `uuid()` regex (anchored, hex and hyphens only) before `toLowerCase()`; lower-cased again in `returnPath`. No query, fragment or slash can ride in |
| 3c | Plant or replay across users and entities | Not possible beyond the tab's own origin | `sessionStorage` (per tab, per origin), read once and cleared, 10-minute life, bound to the user id checked in `takeReturn`. A same-user item naming another entity is harmless: see 3d |
| 3d | Role re-checked on arrival | Yes | `settings/export/+page.server.ts` `load` reads the raw `?entity=`, finds it in the caller's `visible_entities`-backed switcher and requires `role === 'owner'`; anything else is the same 404. The key grants nothing; the page only clears it (`claimReturn('export')` on mount) |
| 3e | An `action` on the page-only key | Stores nothing | `pendingOf` returns null when `action` is set, so `rememberReturn` writes nothing; pinned |
| 4a | Members query parameterised | Yes | drizzle `sql` template, `${entityId}::uuid` binds as a parameter; no string building. The route checks a lower-case uuid before the call, so the cast never sees free text |
| 4b | Same rows, same 404, no oracle | Holds | The WHERE runs on `app.my_entity_members()`'s own result (row security already applied), so it can only narrow it. Member: the same rows as the old filter (`tests/db/entities-api.test.ts` D29 case). Non-member and unknown uuid: same query, zero rows, the same `refuse(404, 'not_found')`. A non-uuid id now skips the query; its timing differs from a uuid's, but whether a string is a uuid is the caller's own knowledge, so that tells nothing. Upper-case id answers like lower-case |
| 5a | Lockfile hand edit | Exactly the override line | The diff is one deleted line in the lock's `overrides:` block, which now matches `pnpm-workspace.yaml`'s block entry for entry. No integrity hash or snapshot changed. One `cross-spawn@7.1.2` in `packages:` and snapshots; eslint 10.15.0 asks `^7.0.6`, which 7.1.2 satisfies, so pnpm keeps the existing resolution and would write the same file. Frozen install not run (no installs during the benchmark): unmeasured here, CI's install step is the check |
| 5b | GHSA-ghv9-86vm-4v8m not reintroduced; tests/ci consistent | Holds | Affected `7.0.0–<7.1.0`, severity Critical (GitHub advisory). The lock resolves 7.1.2. `ci.yml` runs `pnpm audit --audit-level high`, which would fail on a regression; `tests/ci/audit-exemption.test.ts` holds that no advisory is ignored. No `tests/ci` file pins the override |
| 6 | Anything else | Nothing | `Check.svelte` is layout classes only; the new export dialog props pass the existing `PendingReturn` type |

## Blocking

None.

## Advisories

- **A1 — remote functions (pre-existing, not from this diff). Closed in this loop at 4ee93ead; see the delta below.** For a request under `/_app/remote/`, Kit sets `event.url.pathname` from the client's `x-sveltekit-pathname` header, so a caller can make the hook see any public path. No remote function exists today, so nothing runs. If one is ever added, the hook must decide on `event.isRemoteRequest` before `isPublic`. Worth a one-line pin (a remote-shaped event naming `/sign-in` is not let through) when the first remote function lands.
- **A2 — cross-spawn without the override.** eslint's `^7.0.6` still admits the affected 7.0.x; only pnpm's highest-version resolution and the high-level audit keep 7.1.2. Both hold today. No action unless a resolution setting (`resolution-mode`, a release-age floor) changes.
- **A3 — member order.** Neither the old nor the new query has an outer `ORDER BY`; the order is the function's output order through a filter. The D29 test pins it. If the plan ever changes, an explicit `ORDER BY` in `app.my_entity_members()`'s caller is the fix.

## Doc fix made with this review

SECURITY C-13 named the BetterAuth exemptions `twoFactor` and `passkey` "when they land". Migration `0004_auth_second_step.sql` creates `passkey` and `two_factor`, and `tests/db/pgtap/02_rls_catalog.sql` lists `public.two_factor` and `public.passkey`. The wording now names them as present. SECURITY 1.44.1; PDF not regenerated.

## Delta @ 4ee93ead

Scope: `git diff 3bceb36a..4ee93ead -- apps/web`, the `isRemoteRequest` refusal in `hooks.server.ts` and `hooks.server.remote.test.ts` (7 cases). **Verdict: approve.** **A1 is closed in this loop.**

| Axis | Result | Evidence |
|---|---|---|
| Placement | First decision in `handle` | Before `isAuthTree`, `optionalRoute`, `isPublic`, the API checks and the cookie read. The only code before it reads the theme and sidebar cookies and builds closures, and none of that acts |
| No session read, never resolved | Holds | The refusal returns before `event.cookies.get(HANDLE_COOKIE)` and `enter()`. Pinned: `resolve` and `withSession` not called |
| Signal | Right one | `event.isRemoteRequest` (Kit 3.1.1 `respond.js`: `!!remote_id`). A path test would miss it, because Kit has already put the header's path into `event.url` |
| 401 form | Acceptable | `refuse(401, 'unauthenticated')`: JSON `{ code }`, no `location`, no cookie set or cleared, the same answer signed in or out, so it tells the caller nothing. A 404 would have done as well. Today no remote function exists, so no real client ever gets this answer |
| Unit run | Green | `vitest run` of the remote, datarequest, auth and gate hook tests at 4ee93ead: 4 files, 126 passed |
| Red for the right reason | Yes | Mutant 1, refusal deleted: 7/7 red. Public paths answer 200 and gated ones 303 where 401 is expected. Mutant 2, refusal moved after the session read: 7/7 red |

**Advisory (non-blocking).** The signed-in case names `/sign-in`, a public path. In mutant 2 it goes red because the public-path check returns 200, before any session read, so its `withSession` assertion is never the one that fails. Any placement after the session read is also after `isPublic` (the session read comes later in `handle`), so the public-path cases catch every such placement and nothing goes unpinned. A signed-in case naming a gated path (`/dashboard`) would make the title's own assertion carry the weight. That is optional.
