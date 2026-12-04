# POLY-131 architect review (POLY-131b), before the build

Tree read at c7314bc7. Every claim below is read from the source unless tagged (unmeasured). No container suite was run.

## 1. N3: where `configure` lives

**Today.** `packages/db/src/index.ts:3` exports `configure`, `close` and `PoolConfig`. Every package that declares `db` (layers 1 to 5: auth, tenancy, import, refdata, ledger, securities, posting, reports, tax, portfolio) can call `configure` and point the next pool at other credentials. `close` is a second lever: it resets the config to `{}`, so the next pool reads `process.env`, and it ends every pool. `close` is also exported by `db/auth` (`auth.ts:7`, imported by packages/auth, layer 1) and by `db/operator` (`operator.ts:3`).

**No production caller uses any of these.** The apps reach the pools only through `db/startup` (`configureAuthPool`, `closePools`, `onConnectionLost`). Every `configure` and `close` caller is a test: `packages/db/src/{extended-client,pool-errors}.test.ts` (import pool.ts directly, fine as is) and the tests/db files, which import `packages/db/src/index.ts` by path (battery, wrappers, tenancy, identity-marker, second-step-reset, worker-mail-jobs, bench/marker-measure, helpers/web-api, helpers/e2e-auth, helpers/auth, plus every `e.dbm.configure` caller that gets `dbm` from helpers/auth). backend-lead's inventory has the full list.

**Ruling.**
- R1. `db/startup` re-exports `configure` and `close` (keep `closePools` as it is) and `type PoolConfig`. It already imports both from pool.ts.
- R2. The index stops exporting `configure`, `close` and `PoolConfig`. `db/auth` and `db/operator` stop exporting `close`. `db/auth` keeps `authPool`: the routing pool needs it (ARCH §2.1, §3.1c).
- R3. The test callers import `configure`/`close` from `packages/db/src/startup.ts`, not pool.ts, so they use the surface the apps use. After `vi.resetModules()`, startup.ts and index.ts share one pool.ts instance in the registry, so configuring through startup and running `withSession` from the index still hit the same pools. Where a test calls `auth.close()` or `operator.close()` (battery's `afterAll` uses `auth?.close?.()`: optional chaining will silently do nothing once the export is gone), switch it to startup's `close`.
- R4. What holds it there:
  - (a) **layers.json already does the boundary.** `db/startup` is in the allow list of web, auth-app and worker only; the generated `@poly/*/*` pattern refuses it everywhere else, and `poly/no-relative-cross-package` refuses a path import of `packages/db/src/pool.ts`. No change to layers.json or generate.mjs is needed. Add one tests/layers assertion that every package whose allow list names `db/startup` has a `dir` under `apps/`, so a later allow edit cannot quietly hand it to a library package.
  - (b) **A surface test in tests/layers** (runtime, no database): import each db entry that a non-app may load, which is `packages/db/src/index.ts` and `auth.ts` (and `operator.ts`, `jobs.ts` for completeness), and assert that no export value, nor any own property one level down of an exported object, is `===` to pool.ts's `configure` or `close`. Comparing by identity, not by name, catches an alias.
  - (c) **The tsc probe** `tests/layers/tsc/db-index.ts` gains: `'configure' | 'close' | 'PoolConfig'` are not keys of `typeof import('@poly/db')`.
  - (d) A positive case: `startup.ts` exports `configure` and `close`, and they are the pool.ts functions by identity.
  - A `confined` entry for pool.ts in layers.json is not the right tool: index.ts reaches pool.ts through context.ts, so confining the file says nothing about which names the index re-exports.

## 2. S4, S6 and the HTML-injection lint: where the fixes go

**S4 and S6 belong in `scripts/layers/plugin.mjs`, in `noSessionSet`.** Build one small SQL lexer in plugin.mjs (or a sibling `scripts/layers/sql-text.mjs` that plugin.mjs imports) and use it twice: to strip comments (S6) and to split `set_config(...)` arguments at depth 0 (S4). The lexer knows: `'...'` with `''`; `E'...'` with backslash escapes; `$tag$...$tag$`, where the tag is empty or an identifier that does not start with a digit (`$1` is a parameter, not a quote); `"..."` with `""`; `--` to end of line; `/* */`. The template SLOT character (U+0000) is an opaque character, never a quote or a comma. The set_config splitter must skip quoted spans, so `set_config('a', ')', true)` and `set_config('a', 'x,y', false)` split correctly. Block comments nest, as in Postgres, in both implementations: a lexer that ends at the first `*/` can expose a quote that then swallows a later statement, so it hides a SET (seceng LX-6, measured).

**L-1 is the same lexer in TypeScript** (`stripComments` in `packages/db/src/migrations-check.ts`). The plugin cannot import packages/db source without coupling the lint config to a product package, and packages/db cannot import scripts/ (no-relative-cross-package). So two implementations, held together by one shared case table in tests/layers that runs both strippers over the same inputs and expects the same output. For a dollar-quoted body, the closing tag is found first (Postgres ends the body at the first `$tag$`, whatever is inside), then the body text is stripped by a recursive call bounded to the body, and kept, so the body is still scanned (fail closed) and a comment inside it is still removed.

**The HTML-injection lint needs a custom rule, not more selectors.** `no-restricted-syntax` selectors cannot fold `'inner' + 'HTML'` or a template key. Add `poly/no-html-sink` to plugin.mjs, with the sink and call names passed from generate.mjs (`HTML_SINKS`, `HTML_CALLS`) and a constant folder for Literal, an expression-free TemplateLiteral and `+` chains of those (reuse the `staticValue`/`computedPrefix` shape). Turn it on in the `poly/layers` block (every package and app source file, `.ts` and `.svelte`) and keep it on in `poly/svelte`. Keep only the `bind:innerHTML` selector in the svelte block's `no-restricted-syntax`: it needs the svelte parser. The `document` object match becomes: the identifier `document`, or a non-computed or static `document` member of `window`, `globalThis` or `self`. A computed key that is not statically foldable (`el[k] = v`) cannot be refused without refusing every map write: that is the "gap with seceng's reason" case, not mine to rule.

**Format nit.** `const GLOBALS =Object` in generate.mjs:31.

## 3. L-1 and L-2 against ARCH's contracts

- **L-1** changes no contract. ARCH §6.2 ("Ownership") describes what the file check refuses; the fix makes it see what it already claims to see.
- **L-2 is not in the migration runner.** The runner (`migrate.ts`) uses one `pg.Client`, never a pool, and calls `client.end()` in `finally`; there is no release path. The finding (POLY-83 seceng L-2) is in `context.ts` `inTransaction`, lines 186 to 192, which already releases the client with an Error when ROLLBACK fails (done in POLY-83 at 00f3e87). What is missing is "reports both errors" and a test.
- **The contract to keep:** the error the caller receives is the original error object, unchanged (same identity, same `name`, `code` and class), because `respond.ts` and the wrappers' callers branch on `NoLiveSession`, `IdentityMarkerLost`, `TransactionAborted` and SQLSTATE codes. Do not wrap it in an AggregateError or a new class. Pass the real ROLLBACK error to `client.release(rollbackErr)` instead of the synthetic one, and report it through the existing lost-connection channel (`tell` in pool.ts: pool name, error type and SQLSTATE only). Never log the pg error object: `err.client` holds the password and `detail` quotes values (pool.ts comment, POLY-160 R5). Whether to also hang the ROLLBACK error on the original (a non-enumerable property) is seceng's call; it must not be serialised by any logger.

## 4. ARCH edits I would make (not made yet)

1. §2.1, the restrictions bullet (line 83): add that the pool settings (`configure`, `close`) are on `db/startup`, which only the three apps import, and that neither the index, `db/auth` nor `db/operator` exports them. Restate the set_config rule as "`set_config` unless its third argument is the literal `true`" (it now reads `set_config(…, false)`), and add: comments are found as SQL finds them, so `--` or `/*` inside a string, quoted identifier or dollar-quoted body is not a comment.
2. §2.1, the "Lint" bullet (line 92): add that the HTML-injection forms (SECURITY C-41) are refused in every package and app source file, `.ts` and `.svelte` alike.
3. §6.2 "Ownership" (line 1088): add the same comment rule for the file check, including `E'…'` strings and that a dollar-quoted body's own comments are removed and the rest of the body is read.
4. §3.3 "Pool safety": add that a backend whose ROLLBACK fails is destroyed, not returned to the pool, and the caller gets the original error.

## 5. Assertions that would pass a wrong build (for qa)

**N3**
- "the index has no export named `configure`": passes `export { configure as setup }` or `export const pools = { configure }`. Compare by identity (R4b).
- Checking `configure` only: passes with `close` left on the index or on `db/auth`.
- Checking the index only: passes with `configure` added to `db/auth` or `db/operator`.
- A tests/db file that still imports index.ts and calls `configure` would fail typecheck, but `as any` imports (second-step-reset, worker-mail-jobs, helpers/auth) hide it until run time; battery's `auth?.close?.()` hides it entirely. qa should check those callers moved, not only that tests pass.

**S4**
- Only `coalesce(x, '')`: also need `set_config('a', ')', true)` and `set_config('a', 'x,y', false)` (quote inside the arguments), and a fail case where a nested call holds the `true`: `set_config('a', f(x, y, true))` has two top-level arguments and must fail. A splitter that takes the last argument at any depth passes the first fixture and this one too.
- A non-literal third argument from a template expression (`${b}`) must fail.
- Positive pin: `context.ts:251` (`set_config($1, $2, true), set_config($3, $4, true)`) and `:288` still pass.

**S6 and L-1**
- A fixture where the hidden statement sits on the same line after the quote: `'--'; SET ROLE x` and `$q$--$q$; SET ROLE x`. A fixture with a newline before `SET` passes even the old stripper.
- Block-comment form: `$x$/*$x$; SET ROLE poly_authz;` (seceng's L-1 reproduction) and `"a/*b"; SET ...`.
- `$1` is not a dollar quote: `SELECT $1, $2; SET ROLE x` must still fail. A lexer that takes `$1, $` as a tag hides it.
- `E'\'--'; SET LOCAL ROLE poly_app; --'` must fail in both. Neither lexer handles backslash escapes today: in Postgres the statement runs; the old strippers hide it (read from the code, unmeasured against a server).
- The body is still scanned: `$$ SET ROLE poly_app; $$` must still fail (a lexer that drops dollar bodies passes every "hidden after comment" fixture).
- A comment inside a body is still removed: `$$ -- SET ROLE poly_app $$` passes (a lexer that keeps bodies verbatim, comments included, passes every fail fixture and then breaks on real migrations).
- Positive: `checkFolder` on the real migrations folder returns no problems after the change; the lint is clean on the real tree.
- One shared table drives both strippers; separate hand-written fixtures let the two drift.

**HTML-injection lint**
- `.svelte` fixtures only: each form needs a `.ts` fixture as well.
- `.ts` fixtures only: a second `no-restricted-syntax` block replaces the first one whole for a file both match (flat config), so the `.svelte` fixtures for every form, `bind:innerHTML` included, must stay red.
- `el['inner' + 'HTML'] = x`, ``el[`innerHTML`] = x``, `Object.assign(el, { innerHTML: x })`, `Object.assign(el, { ['inner' + 'HTML']: x })`, `window.document.write(x)`, `globalThis.document.write(x)` each red.
- Positive: reading `el.outerHTML` passes (apps/web/tests/e2e/second-step-held-page.spec.ts:68 does it), `Object.assign(new Error(...), { code })` passes (apps/auth/src/main.ts:37, apps/web/src/main.ts:18), and an `obj[k] = v` map write passes unless seceng rules otherwise.

**L-2**
- "the client is released with an error": already true at c7314bc7, so it is not red. Red needs: the original error reaches the caller by identity, the ROLLBACK error is the one passed to `release`, the backend pid is not handed out again by the pool, and the lost-connection callback receives the ROLLBACK error's type and SQLSTATE, with no message text.
- A test that throws from `fn` without making ROLLBACK fail tests the success path of ROLLBACK.

## 6. Standing guards these changes may trip

- `tests/layers/tsc/db-index.ts` compiles against the index's keys: adding the new `Expect` lines is the intended change.
- `tests/db/auth-new-user-step.test.ts` condition 14 imports the index and `db/auth` and walks their exports: unaffected by removals.
- `tests/layers/structure.test.ts:90` imports `@poly/db` from ui's directory to show it does not resolve: unaffected.
- `packages/db/src/pg-seam-scan.test.ts` pins which files construct a pool: unaffected (nothing new constructs one).
- The `poly/no-session-set` rule in mode `all` reads every string in packages/db, packages/auth and now also inner text of quoted spans: `migrations-check.ts:55` (`' $1 '`) and the regex literals in migrations-check.ts and migrate.ts are strings it reads. A regex literal is not a string Literal for ESLint, but the `.replace` replacement strings are; run the lint on the real tree before the build is called green.
- `tests/ci/changes.test.ts:207` classifies `packages/db/src/pool.ts` changes: R1 to R3 do not touch pool.ts, so no change there.

## Addendum 1: rulings on the inventory (8a12940e) and points against security-conditions.md (99904003)

- **Scanner: two copies, one shared fixture set.** No shared module: `scripts/layers` is outside the package graph and must not reach into `packages/db/src`, and a lint-only package under `packages/` would add a layer-0 package for one function. The lint copy lives in `scripts/layers/sql-text.mjs` (imported by plugin.mjs alone); the file-check copy stays in `migrations-check.ts` (export `stripComments` for the test). One case table, `tests/layers/fixtures/sql-lexer-cases.json` (input, expected stripped text), is read by a test in tests/layers that drives both copies, so a case added once binds both (seceng LX-9 asks for the same shape).
- **Dollar bodies:** the body's own comments are stripped by the same lexer run on the body alone, not kept (kept comments would trip real migrations that comment inside a function body).
- **N3 test imports:** tests/db files and helpers import `configure` and `close` from `packages/db/src/startup.ts`. packages/db's own colocated tests may keep importing `./pool.ts`. Not pool.ts from tests/db: tests should exercise the apps' surface.
- **L-2:** the inventory's `AggregateError` option is out (seceng L2-2 refuses it too). Tighter than L2-2: the thrown value is the original object by identity, not a new instance of the same class; nothing is added to it (no property, no `cause`); the ROLLBACK error goes to `release()` and the sanitised lost-connection channel only. The inventory's `startup.ts:63` finding is in scope: `schemaStatus` releases with the ROLLBACK error when ROLLBACK fails. Logging follows seceng L2-3 (declared fields only).
- **HTML lint:** one custom rule `poly/no-html-sink` in plugin.mjs for every form and every extension, not widened selectors: constant folding needs a rule (the inventory says so for two of the forms), and one rule avoids the flat-config replacement trap that seceng flags. Only the `bind:innerHTML` selector stays in the svelte block.
- **No conflict with seceng** on N3-1 to N3-4. N3-5 (app and worker pool seatbelts) fits the design; it is the lead's scope call. My extra: `close` comes off `db/auth` and `db/operator` too (§1 R2), which security-conditions.md does not mention.

## Build review (9ff035e0; qa tests at d5678fde)

Read the four build commits and qa's tests; no container suite. One measurement: a throwaway node script (scratchpad, not committed) called `stripComments` in `scripts/layers/sql-text.mjs` on a dollar body whose tag is 5000 characters long.

| # | Finding | Verdict |
|---|---|---|
| B1 | **A long dollar tag hides a statement.** Both copies call `TAG.exec(sql.slice(i, i + 4096))`: a tag that does not end within the 4096-character slice is not seen as a quote, so its `$` is an ordinary character. A `--` inside the body then strips to end of line, past the real closing tag. Measured on the lint copy: `SELECT $<5000 a>$ -- $<5000 a>$; SET ROLE evil;` comes back without the SET, while the same input with `$q$` keeps it. The file-check copy has the same code, `DOLLAR_TAG.exec(sql.slice(i, i + 4096))` at migrations-check.ts:75; it was not run because this worktree has no node_modules. That Postgres accepts a tag that long is (unmeasured); its lexer rule has no length bound. This breaks the module's own rule, "removes only text Postgres treats as a comment". Fix in both copies: a sticky regex at `i` with no slice, plus one table row with a tag over 4096 characters. Seceng rules on severity. | **blocks** (fix is small) |
| B2 | **The kind-to-pool map in context.ts.** `POOL_OF_KIND` is typed `Record<string, PoolName>` with a fallback to `'app'`, so a seventh wrapper kind added later is reported as the app pool with no compile error. Only the auth kind's label is tested (rollback-failure.test.ts:115), so a wrong entry, such as withSession labelled worker, passes. Should be `Record<Kind, PoolName>` with no fallback, or each call site passes the pool name next to `getPool`, so the two cannot disagree. The `const` also sits between two import lines. Only the label of a report is at stake, not which connection is destroyed. | does not block; fix if the builder touches context.ts again |
| B3 | **"Reported once" can be zero.** `tell` reports at most once per pool every 10 s (`BOUND_MS`) and once per client. A ROLLBACK failure within 10 s of another loss on the same pool is not reported. That matches the channel's present behaviour, and the ARCH edit will say "at most once" rather than "once". | does not block |
| B4 | **The seatbelt reads as "not reachable".** `schemaStatus` turns a refused pool (`AppPoolRefused`, `WorkerPoolRefused`) into `unreachable`, so a web or worker started with the wrong `DATABASE_USER` exits with "the database is not reachable". The staging and prod compose files set the right users (staging.yml:51/125, prod.yml:55/129), so this affects only an operator's diagnosis. `assertSchemaNotBehind` could rethrow a `*PoolRefused` as it is; `schemaStatus` keeps its never-throws contract for the probe. | does not block |
| B5 | **The PoolConfig line of the tsc probe tests nothing.** `keyof typeof db` lists value exports only, so `'PoolConfig'` in the `Extract` can never match, and `export type { PoolConfig }` on the index would still compile. A type is not a lever, so only the claim matters: fix it, e.g. `// @ts-expect-error` on `import type { PoolConfig } from '@poly/db'`, or drop `PoolConfig` from the line. | does not block |

**Holds as ruled.**
- N3: the index, `db/auth` and `db/operator` no longer export `configure` or `close`, and `db/startup` exports them by identity. `n3-surface.test.ts` compares by identity over index, auth, operator, jobs and migrate, one level deep, and shows the check catching an alias and a wrapper. It asserts that every package allowing `db/startup` or `db/migrate` lives under `apps/`, and it scans tests/db for leftover calls through the index. The 37-db-startup fixtures cover static, dynamic and relative imports. layers.json is unchanged, as ruled.
- N3-5: the compose files and the tests/db callers configure the matching users. Neither the worker nor apps/auth reaches `appPool`.
- Lexer: the two copies are bound by the case table, by an assertion that both strippers give byte-for-byte equal output on every row, by each copy's own outcome (lint refusal and message; check names and detail), and by positives on the real migrations folder and the real db sources. Nesting, E-strings, `$1`, unterminated literals and the slot character are each in the table. Nothing else binds them, which is what was ruled; B1 shows the table needs a row at the edge of every bound in the code.
- S4: an argument list that does not close, or does not hold exactly three arguments, is refused (fail closed).
- HTML sink: one rule in both blocks; `bind:innerHTML` keeps its selector. Reading `outerHTML` and `Object.assign(new Error(…), { code })` pass.
- L-2: the original error is thrown by identity and gains no property, `cause` or symbol. `release` gets the raw ROLLBACK error, and `startup.ts` gets the same fix. The tests cover every section 5 item for L-2, frozen and primitive throws included.
- Contracts: none of the ARCH contracts named in section 3 is broken.

### Re-review at af3e0279 (changes since 9ff035e0 only)

| # | State |
|---|---|
| B1 | **Fixed.** The tag is matched in place by a sticky regex (`matchTag`) at all three sites: the lint copy's `stripComments` and `callArguments`, and the file check's `stripComments`. No fixed window or numeric bound is left in either copy (grep for `4096` and for `slice(i, i +`). Re-measured on the lint copy: a 5000-character tag now keeps the SET. sql-lexer.test.ts runs both copies on tags of 4094 to 20000 characters. |
| B2 | **Fixed.** `Record<Kind, PoolName>`, no fallback; the `const` sits below the imports and the `Kind` type. |
| B3 | Unchanged, as ruled; the ARCH text says "at most once". |
| B4 | **Fixed.** `assertSchemaNotBehind` calls the role's pool getter first, so a `*PoolRefused` propagates unchanged; `schemaStatus` still never throws and still reports `unreachable`. pool-seatbelts.test.ts shows both for app and worker. The auth role takes the same line (`authPool` throws `AuthPoolRefused`) but has no case of its own; non-blocking. |
| B5 | **Fixed.** db-index.ts imports `PoolConfig`, `configure` and `close` from the index under `@ts-expect-error`, so a re-export of any of them makes the probe fail to compile. |

seceng's F1 (a carriage return ends a line comment) touches both copies alike. The lexer's other changes (`￿` written as an escape) agree across the copies. **Nothing in this review blocks.**
