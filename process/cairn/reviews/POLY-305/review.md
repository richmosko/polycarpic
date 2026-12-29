# POLY-305 review

Risk script: `high`, surfaces migrations, tenancy, gate, tests, unlisted. Two reviewers, each a `Plan` agent started with `model: "fable"`, neither shown the other's answer. The security reviewer was briefed only from `.claude/skills/security-read/assets/security-brief.md`.

## Reviewed shas

- general: `78ec25f60`
- security: `78ec25f60`
- blocking open: none

## General reviewer

Four reads: `9e5269ca2..97cc04808`, `..daf0222bc`, `..abb855306`, `..78ec25f60`. One blocking finding in the first read, closed in the second.

| Finding | Outcome |
|---|---|
| BLOCKING. The new control was numbered C-99, which the agent-shells control already holds | Fixed in `ecd755014`: the control is C-100; T-121 and the matrix row cite it |
| NOTE. The two NO FORCE lines had no isolating test; the backfill test ran privileged | Fixed in `ecd755014`: the test runs the backfill as `poly_owner`; two plants caught |
| NOTE. The backfill has no postcondition in the migration | Left. A backfill that updates nothing leaves the old rows unread, which is the closed side; the test runs it as the owner |
| NOTE. `ELSE false` in the policies had no behavioural test | Fixed in `ecd755014`: a row of an unnamed kind, and a plant on the select policy. The update policy's copy is held by the catalog pin |
| NOTE. `entity_id IS NOT NULL` was isolated for one kind only | Fixed in `ecd755014`: the clause is now the comparison of column and payload, which a NULL column fails; tested for a joined row in the table and the reader |
| NOTE. One pin line of `app.my_notices()` is the same in both branches | Fixed in `ecd755014`: the pin reads the text before the seat branch; planted and caught |
| NOTE. The second lock test's title named the direct path but proves the trigger's lock | Fixed in `ecd755014`: the title says what it proves. Both lock tests rest on the one advisory lock |
| NOTE. The old role returned on another member's line was not isolated | Fixed in `ecd755014`: a planted row with an old role outside the three; planted and caught |
| NOTE. The update policy's row filter is in USING, so marking a hidden row answers 0 rows with no error | Left: the shape 0043 already had; the reader and the policy agree on every row the reader returns |
| NOTE. `a.created_at = n.created_at` rests on both rows taking `now()` in the removal's transaction | Left, stated in C-100. A later writer that stamps either row otherwise hides a true removal line; it shows no false one |

## Security reviewer

Four reads of the same ranges, against SECURITY 1.85.0. C-100, C-15 and C-03 found kept. One accepted risk added: R-47.

| Finding | Outcome |
|---|---|
| NOTE. C-100 said the twenty returned "always include" unread invitation notices | Fixed in `ecd755014` and `abb855306`: up to twenty, and with twenty or more unread no seat notice is returned |
| NOTE. Any past removal of the same member on the same entity vouched for a stored removal line | Fixed in `ecd755014`: the audit row must carry the notice's own moment; tested, planted and caught |
| NOTE. The policies tested the column only, the definer the payload too | Fixed in `ecd755014`: both policies compare the two; pinned in `rls-policies.json`, tested, planted and caught |
| NOTE. Two residuals sat in the control with no risk row | (a) the joined and role-changed rows of a member who has left: put to the Principal, who answered "A" (accept); R-47 in `abb855306`. (b) `poly_govern` reads the audit rows of removals: stated in C-100; no user reaches that role; told to the Principal with the question |
| NOTE. The advisory lock is held to the end of every seat-writing transaction; hold time not traced | Left. Availability only: a caller that keeps such a transaction open delays other seat changes on that one entity |
| NOTE. The matrix row lacked "up to twenty" and the removal's moment | Fixed in `abb855306` |
| NOTE. R-47 said "a role" where a role-changed row holds two, and carried history text | Fixed in `78ec25f60` |

## Not checked by either reviewer

No test was run by a reviewer and CI was not read by one. Unread: `packages/db/migrations/meta/0071_snapshot.json`; the built notifications panel; whether `session_replication_role = replica` in the aging test passes anything beyond the audit table's write guard.

## Author's notes

- Order: the new tests were committed red first (`9dd0e72b9`: 14 database tests and 3 unit tests failing). One criterion's test was green from the start: an owner's direct DELETE already waits on an uncommitted seat (the foreign key's lock against `gate_owner_changes`). The gap was two concurrent seats, which the advisory lock closes.
- Older tests changed: 11 pins the migration moves (the reader's columns, the policy fixture, the privilege snapshot, the migration count, the tenancy fixture's notice count). The 0032 test now allows one added result column.
- The first full database run on this Mac filled the container disk and lost 60 of its 71 failures to it; the 49 files were rerun in batches and passed. The CI `db` shards are the whole-suite check: 3 green on `fae683b96` and on `daf0222bc`. On `ecd755014` one shard was red once: `tests/db/import-schedule-due.test.ts` timed out at 60 s, a test this branch does not touch; it did not repeat.
- Planted faults: 36 in `plants.json`, all caught (34 in one full run on `ecd755014`, the other two after their tests were given the removal's moment, `daf0222bc`). One plant was withdrawn as unreachable: dropping the REVOKE from PUBLIC on the recreated reader changes nothing, because `packages/db/sql/roles.sql` revokes EXECUTE from PUBLIC by default for `poly_govern`'s functions.
- Not built: a guard that deletes a departed member's old rows (R-47).
