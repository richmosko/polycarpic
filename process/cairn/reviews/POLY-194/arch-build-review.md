---
kind: review
issue: POLY-194
sub-issue: POLY-194a
author: architect
base: 17eac05f
---
# POLY-194 architecture build review (architect)

**Verdict: approve.** Every ruled point at the frozen ruling (ea8397d8) is built as ruled or has an accepted deviation. Nothing blocks. Seven advisories follow, none blocking.

**What I read.** At 17eac05f I read `git diff origin/main...17eac05f`, excluding the tracker, in these files:
- 0045 and 0046;
- `packages/import/src/{adapters,link,unlink,list,ingest,adapter}.ts` and `personas/index.ts`;
- `packages/db/src/schedule.ts`;
- `apps/worker/src/jobs/connection-revoke.ts` and `index.ts`;
- the two route files, `schemas.ts` and `link-mode.ts`;
- `lib/connections/{types,api}.ts`;
- the page and its `+page.server.ts`;
- `layers.json`, `definers.json`, `gate-check.sql`, `restore-lib.sh`, `permission-matrix.json` and `lists.json`.

I read the test files only for what they cover, with qa's `mutation-check.md`. I ran nothing: there is no install in my worktree and no container suite. The lead reports all 137 `tests/db` files green at this sha. The page delta and the e2e come later as one delta and are not covered here.

## Ruled points

| Ruling § | Result | Evidence |
|---|---|---|
| §1.1 `provider_connection` state, `unlinked_at`, CHECKs, `no_credential_check` by prefix | as ruled | 0045. The prefix is written `!~ '^fake-'`, equivalent to `NOT LIKE 'fake-%'` |
| §1.1 `app.connection_request`: columns, kind CHECK `('revoke','sync')`, FKs NO ACTION, open-key index | as ruled | 0045 |
| §1.1 `created_xid` hand-written, out of drizzle; forced RLS; no PUBLIC; `_91_no_truncate`; `tx_identity_connection_revoke_check` | as ruled | 0046 head |
| §1.1 one-way trigger, 42501 `connection state change refused` | as ruled, renamed | 0046 `provider_connection_40_state`, ENABLE ALWAYS. The function is `app.refuse_connection_state_change()`, not `check_connection_state()`: it follows the `refuse_*` family. Accepted |
| §1.2 grants (poly_authz column SELECT without the sealed four; UPDATE set; job_grant UPDATE(jobs)+DELETE; connection_request; poly_govern 3 columns; poly_app +2) | as ruled | 0046; `tests/db/helpers/grants.ts` |
| §1.3 mint: `created_xid`, `created_at = now()`, `state = 'linked'` (N13) | as ruled | 0046 `mint_job_grant`; M1–M3 each red |
| §1.3 `job_targets` two branches; requester as principal; `enter_job` K2; `job_schedule` list | as ruled | 0046. `enter_job` takes no lock (N18) |
| §1.3 `unlink_connection` order and refusals | as ruled | 0046. Session, step-up, `FOR UPDATE`, then one combined `not_found` for missing, locked, standing and tombstone. Grant narrowed (XX000 if none), state, upsert. M4, M7 and M8 each red. M9 (the `seat_locked` term) is an equivalent mutant because `has_role` already refuses a locked seat; the term is kept as belt and braces |
| §1.3 `finish_unlink` checks, clears, deletes grant, closes request | as ruled | 0046; M6 red |
| §1.4 audit triggers and payloads (`repeat: true` on re-stamp) | as ruled | 0046. The upsert's DO UPDATE fires the `UPDATE OF requested_by_user_id` trigger |
| §2 `readSchedule(job)`; confinement; reserved literals; `revokeConnection`; worker job every 60 s; revoke idempotent | as ruled, one deviation | `readSchedule` defaults to `'import_poll'` (accepted). `revokeConnection` takes an optional `adapter` (advisory 3) |
| §3 registry: `LINKABLE_PROVIDERS` {id, name, description, group}, `isFakeProvider`, `linkableProviders`, `discoveredAccounts`; `linkFake` provider argument in three places; `linkBody` enum from the registry | as ruled | `adapters.ts`, `link.ts`, `schemas.ts`. `PERSONAS` is `satisfies Record<string, …>`, not the template-literal key type; the `^fake-` prefix is pinned at run time instead (`import-persona-link.test.ts` :24). Accepted |
| §4 POST order and N11 (400 `invalid` after body, before limit); `link-mode.ts` fails closed to production | as ruled | route file. M10 red |
| §4 GET shape; `canLink = canMap = manager`; providers filtered; no secret key at any depth; non-member 404 | as ruled, one deviation | `list.ts`. `canUnlink` is `state = 'linked' AND …`, where the ruling has `state <> 'unlinked'` (advisory 1). M11–M13 red |
| §4 DELETE: limit, then the definer; zero uuid for a malformed id; 202/403/404; log `entity_id` only | as ruled | `[cid]/+server.ts` |
| §5 matrix row active, probe with `ownSql` and `fresh`; `unlisted` entry with cover; export lists; definers.json | as ruled | `permission-matrix.json`, `lists.json`, `definers.json` |
| §5 gate-check: definers, `app_execute`, `tbls_read`, audit definers | as ruled | `gate-check.sql` |
| §5 gate-check `trig` gains the four triggers | **not built; ruling error, accepted** | See "The two points raised" |
| §5 drill list | as ruled | `restore-lib.sh`, `drill-trigger-list.test.ts` |
| §6 route, section row, controls, `#no-providers`, mapping (`tracked` follows the target), unlinking re-read, omitted states | as ruled (as of 17eac05f) | page, `ConnectionCard.svelte`, `api.ts`, `unlink-reread.ts`. Change accounts… shows only on `linked` cards |

## The two points raised

1. **The state trigger is not in `definers.json`.** This matches the frozen ruling, so it is not a slip. §5 lists only the four `SECURITY DEFINER` functions, and `definers.json` holds no invoker function: `refuse_posted_raw` and `refuse_truncate` are absent too. The state trigger is an invoker function owned by `poly_owner`.
2. **The four triggers are on the drill list, not gate-check `trig`.** The ruling was wrong here. Gate-check `trig` holds only the sign-in and second-step triggers. No import-table trigger has ever been in it: POLY-64's `provider_connection_50_audit` and the `_91_no_truncate` set live on the drill list alone. The build follows that precedent. The deploy gate checks no import trigger at all (advisory 7).

## Layering

- **`layers.json`.** `schedule.ts` is confined to the two job modules. `unlink_connection` and `finish_unlink` are reserved to `unlink.ts`, with pass and fail fixtures. Web imports `@poly/import` (allowed). Worker imports `@poly/import` and `@poly/db/schedule` (allowed).
- **One source of provider ids.** Every reader takes the ids from `adapters.ts`:
  - `linkBody`'s enum;
  - the production check (`isFakeProvider`);
  - the GET's `providers` and `providerName`;
  - `discoveredAccounts`.

  No list is typed out anywhere. The browser takes provider ids only from the GET.
- **The hand parse in the browser.** `types.ts` restates the GET's shape because zod is not in the browser bundle. It copies only known keys and refuses a wrong type, which is sound. But it is a second description of `connectionsPageBody` with no test tying the two together, and it treats `description` and `group` as optional where the server requires them (advisory 5).
- **`revokeConnection`'s optional `adapter` argument.** It is a test seam on a shipped signature. The worker never passes it, and every caller is in-repo, so its reach is nil today. A test-only override still belongs in the test, through `vi.mock` of `adapterFor` (advisory 3).

## Advisories (none blocks)

1. **A stalled revoke has no page path.** `canUnlink` is false on `unlinking`, which is consistent with the lead's read-only rule for unlinking cards. But N20's restart, an owner re-requesting after the requester lost standing, is then reachable only through the API. The page shows Unlinking indefinitely. Carry this to POLY-77 alongside the failure surfacing (N23a).
2. **`revokeConnection` relies on RLS alone to pick its row.** Its `SELECT` has no `WHERE`; the worker policy scopes it to the marker's connection, and `rows.length !== 1` catches a drift. Adding `WHERE c.id = ${target.connectionId}` would make the code state its intent, and `_target` would no longer go unused.
3. **Move the `adapter` test seam into the test**, as above.
4. **Revoke runs inside the job transaction.** A slow provider `revoke()` holds the job transaction and the `FOR UPDATE` that `finish_unlink` takes. That is harmless for the fakes; POLY-77 should measure it against a real provider (unmeasured).
5. **No test ties the browser parse to the server schema.** Add one that feeds a `connectionsPageBody`-valid sample through `parseConnections` and expects every field back.
6. **The `seat_locked` term in `unlink_connection` is redundant** (M9). Keep it; no action.
7. **The deploy gate checks no import-table trigger.** This is a candidate for an INFRA follow-up, not this loop. Whether gate-check `trig` should cover the import and ledger triggers belongs to the gate's owner.

## After green (ARCH)

The ARCH pass is in this commit: §2.3 registry, §3.1 rows, §3.3 jobs, version 1.51.0.

## Delta 17eac05f..3f239c27 (against the ruling at b018af35)

**Verdict: approve.** I read the diff with the tracker excluded and ran nothing.

| Change | Result | Evidence |
|---|---|---|
| Advisory 3: the `adapter` argument is removed; tests use `vi.mock` of `adapterFor` | resolved | `unlink.ts`, `tests/db/import-unlink-finish.test.ts` |
| Advisory 2: the revoke `SELECT` names `c.id` and `c.entity_id` from the target; a missing connection is a `TypeError` | resolved | `unlink.ts` |
| Advisory 5: the server schema is fed through `parseConnections` and `parseAccounts`, with key sets compared to `connectionView`, `providerAccount` and `connectionsPageBody` | resolved | `server-schema.test.ts` (not bundled; zod stays out of the browser). The link answer's accounts now go through `parseAccounts`, not a cast |
| The re-read's fetch moves to `unlink-read.ts` (list GET only) | as ruled (N34) | `unlink-read.ts` and its test; the keepalive exemption still names only `unlink-reread.ts` |
| §6 Skip for now: one PATCH `{custodialAccountId: null, tracked: false}` per account; X/Escape sends nothing | as ruled at b018af35 | `ConnectDialog.svelte` `skip()` / `closeUnsaved()`; the card's `#unmapped` note and row (`ConnectionCard.svelte`) |
| The page reads custodial account names for every member | accepted | `+page.server.ts`. The read runs under the viewer's own session (RLS), so a viewer sees only names they can already read on Custodial Accounts. The page shows only names; nothing is written |
| `nav.ts` `inSection`: the nested page highlights its parent | accepted | `nav.ts`, `nav-section.test.ts` |
| qa T11, e2e (owner and viewer), N34 keepalive case, M14–M18 | covered | `connections.spec.ts`, `keepalive.spec.ts`, `mutation-check.md` |

**Advisories (none blocks).**
1. A failure part-way through Skip leaves a mix: the accounts already patched are not tracked, and the rest stay tracked and unmapped. The dialog shows its error, and the card's `#unmapped` note marks the rest. This is acceptable and needs no action.
2. Every page load now runs `custodialSummary`, which computes balances, only to obtain names. A names-only read would be cheaper. This is unmeasured and left for later.
3. Advisories 1, 4 and 7 from the first review are unchanged (POLY-77 and the gate's owner).

**ARCH.** The 1.51.0 text did not describe the mapping step's outcomes. The `provider_account` row now states them: an account starts tracked and unmapped, Skip sets every account not tracked, and a tracked unmapped account is flagged on its card. The version is now 1.51.1.

## Second delta 3f239c27..176124da

**Verdict: approve**, with no new advisories. I read the diff and ran nothing.
- `map-requests.ts` moves Save and Skip out of the component without changing their meaning. Skip is `saveChoices` with no choices, so it sends one PATCH per account with `tracked: false`. Closing the step still sends nothing. This matches §6 at b018af35.
- An Unlinking or Unlinked card is read-only: it shows an account count and no caution. This is consistent with `canUnlink` being false off `linked`. The test-helper mask column is fixture-only.
- ARCH 1.51.1 needs no edit: "a tracked account with no mapping is flagged on its connection card" still holds for the cards that can act.
