---
id: POLY-220
title: Custodial accounts without a feed
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: null
labels: [ledger, import]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/224
created: 2026-12-12
updated: 2026-12-13
---

A custodial account (bank, brokerage, card) is locked for the dates a feed covers, not for being custodial. Today a custodial account takes no manual journal entry at all (the hand predicate since migration 0053), so one created by hand and never linked, or one whose feed has gone, cannot be kept by hand. That contradicts POLY-210's principle that importing and custodial accounts are a convenience, never a requirement. Raised by the Principal, 2026-12-12; runs as the next loop after POLY-216, ahead of POLY-219. Sizing sketch, not a ruling: `process/cairn/reviews/POLY-216/architect-points.md` §6 @ 610631b8.

"Feed start" below is the first date the feed's transactions count from, picked when the feed is linked. It is not the opening balance, which is dated before it.

## Acceptance criteria

- [x] A custodial account with no feed takes manual journal entries, an opening balance and adjustments like any hand-kept account. — tests/db/feed-hand.test.ts: an unfed account (no range): a manual line commits on any day, and the route says 201; tests/db/linked-opening.test.ts: H2 opening (an unfed account is a hand-kept one); apps/web/src/lib/custodial/card-menu.ssr.test.ts: a never-fed card draws its menu; adjustments are not offered on a never-fed account (ruling A2: the opening, entries and Correct entry set its balance), tests/db/feed-hand.test.ts: H3 not_adjustable
- [x] When a feed is linked to a custodial account, the manager picks the feed start; it must fall after the latest hand entry on the account. Bank transactions dated before it are kept but never offered for posting (POLY-210 Q6). — tests/db/feed-map.test.ts: opens a started version at the picked day…; tests/db/feed-move.test.ts: a hand line on or after S2 refuses: hand_entry_after; tests/db/feed-races.test.ts: map against a hand entry, both orders
- [x] The feed start is stored, and unlinking or relinking does not move it or reopen the dates a feed covered. — tests/db/feed-ranges.test.ts: an open range covers every day from its start…; tests/db/feed-map.test.ts: an unlink of the only connection writes ended from the trigger…; tests/db/feed-races-owed.test.ts: an ingest against an ending unmap
- [x] After a feed ends with no replacement, the account takes hand entries again from the feed's end date forward; a feed linked later starts after the latest hand entry. — tests/db/feed-hand.test.ts: an unfed account (no range): a manual line commits on any day, and H4 after an unlink a row dated E - 1 posts and the row at E is held; tests/db/feed-hand-spans.test.ts: fed, ended and fed again…
- [x] POLY-216's rules (opening before the feed, adjustments inside it, imports dated on or before an opening refused) read the stored dates; no hand entry and bank transaction can cover the same date range on one account. — tests/db/linked-opening.test.ts, tests/db/adjustment-feed.test.ts, tests/db/feed-opening-bound.test.ts: a hand entry strictly earlier than every feed start: bound 'entry'; tests/db/feed-hand.test.ts: H1 parity (PC11, T15) and H4 imports; tests/db/feed-gate.test.ts: overlap: a range that starts inside the ended one
- [x] On a linked account a manager can enter hand entries dated before the feed start, and can move the feed start deliberately; a bank transaction dated inside the hand-kept range is refused at posting (the Principal, 2026-12-13). — tests/db/feed-hand.test.ts: the route: a covered day is 409 in_feed_range…, H4 imports, the gap and after-end rows (listed held, post 409 in_hand_range); tests/db/feed-move.test.ts: S0 < S: 200 {feedStart}…; apps/web/tests/e2e/journal-entry.spec.ts: the P4 refusal
- [x] The ruling says whether a wrongly picked feed start can be corrected, by whom, and with what audit record. — tests/db/feed-move.test.ts: S0 < S: 200 {feedStart}; one moved version with moved_from and the reason…; tests/db/feed-identity.test.ts: move_feed_start under kind … 42501 "no user in context"; tests/db/feed-logs.test.ts: a map, a preview, a held read and a move…
- [x] Add account's "held at a bank?" question leads to a usable account either way. — apps/web/tests/e2e/custodial-create.spec.ts: an owner creates an account, sees it listed…; apps/web/tests/e2e/connections.spec.ts: Skip for now sends one PATCH per account, each body exactly {custodialAccountId:null}
- [x] The link and unlink screens are designed first (ux-designer), with phone-width and refusal states. — process/cairn/reviews/POLY-220/design-check.md (ux-220); built-screen checks: apps/web/tests/e2e/linked-entries.spec.ts and custodial-accounts.spec.ts
- [x] seceng reviews the guard changes and the link route (a step-up path). — process/cairn/reviews/POLY-220/seceng-build-review.md (verdict PASS); tests/db/feed-catalog.test.ts, feed-gate.test.ts, feed-identity.test.ts, feed-map.test.ts: step-up lives in the definer, feed-logs.test.ts

## Comments

### @team-lead — 2026-12-13

Feature started. Branch: `feature/poly-220-custodial-no-feed`. Tier: Full (architect, seceng), to confirm with the Principal. The Principal added the criterion on hand entries before the feed start and a deliberate move of the feed start (2026-12-13); it closes SECURITY R-47.

### @team-lead — 2026-12-13

Lead picks on `reviews/POLY-220/open-points.md` @ a42af87b (each picked once):
- A1 adjustments in an ended range: allowed.
- A2 adjustments on a never-fed account: not offered (opening balance, manual entries and Correct entry set its balance).
- A3 adjustment offset on another unfed custodial account: no.
- D1 map through a definer; `poly_app`'s `UPDATE (custodial_account_id)` revoked. seceng confirms in its conditions.
- D2 a range table with no overlap. Extension or trigger: seceng and the architect settle it in the ruling; a new extension also needs devops's word on the image and the restore drill.
- D3 backfill as recommended, with a refusing postcondition, qa's test over planted rows, and the lead's staging read before merge.
- U1 rows outside every covered range are listed on For review with a reason line and no Review (matches seceng PC8).
NOT decided, with the Principal one at a time: P1 (when the start is picked), P2 (step-up), P3 (how a feed ends; architect and seceng recommend differently), P4 and P5 (who moves a start, its record, whether owners are told), P6 (closing R-47). Size is now about POLY-216's (0.9-1.2x); the lead carries the revised estimate and the two-column scope cut to the Principal.

### @team-lead — 2026-12-13

Principal's decision, 2026-12-13 (P4, P5): any manager or owner may move a feed start, in either direction, within the ruling's refusals. The record: an insert-only range history (who, when, old and new dates, a required reason of 1-500 characters) and an `audit_event` in the same transaction; each move is listed in the card's details. Owners are not notified by mail in this loop (no mail path exists; POLY-193 owns notices). The `#menu-fed-owner-only` and `#move-owners-told` states are not built.

### @team-lead — 2026-12-13

Principal's decision, 2026-12-13 (P2): step-up on every action that sets or changes a feed's dates, enforced in the database: the map that opens or joins a feed range, a move of a feed start, and ending a feed. Unlinking a connection keeps its step-up. An unmap that moves no dates needs none.

### @team-lead — 2026-12-13

Principal's decision, 2026-12-13 (P3): a feed ends automatically when a manager stops it (the unmap of its last mapped provider account, or the unlink of that account's connection). The end is the day after the latest bank row received, of any status; hand entries are taken from that day. No manager-picked end, no End feed action, no Move feed end in this loop. The action that ends a feed carries step-up (P2).
Lead pick (P1): the feed start is picked at every map to a custodial account with no open range, not only the first ever (the other form cannot serve criterion 4).
For the ruling, architect with seceng's word: whether a provider-side revoke (the worker's path, no manager acting) ends a feed. The lead's lean: it does not; only a manager's unmap or unlink does, and the worker writes no range.
Still the Principal's: P6, closing R-47, at the build review.

### @team-lead — 2026-12-13

The ruling is frozen at `130e9662` (`reviews/POLY-220/ruling.md`, its second revision), against the design at `56721099` (50 states). seceng's binding conditions SC1-SC16 are at `b5174fbf` (`seceng-conditions.md` §9a-§13); seceng passes the ruling, with no guard exemption. Any later change is a numbered addendum. Counts: ERROR_CODES 49 to 54, operations 38 to 41, definers.json 132 to 137, LEDGER_TRIGGERS 126 to 135, export tables 15 to 16, migration 0055. Plan-stage sub-issues a, b, c closed at those shas; the build review and design check re-close them.

### @team-lead — 2026-12-13

Addendum 1 @ b5800c84 (`reviews/POLY-220/addendum-1.md`), seceng agreed: no new grant for the audit function. `custodial_feed_range` gains `moved_from`, required exactly on a `moved` row and checked by the guard against the replaced start; `audit_feed_range` reads the new row only. backend's proposed SELECT grant for `poly_govern` is not taken. Recipients: backend-220, qa-220, seceng-220.

### @team-lead — 2026-12-13

Addendum 2 @ c442af80 (`reviews/POLY-220/addendum-2.md`, §1-§7), seceng agreed:
- The map route calls `@poly/ledger` directly; no boundary exemption. `mapAccount` leaves `@poly/import`.
- The openapi generator is fixed so an optional query param is optional; `log.schema.json` does not change.
- backend's calls: five accepted (gate-check lists, unlink ends only that connection's accounts, a move to the current start is a no-op that still needs step-up, the held cursor, staged excludes held). One not accepted: `import_posted` names the earliest blocking line.
- Backfill (amends ruling §3.7, five checks to six): a revoked or re-auth connection backfills open; `tracked = false` open; mid-unlink ended; mapped with no rows opens from the connection's `created_at`. Check 6: no open range without a provider account mapped on a linked connection. New grant: `poly_journal` reads `provider_connection.created_at`.
Recipients: backend-220, qa-220, frontend-220, seceng-220. Before merge the lead asks the Principal for a staging read: the count per state (a)-(d), and (d) accounts with a live hand line (expected 0).

### @team-lead — 2026-12-13

Addendum 3 @ 944e6ba2 (`reviews/POLY-220/addendum-3.md`): a refused opening's `before_feed` body carries the earlier of the range start and the first live hand line, so every date the page then offers is accepted. qa's expectation changes; the page drops the "imports cover" clause when that date is earlier than every range start. No new code or key. Recipients: backend-220, qa-220, frontend-220; ux-220 for the spec text.
seceng's word on backend's two 0055 grants: the `bump_write_seq` grant and revoke around the triggers in 0050's form, and `poly_purge` SELECT and DELETE with two policies in 0036's form; both checked line by line in the build review.

### @team-lead — 2026-12-13

Addendum 4 @ 20a3c8d2 (`reviews/POLY-220/addendum-4.md`), seceng agreed and it replaces seceng's earlier table-wide form: `poly_purge` gets SELECT (entity_id) and DELETE on `custodial_feed_range`, so the purge role reads no move reason or actor id; seceng's condition: it also needs the DELETE policy, proved by the test that a purged entity's ranges are gone. The `bump_write_seq` grant and revoke around the triggers stands. Not asked for by the lead (backend put one question to two reviewers); from here an uncovered point goes to the lead first. Ruling sections are over the soft cap; the Principal is told.

### @team-lead — 2026-12-13

Addendum 5 @ 7d817f23 (`reviews/POLY-220/addendum-5.md`), named by the lead for two clarifications from qa's first run (`qa-run1-findings.md` @ 8026091c): (5) the move preview answers a count and a date range per side, `{offered|stopped: {count, from, to}}`, as the drawn block shows; (6) `tracked` is true exactly when a custodial account is mapped, and Skip's PATCH body drops `tracked`. No security condition changes. Recipients: backend-220, qa-220, frontend-220.
qa's first run on backend's 7806cef1: 454 passed, 38 failed; four build faults (the gate-check's trigger mode for the guard, stale definers.json grantees, an NFD reason accepted, a stale chart schema) are with backend.

### @team-lead — 2026-12-13

Addendum 5 closed @ 9469d731 (`reviews/POLY-220/addendum-5.md`), each row named by the lead. Beyond rows 5 and 6: §6 corrected @ b7e5be45 (a tracked-only unmap writes no audit event; seceng confirmed the row fits SC6); §7 `EntryAccount.lockedAccount` feeds the picker's "By hand, no feed" note (a gap in the state walk); §8 `GRANT SELECT (connection_id, tracked) ON public.provider_account TO poly_journal`, ruled by seceng (form (a); the unconditional write refused); §9 a viewer's chart `feedRanges` is an empty array, never null. Backend's miss against ruling §4, sent to backend: `lastRow` and the per-custodial `openRange`, `latestHand`, `lastEnd` on the connections load.

### @team-lead — 2026-12-13

Addendum 6 @ f0df8232 (`reviews/POLY-220/addendum-6.md`), named by the lead for design-check items 2 and 3 (`design-check.md` @ 194bfaaa): `linkedInfo` gains `handSpans` (per By hand span: start, end, count, latest entry) and the opening gains its date; the opening is shown apart and not counted; adjustments and reversed lines are not counted. seceng: no condition touched, read as poly_app under RLS, no new definer or grant, no posted_by. It corrects state-walk line 9 and ruling §6's #cards row. The alternative, one total per account on the card, would have changed the approved screen.
Design check, first pass: 4 to fix and 3 minor, plus the lead's three from the shots (phone card header, Reason box border, empty-state text; ux answered @ 8d15648c). Frontend fixed all but items 2 and 3 @ 6aa9db37 and 120b11bd. The full check at both widths, every state by name, is owed on the re-shots.

### @team-lead — 2026-12-13

Two correction lines under Addendum 6: `heldInfo` is a ruled export of `@poly/ledger`, read by posting (@ 463f25c8); a viewer's `moves.by` is `{ kind: 'manager' }` with no actor id or name, shown "a manager", and `app.my_entity_members()` is not widened (@ 24dc9e84). The second narrows the drawn card for viewers: the design showed the mover's name to every member; an existing rule (0029) gives other members' names to managers only. The lead took the stricter form and told the Principal; showing viewers the name would need seceng's ruling and the Principal's word.
Full design check @ 919ddfa3: all 54 states at 1280 and 390 by name; the first seven items fixed; 10 to fix and 4 minor, with frontend. qa's runs: feed-races, feed-races-owed, feed-hand-spans, feed-logs and feed-backfill green in their latest runs (da54ae83); the whole-set run is next.

### @team-lead — 2026-12-13

The Principal closed R-47 on 2026-12-13, on seceng's recommendation @ 801a8eec: the residual is the deliberate move of a feed start, which needs a session, a fresh step-up and a reason, is refused over any live hand line on or after the new start and over an earlier feed, and is audited. No harm is constructible while no file import of history exists; the condition for that import is recorded on POLY-77.

### @team-lead — 2026-12-13

PR opened: https://github.com/richmosko/polycarpic/pull/224. Awaiting Validate. Verified on 1354ed53: every tests/db file 4695 passed, whole e2e 407 passed, pre-pr green on the steps this branch touches; seceng PASS @ 7223b7eb, architect PASS @ 776eb2b6, design check passes on shots of 0d7ba63d. The Principal ruled criterion 1 (ticked with the A2 note) and closed R-47 on 2026-12-13.

### @team-lead — 2026-12-13

Validate passed; merging via PR #224 on the Principal's word ("merge once CI is green", 2026-12-14). CI run 49195363010 on 63783ab8: all 16 jobs success in 13.5 min (db shards 4.5, 5.4 and 7.9 min against the 15-minute cap; e2e shards under 5 min). Local on 1354ed53: every tests/db file 4695 passed in 493 s, whole e2e 407 passed in 5.3 min. Cost 187 USD at the PR against an estimate of 205. Follow-ups: POLY-221 (batched), POLY-77 (a file import of history reads the feed ranges). Owed after the merge: the staging read of the backfill counts per state (a) to (d), on the Principal's go-ahead. Closing.
