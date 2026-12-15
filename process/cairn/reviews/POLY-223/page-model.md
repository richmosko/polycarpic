# POLY-223e page model: `apps/web/src/lib/transactions/combine.ts`

These are the exports as built. Every word comes from DESIGN § Combining entries @ f737dba7. qa pins these names in seam.md §8; if a case of qa's disagrees, qa's case wins.

## Selection on Posted

- **`pickOf(row: PostedRow | ManualRow) → Pick`** returns `{ entryId, journalNumber, postedDate, manual, bankCount }`. A manual row has `bankCount` 0.
- **`firstRows(rows) → rows`** gives the first row of each `entryId`, in list order. That row carries the tick box.
- **`selectLabel(row) → string`** is the tick box's accessible name:
  - one bank line: "Select JE-000240, Sep 12, Blue Bottle Coffee, −$6.50"
  - a grouped entry: "…, {description}, 3 bank transactions, −$16.50"
  - a manual row: "…, {manualView name}, {signed or unsigned amount as the row shows}"
- **`blockedReason(picks) → { state, text } | null`** gives one reason at a time, in this order:
  1. `select-one`: fewer than 2 picks.
  2. `select-dates`: 2 dates read "These are from Sep 11 and Sep 12…", ascending; 3 or more read "These are from 3 dates…".
  3. `select-hand`: one, two, or "JE-x and 2 more", naming the lowest Journal ID first.
  4. `select-cap`: Σ `bankCount` > 200.
- **`combineHelp(picks)`** is the line after the bold "Combine into 1 entry:". IDs run in Journal ID order, then "holding both bank transactions" (2) or "holding their {word} bank transactions".
- **`COMBINE_MAX_BANK`** is 200.

## Dialog

- **`originalsOf(selectedRows)`** gives one row per entry, oldest Journal ID first, with manual rows dropped.
- **`bankLinesOf(originals)`** follows D9 order; each line carries `from: 'JE-…'`.
- **`bankSum(lines)`** is the signed sum, debit positive. **`targetOf(lines)`** is that sum negated.
- **`carriedLines(originals) → SentLine[]`** nets the lines per `accountId` in first-seen order. Zero sums and null-account lines are dropped, and memo is always null.
- **`startDescription(selectedRows, date)`** is `entryDescription` over every row's payee, original by original.
- **`subtitleParts(originals, bank) → { head, accounts }`**: `head` is "Imported · Sep 12 · 3 entries · 3 bank transactions"; `accounts` is "A", "A and B", or "3 accounts".
- **`aboutLead(n)`** gives "Both entries stay in the books." or "The 3 entries stay in the books."
- **`addsText(ids, date, bankCount, zero) → [rev, entry, moves]`**: the number is in words up to nine. A zero combine adds " It adds up to $0.00, and that is allowed." and two lines read "neither returns".
- **`ZERO_NOTE`** is the #combine-zero note.
- **`combineBody(originals, description, lines) → { entryIds, description, lines }`**. `entryIds` runs oldest first. No bank field is sent.

## Refusals

**`combineRefusal(answer: JournalAnswer, { bankCount, account(reqLine) }) → { lead, text, closeOnly, reloads, line?, lineHelp?, hint?, unknown?, cool? }`**

| Answer | Lead | Result |
|---|---|---|
| status 0 | "No answer." | `unknown`, live |
| 429 | | `cool`, live |
| 409 `already_corrected` with `journalNumber`, `by`, `at` | | #refused-changed: close-only, reloads |
| 409 `already_corrected` without `at` | | the "has already been changed" form |
| 422 `inactive_account` / `not_postable` | | live, `line` = `bankCount` + the request's line, plus `lineHelp` and `hint` as Correct entry |
| 400 / 403 / 404 / 409 (other) / 413 / 422 `combine_entries` | | #refused-generic: close-only, reloads |
| 422 `unbalanced` | | Correct entry's unexpected text, live |
| anything else | | Correct entry's unexpected text, live |

## Trail

- **`depthOne(trail)`** keeps the entries where `depth ?? 1` is 1.
- **`wasCombined(trail)`** is true when there are 2 or more depth-1 originals.
- **`originalsWithReversals(trail)`** pairs each depth-1 original with the reversal the read orders just before it (§3.3), sorted by Journal ID.

## Request

**`sendCombine(entityId, body)`** lives in `apps/web/src/lib/journal/requests.ts`, beside `sendUngroup`. `JournalAnswer` gains `reversals?` and `entry?`.
