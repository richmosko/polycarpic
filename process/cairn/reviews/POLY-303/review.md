# POLY-303 review

Risk script: `high`, surfaces migrations, tenancy, gate, box. Two reviewers, each a `Plan` agent started with `model: "fable"`, neither shown the other's answer. The security reviewer was briefed only from `.claude/skills/security-read/assets/security-brief.md`.

## Reviewed shas

- general: `7de075e75`
- security: `7de075e75`
- blocking open: none

## General reviewer

Four reads: `b2e1a4e2f..c11f4ef39`, `..412f61d70`, `..41220ab96`, `..7de075e75`. No blocking finding in any read.

| Finding | Outcome |
|---|---|
| NOTE. The writer skips the user who made the change; the criteria say "every other member" and no ruling covers it | Recorded on the issue as a default; put to the Principal with the merge question |
| NOTE. The "one line, not two" guard was tested for a raise by offer only | Fixed in `5ebd17464`: `apps/web/tests/e2e/offers.spec.ts` counts the inviting owner's join lines; planted and caught |
| NOTE. Five older reads now filter the seat kinds out | Left: they test the inviter's notices; the new file and the e2e line read unfiltered |
| NOTE. The reader's purge check had no test | Fixed in `5ebd17464` and `7de075e75`: the test removes a member, purges, and reads as the removed member. For the three other kinds `app.member_role` already hides a purged entity's rows, so the access-ended line is the one this check alone guards; planted and caught |
| NOTE. The role allowlist and three conditions on the stored row were isolated by no test | Fixed in `5ebd17464`: four planted rows, each refused beside a row that is returned; four plants caught |
| NOTE. The lock also covers the removed member's own line | Stated in SECURITY and on the issue: read once enrolled |
| NOTE. Names are read at read time for people no longer tied to the entity | Fixed in `5ebd17464`: a removal's notices are read for thirty days; a joined or role-changed line only while the member it names holds a seat |
| NOTE. One cap of 20 across both kinds, no test mixing them | Left; on POLY-305 |
| NOTE. The grants test excluded `poly_owner` | Fixed in `412f61d70`; the dropped REVOKE is planted and caught |
| NOTE. The trigger takes no lock of its own; the direct DELETE and UPDATE path was not confirmed to lock the entity | Left; on POLY-305 |
| NOTE. `app.my_notices()` is not pinned in `tests/db/replaced-definers.test.ts` | Left; on POLY-305. Its first branch rests on the offers tests |
| NOTE. A removed member can still select their own stored rows directly (ids and roles, no names), with no thirty-day limit | Left; stated in SECURITY, on POLY-305, put to the Principal |

## Security reviewer

Four reads of the same ranges, against SECURITY 1.84.0. C-15, C-14, C-13 and C-03 found kept; no accepted risk added or changed.

| Finding | Outcome |
|---|---|
| BLOCKING. The access-ended row returned the entity's live name to a user with no seat, with no end | Fixed in `5ebd17464`: read for thirty days from the removal. The thirty days is a build default, put to the Principal |
| NOTE. A former member's live name shown to remaining members | Fixed for joined and role-changed lines (read only while the member is seated); a removal line is bounded at thirty days |
| NOTE. The reader takes the subject from the stored payload and does not check it was ever on the entity | Left; on POLY-305. Not usable today: every writer of the table uses a fixed kind |
| NOTE. The rows carry `entity_id` NULL, so only the definer hides them from a locked recipient | Stated in SECURITY; on POLY-305 |
| NOTE. The matrix row had no "Tested by", and the older row's sentence read as false for the whole function | Fixed in `5ebd17464` and `41220ab96`. A threat row is on POLY-305 |
| NOTE. "No longer than the members list would show it" was untrue for a removal | Fixed in `41220ab96`: thirty days stated plainly |

## Not checked by either reviewer

No test was run by a reviewer. Unread or unconfirmed: whether an older image's migrator refuses the database after `0070` and whether the rollout says so; the e2e seed behind `entities.spec.ts`; the ARCH diff beyond its version line; `openapi.json` and the migration snapshot. Account deletion has no code path yet; when built it fires this trigger for every seat.

## Author's notes

- Order: the new tests were committed red first (`1680963b4`, 10 of 13 failing). After the build they were adjusted, because the fixture's own seats write notices: the reads filter by subject.
- Older tests changed: 18 failed on the first full database run, each a pin the change moves (definer list, trigger names, privilege snapshot, migration count) or a count of notices; five reads now filter to the inviter's kinds.
- The full database suite was not rerun on this Mac after those fixes; the CI `db` shards are the check.
- Planted faults: 22 listed in `plants.json`. 20 of 21 caught in one full run on `5ebd17464`; the grants plant caught after its test was tightened (`412f61d70`); the reader's purge check caught on `7de075e75`.
- `pnpm pre-pr` failed two steps on every run, both for machine reasons (the Compose pin; actionlint through the local shellcheck, every finding SC2337 in workflow files this branch does not change).
- The built line shows an info icon where the drawing has a tick; on POLY-305.
