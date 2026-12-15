---
id: POLY-232
title: M2a inputs: lists and wording
status: done
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: product-manager
labels: [product, design]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/242
created: 2026-12-15
updated: 2026-12-15
---

Two sets of options for the Principal to choose from before POLY-M2a's builds start: the starting category lists for Trust and Corporation entities (POLY-209 waits on them), and the wording of the contra toggle on Add account (POLY-215 waits on it). Asked for by the Principal on 2026-12-15, to run first in POLY-M2a. No code.

Tier: Light (drafting only). Roster: product-manager for task 1, ux-designer for task 2; the lead carries the options to the Principal and records the picks.

## Context
- Person and Household entities start from the person template, a two-level tree of categories across the four groups (ARCH, "Templates by entity type"; rows in migration 0049 and 0050). Trust, Business, Holding and user-defined types get the bare groups.
- Each category sits in one group, and a tax tag is valid in one group only (`tax_tag`).
- A contra account's normal balance is the opposite of its class (accumulated depreciation, owner draws). POLY-215's first criterion asks for "a plain explanation and the standard term".

## Acceptance criteria
- [x] Task 1 (product-manager): two or three candidate category lists each for Trust and for Corporation, drawn from standard charts for a family trust and a small corporation, in `process/cairn/reviews/POLY-232/template-options.md`. Each list gives parents, children, the group of each, and the tax tag where one applies; the differences between the candidates are stated in a few lines at the top. Every tag used exists in `tax_tag` or is listed as a tag to add.
- [x] Task 2 (ux-designer): two or three options for the contra toggle's label and its one-line explanation, each drawn on the Add account screen at desktop and phone width, the plain phrasing beside the term "contra", in `process/cairn/reviews/POLY-232/contra-wording-options.md` with the drawings beside it.
- [x] The Principal's pick for each task is recorded as a comment on POLY-209 and on POLY-215, with any edits they made.

## Comments

### @team-lead — 2026-12-15

Feature started. Branch: `feature/poly-232-m2a-inputs`.

### @team-lead — 2026-12-15

All three criteria met; the Principal's picks are on POLY-209 and POLY-215. Merging via PR #242. Closing.
