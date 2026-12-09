---
id: POLY-203
title: Investor persona and fake prices
status: backlog
milestone: POLY-M4
parent: null
blocked_by: [POLY-201]
assignee: null
labels: [import]
priority: P2
pr: null
created: 2026-12-08
updated: 2026-12-08
---

Persona 3 of kickoff §2.11: an entity with a brokerage that buys, sells, receives dividends and return of capital, plus the fake end-of-day price feed behind the price-provider interface. POLY-M4's definition of done ("persona 3 produces correct lots, lot matches and book value, valued at the daily EOD price") rests on this data, and nothing was filed to build it. It exercises the securities lot sub-ledger (POLY-67), the allocation view (POLY-69) and the real / nominal toggle (POLY-75). Source: docs/project_kickoff.md §2.11; process/cairn/milestones/POLY-M4.md.

## Acceptance criteria

- [ ] An investor profile on the mechanism of POLY-201: a brokerage account with buys, partial and full sells, cash dividends, a reinvested dividend and a return of capital, across several tickers.
- [ ] The profile ships with its expected answers, worked by hand: the lots, the lot matches for each sell and the book value after each event, so POLY-67's tests compare against known figures and not against the generator.
- [ ] A fake end-of-day price feed behind the price-provider interface: a plausible random walk per ticker, the same seed and date range giving identical prices.
- [ ] The data includes the hard cases: a sell spanning two lots, a return of capital that lowers a lot's basis, and a sell on the day of a buy.
- [ ] Staging can be populated with the investor entity, valued daily from the fake feed.
