# POLY-220 ruling, Addendum 6: the card's By hand spans and the opening's date (architect)

Named by team-lead. It answers design-check items 2 and 3 (`design-check.md` @ `194bfaaa`). Recipients: backend-220, frontend-220, qa-220, seceng-220, team-lead.

**Ruled.** The card read `linkedInfo` (ruling §4, line 226) gains two things.

`handSpans: {start: date | null, end: date | null, count: int, latest: {date, journalNumber} | null}[]`
- **Which spans:** the By hand gaps around the account's current ranges, in date order, half-open `[start, end)` like the ranges:
  - before the first range: `start` null, `end` = its start;
  - between two ranges: `start` = the earlier one's end, `end` = the later one's start; a gap of zero days is not a span;
  - after the last range, when it has ended: `start` = its end, `end` null;
  - an account with no range: one span, `null..null`.

  An open last range leaves no span after it.
- **What `count` counts:** live `manual` lines on the locked account dated inside the span (`reverses_entry_id IS NULL`, as `latestHand` reads).
  - The opening is **not** counted. It is shown apart, as the spec draws it: "opening balance JE-000101 (Dec 31, 2024) and 14 entries".
  - Adjustment lines are not hand entries here and are never counted.
  - A span with no entries has `count` 0 and `latest` null.
- **`latest`:** the span's latest such line, by `posting_date`, then journal number.

`opening` becomes `{entryId, journalNumber, date} | null`, where `date` is the opening entry's `posting_date`. An opening is always the account's earliest line, so the page shows it on the first span.

**Unchanged:** `latestHand` and `handCount`, which keep their meaning; the move refusals read them.

**Security.** No condition is touched. The card read answers every member, and every member already reads these journal lines' numbers and dates in the journal. Seceng confirms this, on three conditions:
- `handSpans` is computed in `linkedInfo` as `poly_app` under RLS;
- it needs no new definer or grant;
- `posted_by`, and any actor, never appears in it.

**State-walk rows this corrects:**
- `state-walk.md` line 9, `#cards`: it named one `latestHand` and `handCount` as the source of the per-span lines.
- Ruling §6, row `#cards`.

**Tests (qa).** Compare `handSpans` whole for:
- an unfed account (one `null..null` span);
- a fed account with entries before its start (one leading span; the opening apart and not in `count`);
- an account fed, ended and fed again (a span between the ranges, with an empty span `{count: 0, latest: null}` planted);
- an ended account (a trailing span with `end` null).

Also check that an adjustment inside a span is not counted, that a reversed manual line is not counted, and that `opening.date` equals the entry's date.

**Correction to ruling §4's exports.** `@poly/ledger` exports a fifth new name, `heldInfo` (`review-reads.ts`). `@poly/posting`'s `list.ts` and `write.ts` read it for For review's `held` field and the `in_hand_range` refusal. It sits beside `adjustmentMatches` and `openingsBefore`, which posting already reads, so whether a row is held stays a ledger rule. `layers.json` allows posting → ledger.

**Correction: who moved a feed start, as a viewer sees it.** In `linkedInfo`'s `moves`, `by` is `{ kind: 'manager' }` for a viewer, with no actor id and no name; the page shows "a manager". This is the Posted list's form (`posting/src/list.ts:224`). For a manager, `by` is `{ kind: 'member', name }`, or `{ kind: 'former' }` when the mover is no longer a member. `app.my_entity_members()` is not widened. **Test (qa):** in a viewer's answer, no move carries an actor id or a name (the JSON matches neither the mover's id nor her name); in a manager's answer, the move carries her name.
