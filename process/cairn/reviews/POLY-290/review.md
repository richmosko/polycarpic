# POLY-290 review

Risk script: `high`, surfaces ledger (`packages/ledger/src/`) and tenancy (`apps/web/src/lib/api/`, `lib/server/journal.ts`), with tests and two unlisted paths. Two reviewers, each a `Plan` agent started with `model: "fable"`: the general one briefed from `risk-review`'s `assets/reviewer-brief.md`, the security one from `security-read`'s `assets/security-brief.md` only. Neither saw the other's answer.

## Reviewed shas

- general: `4476e0daa`
- security: `4476e0daa`
- blocking open: none

## General reviewer, first read: `9f12fd223..937d3954f`

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. `o.currency === 'USD'` has no test and no plant | Left, unreachable: a fixture with a manager line in euros was written and the database refused it (23514 from `app.check_manual_line`), so the state cannot be built through the product. If the guard is ever false the correction posts, as before this change |
| NOTE. The side is not isolated from the amount: two equal lines with their sides swapped still balance | Fixed: the swapped pair is a 201 case, and a plant that compares magnitudes is caught by it |
| NOTE. `typeof l.accountId === 'string'` has no test | Fixed: a direct ledger call with a number answers `not_postable`; its plant is caught |
| NOTE. Plants 1 and 8 matched on the test's title | Fixed: both match on the failing status |
| NOTE. One assertion carried two spellings, through the ledger only | Fixed: capitals by ledger, capitals by route, and the amount with no cents, each alone |
| NOTE. The check runs before the account checks, so an unchanged request on a category since made inactive answers `unchanged` | Left: nothing is written either way, and the entry does hold that category |
| NOTE. Description and memo are compared as sent; a trailing space or another Unicode form is a change | Left: it does change the stored text, and the dialog compares the same way |

## Security reviewer, first read: `9f12fd223..937d3954f`, against SECURITY 1.81.0

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. SECURITY's passage on this route (C-92, "Answers") names three answers and not `unchanged` | Left: the passage is not a full list (it omits `unbalanced` and others too), so it states nothing false; the full list is ARCH's, which is updated |
| NOTE. A replayed identical correction no longer writes; alternating two bodies still writes a pair each time, bounded by the rate limit | No change asked: not new, not wider |

Controls it read: C-92, C-96, C-06 kept. Accepted risk R-39 unchanged.

## Second reads: `937d3954f..4476e0daa` (tests and plants only)

**General reviewer:** no blocking finding. Four notes answered, three left as above. One new note: plant 8's pattern accepts any refusal assertion in the file that got a status other than 201 or 422. Left: the plant's baseline run is green, so only the planted fault can produce such a status.

**Security reviewer:** no blocking finding, no new note. No test of a control is weakened.

## Not checked

Neither reviewer ran anything. Whether the route's schema passes an account id in capitals was not read by the reviewer; the test that sends one passes.

## Evidence

`tests/db/correct-import-routes.test.ts`: 18 tests, green on this Mac. `apps/web` unit tests for the changed folders: 65 green. `plants.json`: 12 of 12 caught. `pnpm pre-pr` green on `4476e0daa`.
