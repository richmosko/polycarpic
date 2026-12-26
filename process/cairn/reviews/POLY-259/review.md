# POLY-259 and POLY-263: review

Reviewer: a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `a81f4fb2e..4282b5cb8`, surfaces ledger, tests and gate, and ran nothing.

## Blocking

None.

## Notes

| Note | Outcome |
|---|---|
| The Quick category test typed the name first, so it proved the check only in the search list, not in the open tree | Fixed in `15d2fd5d0`: the test now reads the selected row with nothing typed, then again after a search |
| `.first()` on the leaf name could pick another account that shares the name | Fixed in `15d2fd5d0`: the row is found by its selected state |
| A search whose first match is the current category, then Enter, closes the picker with no confirm and no message | Kept. The spec says choosing the current category changes nothing and asks nothing |
| An entity whose type has no template (a custom type) gets every treatment; no test covers that branch, only the bare template | Kept, not covered. The fixtures have no custom type; the same clause serves both cases and its removal is a planted fault |
| The treatments list under the chart (CategoriesView) now shows only the treatments that fit, a visible change beyond Add account | Kept on purpose: it is the same list. Told to the Principal with the merge question |

## Found sound by the reviewer

The app role can read all four tables as a viewer (`entity`, `entity_type(id, system_key)`, and the two template tables). The template lookup gives at most one row. A tombstoned or unseen entity is refused before the new query. Every template that has treatment rows covers all four groups, so no group's list goes empty. No consumer treats the list as validation or looks a treatment up in it by code. The picker's wrapped search field keeps its focus handling. No test was weakened. The Gotchas lines relax nothing.

## Not checked by the reviewer

Any test run. Phone CSS specificity against the tinted row. Page tests that open Quick category and press a key without typing.

## After the review

One clause was removed in `15d2fd5d0`: the base template's treatments need no clause of their own, because every entity carries them on its own accounts. A planted fault showed it (the fault survived). The seven remaining faults are in `plants.md`.
