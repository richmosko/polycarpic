# POLY-107 red run (qa-engineer)

## Slice 1: tests/db/ledger-tables.test.ts (tables and balance)

Run on the branch tip with no build: `pnpm vitest run -c tests/db/vitest.config.ts tests/db/ledger-tables.test.ts --exclude '.claude/**'`.
Result: 18 failed of 18, every one by `42P01 relation "public.<table>" does not exist` (or the catalog query returning no rows). The fixture itself
(migrate, tenancy seed, withSession) runs clean up to the missing tables. Mutants for the cases that pass at once are recorded below once the build lands.

## Slice 2: tests/db/ledger-append-only.test.ts

No build: 23 of 24 red by 42P01 (missing tables); 1 fixture check green (the tombstone statement is accepted by the entity checks).

## Mutant plan (run once the builder's tables exist; each result is recorded here with the run's own summary line)

Each pin that passes at once on the build is shown red against its mutant, applied to the migrated test database, never to the source tree.

| Pin | Mutant |
|---|---|
| balanced, multi-statement positive | balance constraint triggers made NOT DEFERRABLE |
| zero-line entry refused | `journal_entry_20_lines` dropped |
| per-entry sum (+10/-5, +5/-10) | sum per transaction instead of per entry |
| one line refused | the count >= 2 test removed |
| NaN refused by the CHECK | the NaN CHECK dropped |
| UPDATE/DELETE as owner: refusal, not zero rows | statement-level append-only trigger dropped |
| replica mode refused | triggers set to ENABLE (origin) |
| TRUNCATE by owner/superuser | BEFORE TRUNCATE trigger dropped |
| purge: live entity refused | row trigger's tombstone test removed or negated |
| purge: owner refused on a tombstone | role test removed |
| grant pins | a widened grant (poly_worker SELECT, poly_purge UPDATE) |

## Slice 3: tests/db/ledger-rules.test.ts (forced actor, role before lock X8, composite keys, open-entry guard)

No build: 20 of 20 red by 42P01 (missing tables). Marker kind: the tree writes `session` for a signed-in user (0015, 0017 dropped `web`); the actor tests accept `session` and refuse `signup`, `auth`, `system:<job>`.
Mutants to run on the build: role check after the counter UPDATE (viewer-holds-lock case, has_role-stub case); DEFAULT/coalesce actor; trigger reading app.actor; journal_line_10_open_entry dropped; xmin compared; single FK on account_id; single FK on entry_id; MATCH SIMPLE on the self-references.

## Pinned test edited: tests/db/matrix.test.ts (as-was against as-now)

| | As was | As now |
|---|---|---|
| active-row pin | `ACTIVE_AFTER_POLY_62`, six ids | `ACTIVE_AFTER_POLY_107`, eight ids: the six plus `post-split-group-correct` (journal_entry and journal_line land) and `journal-counter-read` (the new R9 row) |
| everything else in the file | unchanged: probes required for every active row, reverse coverage, the unlisted list (the counter is not added to it), `read-books` not naming `public.account` | unchanged |

Direction: a tightening (two more ids pinned, nothing exempted). The lead's text said "6 to 7"; the counter row is active too once its table exists, so eight. Mutant: either row's probe set to null, or the counter row missing, turns it red. tests/db/ledger-matrix.test.ts probes the two rows as four actors on its own fixture and carries a canary (a USING (true) SELECT policy on the counter turns the outsider red).
