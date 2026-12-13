# POLY-220 open points (one list: architect and ux-220)

Each point gives its mechanism and a recommendation. **P** = the Principal's (the brief's list), for the lead to carry. **A/D/U** = the lead picks once. Background: `inventory.md` in this folder.

## The Principal's

- **P1 When the feed start is picked.** The start is picked at the map (`PATCH …/provider-accounts/{pa}`), since the connection link maps nothing (inventory §0.3). Options: (a) at every map to a custodial account that has no open range; (b) only at the first map ever. *Rec: (a).* (b) cannot serve criterion 4's later feed.
- **P2 Step-up on map, unmap and move.** Today the map is manager with no step-up (SECURITY §4.2.1). Choosing the start now decides which dates bank data may post into, and a wrong start can be undone only by reversals. *Rec: step-up on the map to a custodial account and on a move; no step-up on an unmap.* An unmap only ends a range and widens what is kept by hand.
- **P3 How a feed's end is set.**
  - (a) automatically at unmap, or when a connection unlink finishes, as the latest raw row's date on that custodial;
  - (b) the manager picks it at unmap, on or after the latest posted import;
  - (c) a separate "End feed" action.
  *Rec: (a), with hand entries from the day after the end.* It needs no new dialog and leaves no gap a later import could fill. Criterion 4 says "from the feed's end date forward", so it must also say whether the end day itself is hand-kept. I read it as the day after.
- **P4 Who moves a feed start, and which way.** *Rec: manager or owner, either direction, with §8.3's refusals.* An earlier start is refused over hand lines. A later start is refused over live imports or adjustments, until those are reversed. The move is also criterion 7's correction.
- **P5 The move's audit record.** *Rec: an `audit_event` `custodial_feed.moved` with the range, the old and new dates and the actor, written by the definer in the same transaction.* It also appears on the account's history wherever ux-220 places it.
- **P6 Closing R-47.** It closes when the map writes a stored range and every reader reads only that. *Rec: close at merge, with seceng's review of the map definer.*
- **Drawn for P1 to P5** (`docs/DESIGN/styled-screens/custodial-feeds.html`; "only if chosen" states draw the options that are not the recommendation):
  - P1: the Feed start box on every map to a custodial account with no open range, in New connection and Change accounts (`#link-map`, `#link-map-error`, `#link-map-refused`, `#change-ended`); a fed account's row keeps its start; the date is always required, no later than today (U2 as answered: `#link-map-empty`).
  - P2: `#change-mfa` (the map), `#move-mfa` (the move) and `#end-feed-mfa` (the end), each "only if chosen"; `#change-untrack` shows the unmap with no step-up.
  - P3: automatic is drawn as the default: `#unlink-confirm`, `#change-untrack` and `#card-after-unlink` say "entries by hand from the day after its last import". Picked by the manager (seceng's B and C): `#unlink-confirm-pick`, `#change-untrack-pick`, `#card-open`, `#menu-open`, `#end-feed` (floor: the latest row sent, C), `#end-feed-posted-floor` (floor: the latest posted, B), `#end-feed-blocked`, `#end-feed-refused`, `#feed-ended`.
  - P4: `#move`, `#move-earlier`, `#move-earlier-blocked`, `#move-later`, `#move-later-blocked`; owners only is `#menu-fed-owner-only`, "only if chosen".
  - P5: a required Reason in Move feed start and End feed; every move is listed in the card's details, newest first (`#card-moved`), with who, when, both dates and the reason; the card is the one place moves are read. Owners told (seceng's C): `#move-owners-told`.
  - PC8: the rows left out are counted and listed read-only on the card for every member (`#card-held`, and `#viewer`).

## Architect: the lead picks

- **A1 Adjustments in an ended range.** *Rec: allowed.* Reconciling a closed feed's last statement is the normal case, and the range still says the bank's rows cover those dates.
- **A2 Adjustments on a never-fed account.** With no feed there is no bank balance to reconcile against. *Rec: not offered.* A hand-kept custodial account sets its balance as any hand-kept account does: the opening balance, `manual` entries, and Correct entry. 3200 stays closed to `manual`.
- **A3 The adjustment's offset on another unfed custodial account.** *Rec: no.* The offset stays on 3200 or the non-custodial hand predicate. Transfers between custodial accounts stay POLY-71's.
- **D1 Map: definer or guard.** (a) Revoke `poly_app`'s `UPDATE (custodial_account_id)` and map through `app.map_provider_account(entity, pa, custodial, start)`, a definer. (b) Keep the grant and add a deferred guard requiring a matching range row in the same transaction. *Rec: (a).* One call holds the lock, the dates and the audit, and a bare UPDATE can no longer map with no range. `unlink_connection` is the pattern.
- **D2 Range storage.** (a) a range table with no overlap, or (b) two columns, which cuts criterion 4. *Rec: (a)* (inventory §8.1). Overlap is held by `btree_gist` or by a trigger under the counter lock; seceng and devops weigh in on the extension.
- **D3 Backfill of existing accounts** (inventory §8.6). *Rec: one range per fed account, from today's computed start; open while mapped, else ended at its latest row.* A refusing postcondition, and the lead's staging read before merge.

## ux-220

- **U1 Rows outside every covered range on For review.** Hidden, or listed with a marker and no Review? *Rec (architect): listed, with no Review and a reason line*, as `#for-review-before-opening` does. Hidden rows look like a broken import.
- **U2 "Everything it sends"** (`#link-map`, an account with nothing posted): the start is set at the first import to the earliest row's date. Between the map and that import the account has an open range with no start. Is it locked from the map day, or open? If it cannot be held soundly, drop the choice and require a date; only the date field stays.
- **U3 What "the latest entry by hand" counts** for the start's floor: live `manual` lines and the opening balance. With A2 there are no adjustments on a never-fed account; adjustments inside a range (A1) do not count.
- **U4 Counts and dates the pages read:** per account, the latest entry by hand (date and Journal ID), the first posted import's date and the count of rows not offered; for Move feed start's "What changes", the counts in a candidate range (rows that become offered, waiting rows that stop). One read per account, or a preview route?
- **U5 Refusal codes the copy is keyed on:** `in_feed_range` (a hand post on a covered day), `hand_entry_after` (map or move under an entry by hand posted meanwhile), `import_posted` (a move past an import posted meanwhile), `in_hand_range` (posting a bank row on a day kept by hand). `before_feed` keeps its code; its text says the feed start moved.
- **U6 Superseded on linked accounts:** with the start stored at the map, an account with no imports yet already has a start, so § Entries on linked accounts drops the "Available after its first import" reasons and the `no_imports` refusal (and their states in `linked-entries.html`). Confirm.
- **U7 One open range per custodial account:** the map's select marks a fed account "(fed)" and no other provider account can choose it; a start is no later than today (`#link-map-future`). Confirm both.

### Architect's answers to U2–U7 (design @ `aeb66106`; the state walk is `state-walk.md`)

- **U2: drop "Everything it sends"; the start date is required.**
  - **Why the startless range is not sound.** A provider account is created untracked at the connection link, and the map sets `tracked`. So at the map the feed has sent no row yet, and the start would be set later by the worker at its first ingest. That needs three things:
    - (i) a new writer of ranges, `poly_worker`, which also needs PC6's guard exemption and PC4's lock;
    - (ii) the account locked on **every** date from the map until that ingest. A pending range has no lower bound, so a hand post at any date could land under it. If the feed never sends anything, the account stays locked with no way out except an unmap;
    - (iii) the start taken from the first batch's earliest row. A later back-fill batch with older rows would then be held, which is the behaviour the choice was meant to avoid.
  - **The cheap sound form.** An account with nothing posted needs no floor, because no hand line can sit under any start. A start picked too late is corrected by Move feed start, earlier. The definer refuses the move only over a hand line, and there are none, so it always succeeds. Rows held before the old start then become postable.
  - **The page.** The date field alone. For an account with nothing posted, the field has no floor and is empty until chosen. Its help says a later move can bring it earlier.
  - **Seceng: agreed, with two conditions.**
    1. Every writer of the ranges table is a `poly_journal` definer. pgTAP shows `poly_worker` holds no INSERT, UPDATE or DELETE on it. Test: an insert as `poly_worker` → 42501.
    2. Rows dated before a start picked too late are listed under U1 (For review, with a reason line, no Review), so a wrong pick shows.

    The start's cap (today UTC + 1) is U7's answer.
- **U3: confirmed, with two precisions.**
  - (a) It counts only lines on the custodial account's **locked account**, from live entries (not a reversal, and not reversed). The floor is the later of that line's date and the end of the account's last range. That end matters on `#change-ended`.
  - (b) The definer enforces the same floor, so the page's text and the refusal agree.
- **U4: one read per account, plus one preview route.**
  - **The card read** (`linkedInfo`; the same read feeds the connections page's targets and `entryAccounts`) carries, per account:
    - `ranges: {start, end | null, provider: {name, mask, connection, unlinkedAt | null}}[]`;
    - `latestHand: {date, journalNumber} | null`, and `handCount` with `opening`;
    - `firstPostedImport: date | null` per open range;
    - `held: {count}` (rows outside every range, PC8; every member);
    - `lastMove: {from, to, by: displayName, at, reason} | null`.
  - **The move's "What changes"** depends on the candidate date and on row dates the page does not hold (61 in the fixture, and unbounded). So it is a preview GET: `GET …/custodial-accounts/{ca}/feed-start?date=` → `{offered: n, stopped: n}`. It answers like the duplicates GET: manager only, runs as `poly_app` under RLS, one 404, rate limit, no dates in the log. It is called at most once per date commit, never per keystroke. The move definer re-checks everything.
- **U5: the four codes confirmed, with one widening and two backstops.**
  - **`import_posted` also covers an adjustment** dated in the dates a later start gives up (PC6: "a live `import` or `adjustment`"). The copy says "an import or adjustment". `#move-later-blocked`'s floor is the earlier of the first posted import and the first live adjustment.
  - **Two backstop codes, with no drawn state**, which show the unexpected-error text:
    - `feed_overlap`: a move earlier reaching into the previous range. The page's floor prevents it.
    - `feed_open`: a map into an account that already has an open range. U7's select prevents it.
  - **`before_feed`** keeps its code and body `{code, feedStart}`.
  - **Bodies:**
    - `in_feed_range`: `{code, feedStart}` (`#je-fed-refused`, `#je-linked-meanwhile`);
    - `hand_entry_after`: `{code, date, journalNumber}`;
    - `import_posted`: `{code, date}`;
    - `in_hand_range` (G3): `{code, feedStart}`, a single-post 409 and the bulk row `needs_review`.
  - `ERROR_CODES` 49 → 54 (+6, −1 with U6).
- **U6: confirmed.**
  - `no_imports` leaves `ERROR_CODES`, `LedgerInputError`, the route map and the page. Its three states in `linked-entries.html` go.
  - What replaces the "no feed" case:
    - an opening on a never-fed account is admitted (`#opening-unfed`);
    - an adjustment on an account with no range is `not_adjustable` (422, A2), which already exists, with the unexpected-error text, since no page offers it.
  - Tests that pin `no_imports` (`adjustment-feed.test.ts:59,138,155`, `manual-entry-routes`, `adjust.test.ts`) are re-pinned to `not_adjustable`. The one with an unmapped provider account (`:107`) now holds a range, so an adjustment inside it commits (A1).
- **U7: both confirmed.** The database holds them:
  - one open range per custodial account (the overlap guard: an open range overlaps every later start);
  - a refused map into a custodial account whose open range already has a mapped provider account (`feed_open`).

  The start's upper bound is D1's: no later than today UTC + 1. The page caps at the local today.
  - **Staging read before merge:** custodial accounts with two or more provider accounts mapped today. The backfill gives them one range, and the read confirms the case exists or not.
