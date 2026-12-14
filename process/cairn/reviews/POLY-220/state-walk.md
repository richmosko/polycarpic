# POLY-220 state walk: every drawn state → route and data (architect)

Design `docs/DESIGN/styled-screens/custodial-feeds.html` @ `aeb66106`, 51 states (the `states` list in `js/custodial-feeds.js`). Route and field names follow the open-points answers (U4, U5) and stay proposals until the ruling. "Card read" means `linkedInfo` widened per U4. **New** marks a route or field the tree does not have at `aeb66106`.

## Custodial Accounts (10)

| State | Route / data |
|---|---|
| `#cards` | card read: `ranges` (new), `latestHand` + `handCount` + `opening` (new), `held.count` (new) → the "Where its entries come from" lines |
| `#menu-fed` | card read + role (page locals): `canMove` (new, manager; P4), `canAdjust` inside the open range, New journal entry before the start |
| `#menu-fed-owner-only` | only if P4 = owners; role from page locals |
| `#menu-unfed` | card read: `ranges = []`; `canAdjust` false (A2); New journal entry, Set opening balance |
| `#menu-new` | card read: `ranges = []`, `latestHand` null, `opening` null |
| `#menu-ended` | card read: last range `end` set; `canAdjust` true inside it (A1); `canMove` false on an ended range (see gap G2) |
| `#card-moved` | card read `lastMove {from, to, by, at, reason}` (new; from the insert-only range history, PC1) |
| `#card-after-unlink` | card read: range `end` + `provider.unlinkedAt` (new); depends on P3 (a) |
| `#viewer` | card read as viewer: the same `ranges`, `held`, `lastMove`; no `can*` |
| `#ca-empty` | card read: `[]` (exists) |

## Move feed start (14)

| State | Route / data |
|---|---|
| `#move`, `#move-earlier`, `#move-later` | card read (`latestHand`, `firstPostedImport` (new), the range `start`); "What changes" from `GET …/custodial-accounts/{ca}/feed-start?date=` → `{offered, stopped}` (new) |
| `#move-earlier-blocked`, `#move-later-blocked` | client, from the card read's floor (`latestHand.date`, previous range `end`) and ceiling (`firstPostedImport`, first live adjustment: U5) |
| `#move-no-reason` | client (reason 1–500, the R5 rules) |
| `#move-nothing-held` | preview `{offered: 0, stopped: 0}` |
| `#move-mfa` | only if P2 picks it; the move route 403 `step_up_required` (exists) |
| `#move-moving` | client, request in flight |
| `#moved` | move route 200 (new: `POST …/custodial-accounts/{ca}/feed-start {date, reason}` → `app.move_feed_start`) |
| `#move-refused-hand` | 409 `hand_entry_after {date, journalNumber}` (new code) |
| `#move-refused-posted` | 409 `import_posted {date}` (new code) |
| `#move-refused-role` | 403 / 404 per PC12 (POLY-211's role rows) |
| `#move-refused-network` | client (no answer) |

## Entries by hand (8)

| State | Route / data |
|---|---|
| `#je-fed` | `entryAccounts`: the locked account `takes = 'yes'` with `ranges` (new); the date check is client-side |
| `#je-fed-date-error` | client, from `ranges` |
| `#je-fed-refused` | `POST …/journal-entries` 409 `in_feed_range {feedStart}` (new code) |
| `#je-unfed` | `entryAccounts`, `ranges = []` |
| `#je-picker` | `entryAccounts` `ranges` per locked account ("the days it takes") |
| `#je-line-in-feed` | client, from `ranges` (a line's account covers the entry's date) |
| `#je-linked-meanwhile` | 409 `in_feed_range {feedStart}` after a map landed |
| `#opening-unfed` | `POST …/journal-entries {kind: 'opening'}` on a locked account with no range (F1's no-feed branch admits it; U6) |

## Linking a feed, Connections (9)

| State | Route / data |
|---|---|
| `#link-map` | connections page load: targets with `fed` (open range), `latestHand`, the last range `end` (new on that load); `PATCH …/provider-accounts/{pa} {custodialAccountId, feedStart}` → `app.map_provider_account` (new) |
| `#link-map-date`, `#link-map-error`, `#link-map-future` | client, from the floor (U3) and the cap (U7) |
| `#link-map-refused` | PATCH 409 `hand_entry_after {date, journalNumber}`; one PATCH per provider account, so "the other choices were saved" holds |
| `#link-map-none` | page load, `latestHand` null on every target: no floor |
| `#change-ended` | page load: last range `end` as the floor; a fed account's row shows its `start` read-only |
| `#change-untrack` | PATCH `{custodialAccountId: null}`: ends the range (P3 (a)); the text's "last import" date is new on the page load (`lastRow` per provider account) |
| `#change-mfa` | only if P2 picks it; PATCH 403 `step_up_required` |

## Unlinking (4)

| State | Route / data |
|---|---|
| `#unlink-confirm` | the existing unlink route (`app.unlink_connection`); the end date shown needs `lastRow` per mapped provider account (new on the page load); whether the unlink writes the end is P3 |
| `#unlink-confirm-today`, `#unlink-confirm-pick` | only if chosen (P3); `-pick` needs the unlink route to take `feedEnd` (new) |
| `#unlinked` | unlink 200 (exists) |

## For review (4)

| State | Route / data |
|---|---|
| `#fr-held` | For review list: a held row carries `heldBy: {feedStart \| feedEnd}` (new; U1), with no Review |
| `#fr-refused-review` | `POST …/drafts/post` 409 `in_hand_range {feedStart}` (new code, G3) |
| `#fr-refused-row` | the list re-read: the row now `heldBy` |
| `#fr-post-selected` | `post-selected` row `{status: 'needs_review', gate: 'G3', code: 'in_hand_range'}` |

## Add account (2)

| State | Route / data |
|---|---|
| `#add-held-yes` | copy only (`HELD_COPY.yesBody` changes) |
| `#added-custodial` | the existing custodial create; the Set opening balance link → `#opening-unfed` |

## Added at `9877cf3c` (61 states: 11 added, `#unlink-confirm-today` removed)

| State | Route / data |
|---|---|
| `#card-held` | the held rows, read-only, newest first, 5 then 25 more: a paged read (new, every member, under RLS as the caller), `GET …/custodial-accounts/{ca}/held?cursor=` or a card-read slice plus a page route |
| `#card-open` | card read: an open range whose provider account is unmapped (`provider` null; PC5) |
| `#menu-open` | card read `canEnd` (new; only on an open range with no linked feeding connection, seceng's C) |
| `#change-untrack-pick` | PATCH `{custodialAccountId: null}` leaves the range open (P3 (b)/(c)) |
| `#end-feed`, `#end-feed-posted-floor` | card read: `lastRow` (any status) and `lastPosted` per range (new); the field is the **last day covered**, stored as the end + 1 (half-open, PC1) |
| `#end-feed-blocked` | client, from that floor |
| `#end-feed-refused` | `POST …/custodial-accounts/{ca}/feed-end {lastDay, reason}` → `app.end_feed` (new) 409 `row_after {date}` (new code; a row arrived meanwhile). `ERROR_CODES` → 55 if P3 picks (b) or (c) |
| `#end-feed-mfa` | only if P2 picks it; 403 `step_up_required` |
| `#feed-ended` | end route 200 |
| `#move-owners-told` | only if P5 picks (C). The notice is mail: a new `packages/mail` template and a send from the move (and end) path after commit. The outbox path, retry and what the mail may carry (no amounts; dates and reason?) are seceng's to condition. **This source does not exist yet.** |

## States with no route or data source

None in the tree, once the new fields and routes above exist. `#move-owners-told` alone needs a source of a new kind, a mail path; it is drawn only if P5 picks it.

## Gaps (not states)

- **G1 A wrongly set feed end has no correction path drawn.**
  - Under P3 (a) the end is computed: the day after the last row, of any status. After an unmap, `tracked` is false and nothing more arrives, so the end cannot be "wrong" in the way a picked start can.
  - If P3 picks (b) or (c), criterion 7's question applies to the end too, and a "Move feed end" is undrawn.
- **G2 Moving the start of an ended range** is not drawn (`#menu-ended` offers no Move).
  - *Rec:* allowed only on the open range in this loop.
  - An ended range's dates are corrected by reversing what sits in them.
  - Say so in the ruling.
- **G3 The account's history.** `#card-moved` says "the move is in the account's history too". The read for that history is the `audit_event` rows of kinds `custodial_feed.*`.
  - No page in the tree shows an account's history yet.
  - The ruling names where it shows, or drops the sentence (ux-220).
