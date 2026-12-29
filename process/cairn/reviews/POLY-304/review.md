# POLY-304 review

Risk script: `reviewed` (two unlisted source files, five test files). One reviewer, a `Plan` agent from a fresh context.

## Reviewed shas

- general: `3ea679304`
- blocking open: none

## General reviewer

One read: `ceb851b89..3ea679304`. No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. The address check is exact containment of each seeded address; the old pattern also matched a handle on another domain. An address held outside `public."user"` (a pending invitation's) is covered by neither | Left: no such address is in the fixtures |
| NOTE. `otherAddresses` reads every user, not only the entity's members; a later spec that has the viewer invite an existing user's address would turn it red | Left; a gap for the frontend skill (POLY-282) |
| NOTE. The address plant leaks an address the old pattern also caught | Left: it proves the check fires |
| NOTE. Two specs assert on an unnamed dialog where combine names it; strict mode fails on a second dialog, so it cannot pass wrongly | Left |
| NOTE. The page-data "poster is named" assertion is dropped in the ungroup spec and kept in the correct-imported spec | Left: the on-screen assertion is stricter |

## Not checked by the reviewer

Nothing was run by the reviewer.

## Author's notes

- No red commit first: the change tightens assertions on behaviour that exists. The planted faults stand in: 4 of 4 caught (`plants.json`).
- The first address plant survived because it changed the name and failed an earlier assertion of the same test; rewritten to add a field, then caught.
- `pnpm -r typecheck` clean and `pnpm pre-pr` green on `3ea679304`.
- Gaps for the frontend skill: a planted fault must reach the assertion it names; an e2e plant costs a full build and about 90 seconds each.
