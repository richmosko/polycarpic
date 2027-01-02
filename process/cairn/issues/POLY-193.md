---
id: POLY-193
title: Link health and notifications
status: in-progress
milestone: POLY-M2b
parent: null
blocked_by: [POLY-64]
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-06
updated: 2027-01-02
---

When a provider link breaks (principal_invalid, token_expired, stale) or an import batch fails, the entity's people are told, and an audit event is written; it never fails silently. The avatar popover opens the notification list, with an unread badge on the avatar (ARCH §2.4). Email follows the user's notification preferences. This is the second half of SECURITY C-60 (POLY-64 carries the 0-rows half). Whether viewers see link-health notices is settled at this issue's ruling with seceng; the lead's default is owners and managers only. Split from POLY-64 on 2026-12-06.

## Acceptance criteria

- [ ] A connection whose linking user loses membership flips to principal_invalid at the worker's next poll tick (never in the seat change's own statement, which would wait on a running import), writes an audit_event, and appears as a notice in the shell and as flagged on Connections. (Account deletion is not built; when it is, it removes the membership and takes this path.)
- [ ] principal_invalid, token_expired, stale and a failed batch each produce one notification per recipient (the entity's owners and managers), written in the same transaction as the event. The notice is written by a trigger on the link_health column, whoever sets it; no production caller sets token_expired or stale until POLY-77. An unread link notice keeps its place among the twenty the list holds.
- [ ] The avatar shows an unread count; opening the list marks items read; only read_at changes.
- [ ] Each notice tells the user the next step (re-link, or who can).
- [ ] A notification is visible only to its recipient within the entity.
- [ ] Email is sent only when the user's preference allows it. — deferred to POLY-323
- [ ] The popover and badge are designed first (ux-designer).

## Comments

### @team-lead — 2026-12-13

From POLY-220: a notice to every owner when a manager moves a custodial account's feed start, or ends a feed, was drawn (`#move-owners-told`) and left out of POLY-220 for want of a mail path. Consider it with this issue's notices.

### @team-lead — 2027-01-02

**Principal's decision, 2027-01-02:** asked A, B or C for email, the Principal answered "A": in-app notices in this issue, email and the preference as their own issue in this milestone (POLY-323). The email criterion is marked deferred to POLY-323.

**Plan**

Premise read at 0b92fc1a0: the notification table, its row-level rules, the panel and the mark-read route exist; `link_health` has the four unhealthy values but only `key_unavailable` has a production writer; nothing touches a connection when its linker loses membership; account deletion is not built; there is no unread count, no notice kind for links or imports, no preference and no mail kind.

Criteria and proofs:
1. Linker loses membership -> `principal_invalid`, audit_event, on the dashboard: new `tests/db/link-health-notices.test.ts` (flip, audit row, every way a membership ends); dashboard attention already reads health not ok (`packages/ledger/src/dashboard.ts`), pinned by a case there.
2. One notice per recipient in the event's transaction, for principal_invalid, token_expired, stale, failed batch: same db test, with a rollback case per kind (event rolled back -> no notice) and a two-recipient count; failed batch in `packages/import` tests.
3. Unread count on the avatar; opening marks read; only read_at changes: web unit test of the count read and an e2e case in the shell spec; db test that an UPDATE of any other column is refused.
4. Each notice tells the next step: `apps/web/src/lib/notifications/notices.test.ts`, per kind and per role (linker can re-link; others are told who can).
5. Visible only to its recipient within the entity: db test with a member of both entities and a member of only the other; a viewer reads none.
6. Email: deferred to POLY-323.
7. Designed first: styled screen with the badge and the four lines at 1280 and 390, shown to the Principal before tests.

Files: `docs/DESIGN/styled-screens/` (panel + badge), `packages/db/migrations/0073_*.sql`, `packages/db/sql/definers.json`, `packages/tenancy/src/offers.ts`, `packages/import/src/ingest.ts`, `apps/worker/src/jobs/import-poll.ts`, `apps/web/src/lib/notifications/*`, `apps/web/src/lib/shell/AvatarMenu.svelte`, `apps/web/src/lib/api/schemas.ts`, `apps/web/openapi/openapi.json`, the pins in `tests/db`, ARCH and SECURITY C-60 where they would otherwise be false.

Expected risk: high (`risk.py --paths`: migrations, tenancy, imports).

Decisions taken:
- Recipients are owners and managers, not viewers: the issue's stated default and the stricter choice; the security reviewer reads it.
- One definer function sets health, writes the audit event and the notices; `token_expired` and `stale` get no production caller here (POLY-77's adapter calls it). The first two criteria are amended in place to say so.
- Account deletion is unreachable today; the criterion is amended in place.
- The feed-start notice from POLY-220 goes to POLY-323.

Estimate: 240 to 360 minutes, $60 to $90.

### @team-lead — 2027-01-02

**Drawing approved by the Principal, 2027-01-02** ("approved"), from shots of `entities-access.html#unread-badge`, `#notices-links` (1280 and 390) and `phone-shell.html#unread`, `#menu-avatar-unread` (390), commit 489de1002. Dark was not shot. Calls in the drawing: the departed linker is not named; the stale line asks for no action; the count is unread notices only (open invitations are not counted), "9+" above nine; a failed import is told once until a sync succeeds.

### @team-lead — 2027-01-02

Design changes during the build, each reflected in the criteria above.

1. **The flip is the worker's, at its next poll tick (60 s), not the seat change's statement.** First built as a trigger on `membership`. The full database run showed the fault: an UPDATE of `provider_connection` takes the entity's write-sequence row (`app.bump_write_seq`, 0044), and a running import holds that row from its first INSERT until it has called the provider and the parser (`packages/import/src/ingest.ts`, lines 80 to 112). So an owner removing the linking member would wait on that member's own import, and `poly_app`'s 5 s `lock_timeout` would refuse the removal; a manager about to be removed could start imports to hold it off. `tests/db/import-policies.test.ts` ("wrong build 13") hung on exactly this. Now `app.flag_lost_links()` (owner `poly_authz`, EXECUTE `poly_worker`, no argument, returns a count) is called at the start of `importPoll`; each link is its own attempt with a 1 s lock wait, and a busy entity is left for the next tick. A seat lowered and restored before the tick flags nothing.
2. **No writer of `token_expired` or `stale` is built.** `app.job_targets` polls only `link_health = 'ok'`, so nothing would retry a stale link; setting them is the real adapter's job (POLY-77). The trigger tells whoever sets them.
3. **An unread link notice keeps its place among the twenty**, as an unread invitation line does (the Principal's ruling on POLY-305). Found by the browser test: twenty newer "joined" lines had pushed a broken-link line off the list unread.
4. **The unread count** is the unread notices among the twenty the list shows; an open invitation or offer is not counted.

Findings, not fixed here:
- `apps/worker/src/jobs/import-poll.ts` swallows an error of `recordFailedBatch` (`.catch(() => undefined)`): a failure whose record fails writes no batch, so no notice. It is logged by the caller as `import_poll.target`.
- The stale line says "imports keep trying on their own". True only once POLY-77 keeps a stale link in the poll; noted on POLY-77.
