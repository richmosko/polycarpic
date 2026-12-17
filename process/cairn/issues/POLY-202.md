---
id: POLY-202
title: Couple persona
status: done
milestone: POLY-M2c
parent: null
blocked_by: [POLY-201]
assignee: null
labels: [import]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/260
created: 2026-12-08
updated: 2026-12-17
---

Persona 2 of kickoff §2.11: a couple, as two Person entities plus a Household with a joint account. POLY-M3's definition of done ("the couple persona's transfers match; Cash in Transit nets to zero") rests on this data, and nothing was filed to build it. It exercises transfer matching (POLY-71), cross-entity transfer treatment (POLY-111) and the roll-up schema. Source: docs/project_kickoff.md §2.11; process/cairn/milestones/POLY-M3.md.

## Acceptance criteria

- [x] A couple profile on the mechanism of POLY-201: two Person entities, each with their own accounts and salary, and a Household with a joint account. Proved by `couple.test.ts` › the three profiles (process/cairn/reviews/POLY-202/validation.md @ 6be560bc7).
- [x] Transfers appear on both sides: each person's contribution leaves their own account and arrives in the joint account, with the dates offset by the settlement lag a real bank shows, so matching has real work to do. Proved by `couple.test.ts` › contributions, pairs against rows, lag, arrival-only range.
- [x] The data includes the hard cases POLY-71 must handle: two transfers of the same amount in one week, a transfer whose other side never arrives (an aged Cash in Transit item), and a transfer between the two people. Proved by `couple.test.ts` › the hard cases by name (with sameDay and monthEnd), every transfer row is one expected leg, interchangeable groups, no payload names its pair.
- [x] Same seed and date range give identical rows across all three entities, and the two sides of every transfer agree in amount. Proved by `couple.test.ts` › seed, overlapping ranges, both sides agree; `persona-1-pin.test.ts`.
- [ ] Staging can be populated with the couple: the steps to create the three entities and link each are written down and were run once. — deferred to POLY-71: the steps were run here in tests/db/import-couple-staging; the run on staging writes to staging and is the Principal's

## The lead's plan (Standard tier, 2026-12-17; it stands in place of a ruling)

Grant: the Principal's overnight grant of 2026-12-17 covers this issue, and its merge when reviews, tests and CI are green. It is the grant's last issue.

1. **Three providers, one per entity:** `fake-persona-2a`, `fake-persona-2b` (the two people) and `fake-persona-2h` (the household). Each is a `PersonaProfile` in `PERSONAS`, linked like persona 1. The `fake-` prefix already keeps them out of production and without a credential. No migration, no new column, no route change.
2. **Profile type, additive:** `salary` and `cardPayment` become optional. Two incomes are two profiles. Persona 1's rows stay byte for byte the same; a test pins their hash before the change.
3. **A transfer between profiles is declared once**, in a couple fixture beside the profiles: the sending profile and account, the receiving profile and account, the amount, the schedule or dates, and the settlement lag. Each side's rows are derived from that one declaration, so amounts agree by construction.
4. **Lag:** 1 to 3 business days, drawn from the seed and the sending date, unless the declaration says that it settles the same day (both accounts at one bank). A leg never lands on a weekend. Rows still depend only on the profile, the seed and their own date: a range that holds only the arrival has the arrival.
5. **The hard cases, each named in the fixture:** two transfers of one amount in one week, with both arrivals; one small transfer a month that is sent and never received, in an amount no other transfer has, so that any 30-day import holds one (the worker imports the last 30 days); one transfer between the two people; both people sending the household the same amount in the same week. From the architect's review: one monthly same-day transfer between two entities, for the single dated entry of POLY-71 and the one-bank-date groups of POLY-111; one whose arrival crosses a month end.
6. **The data reads like a couple:** rent, utilities and groceries from the joint account, personal spending and a card for each person; no account drifts far below zero over the history.
7. **What POLY-71 will need:** the fixture exports the list of pairs and the unmatched leg as the expected answer, so that the matcher is tested against it and not against its own output. Where no date, amount, account or payee tells two pairs apart, the answer is a group of interchangeable pairs. The two legs' stored payloads share nothing that names the pair.
8. **Display texts** for the three in `PERSONA_TEXT`, in persona 1's manner.
9. **Populating staging:** the steps are written down for the screens as they are: create two Persons and a Household, seat both people, link each provider. They are run once here through the real routes, in a database test. Running them on staging writes to staging, so that run is the Principal's.

**Out of scope:** matching (POLY-71), the cross-entity choice (POLY-111), anything on screen beyond the three texts, holdings (POLY-203).

**Who:** qa-engineer writes the red tests first (b), backend-lead builds (a), architect reviews once (c): the shape that POLY-71, POLY-111 and POLY-203 will build on. The lead keeps the records. No loop-helper.

## Comments

### @team-lead — 2026-12-09

From POLY-201's review (`process/cairn/reviews/POLY-201/arch-review.md`, A5). The profile type needs additive changes for this persona: `salary` and `cardPayment` are single required fields (two incomes, or no card, cannot be written); a `Transfer` needs both accounts in one profile, so transfers across entities need a pairing rule; the investor needs holdings and trades fields. Persona 1 keeps its data; no rewrite.

### @team-lead — 2026-12-17

Feature started. Branch: `feature/poly-202-couple-persona`. Standard tier; the lead's plan is in the body.

### @team-lead — 2026-12-17

PR opened: https://github.com/richmosko/polycarpic/pull/260. Closes when it merges. The staging criterion stays open here: the run on staging writes to staging, so it is the Principal's (`process/cairn/reviews/POLY-202/staging-steps.md`, route A); POLY-71 needs it.
