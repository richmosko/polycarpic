# POLY-188 seceng ruling (F8, F3, L-2 pin)

Read at 1afa13e70. Measurements ran on the actual rule's helpers (`stripComments` from `scripts/layers/sql-text.mjs`, `foldSql`/`sqlText`
copied line for line from `scripts/layers/plugin.mjs`) and on the real `poly/no-session-set` through ESLint's `Linter`, over every
lint-scope source file. That is 726 files across all `layers.json` packages, with each package's mode as `generate.mjs` sets it and
`migrate.ts` (sessionSetExempt) left out. Planted strings were reported as predicted before each tree run. The probe stays in the
session scratchpad. No container suite was run.

Summary: **9 refused forms (F8), 12 statement starts, 3 permitted forms; 726 files checked, 6 existing sites refused, all in 2
named files, which get an exemption from this one check only; F3 folded (56 existing `+` expressions, 0 new refusals).**
No risk is accepted, so nothing goes to the Principal.

## 1. F8: dynamic EXECUTE in `poly/no-session-set`, both modes

**Text tested.** It is the same text the SET checks get: mode `all` tests each literal and template, plus the fold (§2). Mode `sql`
tests the folded SQL argument. Comments are stripped first (`stripComments`). A template slot is U+0000.

**Where EXECUTE is read: at a statement start only.** That is where PL/pgSQL and SQL accept it. Ruled anchors (12), case-insensitive,
each followed by `\s*EXECUTE\b`: start of text, `;`, a template slot, `BEGIN`, `THEN`, `ELSE`, `LOOP`, `DO`, an opening dollar tag
(`$$` or `$tag$`), and the three non-statement places PL/pgSQL runs a dynamic string: `IN` (`FOR r IN EXECUTE`), `QUERY`
(`RETURN QUERY EXECUTE`) and `FOR` (`OPEN c FOR EXECUTE`). `IN`, `QUERY` and `FOR` matter: a cursor runs
`SELECT set_config('role', …, false)` built by `format()`. The slot matters: `` `BEGIN ${x}EXECUTE format(…)` `` is otherwise unread.
*Why not unanchored as in the file check:* measured, the unanchored word refuses 28 sites in packages/db and packages/auth. Of those,
24 are prose ("execute is never called", the check id `dynamic-execute`, a TS literal type). Mode `all` reads every string, so prose
can't be avoided. The anchored form refuses no prose.

**Permitted (3), exactly the file check's:** `EXECUTE ON`. `EXECUTE FUNCTION|PROCEDURE` with an optionally qualified name and `(`.
`EXECUTE '…'` holding one plain literal (`''` an escape, **no slot inside**), then `\s*;`.

**Refused (9 forms), each a test row in both modes:**
1. `EXECUTE format('SET search_path TO evil')`, and `pg_catalog.format(…)`
2. a string concatenated in the SQL: `EXECUTE 'SE' || 'T ROLE x';`
3. a parenthesised string: `EXECUTE ('SET ROLE x');`
4. a variable: `EXECUTE v_sql;`
5. a prefixed or dollar-quoted literal: `EXECUTE E'\x53ET ROLE x';` (a backslash escape the SET check can't read) and `EXECUTE $q$SELECT 1$q$;`
6. a literal not closed by `;`: `USING`, `INTO`, or `|| x`
7. two adjacent literals: `EXECUTE 'SE'` newline `'T ROLE x';`
8. a literal holding a template slot: `` `DO $$ BEGIN EXECUTE '${s}'; END $$` ``
9. EXECUTE with nothing readable after it (end of text): `'DO $$ BEGIN EXECUTE ' + q` in mode `all`, where each literal is read alone

Plus a lower-case and a mixed-case row. One row per anchor (12), each with form 1. One row with a comment between the anchor and
EXECUTE (`BEGIN /* c */ EXECUTE format(…)`).

**Must pass (zero reports):** `DO $$ BEGIN EXECUTE 'SELECT 1'; END $$`, the same with `''x''`, `GRANT EXECUTE ON FUNCTION f() TO r`,
`FOR EACH ROW EXECUTE FUNCTION f()`, `EXECUTE PROCEDURE app.f()`, `'the query failed to execute'`, `'dynamic-execute'`,
`-- EXECUTE format(…)` inside a comment, and in mode `sql` a non-SQL string `'EXECUTE format(x)'` (not a SQL argument).

**Refusal text (exact):** `Dynamic EXECUTE is refused (SECURITY A-39): an EXECUTE must take one plain '…' literal followed by ;, so this lint can read the statement.`
It is reported in addition to the SET checks, not in an else branch. One node can carry both this report and a SET report, so
tests assert the message is present, and for pass rows that there are no reports. The two existing texts stay as they are.

**Existing sites (726 files): 6 refused, in 2 files, 0 in mode `sql` packages.**

| Site | Text | Why it is legitimate |
|---|---|---|
| `packages/db/src/migrations-check.ts:15` | `PINNED_EXECUTE` value, `EXECUTE pg_catalog.format(…)` | the file checker's own pin for 0019; it holds no connection |
| `packages/db/src/migrations-check.test.ts:125` | `'EXE' + 'CUTE'` (refused once §2 folds it) | test data for the file checker |
| `packages/db/src/migrations-check.test.ts:151` | test name `'EXECUTE PROCEDURE'` | test data |
| `packages/db/src/migrations-check.test.ts:194` (two) | `.replace('EXECUTE pg_catalog', …)` | test data |

**Exemption ruled: those 2 exact paths, from the EXECUTE check only.** The SET, `set_config` and `standard_conforming_strings` checks
stay on in both files. Seam: in `layers.json`, `"dynamicExecuteExempt": ["packages/db/src/migrations-check.ts",
"packages/db/src/migrations-check.test.ts"]`. Then a rule option `dynamicExecute: boolean` (default `true`), and a generated block
`poly/dynamic-execute-exempt` placed after the `poly/restrictions/db` block, with `files` set to that list and the rule at
`[2, { mode: 'all', dynamicExecute: false }]`. `generate.mjs` throws on an entry with a glob character (`*?[]{}!`), or one outside
`packages/db/` or `packages/auth/`. I rule this over rewriting the strings with `['EXE','CUTE'].join('')`: a run-time-built dodge in
product code can't be seen, and an exemption can be seen and tested. No other legitimate code is refused. `.sql` migrations aren't
in lint scope (the file check covers them), and `tests/` gets no `no-session-set` block.

**Exemption tests:** the generated config has exactly one block with `dynamicExecute: false`. Its `files` equal the list, each
path exists, and it sets mode `all`. A planted `SET search_path TO evil` in an exempt path is still refused. A planted
`EXECUTE format(…)` in `packages/db/src/other.ts` is refused. Adding an entry is a SECURITY change.

## 2. F3: fold `+` in mode `all`: ruled **fold**, the limit is removed

Mechanism: in mode `all`, each string literal is tested on its own. Measured: `"SELECT '" + "-- '; SET role x"` passes. The second
literal alone is a comment. Folded, it is `SELECT '-- '; SET role x`, and the SET follows `;`. `'SELECT 1; SET ' + 'search_path TO x'`
passes the same way. An attacker who can commit to packages/db or packages/auth gains a session-level SET on a pooled
connection: a role or search_path that outlives the transaction and reaches the next request's user. C-87 and the role grants still
stand behind it, so this is a second layer, but the limit has no reason to exist: `foldSql` is already written and costs nothing.
Measured on the tree: 56 outermost `+` expressions in db/auth, and the real rule refuses 0 of them when folded.

Ruling: in mode `all`, test the `foldSql` text of each outermost `+` BinaryExpression (its parent is not a `+`), reported on that
node. Keep testing every literal and template alone as well: a slot between parts can hide text from the fold (`'-- ' + x + 'SET …'`).
Rows: the two strings above are refused in mode `all`. `'SELECT 1 ' + 'FROM t'` passes. A three-part fold with a non-literal middle
is refused when its last literal holds a SET at a statement start. SECURITY 4.3's "What the session-SET rule cannot read" loses the `+`
sentence and the `EXECUTE format(…)` sentence. Seceng edits it at the build review, against the build sha.

## 3. L-2 pin: a real `pg.Pool` over a stub `Client`

Location: a new unit file in `packages/db/src/` (suggested `pg-pool-contract.test.ts`), with no database. It imports `pg` the way
`pool.ts` does (`import pg from 'pg'`) and builds `new pg.Pool({ Client: Stub, idleTimeoutMillis: 0 })`, which is the production
`Client:` seam. The stub counts constructions, `connect(cb)` sets `_queryable = true` and calls back on the next tick, `end(cb)`
counts calls and calls back, and `on` and `removeListener` exist.

Must show, in one test: after `connect()`, `totalCount` 1. After `client.release(new Error('rollback failed'))`, `totalCount` 0 at
once, the stub's `end` was called exactly once, the pool emitted `remove` with that client, and it emitted no `error`. The next
`connect()` constructs a second stub and returns an object that is not the first one.

**The control is required (what makes a wrong build pass without it).** pg-pool removes a client on `!client._queryable`,
`client._ending`, `this.ending` or `maxUses` reached, whatever `err` is. A stub with no `_queryable`, a pool that is ending, or
`maxUses: 1` passes the test even if pg-pool ignored `err`. So a second test, with the same stub, calls `release()` with no argument.
`totalCount` stays 1, `idleCount` is 1, `end` is not called, and the next `connect()` returns the same client. The err test must not
set `maxUses` and must not call `pool.end()` before the assertions. Also refused: `vi.mock('pg')` or `vi.mock('pg-pool')` in the
file, and a pool that is not from `pg`. Assert `pool instanceof` the `pg-pool` module resolved from `pg`'s own directory
(`createRequire(require.resolve('pg'))('pg-pool')`), so a hoisted copy or a mock fails. Red proof: a local patch of the err branch
out of `_release`'s condition, shown red, then reverted. The patch is never committed.

## Outside the three criteria (the lead's call)

**F11, Low, measured: a template slot directly before SET hides it, in both modes.** `` sql`${x}SET search_path TO evil` ``, the same
in `sql.raw(…)`, and a mode-`all` template each pass (3 of 3). Kysely interpolates `sql.raw`/`sql.lit` as raw text. Fix: add the slot
to `SESSION_SET`'s anchor alternation. Measured: 0 new refusals on the 726 files, and 3 of 3 plants refused. It sits on the same
line as F8's anchor work. I recommend folding it into this loop, with those three rows. That is a change of scope for the lead to
make or decline. It is no risk acceptance.

## Addendum 1: refused `dynamicExecuteExempt` entries (qa's two gaps)

An entry is checked in this order, and `generate.mjs` throws the first message that applies. `<e>` is `JSON.stringify(entry)`.

1. Form. The entry is refused if it is not a non-empty string, or if it holds a glob character (`*?[]{}!`), a backslash, a leading
   `/`, or a `.` or `..` segment (a `./` prefix included) or an empty segment (`//`). Message:
   `layers.json dynamicExecuteExempt: <e> is not an exact repo-relative path (no glob, no backslash, no leading /, no . or .. or empty segment).`
2. Scope. The entry is refused unless it starts with `packages/db/` or `packages/auth/`, trailing slash included, so
   `packages/dbx/src/x.ts` is refused. Message: `layers.json dynamicExecuteExempt: <e> is outside packages/db/ and packages/auth/.`

`packages/db/../ledger/src/x.ts` fails rule 1. A path that does not exist is the config test's red (§1), not a generator throw.

## Addendum 2: the L-2 pin's pg-pool identity (replaces §3's `createRequire` sentence)

The layer lint refuses `createRequire` (node:module, POLY-140), and `pg-pool` is not a packages/db dependency. So the identity check
is: `const PgPool = Object.getPrototypeOf(pg.Pool)`. `PgPool.name` is `'Pool'`, `typeof PgPool.prototype._release` is `'function'`, and
the pool under test is `instanceof PgPool`. That is the class `pg` itself loads, the same one production gets. A source scan of the
test file refuses `vi.mock(`, `vi.doMock(` and `vi.hoisted(`. The rest of §3 stands, the no-err control included.
