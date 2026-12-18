---
id: POLY-253
title: Connect window: save and create accounts
status: in-progress
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [import]
priority: P1
pr: null
created: 2026-12-17
updated: 2026-12-17
---

From the Principal's walk on staging, 2026-12-17, loading the couple persona (POLY-202).

**The fault.** Since POLY-220 a choice that opens a feed needs a feed start. The New connection window never got the date box and sends none (`ConnectDialog.svelte` calls `saveChoices` without `feedStarts`), so the server refuses every chosen account and the window says "Couldn't save every choice" whatever was chosen. The browser tests of that window press Skip or close it; none presses Save. Change accounts… sends the date and works.

**The gap.** The window attaches a feed only to a custodial account that already exists, and DESIGN says "The connect dialog makes no custodial account itself". A first link therefore ends with nothing tracked, and a bank with ten accounts means ten accounts made by hand first. The Principal asked for the link to create the accounts.

## Acceptance criteria

- [ ] In New connection, choosing a custodial account for a feed shows its Feed start, and Save attaches the feed; a browser test presses Save.
- [ ] A refused choice names the account and says why, in the window; the other choices are saved. The refusal is written to the log with no bank text.
- [ ] Each feed row offers Create new account, filled from the feed's name and last four, editable before Save. It is preselected when no custodial account has the same last four; an account with the same last four is still chosen first; Not tracked stays. Nothing is created before Save.
- [ ] An account type is required for a created account: taken from the feed when the provider sends one, otherwise chosen by the user, never guessed. The sample providers send it.
- [ ] Change accounts… offers the same Create choice.
- [ ] A viewer sees none of it; creating and attaching keep their existing role and Confirm it's you rules.
- [ ] The Feed start control offers "As far back as the bank goes" beside a date. It sets the feed start to today less the depth the provider declares. It is offered for a created account and for an existing account with no entries; an account with entries keeps the date only.
- [ ] The first import after a feed is mapped reads from the feed start, not the last 30 days; later runs keep the 30-day window. Until that first import ends the row says that history is still arriving.
- [ ] `process/cairn/reviews/POLY-202/staging-steps.md` follows the built window and says that a Household shows only its own books until POLY-71, POLY-111 and POLY-118.

## The lead's plan (Standard tier, 2026-12-17; it stands in place of a ruling)

1. **Drawing first (ux-designer, POLY-253a).** The New connection window's map step and Change accounts…: a Feed start under a row that opens a feed, the Create new account choice with its editable name, last four, institution and account type, the refused-row message, the phone layout, and the state with no custodial account (which now offers Create). The Principal sees the screens before the build. DESIGN's sentence "The connect dialog makes no custodial account itself" is replaced.
2. **Account type from the provider (backend-lead, POLY-253b).** `ProviderAccountInfo` gains an optional account type from the custodial account's own list; the sample providers send it; it is stored on the provider account and returned by the link. A provider that sends none leaves it empty. One migration if a column is needed.
3. **Create and attach (backend-lead).** No new write path: the window calls the existing create-custodial-account route, then the existing map route with its feed start. If the create succeeds and the attach is refused, the account stays and the row says so. A refused map is logged as its own event with the entity, the refusal code and no bank text.
4. **The fault (frontend-lead, POLY-253c).** New connection passes feed starts to the save, as Change accounts… does; the default Feed start follows POLY-220's rule for that account.
5. **Create in both windows (frontend-lead).** One shared row component. Preselection: an account with the same last four first, else Create, never an import into an account the user did not choose; nothing is written before Save.
6. **Refusals in the window (frontend-lead).** Each refused row names its account and the reason in the words of POLY-220's copy; saved rows stay saved.
7. **Tests (qa-engineer, POLY-253d).** Browser tests that press Save: attach to an existing account, create and attach, a refused row beside a saved one, a viewer; the criteria ticked; `process/cairn/reviews/POLY-202/staging-steps.md` corrected against the built window, with the Household note.
8. **Review (seceng, POLY-253e).** One reviewer: creating and attaching from one window must keep the role checks, Confirm it's you and the log's allowlist; the provider-sent type is untrusted input.
9. **History depth and first import (added 2026-12-17 at the Principal's request).** Each provider declares how far back it goes, in days (backend-lead); the sample providers declare theirs; the link returns it. The worker's first import of a newly mapped feed reads from the feed start, capped at the declared depth; `import_poll` keeps its 30-day window afterwards. The window's Feed start control gains "As far back as the bank goes" (frontend-lead), drawn first by ux-designer; qa-engineer adds a test that a feed start older than 30 days brings in the older rows, and a browser test of the choice. Plaid's real depth and its slow first pull are settled in POLY-77.
10. **The approved drawing (Principal, 2026-12-18): DESIGN 0.64.0 section 5.19 and `docs/DESIGN/styled-screens/connections.html` at cfc31185e.** Each account is its own card. Feed start is a date field with an "Earliest available date" checkbox: checked for a created account and for an existing account with nothing posted (the date greyed, showing today less the declared depth); unchecked and disabled for an account with entries, whose date starts the day after its latest hand entry. Notes sit behind (i). No shared feed-start block. Two calls by the lead: Institution is filled with the institution name the provider sends for the account, else the provider's name (`ProviderAccountInfo` gains an optional institution name beside the type; both are untrusted text); a provider that declares no depth gets the checkbox disabled with the reason in its (i) and a date 30 days back.

Out of scope: Sync now and the schedule (POLY-204); webhooks, Refresh and edited or removed provider rows (POLY-77); matching and roll-up (POLY-71, POLY-111, POLY-118).

## Comments

### @team-lead — 2026-12-17

Feature started. Branch: `feature/poly-253-connect-window-save-create`. Tier Standard, approved by the Principal 2026-12-17 ("file it and start it ahead of POLY-204").

### @team-lead — 2026-12-17

Scope added by the Principal, 2026-12-17: an "As far back as the bank goes" choice in the Feed start control, and a first import that reads from the feed start (the importer read only the last 30 days whatever the feed start said, `apps/worker/src/jobs/import-poll.ts`). Two criteria and plan item 9 added. The designer redraws the Feed start control before the drawing is approved.

### @team-lead — 2026-12-17

The Principal approved the drawing at cfc31185e (DESIGN 0.64.0) and the build, 2026-12-18. Plan item 10 records the drawing and the lead's two calls (institution name, no declared depth). Build team: qa-253 (pins first), backend-253, frontend-253; seceng at the review.

### @team-lead — 2026-12-17

Decision by the Principal, 2026-12-18: the `map` rate limit rises from the default 10 to 60 per user per minute, the same as `account`; the address limit keeps its ratio. Found by qa-253 on 593ca4606: Save sends one PATCH per provider account, so a login sharing 11 or more accounts could never be saved in one press. Option not taken: one batch route per Save (a new write path). The limit was the default, never set for this route; the role check and step-up are what guard a link. A 429 on a card reads "<account> wasn't saved: too many changes in one minute. Wait a minute, then press Save again." and the window sends no further requests in that Save after the first 429. SECURITY states the number.
