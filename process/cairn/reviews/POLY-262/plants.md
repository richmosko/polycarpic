# POLY-262 plants (qa-engineer)

Each plant is one fault written into the build at 759bdcf5f. The file was restored after each run, and `git status` read clean afterwards. A plant counts only if a test named for that fault turns red.

## Unit (vitest, no container)

| # | Fault planted | File | Red | Test that catches it |
|---|---|---|---|---|
| U1 | `debitFirst` keeps the stored order | `gl/register.ts` | 2 of 18 | register.test "a mixed entry D1 C1 D2 C2 reads D1 D2 C1 C2", "within a side the entered order is kept" |
| U2 | `debitFirst` sorts within a side | `gl/register.ts` | 2 of 18 | register.test "within a side the entered order is kept", "an all-credit or all-debit block … come back as given" |
| U3 | ManualPopover draws its lines in stored order | `journal/ManualPopover.svelte` | 1 of 16 | debit-first.static "ManualPopover orders its lines with debitFirst" |
| U4 | the lock comes from any system key (a viewer sees locks on groups) | `accounts/view.ts` `lockOf` | 1 of 24 | view.test "the lock is read from the system row alone … never a group" |
| U5 | `isMutedRow` reads `canRename` | `accounts/view.ts` | 1 of 24 | view.test "a viewer sees the same muted rows as the owner" |
| U6 | the first chart level is not indented | `accounts/view.ts` `nameIndent` | 1 of 24 | view.test "a top level has no indent; the first level under it one step" |
| U7 | tree nodes keyed by name, not id | `accounts/picker.ts` `pickerTree` | 13 of 26 | picker-tree.test K3 cases (same name twice, " › " in a name, 1100 once, …) |
| U8 | a count includes parents that are not offered | `accounts/picker.ts` | 2 of 26 | picker-tree.test "a count is the offered items under a node", "still draws all five top levels … count 0" |
| U9 | lower parents with nothing to choose are kept | `accounts/picker.ts` | 1 of 26 | picker-tree.test "a lower parent with nothing to choose under it is not drawn" |
| U10 | the chosen row opens itself as well as its ancestors | `accounts/picker.ts` `startOpenKeys` | 2 of 26 | picker-tree.test "a value at depth 3 opens exactly its ancestors", "a value that is a parent opens its ancestors, not itself" |
| U11 | every search match shows its number | `accounts/picker.ts` `showsNumber` | 1 of 26 | picker-tree.test "a match on the number alone shows the number" |

## Database (one container run on the lead's grant)

Two runs of `tests/db/picker-reads.test.ts`, one plant each.

| # | Fault planted | File | Red | Tests that catch it |
|---|---|---|---|---|
| D1 | no entity filter at either level of `tree()` (the anchor and the recursive step) | `packages/ledger/src/reads.ts` | 2 of 9 | "holds no account of another entity, read by a member of both" (B's ids reach A's reads); "a manager gets … accountParents = pickerParents" (the same manager now sits in B, so 11 parents come back where 7 are A's) |
| D2 | `accountParents` served with no manager gate | `packages/posting/src/list.ts` | 1 of 9 | "a viewer gets [] for both lists" |

D1 is red only because the reader is a member of both entities. For a reader seated in one entity, row-level security still filters the rows. The test seats A's manager in B on purpose, so the filter itself is what is under test.

## e2e: the scroll cue, a fault found by CI

There was no planted run; the fault was real. At 80dea37cf, CI run 50665214784 went red on chart-templates.spec.ts:288 "POLY-235 at 1280": the list scrolled but `combo-list--more-below` was never set. 759bdcf5f fixed it: the cues are read after each fit and on any resize of the list. The same test on 759bdcf5f is in CI run 50667133176. The K16 placement assertion (390: list above the dialog footer, inside the edges) has the same history: the design check caught it on screenshots before 61af346f3, and the assertion was added afterwards.
