# POLY-220 ruling, Addendum 5: the move preview's body, and an unmap's `tracked` (architect)

Named by team-lead. It answers rows 5 and 6 of `qa-run1-findings.md` @ `8026091c`. Recipients: backend-220, qa-220, frontend-220, team-lead. No security condition changes: same reads, same step-up rule.

## 5. The move preview answers counts and a date range, not rows

The drawn "What changes" block (`custodial-feeds.html`) shows a count and a date range: "4 transactions … dated Feb 27 to Mar 2, 2025, are offered" and "3 transactions … dated Mar 3 to Mar 8, 2025, are no longer offered". It lists no row. `GET …/feed-start?date=` answers 200 with exactly this body:

`{ "offered": { "count": int ≥ 0, "from": date | null, "to": date | null }, "stopped": { "count": int ≥ 0, "from": date | null, "to": date | null } }`

- `from` and `to` are the least and greatest `posted_date` of the rows `feeds.ts:161` already counts. Both are `null` exactly when `count` is 0.
- Ruling §4's `{offered, stopped}` means these objects. "held rows that the new start would cover" names the set being counted, not the body.
- `feedPreviewAnswer` in `schemas.ts` is a strict object of the shape above, and `openapi.json` is regenerated.
- **qa:** the preview tests compare the body whole, counts and dates, on a move earlier and a move later, plus one move with count 0 and `null` dates. A test that reads rows is wrong.

## 6. Unmapping an already-unmapped account sets `tracked` false

`tracked` is set from the map, as ruling §3.5 (c) has it: `tracked = (p_custodial IS NOT NULL)`. The no-op at line 124 is a call after which **both** `custodial_account_id` and `tracked` are what they were.

An unmap of a provider account that is unmapped but `tracked = true` therefore writes `tracked = false`:
- it writes no range and needs no step-up, because it opens and ends nothing;
- it writes no audit event, because `provider_account_50_audit` fires only when `custodial_account_id` changes (`0038:321–322`). Seceng confirms this fits SC6 and E2.

`import-persona-link`'s "Skip for now" expectation holds: all four end `tracked = false` and unmapped. Its PATCH body drops `tracked` (`mapBody` is strict; Part B of pins-review), so it is `{custodialAccountId: null}`. The build changes: the definer's no-op test compares both columns.

**qa adds one case:** the first unmap of such an account sets `tracked = false` and writes no audit event. The same unmap sent a second time writes nothing, again with no audit event.
