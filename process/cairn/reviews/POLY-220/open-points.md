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

## Architect: the lead picks

- **A1 Adjustments in an ended range.** *Rec: allowed.* Reconciling a closed feed's last statement is the normal case, and the range still says the bank's rows cover those dates.
- **A2 Adjustments on a never-fed account.** With no feed there is no bank balance to reconcile against. *Rec: not offered.* A hand-kept custodial account sets its balance as any hand-kept account does: the opening balance, `manual` entries, and Correct entry. 3200 stays closed to `manual`.
- **A3 The adjustment's offset on another unfed custodial account.** *Rec: no.* The offset stays on 3200 or the non-custodial hand predicate. Transfers between custodial accounts stay POLY-71's.
- **D1 Map: definer or guard.** (a) Revoke `poly_app`'s `UPDATE (custodial_account_id)` and map through `app.map_provider_account(entity, pa, custodial, start)`, a definer. (b) Keep the grant and add a deferred guard requiring a matching range row in the same transaction. *Rec: (a).* One call holds the lock, the dates and the audit, and a bare UPDATE can no longer map with no range. `unlink_connection` is the pattern.
- **D2 Range storage.** (a) a range table with no overlap, or (b) two columns, which cuts criterion 4. *Rec: (a)* (inventory §8.1). Overlap is held by `btree_gist` or by a trigger under the counter lock; seceng and devops weigh in on the extension.
- **D3 Backfill of existing accounts** (inventory §8.6). *Rec: one range per fed account, from today's computed start; open while mapped, else ended at its latest row.* A refusing postcondition, and the lead's staging read before merge.

## ux-220

- **U1 Rows outside every covered range on For review.** Hidden, or listed with a marker and no Review? *Rec (architect): listed, with no Review and a reason line*, as `#for-review-before-opening` does. Hidden rows look like a broken import.
