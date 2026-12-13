# POLY-220 ruling, Addendum 1: the audit's `from` date (architect)

Against the frozen ruling @ `130e9662` (§3.1, §3.4, §3.5 A1). Raised by backend-220. Recipients: backend-220, qa-220, seceng-220, team-lead.

**Ruled: no new grant.** The version row carries the replaced start itself, and `app.audit_feed_range()` reads `NEW` only. backend's proposal is not taken: SELECT on `custodial_feed_range` for `poly_govern` with a `USING (true)` policy.

1. **Column.** `custodial_feed_range.moved_from date NULL`, with `CHECK ((kind = 'moved') = (moved_from IS NOT NULL))`. Both sides are non-NULL booleans on every row.
2. **Guard** (`app.guard_feed_range()`, §3.4): one more version rule, under the lock it already holds. When `kind = 'moved'`, `NEW.moved_from` equals the superseded row's `starts_on`; otherwise it is refused with B4's text, `custodial account % feed version is not valid` (23514).
3. **Definer.** `app.move_feed_start` writes `moved_from` = the open version's `starts_on`.
4. **Audit payload** (A1). The keys stay exactly `{custodial_account_id, range_id, from, to}`:

   | `kind` | `from` | `to` |
   |---|---|---|
   | `started` | `null` | `starts_on` |
   | `moved` | `moved_from` | `starts_on` |
   | `ended` | `null` | `ends_on` |

   `backfilled` writes no event. `range_id` is `NEW.feed_id`.
5. **The card's moves list** (`moves: {from, to, by, at, reason}`) reads `moved_from` and `starts_on` from the `moved` versions, with no self-join.

## Pins this moves

- **`lists.json`** `exported` for `public.custodial_feed_range`: + `moved_from`. Still 16 tables.
- **The `prosrc` pin:** the guard's body gains the rule, and `audit_feed_range`'s body reads no table except `audit_event`'s insert. Pin: its `prosrc` names `custodial_feed_range` nowhere.
- **No grant change.** pgTAP `02` and `11` are unchanged. `definers.json` stays at 137. `LEDGER_TRIGGERS` stays at 135.

## Tests (qa)

Seceng agrees with this form (its word to architect-220: no new read for `poly_govern`, and `kind` NOT NULL keeps the CHECK non-NULL). These tests join SC2 and SC9:
- `moved` with `moved_from` NULL → 23514 from the CHECK.
- `started` or `ended` with `moved_from` set → 23514 from the CHECK.
- As `poly_journal`, in a rolled-back transaction, a `moved` version whose `moved_from` differs from the start it supersedes → 23514 with B4's text.
- Each of the three kinds writes the payload above, its keys compared whole. A move's `from` is the old start.
