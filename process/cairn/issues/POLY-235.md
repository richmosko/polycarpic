---
id: POLY-235
title: M2a screen follow-ups
status: in-progress
milestone: POLY-M2d
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, packages/ui/**, docs/DESIGN/**, tests/**, layers.json, eslint.config.js, process/cairn/issues/POLY-235.md, process/cairn/reviews/POLY-235/**]
labels: [ux]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

Small screen fixes and one missing test left over from POLY-M2a (POLY-206, POLY-209, POLY-212). No migration.

Tier: Light. Roster: frontend-lead, with ux-designer for items 1 to 3. Estimate about $15, unmeasured.

1. **Account picker, more below (POLY-209).** In New journal entry on desktop the list stays inside the dialog, opens above, and shows three group headers with no sign that more follow. The foot text ("Not listed: …") takes four lines of that room. Options: draw the list outside the dialog's clipping box, or add a cue that it scrolls.
2. **Account picker, short lists (POLY-209).** With a handful of accounts the fold costs more than it saves: the second line of the entry after `before_opening` offers one account behind two group rows. Option: no folding below a small number of accounts.
3. **Contra accounts for a screen reader (POLY-206).** "Less:" is drawn for the eye only (`CategoriesView.svelte`). A screen reader hears the "Contra · Cr" badge, but not that the figure is subtracted from its parent. Option: a visually hidden "less" beside the figure.
4. **"Computed" chip on a phone (POLY-206, seen in POLY-212).** When the chip wraps it sits 4px right of the name. Fix by ux-designer: `flex-wrap gap-x-1` on the row in place of the chip's `ml-1`.
5. **No 429 test for moves (POLY-212).** The `move` and `move-preview` routes use the account rate limit, but no test shows either one answering 429.

## Acceptance criteria

- [ ] The picker in New journal entry shows that more groups follow, on desktop and phone; ux-designer picks the form first.
- [ ] A picker with few accounts opens unfolded; the number is named in DESIGN.
- [ ] A screen reader hears that a contra account's figure is subtracted, and the row keeps the account's own name.
- [ ] The wrapped "Computed" chip lines up with the name at phone width, shown in a screenshot.
- [ ] A test shows `move` and `move-preview` each answering 429 past the limit, red with the limit removed.

## Comments

### @team-lead — 2026-12-16

Feature started, tier Light (the Principal, 2026-12-16: "approve all three tiers, start POLY-M2d"). Branch `feature/poly-235-m2a-screen-follow-ups`. frontend-lead builds; ux-designer settles items 1, 2 and 4 with them directly and gives the DESIGN text; CI is the check; the lead reads the diff.
