---
id: POLY-204
title: Sync now and import schedule
status: done
milestone: POLY-M2c
parent: null
blocked_by: [POLY-194]
assignee: null
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/263
created: 2026-12-09
updated: 2026-12-18
---

Split from POLY-194 at its inventory (2026-12-09, `process/cairn/reviews/POLY-194/inventory.md` §4, part C): the Sync now control and the per-entity import schedule. POLY-194 ships the connections page, the connect dialog, unlink and the request channel the worker reads; this issue adds the `sync` request kind, `entity_import_settings`, the schedule's floors and the worker's due filter. The screens are drawn in POLY-194 (`docs/DESIGN/styled-screens/connections.html`). Until this lands the poll keeps its fixed hourly interval.

## Acceptance criteria

- [x] Sync now runs one poll for one connection and shows its batch result. (tests/db/import-sync-request.test.ts, import-schedule-due.test.ts, apps/web/tests/e2e/connections-sync-cases.ts; reviews/POLY-204/verdict-qa.md)
- [x] The import schedule is set per entity and the worker follows it. (tests/db/import-schedule.test.ts, import-schedule-due.test.ts, apps/web/tests/e2e/settings-imports.spec.ts; verdict-qa.md)
- [x] A viewer sees no sync or schedule control. (connections-sync-cases.ts and settings-imports.spec.ts viewer tests; SC12 404s in tests/db; verdict-qa.md)

## Comments

### @team-lead — 2026-12-09

From POLY-194's design and ruling (2026-12-09), for this issue's ruling to settle: (1) the design puts the schedule control in Settings, one per entity (the Principal's earlier request for "all the option selections for batch scheduled imports" in Settings), with a one-line summary and link on the Connections page; (2) the option sets differ: the design draws Every 2 hours / Every 6 hours / Daily / Off, the architect proposed Every 6 hours (default) / Every 12 hours / Daily / Off, leaving out 2 hours so the provider limit keeps room for Sync now. ARCH's floor is 2 hours.

### @team-lead — 2026-12-09

From the architect's POLY-194 build review (2026-12-09, `process/cairn/reviews/POLY-194/arch-build-review.md` advisory 1): `canUnlink` is true on a linked connection only. If the user who asked for an unlink loses their role before the worker runs, the revoke stalls; an owner can restart it by asking again through the API (the repeat is audited), but the page shows Unlinking with no control. This issue adds the page path: an owner sees a way to ask again on a connection that has been unlinking longer than the re-read window, with ux-designer's wording.

### @team-lead — 2026-12-09

From POLY-194's live compare (2026-12-09; architect, ruling b018af35). Discovered provider accounts are tracked by default (`0037`: `tracked boolean DEFAULT true`; `linkFake` inserts without naming it), so an account imports before the user has chosen anything. POLY-194 made "Skip for now" send tracked:false for every account; what is left is a connect dialog closed mid-way, and accounts discovered later. The better form, to build in this issue and in any case before POLY-77's first real provider: not tracked until the user chooses. It touches a one-line ALTER DEFAULT migration, the drizzle schema, and about nine test fixtures or helpers that insert accounts and then poll (import, posting and export helpers, `locked.ts`, `review-fixtures.ts`); existing rows keep their value. Acceptance: a linked connection whose dialog was closed without Save or Skip imports nothing.

### @team-lead — 2026-12-09

Confirmed by the Principal on 2026-12-09: "not tracked until the user chooses" stays on this issue; it was not added to POLY-194 or POLY-205.

### @team-lead — 2026-12-09

From POLY-205's staging read-back (2026-12-10 01:18Z, a12c520): web's startup line `credential public key: ok (key_id k1)` (apps/web/src/lib/server/recipient.ts:26) never reaches the log; the logger prints `log.invalid_event dropped 1` at start. Give it a dotted event name and a test that the line is written (seceng's non-blocking finding in POLY-205's security review: nothing shows web writes its key-state line).

### @team-lead — 2026-12-16

The Principal, 2026-12-17: the import schedule's choices are Every 6 hours (default), Every 12 hours, Daily and Off. Passed over: the drawn set with Every 2 hours, which spends more of the provider's limit and can get Sync now refused; Daily or Off alone. The drawing (`docs/DESIGN/styled-screens/connections.html`) and ARCH's 2-hour floor need to follow. The tier is not approved yet.

### @team-lead — 2026-12-17

Notes agreed with the Principal on 2026-12-17, for this issue's plan: limits are declared per provider; "Sync now" calls the provider's free sync, and a later "Refresh from bank" is the billable call, kept apart in the screen and in the limits; webhooks come first for Plaid (POLY-77). Since POLY-253 the first import of a newly mapped feed reads from its feed start; later runs keep the 30-day window.

### @team-lead — 2026-12-18

Feature started. Branch: `feature/poly-204-sync-now-import-schedule`. The Principal asked for a summary and execution plan first; no teammate is dispatched until the plan and tier are approved.

### @team-lead — 2026-12-18

The Principal approved the plan and the Full tier on 2026-12-18 and gave the lead the loop's decisions, with an executive review summary before the merge. A risk that needs accepting still goes to the Principal. Scope: (1) Sync now per connection with its result; (2) schedule per entity in Settings, Every 6 hours default, Every 12 hours, Daily, Off; (3) viewers see neither; (4) accounts not tracked until the user chooses; (5) ask-again on a stuck unlink; (6) web's key-state startup log line. Limits are declared per provider; "Refresh from bank" and webhooks wait for POLY-77.

### @architect — 2026-12-18

Ruling (POLY-204e): read `process/cairn/reviews/POLY-204/ruling.md`. Seven choices ruled within the lead's seven decisions; one addition: the provider allowance bounds every run, first import included. ARCH 1.69.0 §2.4, §3.1 and §7.7 carry the standing rules.

### @team-lead — 2026-12-18

Lead's decisions under the Principal's grant (2026-12-18), for the ruling: (1) Sync now reuses the import_poll job, due by schedule or by an open sync request; (2) a pending first import makes a connection due whatever the schedule, Off included; (3) limits per provider on the adapter, a refused Sync now answers with its own code and the time it is free again; (4) viewers get 404 on sync and schedule routes, Sync now takes no second-step check; (5) tracked defaults to false, existing rows keep their value; (6) Retry unlink is shown to whoever may unlink (an owner, or the manager who linked it) with the same second-step check; (7) the stale warning is hidden when the schedule is Off. Drawing approved at 325e16393 (DESIGN 0.65.0), desktop and phone read by the lead; the unused `#map-saved-off` state is to be removed.

### @team-lead — 2026-12-18

PR opened: https://github.com/richmosko/polycarpic/pull/263. Closes when it merges. Checks: tests/db 6,074 pass on 0daacbfee, chromium 652 pass on a216b7bda, every SC planted red, qa verdict pass, security review pass on 69999b7ee with nothing to accept. Later lead decisions: all 12 security conditions built (SC5 reserve of 4, SC6 attempt log); code names canAskAgain and ASK_AGAIN_AFTER_MS, button label "Retry unlink"; Settings › Imports is its own section; Sync now is disabled for the provider's minimum gap after any batch; a card whose link is not healthy shows no "Next import" line; one "available again" wording.
