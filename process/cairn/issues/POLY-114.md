---
id: POLY-114
title: Entity purge + former holder
status: backlog
milestone: POLY-M12
parent: null
blocked_by: [POLY-110, POLY-93]
assignee: backend-lead
paths: [packages/tenancy/**, packages/db/migrations/**, apps/worker/**, apps/web/src/routes/**]
labels: [db, security]
priority: null
pr: null
created: 2026-11-08
updated: 2026-12-16
---

A sole owner's whole-entity purge through app.purge_entity (poly_purge) with its guards in order (ARCH §3.4; SECURITY §4.5, OQ-4, OQ-23), and the purge of an entity that holds units on other cap tables (ARCH §3.4b, A-19, OQ-33): the id-only tombstone, the former-holder notice and label, and the split read rule.

## Acceptance criteria

- [ ] Purge requires a fresh sign-in, the typed entity name, a fresh export with fingerprint and the retention warning ("up to 35 days in backups", A-35); every member is emailed at once and nothing waits.
- [ ] Guards run in the ARCH §3.4 order, including provider revocation by the worker and the zero-rows plus tombstone-shape assert.
- [ ] entity.purged records row counts, the final chain head and the cap tables it held units on.
- [ ] Purge leaves only an id-and-date tombstone; another entity's cap table reads Former holder (purged <date>), and its units count as outside owners from that date.
- [ ] Owners of each such entity are notified, including owners the purging user cannot see; they may type an optional label, gated as a cap-table edit and purged only with their own entity.
- [ ] A new row naming a former holder is refused; a pending cap_table request naming it is declined as stale.
- [ ] No purge by a job, of a partial range, or while a second owner exists.
- [ ] The purge deletes `journal_entry_original` link rows before `journal_entry` (POLY-223 tests this only at role level, seceng SC11, since no purge path existed).
- [ ] Tests: ARCH §3.4 purge negatives (C-50) and §3.4b Tests.

## Comments

### @team-lead — 2026-11-10

Gap found in the 2026-11-11 doc cleanup (devops and seceng, independently): the purge confirmation must tell the user that purged data stays in backups for up to 35 days. ARCH, INFRA and SECURITY state it (SECURITY §12.3 keeps it as an open ask on PRD and DESIGN), but neither `docs/PRD/index.html` nor `docs/DESIGN/index.html` carries the wording (grep "35 days": 0 hits each). Before this issue builds the purge screen, product-manager adds the requirement to PRD §5 and ux-designer adds the screen copy to DESIGN.

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). The purge clears the founder (R1's tombstone check: a live entity has a founder, a purged one has none). R2 skips purged rows. The foreign key refuses deleting a founding user.

### @team-lead — 2026-12-06

From POLY-191 (seceng D7, architect inventory C3 and D11; 2026-12-06): the import and posting tables have no purge path, and this issue builds it. (1) `app.refuse_posted_raw` (migration 0038) refuses a DELETE of a posted raw row for every role and has no purge exception, although ARCH §3.2.2 lists posted raw rows under poly_purge's DELETE exception; POLY-191 makes posted raw rows exist. (2) POLY-191 adds `draft` and `rule`, born without poly_purge grants; a posted draft is frozen by its own trigger. The purge needs poly_purge grants and the tombstone exception on `raw_transaction`, `raw_transaction_payload`, `draft` and `rule`, in the ledger's form. POLY-191 adds no purge exception of its own.

### @team-lead — 2026-12-08

From POLY-110 (seceng Addendum J, 2026-12-09), a condition on purge guard 4. The per-entity write sequence `app.entity_write_seq` shipped by POLY-110 can only be raised by the code that exists, but nothing in the database stops it being lowered: its UPDATE policy for `poly_journal` is `WITH CHECK (true)`, so a `poly_journal` function could set `seq` back to an old marker. None does. Before the purge relies on "the marker has not changed since the export", add a forward-only guard (a trigger refusing an UPDATE where the new `seq` is not above the old), with its red test. POLY-110 only records the marker in the export receipt; nothing decides from it until this issue.

### @team-lead — 2026-12-09

From POLY-110's hand-offs (architect's snapshot-marker paper, constraint 4; placed at the 2026-12-09 temp sweep, unmeasured). Only some of the purge's listed tables have a foreign key to `entity` (raw_transaction, draft and rule do not). A concurrent write to one of those is not blocked by the entity row's `FOR UPDATE`; guard 8's zero-rows assertion is what catches it. POLY-110's ruling rests guard 4 on that lock (`process/cairn/reviews/POLY-110/arch-ruling.md`, "under the entity's `FOR UPDATE` lock"), so this issue's ruling checks the no-FK tables against the migrations and tests a concurrent write to each.

### @team-lead — 2026-12-13

From POLY-220: `custodial_feed_range` references `custodial_account`, so the purge deletes an entity's feed ranges before its custodial accounts. `poly_purge` holds SELECT (entity_id) and DELETE on it with two named policies (migration 0055; `reviews/POLY-220/addendum-4.md`). No purge code exists yet, so today only a test holds that order.

### @team-lead — 2026-12-16

From POLY-189 (seceng, POLY-107 loop), requirements for this issue: the tombstone is one-way; it is set before the first delete; and the purge tests run again through the purge function.
