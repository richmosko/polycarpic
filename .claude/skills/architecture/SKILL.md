---
name: architecture
description: Use when writing or changing a migration under packages/db/migrations, a definer function, a trigger, a grant, a constraint, an index or a table, when editing layers.json, and when changing a read that a page or a write check depends on. Holds the design-time rules a migration's author gets wrong, each from a recorded failure; the reviewer's questions are in risk-review.
---

# architecture

What to settle before a migration or a shared read is written. Every rule has a recorded failure behind it. Nobody rules a design before the build in this loop, so the author does it here.

The reviewer reads the same paths against `.claude/skills/risk-review/references/migrations.md`. Read its seven questions before writing and build so that each answers yes; they are not repeated here. Tests for a migration are in `testing`.

## Read the database as it is now

Two of the checklist's questions are answered by a search, never from memory:

- The latest body of a function: `grep -n "CREATE OR REPLACE FUNCTION <name>" packages/db/migrations/*.sql`, highest number (POLY-212: a parent lock was cited from 0036 after 0054 had replaced it, and the ruling would have dropped the system-account and root refusals).
- The latest grant on a table or column: `grep -nE "(GRANT|REVOKE)[^;]*<name>" packages/db/migrations/*.sql`, highest number (POLY-216: a security condition and a question to the Principal rested on a grant from 0034 that 0050 had revoked).
- A seeded table's row count is taken across every migration that inserts into it: `grep -n "INSERT INTO <table>" packages/db/migrations/*.sql` (POLY-243, commit cf0318deb: a ruling counted the base chart template without the row 0054 had added).
- Before designing for a state, name the statement that writes it, file and line, or call it unreachable (POLY-219: the Principal ruled on an imported entry whose bank account is closed; no path can close one).

## A data step in a migration

- `packages/db/src/migrate.ts` applies every pending migration in one transaction. A write to a table with a deferred constraint trigger queues events, and any later ALTER TABLE on it, FORCE included, fails with 55006. After the write: `SET CONSTRAINTS <trigger> IMMEDIATE`, then `DEFERRED`. An empty test database queues nothing, so the migration test plants rows first (POLY-209).
- "NULL means the default" needs no backfill only while the default stays put. If the same migration changes what the default resolves to, rows made before it are backfilled with the value they had (POLY-209: a NULL chart template on a live Trust would have been read as the new template).
- A migration that adds a column is made with plain `drizzle-kit generate --name <x>`, and the hand-written SQL is appended to it. `--custom` copies the old snapshot, so the column never ships and the freshness check fails (POLY-102: measured on a copy of `packages/db`).
- After copying a function body into a new migration, diff it against its source and run `node infra/ci/check-bidi.mjs`: an escape such as `\u202A` passed through an editor can be stored as the character itself (POLY-134: an editor wrote bidi characters into a migration where escapes were typed).

## A constraint, a trigger form, an index

- Work every CHECK by hand with each nullable column NULL, make every branch non-NULL (`x IS NOT NULL AND x IN (…)`, or a CASE), and make the NULL row the first red test (POLY-216: a plain `IN` admitted the unmarked entry the constraint was written to refuse).
- Open the PostgreSQL page for a DDL form before building on it (POLY-110: one trigger for INSERT OR UPDATE OR DELETE with transition tables is refused; it took three single-event triggers per table).
- Under forced row-level security the planner uses an index only for a leakproof operator. Full-text match and LIKE are not: run EXPLAIN as `poly_app` with the policy in place, never as a superuser (POLY-225: a GIN index sat unused, 130 ms with or without it).
- drizzle gives `.desc()` on an index column `NULLS LAST`. For a plain `DESC` write `.desc().nullsFirst()`, and read the generated SQL before the first database run (POLY-225's index; POLY-284: drizzle-orm 0.45.4 reads `nulls ?? "last"`, and 0065 prints `DESC NULLS FIRST`).
- Measure a built-in's boundary case before building on it (POLY-190: `pg_walfile_name` of an LSN on a segment boundary names the next segment, so the restore check reads `lsn - 1`; the ruling had it the other way).

## A definer or a trigger

- A new definer or catalog object is pinned by name in many lists. Find them by grepping the tree for an existing object of the same shape, outside `docs/` and `process/`; expect `packages/db/sql/definers.json`, `infra/postgres/gate-check.sql`, `layers.json` and several tests (POLY-222: the design listed some pins and missed the definer allowlists and the grants pin, found at the full run).
- For each step a definer or trigger takes, write down the role it runs as and the grant or policy behind every read and write. An invoker trigger inside a definer runs as the definer's owner (POLY-212: a name check ran as `poly_journal` and an ancestor check as `poly_govern`, and neither role can read what the step needed).
- A migration that adds or drops an ENABLE ALWAYS trigger in `public` or `app` changes the restore drill's required list. Tag the trigger in `infra/backup/always-triggers.txt` with the migration count it arrives at, or every backup taken before the migration fails the drill; `tests/db/drill-trigger-list.test.ts` holds the count (POLY-223: nine new triggers, tagged `@59`).
- A "newer than" test between rows of two transactions uses `clock_timestamp()`. `now()` is the transaction's start, and a transaction that waited on a lock carries the earlier time (POLY-205).
- Never drop a control because "a statement cannot see a row it wrote earlier": a built-in that runs an SQL string takes a fresh snapshot. Test the claim first (POLY-147: dropping the exact-call check was decided on that argument, then reversed when `query_to_xml` was found).
- A flag that clears itself is walked through a rebind of its key before the clear (replace, then retire, then return), and that sequence is a test (POLY-205: a replaced key's connections went back to `ok` after a later retire and return).
- Widening a trigger's `UPDATE OF` list: read its WHEN clause too (POLY-215: adding `contra` to OF alone left a contra-only UPDATE filtered out of the audit).

## Gotchas

- Before changing what a read returns, grep its callers. If a write check decides from the same read, leave its rows as they are and put the new rows in a read beside it, with a test that the checked set is the same before and after (POLY-262: the picker's parent rows went into `pickerParents`, not into the postable set the posting checks read).
- Before skipping a read on a page in some state, list every control the page still shows in that state and what each one needs (POLY-205: the second-step state was skipped while linking was off, and Unlink, still shown, could not pass its step-up).
- A rule a CHECK holds is usually written out again in app code, and a CHECK cannot import it. Before changing the class or pattern, grep the tree for one of its rarer members and list every copy in the plan; pin the copies equal with a test that reads the files (POLY-313: the plan listed two copies of the account-name class, and review found a third in the import strip, which would have stored an institution the create form then refused).
- A filter rewrite that returns the same rows can still change the plan. Before it ships, read loops times rows per scan node on tables with no statistics (POLY-238: constant entity filters made the Dashboard re-read the entity's journal once per row; the review had passed it on equal results).
- A read must hold on a book with no statistics. A per-row `journal_line` lookup can become a whole index read per row: read each set once, look entries up by key in a `LATERAL … OFFSET 0`, and plan it unanalyzed (POLY-244: `recentHandEntries` took 44 s on 100,000 lines).
- Before calling a component limited to one kind of row (custodial only, asset only), quote the guard on the branch that opens it (POLY-215: the opening dialog was listed custodial-only, opens for any account, and would have shown a contra asset as a liability).
