# POLY-188 seceng ruling (F8, F3, F11, L-2 pin), reissued whole

This text replaces the ruling at 790c110fd and its two addenda. It holds them, corrects one count (5 sites, not 6), and adds F11's
anchor in a form that passes UPDATE's SET clause (§3).

Measurements ran on the actual rule's helpers (`stripComments` from `scripts/layers/sql-text.mjs`, `foldSql`/`sqlText` copied line
for line from `scripts/layers/plugin.mjs`) and on the real `poly/no-session-set` through ESLint's `Linter`. They covered every
lint-scope source file: 726 files across all `layers.json` packages, each in the mode `generate.mjs` sets, with `migrate.ts`
(sessionSetExempt) left out. Planted strings were reported as predicted before each tree run. The probe stays in the session
scratchpad. No container suite was run.

Summary: **F8 refuses 9 forms, read at 12 statement starts, with 3 permitted forms. Of the 726 files checked, 5 existing sites are
refused, all in 2 named files, which are exempted from that one check only. F3 folds (56 existing `+` expressions, 0 new
refusals). F11 adds a slot anchor for unambiguous session forms only (0 tree refusals; W2's pass row and UPDATE's SET clause
pass).** No risk is accepted, so nothing goes to the Principal.

## 1. F8: dynamic EXECUTE in `poly/no-session-set`, both modes

**Text tested.** It is the same text the SET checks get: mode `all` tests each literal and template, plus the fold (§2). Mode `sql`
tests the folded SQL argument. Comments are stripped first (`stripComments`). A template slot is U+0000.

**Where EXECUTE is read: at a statement start only.** That is where PL/pgSQL and SQL accept it. Ruled anchors (12), case-insensitive,
each followed by `\s*EXECUTE\b`: start of text, `;`, a template slot, `BEGIN`, `THEN`, `ELSE`, `LOOP`, `DO`, an opening dollar tag
(`$$` or `$tag$`), and the three non-statement places PL/pgSQL runs a dynamic string: `IN` (`FOR r IN EXECUTE`), `QUERY`
(`RETURN QUERY EXECUTE`) and `FOR` (`OPEN c FOR EXECUTE`). `IN`, `QUERY` and `FOR` matter: a cursor runs
`SELECT set_config('role', …, false)` built by `format()`. The slot matters: `` `BEGIN ${x}EXECUTE format(…)` `` is otherwise unread.
*Why not unanchored, as the file check is:* measured, the bare word refuses 28 sites in packages/db and packages/auth, and 24 of them
are prose ("execute is never called", the check id `dynamic-execute`, a TS literal type). The anchored form refuses no prose.

**Permitted (3), exactly the file check's:** `EXECUTE ON`. `EXECUTE FUNCTION|PROCEDURE` with an optionally qualified name and `(`.
`EXECUTE '…'` holding one plain literal (`''` an escape, **no slot inside**), then `\s*;`.

**Refused (9 forms), each a test row in both modes:**
1. `EXECUTE format('SET search_path TO evil')`, and `pg_catalog.format(…)`
2. a string concatenated in the SQL: `EXECUTE 'SE' || 'T ROLE x';`
3. a parenthesised string: `EXECUTE ('SET ROLE x');`
4. a variable or a prepared name: `EXECUTE v_sql;`, `EXECUTE stmt`
5. a prefixed or dollar-quoted literal: `EXECUTE E'\x53ET ROLE x';` (a backslash escape the SET check can't read) and `EXECUTE $q$SELECT 1$q$;`
6. a literal not closed by `;`: `USING`, `INTO`, or `|| x`
7. two adjacent literals: `EXECUTE 'SE'` newline `'T ROLE x';`
8. a literal holding a template slot: `` `DO $$ BEGIN EXECUTE '${s}'; END $$` ``
9. EXECUTE with nothing readable after it (end of text): `'DO $$ BEGIN EXECUTE ' + q` in mode `all`, where each literal is also read alone

Plus a lower-case and a mixed-case row. One row per anchor (12), each with form 1. One row with a comment between the anchor and
EXECUTE (`BEGIN /* c */ EXECUTE format(…)`).

**Must pass (zero reports):** `DO $$ BEGIN EXECUTE 'SELECT 1'; END $$`, the same with `''x''`, `GRANT EXECUTE ON FUNCTION f() TO r`,
`FOR EACH ROW EXECUTE FUNCTION f()`, `EXECUTE PROCEDURE app.f()`, `'the query failed to execute'`, `'dynamic-execute'`,
`-- EXECUTE format(…)` inside a comment, and in mode `sql` a non-SQL string `'EXECUTE format(x)'` (not a SQL argument).

**Existing pass row that changes.** `tests/layers/poly-131-lint.test.ts:119`, "F2: EXECUTE of a prepared name" (`EXECUTE stmt`), is
now refused as form 4. It moves to the refused rows. A prepared statement's text sits in its PREPARE, which the SET checks read,
so refusing the EXECUTE costs nothing: the tree has none.

**Refusal text (exact):** `Dynamic EXECUTE is refused (SECURITY A-39): an EXECUTE must take one plain '…' literal followed by ;, so this lint can read the statement.`
It is reported in addition to the SET checks, not in an else branch. One node can carry both this report and a SET report, so
tests assert the message is present, and for pass rows that there are no reports. The two existing texts stay as they are.

**Existing sites (726 files): 5 refused, in 2 files, 0 in mode `sql` packages.**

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
`[2, { mode: 'all', dynamicExecute: false }]`. I rule this over rewriting the strings with `['EXE','CUTE'].join('')`: a dodge built at
run time in product code can't be seen, and an exemption can be seen and tested. No other legitimate code is refused. `.sql`
migrations aren't in lint scope (the file check covers them), and `tests/` gets no `no-session-set` block.

**Refused exempt entries.** `generate.mjs` checks each entry in this order and throws the first message that applies. `<e>` is
`JSON.stringify(entry)`.
1. Form. Refused if it is not a non-empty string, or holds a glob character (`*?[]{}!`), a backslash, a leading `/`, a `.` or `..`
   segment (a `./` prefix included) or an empty segment (`//`). Message:
   `layers.json dynamicExecuteExempt: <e> is not an exact repo-relative path (no glob, no backslash, no leading /, no . or .. or empty segment).`
2. Scope. Refused unless it starts with `packages/db/` or `packages/auth/`, trailing slash included, so `packages/dbx/src/x.ts` is
   refused. Message: `layers.json dynamicExecuteExempt: <e> is outside packages/db/ and packages/auth/.`

A path that does not exist is the config test's red, not a generator throw.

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
is refused when its last literal holds a SET at a statement start.

## 3. F11: a template slot before a session SET

Mechanism: a slot can be any text, a `;` or an `UPDATE t` alike, so `${x} SET …` is ambiguous. Kysely interpolates `sql.raw`,
`sql.lit` and identifiers as raw text. Measured: `` sql`${x}SET search_path TO evil` ``, the same in `sql.raw(…)` and in a mode-`all`
template each pass today. Anchoring every SET on the slot refuses W2's pass row `db.query(prefix + ' SET x = 1')` and every
`` sql`UPDATE ${tbl} SET x = 1` ``, so that form is not ruled.

**Ruled form:** a second alternative in `SESSION_SET`, a slot then `\s*` then one of:
- `RESET\s+\S`
- `SET\s+` and a session keyword: `ROLE`, `SESSION`, `LOCAL\s+(?:ROLE|SESSION)`, `SCHEMA`, `NAMES`, `TIME\s+ZONE`, `SEED`, or
  `XML\s+OPTION`. The keyword is followed by `\b` and not by `\s*=`.
- `SET\s+` and a name (plain `[A-Za-z_][A-Za-z0-9_$]*` or `"…"` with `""` an escape, dotted parts allowed), then `\s+TO\b`.

Probed regex (the builder may restate it in an equal form):
`|\u0000\s*(RESET\s+\S|SET\s+(?:(?:ROLE|SESSION|LOCAL\s+(?:ROLE|SESSION)|SCHEMA|NAMES|TIME\s+ZONE|SEED|XML\s+OPTION)\b(?!\s*=)|(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+")(?:\s*\.\s*(?:[A-Za-z_][A-Za-z0-9_$]*|"(?:[^"]|"")+"))*\s+TO)\b)`

**Measured, in mode `sql`, and in mode `all` where it applies:**
- (a) The 3 F11 plants are refused.
- Also refused: `${x} SET "search_path" TO evil`, `${x} SET my.opt TO 1`, `${x} SET SCHEMA 'e'`, `${x} SET TIME ZONE 'UTC'`,
  `${x} RESET ALL`, `${x} SET LOCAL ROLE r` and `${x} SET ROLE poly_owner`.
- (b) W2's row `db.query(prefix + ' SET x = 1')` passes in mode `sql` (its mode). It is unchanged and stays a pass row.
- (c) These pass in both modes: `UPDATE ${tbl} SET x = 1, y = ${v}`, `SET total = 1`, `SET (a, b) = (1, 2)`, `SET "to" = 1`,
  `SET schema_name = 1, tozone = 2`, `SET roles = 1, sessions = 2`, `SET role = ${r}`, `SET session = 1`, and
  `${x} SET LOCAL search_path TO a` (transaction-scoped).
- (d) The tree: 0 refusals over the 726 files.

All of the above are test rows. Message: the existing session-SET text.

**What it still cannot read:** a slot followed by `SET name = value` (for example `${x} SET search_path = evil`, or
`${x} SET role = 'poly_owner'`) is the same text as an UPDATE's SET clause. It is a statement built at run time, the limit SECURITY
4.3 already states, with C-87 standing in. This is no new acceptance. It names the case the existing limit covers.

## 4. L-2 pin: a real `pg.Pool` over a stub `Client`

Location: a new unit file in `packages/db/src/` (`pg-pool-contract.test.ts`), with no database. It imports `pg` the way `pool.ts`
does (`import pg from 'pg'`) and builds `new pg.Pool({ Client: Stub, idleTimeoutMillis: 0 })`, which is the production `Client:`
seam. The stub counts constructions, `connect(cb)` sets `_queryable = true` and calls back on the next tick, `end(cb)` counts calls
and calls back, and `on` and `removeListener` exist.

**Identity:** `const PgPool = Object.getPrototypeOf(pg.Pool)`. `PgPool.name` is `'Pool'`, `typeof PgPool.prototype._release` is
`'function'`, and the pool under test is `instanceof PgPool`, the class `pg` itself loads. `createRequire` is refused by the layer
lint (POLY-140), and `pg-pool` is not a packages/db dependency. A source scan of the test file refuses `vi.mock(`, `vi.doMock(` and
`vi.hoisted(`.

Must show, in one test: after `connect()`, `totalCount` 1. After `client.release(new Error('rollback failed'))`, `totalCount` 0 at
once, the stub's `end` was called exactly once, the pool emitted `remove` with that client, and it emitted no `error`. The next
`connect()` constructs a second stub and returns an object that is not the first one.

**The control is required (what makes a wrong build pass without it).** pg-pool removes a client on `!client._queryable`,
`client._ending`, `this.ending` or `maxUses` reached, whatever `err` is. A stub with no `_queryable`, a pool that is ending, or
`maxUses: 1` passes the err test even if pg-pool ignored `err`. So a second test, with the same stub, calls `release()` with no
argument. `totalCount` stays 1, `idleCount` is 1, `end` is not called, and the next `connect()` returns the same client. The err test
must not set `maxUses` and must not call `pool.end()` before its assertions. Red proof: a local patch of the err branch out of
`_release`'s condition, shown red, then reverted. The patch is never committed.

## 5. SECURITY 4.3

Seceng edits the section at the build review, against the build sha. "What the session-SET rule cannot read" loses the `+` sentence
and the `EXECUTE format(…)` sentence. The session-SET bullet gains the dynamic-EXECUTE refusal, its exemption and the slot anchor's
forms. The remaining limit is the slot followed by `name = value` (§3), backed by C-87.
