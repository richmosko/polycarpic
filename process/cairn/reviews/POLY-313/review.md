# POLY-313 review

Risk script: `high`, surfaces migrations, ledger, tenancy, imports and `docs/SECURITY/`. Two reviewers, each a `Plan` agent started with `model: "fable"`: one general, one briefed only from the security brief. Neither ran anything.

## Reviewed shas

- general: `0c24f74f6`
- security: `0c24f74f6`
- blocking open: none

## General reviewer

Four reads: `a554f1e7f..ceba5d42c` (two blocking), `ceba5d42c..86779e122` (none), `86779e122..5f0afa556` (none, one note), `5f0afa556..0c24f74f6` (no finding).

| Finding | Outcome |
|---|---|
| BLOCKING. U+FE0F was kept after any character of the emoji blocks, so an emoji that already draws as one and the same emoji with the mark were both accepted and looked the same; the plan's open question had no answer on the issue | Taken to the Principal, who chose E: the mark only after a symbol whose default drawing is the plain one, and in a keycap. Built in `f78e809f6`; the decision is on the issue |
| BLOCKING. `INSTITUTION_REFUSED` in `packages/import/src/link.ts` was an unchanged copy of the custodial class, so a provider's institution could be stored, prefilled, then refused; criteria 4 and 5 had no record | Fixed in `f78e809f6` (the strip holds the rule, twice around the cut to 80) and `38914501c` (the records) |
| NOTE. The failed run was checked by exit code and message only | Fixed in `f78e809f6`: the 0063 constraint and FORCE are asserted after it |
| NOTE. The owner and FORCE precheck had no test or plant | Fixed in `f78e809f6`; its plant then survived, because `migrate` prints the failed statement's text and the test matched the literal. Fixed in `4e688c4c6`: the message carries its count and the test matches it |
| NOTE. Four copies of the allowed list with no pin | Fixed: `tests/layers/poly-313-name-rule-copies.test.ts` compares five copies; the keycap arm added in `5f0afa556` |
| NOTE. The custodial cases sent the bad character in `name` only | Fixed in `f78e809f6`: three cases send it in `institution` |
| NOTE. During a rollout an old app copy answers 500 for such a name | Left: one deploy long; recorded on the issue |
| NOTE. Eight ranges beyond the issue's list had no record of who decided them; the variant selectors change a glyph and refuse some Japanese and Mongolian names | Recorded on the issue as team-lead's addition with its cost; told to the Principal with the merge question |
| NOTE. The emoji-property test follows the Node's Unicode version | Left: recorded on the issue; a red there is the prompt to regenerate the list |
| NOTE. SECURITY and the issue named the copies test at its first path | Fixed in `5f0afa556` (SECURITY) and by a later issue comment |
| NOTE. `CUSTODIAL_TEXT` in the import test was replaced with the entity-name class, a narrower one | Fixed in `0c24f74f6`; a planted fault shows the check sees a character left in the strip |

## Security reviewer

Four reads of the same ranges against SECURITY 1.85.0, then 1.86.0. No blocking finding in any read.

| Finding | Outcome |
|---|---|
| NOTE. C-95 listed five invisible characters and no mark rule | Fixed in `f78e809f6`: the item is rewritten, SECURITY 1.86.0 |
| NOTE. Look-alike siblings still possible: the same emoji with and without the mark, U+E0100 to U+E01EF, U+206A to U+206F and other format characters, U+2800, non-ASCII spaces, the joiners | The mark: closed by E. The format ranges and U+2800: added to the class. Non-ASCII spaces and the joiners: left, recorded on the issue and told to the Principal |
| NOTE. Any manager can store such a name before the deploy and stop the release; the count now also stops on the mark after an ordinary emoji, which pasted text can carry | Left: same shape as 0063; nothing is half applied. Staging is read before the merge is asked |
| NOTE. `link.ts` and 0064 kept the old class | `link.ts` fixed in `f78e809f6`. 0064 left as the floor, reason on the issue |
| NOTE. `createCustodialAccount` checks length only | Left: unchanged by this issue; the CHECK is the floor |
| NOTE. The route cases became a sample; the copies test's reader takes only escapes, digits, # and * | Left: each member is proven in the package test; recorded on the issue |

Controls read by the security reviewer: C-95 kept and its text matches the code; C-92, C-34, C-33 kept; no accepted risk added or changed.

## Tests changed after the red commit

- The route cases were cut to a sample after the first green: the route counts account creations per user, and the PATCH cases answered 429.
- The run-of-marks case went from three marks to seven and the precheck assertion gained its count: both after a plant survived.
- The copies test moved from the ledger package to `tests/layers`: a package test may not read outside its package (lint).

Plants: 73 in `plants.json`. Full run on `f78e809f6`: 71 caught, 2 survived; both fixed and caught on `4e688c4c6`; the six tied to the moved test caught on `86779e122`.

Not checked by either reviewer: the plant runs, CI, staging's stored names.
