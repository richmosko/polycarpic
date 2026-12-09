---
id: POLY-201
title: Persona profiles and persona 1
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: [POLY-64]
assignee: null
labels: [import]
priority: P2
pr: null
created: 2026-12-08
updated: 2026-12-09
---

The fake source built in POLY-64 is a stub against kickoff §2.11: three accounts (checking, savings, card), seven payees and rows made from the account and date alone. The kickoff record calls for a seeded generator driven by persona profile fixtures (accounts, recurring payees with schedules and jitter, salary cadence, category spend distributions, one-offs), and persona 1 as a single person with checking, savings, credit card and brokerage. This issue builds the profile mechanism and brings persona 1 up to it, so staging and the dashboard (POLY-63) show data that reads like a household. Source: docs/project_kickoff.md §2.11; ARCH §2.3 and the Fake source row of the integrations table.

## Acceptance criteria

- [ ] The fake adapter generates rows from a persona profile fixture and a seed: the same seed and date range give identical rows, and the run stays in milliseconds in CI.
- [ ] A profile carries accounts, recurring payees with schedules and jitter, a salary cadence, category spend distributions and one-offs.
- [ ] Persona 1 (single person) has checking, savings, a credit card and a brokerage account, with salary deposits, recurring bills, card spending and the card's payment from checking.
- [ ] A connection names which persona it serves; the existing three-account behaviour the import-layer tests rely on still passes, or those tests move to persona 1 with the change shown.
- [ ] Every existing import-layer test still runs against the fake exactly as against a real provider (de-dup, the two-identical-rows-on-one-day ordinal case).
- Moved to POLY-194 (team-lead, 2026-12-09): staging is populated by linking persona 1 through connection management.

## Comments

### @team-lead — 2026-12-09

Feature started. Branch: `feature/poly-201-persona-profiles`. Tier: Standard (Principal, 2026-12-09: drive to a green PR on the lead's recommendations; no merge). This plan stands in for a ruling.

**Seam**
1. `fake` stays as it is: the three-account stub the existing import-layer tests use. No existing test changes.
2. Each persona is its own adapter, registered by provider id: persona 1 is `fake-persona-1` (fits `provider_connection_provider_check`). The connection's `provider` column is how a connection names its persona. No migration, no new column.
3. `packages/import/src/personas/`: `profile.ts` (the `PersonaProfile` type: accounts, recurring payees with schedule and jitter, salary cadence, category spend distributions, one-offs), `generate.ts` (profile + seed + range → `RawTxn[]`, a pure function with a seeded generator, no clock and no `Math.random`), `persona-1.ts` (the fixture), `index.ts` (the registry of persona adapters).
4. A row depends only on (profile, seed, its own date), so any range gives the same rows for a day as any other range that holds it. The card payment appears on both sides: out of checking, into the card, same amount.
5. `adapterFor` in `ingest.ts` resolves `fake` and every registered persona id; an unknown id is still refused.
6. `linkFake` takes the provider id (default `fake`) and inserts that adapter's accounts; the seal binding carries the same id.
7. Persona 1's brokerage account reports cash movements and a balance only; holdings and trades come with POLY-203.

**Out of scope, decided:** the web link route still accepts `fake` only (POLY-194 builds the connect screen and widens the route). `provider_connection_no_credential_check` names `fake` alone; widening it to every fake persona id is noted on POLY-194, which next changes that table. The staging criterion moves to POLY-194.

**Tests:** counts and lists are read from the profile, never typed in. Existing `fake.test.ts`, `tests/db/import-*.test.ts` and the worker's poll tests pass unchanged.

**Stops the loop:** a needed migration, a change to a policy, grant or definer function, or any risk acceptance. The lead brings it to the Principal.

### @team-lead — 2026-12-09

Plan amended (2026-12-09), replacing seam item 6. `linkFake` is not changed in this loop: it is reached only through the web link route, which accepts `fake` alone, so a provider argument would ship untested. The argument moves to POLY-194 with the route. "A connection names its persona" is shown here through ingest: an added case in `tests/db/import-poll.test.ts` inserts a connection whose provider is `fake-persona-1`, polls it, and finds persona 1's rows, de-duplicated on a second poll. `link.ts` is untouched; `ingest.ts` changes only in `adapterFor` (exported, resolving the persona ids).
