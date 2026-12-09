---
id: POLY-201
title: Persona profiles and persona 1
status: backlog
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: null
labels: [import]
priority: P2
pr: null
created: 2026-12-08
updated: 2026-12-08
---

The fake source built in POLY-64 is a stub against kickoff §2.11: three accounts (checking, savings, card), seven payees and rows made from the account and date alone. The kickoff record calls for a seeded generator driven by persona profile fixtures (accounts, recurring payees with schedules and jitter, salary cadence, category spend distributions, one-offs), and persona 1 as a single person with checking, savings, credit card and brokerage. This issue builds the profile mechanism and brings persona 1 up to it, so staging and the dashboard (POLY-63) show data that reads like a household. Source: docs/project_kickoff.md §2.11; ARCH §2.3 and the Fake source row of the integrations table.

## Acceptance criteria

- [ ] The fake adapter generates rows from a persona profile fixture and a seed: the same seed and date range give identical rows, and the run stays in milliseconds in CI.
- [ ] A profile carries accounts, recurring payees with schedules and jitter, a salary cadence, category spend distributions and one-offs.
- [ ] Persona 1 (single person) has checking, savings, a credit card and a brokerage account, with salary deposits, recurring bills, card spending and the card's payment from checking.
- [ ] A connection names which persona it serves; the existing three-account behaviour the import-layer tests rely on still passes, or those tests move to persona 1 with the change shown.
- [ ] Every existing import-layer test still runs against the fake exactly as against a real provider (de-dup, the two-identical-rows-on-one-day ordinal case).
- [ ] Staging can be populated: linking persona 1 through connection management (POLY-194) and one poll lands a month of rows in For review.
