# POLY-221 design rulings (C2, C3, C4, C5, C7)

Owner: ux-designer. Exact strings are in quotes; `<x>` is a field. Every string is the same for every role unless a role is named.

## C2 Failed card: when data was last good

- **Where:** the card's clock line, the muted 13 px line with the clock icon that holds "Last sync …" on a healthy card. On a failed card it sits directly under the red "The sync at … didn't finish" box, in the same slot. The box itself is unchanged.
- **Text, with a finished sync on record:** "Last successful sync `<day>`, `<time>`." `<day>` and `<time>` as in C4 (`dayOf`, `timeOf`), from the newest finished batch the page data now carries. When `forReview > 0` the same "`<n>` waiting in For review" link follows, as on the healthy line.
- **Text, with no finished sync ever:** "No sync has finished yet, so nothing has been imported from this connection."
- **Every role** sees it, the viewer included: it is a fact about the data, not an action. Not shown on a Needs attention card; its box already says "the last import was …".
- The time only. No counts from the older batch: the line answers "how fresh is what I see", and one time answers it.
- e2e: `Last successful sync (today|yesterday|[A-Z][a-z]{2} \d{1,2}), \d{1,2}:\d{2}\s?[AP]M\.` and the never-finished sentence exactly.

## C3 No tracked accounts: Sync now disabled

Applies to a linked card that has accounts and none tracked (`accounts.length > 0`, no `tracked`). A card with no accounts at all is unchanged.

- **Button:** Sync now stays drawn, in its place, with its (i). `aria-disabled="true"` (not `disabled`), so it stays in the tab order and is read out. 50% opacity and the not-allowed cursor, as the spent-allowance state. A press does nothing.
- **Reason line**, in the allowance line's slot (directly above the action row, clock-line style, with the `circle-alert` icon), `id="sync-untracked-<id>"`, and the button's `aria-describedby` points at it. Test id `sync-untracked`. Plain paragraph, not `role=status`: it is there on load.
  - With Change accounts… on the card: "Nothing to sync: none of these accounts is tracked (set to import). Choose the ones to import with Change accounts…"
  - Without it: "Nothing to sync: none of these accounts is tracked (set to import). An owner or manager of `<entity>` chooses the ones to import."
- **Lines it would falsify:** with none tracked, the never-synced clock line ("Not synced yet. The first import runs on its own…", and its Off form) is not shown, and neither is Off's "Next import: when you press Sync now." A past "Last sync …" line stays: it is still true.
- **Screen reader:** "Sync now, button, dimmed. Nothing to sync: none of these accounts is tracked…".
- **Phone (≤ 760 px):** the action row stacks as now: Sync now with its (i) on a full-width row, dimmed; Change accounts… and Unlink… below. The reason line wraps above the row, so the pointer is read before the button it names.

## C4 Relative-day wording

- **Whose day:** the viewer's local calendar day, in the browser's zone (as `copy.ts` reads every date). UTC midnight has no meaning to the reader.
- **Rule for a past time:** same local day: "today"; the local day before: "yesterday"; earlier this year: "Dec 16"; another year: "Dec 16, 2025". A future time (`freeAtPhrase`) keeps "at …", "tomorrow at …", "Dec 21 at …".
- It is one rule in `dayOf`, so every line that uses it reads the same: "Last sync yesterday, 11:41 PM: …", "Linked yesterday by you", "the last import was yesterday", "since yesterday", "unlinked yesterday", and C2's line.
- **The test:** fix the browser's clock and zone so the 2-hour-old batch falls on the local day before, and assert "Last sync yesterday, `<time>`: " exactly; a unit test in `copy.test.ts` pins today, yesterday, a date and a date with its year.

## C5 Custodial card chevron: left

- **Pick:** left of the account name, pointing right when closed, turned 90° (pointing down) when open. The drawing already shows this; the built page moves it there from the right. Its accessible name: "Show `<name>` details" / "Hide `<name>` details", `aria-expanded`, `aria-controls`.
- **Why:** it is the app's one disclosure pattern: the lots sub-card, Allocation's class rows, the General Ledger tree, Journal entries and Connections' Unlinked group all open from a left chevron. On the right it sits beside the card menu (⋯), two look-alike icon buttons side by side, worst on a phone where each is a 44 px target. Left, it also lines up with the lots pull-downs nested inside.
- **Phone:** 44 px target, the name truncates after it; the menu keeps the right.

## C7 Mapped account held with neither date

- **Where:** the held line under the row in For review (Transactions › Review and Post), the same `eye-off` line as the dated cases.
- **Text:** "`<account>` has no feed start (the bank feed’s start date). Its entries are kept by hand, so this isn’t offered for posting. [Where its entries come from]" The link goes to Custodial Accounts, as on the dated cases.
- No Post button and no bulk-select, as the dated cases. On the custodial card the held section uses its existing no-date form ("`<source>` sent these for days kept by hand. They are kept as sent, …").

## C1 Connect window: Save again on an account already added and linked (`already_linked`)

The answer carries the account and its stored feed start. It is a saved outcome, not a refusal: nothing went wrong and nothing is left to do in the window.

- **The row** turns to its saved form, as any saved row: its arrow, the account with the **New** badge, and the positive line "Added and linked. Feed start `<stored feed start>`." The date is the stored one from the answer, never the one sent.
- **Under it, a muted note** (`info` icon, the history-arriving line's layout, `role="note"`, test id `already-linked`): "**`<account>` was already added and linked.** An earlier Save went through, so nothing was added twice and nothing changed. Its feed start stays `<stored feed start>`. To change it, use Move feed start… on its card in [Custodial Accounts]." The link goes to Custodial Accounts.
- **The window stays open** so the note is read, even when every row is saved. With no row refused, the box at the top is the positive one, `role="status"`, focused after Save (`tabindex="-1"`): title "All `<n>` saved", body "One account was already saved, so it stays as it was; its row says what that means." With two or more: "`<k>` accounts were already saved, so they stay as they were; their rows say what that means." (`<k>` in digits) The footer reads "`<n>` of `<n>` tracked · all saved" with **Close** only (primary). With another row refused, the danger box and its count stay as they are, and this row counts as saved.
- **Screen reader:** focus lands on the top box, read as "All 4 saved. One account was already saved…"; tabbing down reaches the row, its "Added and linked…" line and the note, then the Custodial Accounts link.
- **Phone:** the row stacks as other saved rows; the note wraps under the positive line; Close is full width.
- Drawn: `connections.html#map-already-linked`.

## C1 Connect window: a create that fails or gets no answer (`create_failed`)

Create and link are one request, so a failed or lost answer cannot say whether the account was added; a second Save is safe either way (it answers the account that stands, § above).

- **Text** (one wording for a 5xx, a network failure and any other refusal not named elsewhere): "**`<name>` may not have been added.** The server didn’t confirm the save, so it may or may not have gone through. Press Save again: if it was added, it is kept as it is and not added twice."
- The row keeps its controls on Create new account, with its box; the danger box at the top counts it as not saved. `not_found` keeps the New custodial account dialog's "You can't add accounts to `<entity>` now" words.
- "`<name>` was added, but not linked" is no longer drawn: create and link no longer happen apart.
- Drawn: `connections.html#map-partial`, the Rewards Visa row.
