---
id: POLY-63
title: Per-entity financial-health dashboard
status: in-progress
milestone: POLY-M2
parent: null
blocked_by: [POLY-62, POLY-191, POLY-107, POLY-133]
assignee: null
labels: []
priority: null
pr: null
created: 2026-09-27
updated: 2026-12-14
---

PRD §4 Story 2. Depends on the entity/membership schema and on the GL existing enough to show balances. Source: docs/PRD/index.html

## Acceptance criteria

- [ ] A parent with its own accounts shows the ordinary dashboard for those accounts only; the consolidated view is POLY-118 (POLY-1.1).
- [ ] The per-entity dashboard renders in under 2 s for the fake persona's data (PRD NFR). This is the guard for deferring the per-line running balance (ARCH §6.1); a miss reopens that row.

## Comments

### @architect — 2026-10-02

Scope addition (team-lead ruling, 2026-10-02): header Search folds into this issue. It searches accounts (name and number) and payees and memos on posted entries and pending drafts, using Postgres full-text (tsvector) inside withTenant, so results are RLS-filtered with no separate index. SearchResults are grouped by kind. Viewers get masked numbers and no raw payloads. Report views join the results when POLY-73 lands (M5). Source: ARCH §2.4 @ 82d671c.

### @architect — 2026-11-08

Decomposition 2026-11-08: a parent entity holding its own accounts gets this ordinary dashboard from the first slice; consolidation is POLY-118. Blocked by the ledger core POLY-107.

### @team-lead — 2026-12-01

From POLY-177 and POLY-178 (PR #182, 2026-12-02). (1) Built screenshots for two drawn shell states wait for the first page that has them: the drill-down back link and the open "More actions" menu (the control shows only when a page passes actions; no page does yet). (2) From seceng's review (`process/cairn/reviews/POLY-177/security-review.md`): the not-found page renders the same for a 403 and a 404, but the status codes differ, so a page that hides another entity's data must answer 404, never 403. This issue builds the first page of an entity's data.

### @team-lead — 2026-12-14

Feature started. Branch: `feature/poly-63-entity-dashboard`. Tier: Standard (reviewer: seceng, since this is the first page of an entity's data), confirmed by the Principal 2026-12-14. Runs beside POLY-223 under the Principal's self-merge grant for POLY-M2 (`process/DECISIONS.md`, on POLY-223's branch until it merges).

Scope set by the lead at the start: the drawn dashboard (`docs/DESIGN/styled-screens/dashboard.html`) shows securities at end-of-day prices, which do not exist until POLY-M4. This loop builds the page on ledger balances from posted entries, at book value; price-dependent figures wait for POLY-M4a. Header search (the architect's comment of 2026-10-02) stays in this loop if the inventory shows it is small, and is otherwise split into its own issue in POLY-M2a. The acceptance criteria are completed from the inventory before qa's first test.
