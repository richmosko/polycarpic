# POLY-129 Part 1 — seceng security review of e86eb2a2

**Verdict: PASS. No blocking finding. 0 high, 0 medium, 1 low, 3 info.**

Read at e86eb2a2 (worktree checked out at exactly that commit): `packages/tenancy/src/entities.ts`, `packages/auth/src/web.ts`,
the three `/api/v1/entities` routes, `apps/web/src/lib/api/{schemas,respond}.ts`, `apps/web/src/hooks.server.ts`,
`apps/web/src/lib/entities/{api.ts,ConfirmDialog.svelte}`, migration 0029, `infra/postgres/gate-check.sql`,
`tests/db/pgtap/11_poly_app_grants.sql`, the lockfile and `pnpm-workspace.yaml` diffs, and the test titles of
`tests/db/{entities-api,entity-members,last-method-guard}.test.ts` with `red-run.md`. Nothing run here; qa's full e2e is still to come.

## Conditions

| # | Result | Evidence |
|---|---|---|
| S1 API cannot raise | pass | `lowerMemberBody` admits viewer/manager only (strict); `lowerMember`'s WHERE needs a falling rank and not the caller; tests: raise and same role 404 with rows unchanged, owner 400, own row 404, each with the positive lowering |
| S2 database refusal carried by POLY-174 | pass | POLY-174 criterion: "The database refuses a direct raise … (test shown red first) … (seceng S2)" |
| S3 same predicate as RLS | pass | 0029: `m.user_id = app.current_user_id() OR app.has_role(m.entity_id,'manager')`, inside the caller's visible entities; tests compare with RLS for five callers and show `has_role` is called, not copied |
| S4 no email or method state | pass | column pin: exactly entity_id, user_id, name, role, founder |
| S5 bidi strip | pass | regex covers `[[:cntrl:]]`, U+202A–202E, U+2066–2069; one test per code point, through the definer and the API; ordinary non-ASCII kept; cap after strip |
| S6 owner, EXECUTE, no new grant | pass | catalog pin (poly_authz, definer, STABLE, `search_path=''`); EXECUTE owner + poly_app only; poly_worker 42501; poly_app still no read on `user`; `definers.json`, pgTAP 11 and gate-check list it (twelve) |
| S7 /api/v1 posture | pass | `refuseChange` before any session read: Origin must equal own origin (missing refused), non-JSON body 415; 401/403 JSON; `no-store` on every reply; `{code}` only; forged form post refused (C-06) |
| S8 malformed id 404 | pass | `assertIds` before the cast; tests for GET, PATCH, DELETE |
| S9 name-taken not an oracle | pass | reads the caller's memberships only; test with another user's name |
| S10 created Person needs MFA | pass | per-type test, unenrolled 403 with nothing written, enrolled 201 |
| S11 no self_user_id from the API | pass | strict schema has no such key; the INSERT names none; unique-constraint pin |
| S12 last-method guard on a created Person | pass | pin in `last-method-guard.test.ts` |
| S13 step-up on lower and remove | pass | see below |
| S14 DELETE with a body | pass | text/plain body 415, nothing removed; bodyless with a fresh stamp 204; DELETE in the Origin table |

### S13 as built (12224fe3 server, 0fc25d9f page)

- `requireStepUp` runs `SELECT app.recent_auth_ok()` as the first statement in the write's `withSession` transaction, before
  `lowerMember`/`removeMember` (and so before `assertIds` and any read of the target); body validation runs first, in the route.
  Refusal 403 `step_up_required`, in `ERROR_CODES`. Matches S13 and the SECURITY §4.2.1 row word for word.
- Tests: no stamp (both routes, rows unchanged, no `audit_event`), 301 s refused / 299 s passes, another session's stamp, a future
  stamp, order against 409 `multi_owner`, 409 `founder` and every 404 case, body before step-up, create and reads need none.
  `red-run.md` §2a: 10 ran, 7 red.
- Page: `outcomeOf` opens Confirm it's you only on 403 `step_up_required` and only once (`checked`), then sends the same request
  once more; a second refusal is a failure. The page shows only mapped words, never service text.

### Cross-spawn override (X1–X4)

- X1 pass: `'cross-spawn@>=7.0.0 <7.1.0': 7.1.2`, exact, with the removal comment.
- X2 pass: the lock diff is the override entry, zod, and cross-spawn 7.0.6 → 7.1.2 (three places), integrity
  `sha512-8BPK2r…EOgPg==` as recorded from the registry. The hand edit is acceptable: pnpm checks the downloaded tarball against
  that integrity, no other package moved (eslint and vitest unchanged), and the frozen install passes.
- X3 pass by the lead's run (audit exit 0, `ignoreGhsas` unchanged).
- X4: see I3.

### Other scope

- **Migration 0029:** one definer, `GRANT CREATE ON SCHEMA app` to poly_authz only for the CREATE and revoked after. Pass.
- **gate-check.sql:** the EXECUTE set renamed to `app_execute` and gains `app.my_entity_members()` in both directions (no extra,
  none missing). Pass.
- **POLY-174 leak:** none. No invite, offer, pending row or email code in the new files; the only mentions are comments.

## Findings

- **L1 (low) Entity names accept bidi controls.** `entityName` refuses `\p{Cc}` only; U+202A–202E and U+2066–2069 are category Cf
  and pass. An owner can name an entity so that the text after it reads reversed on members' cards and switcher. Members already
  trust that owner, so the reach today is small; it grows in POLY-174, where the entity name goes into the invitation email's
  subject and body. Fix: refuse those nine code points in `entityName` (400 `invalid`) with a test per code point, here or as a
  POLY-174 criterion before any email carries a name. Not blocking.
- **I1 (info) The `__data.json` branches in hooks are dead, and fail safe.** Kit strips the suffix before `handle` sees
  `event.url.pathname`, so `!pathname.endsWith(DATA)`, the DATA arm of `isPublic` and the second entry of `SETUP_PATHS` never
  match. Effect: a data request is judged by its page path, which is what each branch meant; a request under `/api/v1` with the
  suffix is treated as API and answers 401 JSON when signed out. Nothing is exposed. Replace them with `event.isDataRequest` in a
  later tidy, with a test.
- **I2 (info) The members route filters in JavaScript.** It reads every member row the caller may see (the definer's scope) and
  keeps one entity's. No exposure: the response holds only that entity's rows, and "no row means not a member" holds because a
  member always sees their own row. Cost only; a definer argument can come with POLY-174 if lists grow.
- **I3 (info) X4's removal line.** The workspace comment says when the override goes; the line on the next dependency-update issue
  is the lead's to place, and was not checked here.

## Re-check (e86eb2a2..232d48e2)

**Verdict: PASS. L1 closed; no new finding. Open: I1, I2, I3 as above (info).**

| Change | Result | Note |
|---|---|---|
| f330ec3d L1 | pass | `entityName` refuses `\p{Cc}` and the ranges U+202A to U+202E and U+2066 to U+2069 (written as backslash-u escapes in one negated class, `u` flag); unit test per code point plus five non-Latin names accepted; an API test; red 9/10 then green (qa) |
| eef87102 0029's regex as `\u` escapes | pass | The class is now `[[:cntrl:]` plus the ranges U+202A to U+202E and U+2066 to U+2069, written as backslash-u escapes, in ASCII. Postgres's advanced regex reads `\uXXXX` inside a bracket, and with `standard_conforming_strings` on the backslash reaches it; S5's per-code-point tests are the proof and must be green at this sha in qa's run. Editing 0029's text is safe only because no database outside tests has applied it; it must not change again after the merge |
| b1c38acc switcher key | pass | The layout's switcher data is `switcher` (ids and labels only, none for a held session); no new field |
| 232d48e2 / 868bd46a / 0fc25d9f Confirm it's you | pass | `AltMethods` only moves the two existing buttons (passkey, backup code) into a shared component; same handlers, no method added or removed, no secret in props |
| Literal bidi characters | pass | My own scan of every tracked file at 232d48e2 for U+202A–202E and U+2066–2069: zero in text files (hits only inside JPEG and PDF bytes) |

### Ruling (a): U+200E, U+200F, U+061C — accept, do not add

They are direction *marks*, not embeddings, overrides or isolates: each is a zero-width character with a direction, which changes
only where nearby punctuation and spaces sit. None of them can reverse a run of following text, which is what L1 and S5 stop.
They are also how people correctly type mixed Hebrew or Arabic and Latin names, so refusing them would refuse real names. The
nine refused code points stay the set for entity names (L1) and the stripped set for member names (S5).

### Ruling (b): a CI guard on literal bidi controls — yes, on POLY-134

A literal override or isolate in source can make code read differently from how it runs (the "Trojan Source" class), and eef87102
shows an editor can insert them unnoticed. The guard, for POLY-134:
- Scans every tracked text file (`git ls-files`, skipping files git treats as binary) for U+202A–U+202E and U+2066–U+2069 and fails
  with `path:line` for each hit. No allowlist: tests and code write these as `\u` escapes or `String.fromCodePoint`.
- Runs on every PR (all paths), in the existing guard job.
- `[red]`: a planted file containing U+202E fails the job; the same character written as its ASCII escape text passes.
- The marks in (a) are not scanned for.
