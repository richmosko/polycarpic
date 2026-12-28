---
id: POLY-290
title: Unchanged correction refused
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/300
created: 2026-12-26
updated: 2026-12-28
---


A correction of an imported entry that names the account the line already has passes every check in `packages/ledger/src/import-correct.ts` and writes a reversal and an identical replacement. The screens never send one (Quick category returns early on the current category), so a direct request is the only way to it; it posts nothing wrong, but it adds two entries that say nothing. Found by the POLY-263 reviewer.

## Acceptance criteria
- [x] A correction that changes nothing is refused by the server with its own reason, and writes no entry. — tests/db/correct-import-routes.test.ts: "a correction that names what E already has is 422 unchanged by route and by ledger, writing nothing" and "a split: the same lines in the same order with their memos is unchanged"

## Comments

### @team-lead — 2026-12-27

Started under `/work-issue`. Branch: `feature/poly-290-unchanged-correction-refused`.

**Premise checked.** `correctImportEntry` (`packages/ledger/src/import-correct.ts`) has no step that compares the request with the original; the dialog already holds Post until something moved (`CorrectImportDialog.svelte`, `moved`), and Quick category returns early. A direct request is the only way in.

**Criterion and proof**
- A correction that changes nothing is refused by the server with its own reason, and writes no entry — `tests/db/correct-import-routes.test.ts`: a new test (route 422 `unchanged`, the ledger's code, the journal counter unmoved, no reversal), with passing cases beside it: a changed memo, a changed description and a changed account each still post.

**Files:** `packages/ledger/src/import-correct.ts`, `errors.ts`; `apps/web/src/lib/server/journal.ts`; `apps/web/src/lib/api/schemas.ts`, `registry.ts`, `apps/web/openapi/openapi.json`; `apps/web/src/lib/transactions/correct-import.ts` and its test; `tests/db/correct-import-routes.test.ts`; `docs/ARCH/index.html` (its list of the route's 422 codes would be incomplete).

**Expected risk:** `high` (ledger; `journal.ts` listed under tenancy). Two reviewers, and the Principal's word at the merge.

**Decisions**
- "Changes nothing" means: the same description, and the same manager lines in the same order (account, side, amount, memo). Why: this is what the dialog compares, so the two cannot disagree; a reorder or a new memo is a visible change and still posts.
- Code `unchanged`, HTTP 422, beside `not_correctable`. Why: the request is well formed and the entry is live; 409 is kept for a state another writer changed.
- The check runs after the balance check and before any write, so nothing is written and the counter does not move.
- The dialog gets a plain text for the code. It should never show, since Post is held; it replaces "Something went wrong" if the two ever disagree.
- No migration and no database guard: the ledger function is the only writer of a correction, and an unchanged pair of entries posts nothing wrong.

**Estimate:** 60 minutes, $12.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/300. Closes when it merges.

Capture: a plants file's test command is a list (`["sh","-c","…"]`), not a string; a first run with strings proved nothing (exit 2). A database route test reads the built web bundle, so a plant in `packages/` or `apps/web/src` needs the build in its test command. Gap for POLY-282: no ledger or backend domain skill told me either.
