---
id: POLY-233
title: User-owned chart templates
status: backlog
milestone: POLY-1.1
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-15
updated: 2026-12-16
---

A manager can edit a chart template and save an entity's chart as a template of their own. Split from POLY-209's third criterion by the Principal on 2026-12-15 ("Option 2 with option 3 filed as its own issue post Poly-1.0"): POLY-209 ships "start from another of my entities' charts" at setup, and this issue holds the full version.

Facts (architect, POLY-209 inventory, section (e)): templates are fixed rows written only by migrations and applied by a definer function at entity creation; no login role writes a template table. The full version needs a tenant-owned template table under row-level security, an editor and an applier. Applying user-written rows through the definer would bypass the account placement rules P1–P7, so the applier inserts as `poly_app` or restates those rules, which reaches the account shape guard.

Tier: Full (reaches the account shape guard; seceng reviews). Cost about $60–100, unmeasured.

## Acceptance criteria
- [ ] A manager can save an entity's chart as a named template of their own.
- [ ] A manager can edit and delete their own templates; the built-in ones cannot be changed.
- [ ] A user's template is offered in the chooser at entity setup, to that user's entities only.
- [ ] Rows applied from a user's template pass every account placement rule; seceng reviews the applier and the guard change.

## Comments

### @team-lead — 2026-12-15

From POLY-209 (ruling Addendum 2 point 7): copying a chart refuses with `copy_row` / `bad_number` when the source changed the contra flag of a template row outside the four groups (1600, 1605, 2200; Trust 3300 to 3320 and 3400; Corporation 3300 to 3500). The text names the account, and the user can change it back in the source. Lifting the limit means placing a 4-digit number outside the groups as poly_app, which reaches the account shape guard; that decision goes with POLY-212 (renumbering) or this issue.

### @team-lead — 2026-12-16

From POLY-212 (seceng): the chart read sends each row's stored `systemKey` to viewers. That is safe while only migrations write `system_key`. If this issue lets text from a user reach `system_key` (for example through a saved template), seceng reviews that read again.
