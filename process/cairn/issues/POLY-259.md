---
id: POLY-259
title: Tax treatments offered across entity types
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/289
created: 2026-12-19
updated: 2026-12-26
---

Add account offers every tax treatment in a group's list whatever the entity type, so a Trust's investment expense group offers Corporation treatments such as Advertising. The list should offer only the treatments that fit the entity's type.

## Acceptance criteria
- [x] Add account offers only the tax treatments that fit the entity's type. — tests/db/account-tree.test.ts: the treatments a chart offers fit the entity (POLY-259); a template's treatments are read by one function, by key (POLY-259, SECURITY C-97)

## Comments

### @team-lead — 2026-12-19

Found at the POLY-243 design check (2026-12-20), same on main. Under a Trust's investment expense group the Add account treatment list offers Corporation treatments such as Advertising and Amortization. Cause: `tagsFor` offers every treatment in the group's tax-tag list, whatever the entity type. Shots: frontend-243's temp/poly-243-built (shot 05).

### @team-lead — 2026-12-26

Plan (work-issue, second POLY-280 pilot issue; POLY-263 rides the same branch and pull request).

Premise checked: `tagsFor` (apps/web/src/lib/accounts/view.ts) filters by group only, and `chartTree` (packages/ledger/src/chart.ts) returns every row of `tax_tag`.

POLY-259, one criterion: Add account offers only the treatments that fit the entity's type. Proof: a database test on `chartTree` (a Trust is not offered `advertising`; a Corporation is; a treatment an account already carries stays offered; an entity on the bare template is offered every treatment).

Decisions, each a default:
1. "Fits the type" is read from the chart templates already approved: a treatment fits when the entity's template or the base template has a row carrying it. No new table and no migration; a later explicit map can replace the rule without changing stored rows.
2. A treatment one of the entity's own accounts carries is always offered, so nothing in use disappears from a list.
3. A template with no treatment rows (bare, used by Holding) offers every treatment, as today. Otherwise it could add no category.
4. The write check is unchanged (the treatment must belong to the group). The list is a help to the user, not a boundary.

POLY-263, six criteria, each proved by a unit or page test named when ticked. Decision: in New journal entry the Dr/Cr badge stays, on purpose (the list holds every account, most with no treatment, and a journal line needs the side), and the spec says so: the criterion's second branch.

POLY-257 is not on this branch: it needs a migration that renames stored rows and the Principal's choice of names, so it gets its own pull request.

Files: packages/ledger/src/chart.ts, tests/db/account-tree.test.ts, apps/web/src/lib/accounts/, apps/web/src/lib/transactions/QuickCategory.svelte, apps/web/src/lib/journal/, docs/DESIGN/. Expected risk: high (packages/ledger, and the two Gotchas lines under .claude/). Estimate: 90 minutes, about $15.

### @team-lead — 2026-12-26

Stopped before the pull request, for the Principal's decision. `pnpm pre-pr` is red on tests/layers/poly-238-page-filter.test.ts (SECURITY C-97, page reads): the new query in `chartTree` reads `entity_type`, `chart_template_for_type` and `chart_template_account` with no entity filter. The two template tables are global lists like `tax_tag`, which already has a named exception. `entity_type` is not: it holds users' own types and its read policy has a subquery over every entity the caller can see, which is the shape C-97 exists to keep out of page reads. `chartTree` is given only the entity id and one of its three callers (the chart API route) knows nothing else, so the type has to be resolved inside the read.

Everything else on this branch is done and green at 559bcc55a: the tests (31 of 31 in tests/db/account-tree.test.ts), seven planted faults caught, a fresh review with no blocking finding (review.md). The POLY-263 screen fixes move to their own branch and pull request so they do not wait on this.

Options for the read, to be put to the Principal:
A. A definer function `app.entity_treatments(entity)` in a migration: it checks membership, then reads the entity, its type, the templates and the entity's accounts itself and returns the codes. The page read then names no new table and needs no exception. Needs seceng's review of the function.
B. Read `entity_type` by primary key inside `chartTree` and add three exceptions to the guard. Needs seceng to judge the policy subquery's timing.
C. Store the template on every entity (backfill where NULL), so the read needs `entity` and the two global tables only. Changes what NULL means (POLY-209 §1.4).

### @team-lead — 2026-12-26

The Principal chose option A (2026-12-26): the lookups move into a database function, so the page read names no table it cannot filter by the entity and the C-97 guard needs no exception.

What was built differs from the option as worded in one way, to hold less privilege. The function is `app.template_treatments(type, template)` (migration 0068): a `poly_journal` definer, EXECUTE for `poly_app` alone, that looks up the type's template and the template's treatment codes by key. It has no member check, because it reads nothing of any entity: the page reads its own entity's type id and template under its own policy and passes them in. Its answer depends on system data alone (a user's own type has no `system_key`, so it answers as an unknown id does). A function taking the entity id would have needed a standing read of `entity` for `poly_journal`, which that role has never held. No grant and no policy changes.

Registered in `definers.json`, `gate-check.sql`, the pgtap grant list and the two catalog tests; SECURITY 1.79.0 (C-97, Page reads) and ARCH 1.73.0 name it. Nine planted faults caught (`reviews/POLY-259/plants.md`).

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/289. Closes when it merges. Two reviewer reads, no blocking finding (`reviews/POLY-259/review.md`); ten planted faults caught.

### @team-lead — 2026-12-26

Pilot record (POLY-280, issue 2, second half). Held 2026-12-26 09:20Z at the page-read guard; the Principal chose option A about 21:05Z; PR #289 open 21:44Z (about 40 minutes of work after the decision), merged 22:14Z as 717345a9d on the Principal's word (`high`); main build green. 20 commits, 2 CI runs, 2 reviewer reads (no blocking finding, 8 notes), 10 planted faults. Cost $26.12 for the whole issue, both halves (`cairn loop-stats POLY-259`). The Principal was asked twice: A, B or C, and the merge.

What cost time: the hold itself (the guard was met after the first review, not before), and one CI run lost to a pinned list of `poly_journal` definers that no local run covered. The Gotchas line on migrations was already there and was missed; it now names the command and the grep. A third miss makes it a script.
