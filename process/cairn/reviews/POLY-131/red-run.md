# POLY-131 red run (qa-engineer, POLY-131c)

Run on c7314bc7 sources (the branch tip carries no build commit). Command per batch below. A test that already passes on the
old code is a pin: it is listed, and shown red against a mutant once the build exists.

## Seams the tests name (the builder implements these; a different name needs my word)

- Lint lexer: `scripts/layers/sql-text.mjs` exports `stripComments(text)`.
- File-check lexer: `packages/db/src/migrations-check.ts` exports `stripComments(sql)`; `checkSql` gains the check name
  `standard-conforming-strings` (LX-3; any mention outside comments; detail mentions `standard_conforming_strings`). The lint
  (seceng ruling R6) refuses the name only where it is set (after SET / SET LOCAL / SET SESSION / ALTER ... SET, or as
  set_config's first argument); the message names it. Prose or a read of the name passes the lint, and the file check refuses it.
- Stripped text, byte for byte, both copies: a comment becomes exactly one space (a line comment keeps its newline); a dollar
  body is stripped by the same lexer bounded to the body; an unterminated literal or dollar body keeps the rest verbatim.
- Lint refusals keep the message `Session-level SET is refused ...`. The HTML rule is `poly/no-html-sink`; its message
  contains `C-41`.
- N3 and L-2 seams follow in their batches.

## Batch 1: S4, S6, L-1, W1, W2, W3, HTML sinks (tests/layers)

Files: `tests/layers/sql-lexer.test.ts` + `fixtures/sql-lexer-cases.json` (46 rows, tags LX-1 to LX-9, positives),
`tests/layers/poly-131-lint.test.ts`.
Run: `npx vitest run tests/layers/<file> --exclude '.claude/**'`.

## Batch 2: N3, N3-5, L-2 (no container)

Files: `tests/layers/n3-surface.test.ts`, `tests/layers/tsc/db-index.ts` (new `NoConfigure` line, compile fails today),
`tests/layers/fixtures/37-db-startup/` (7 lint fixtures; all pass today: pins, shown red against a mutant after the build),
`packages/db/src/pool-seatbelts.test.ts`, `packages/db/src/rollback-failure.test.ts`.
Run: `npx vitest run <file> --exclude '.claude/**'`.
Red today: n3-surface 7 of 15 (surface identity on index, db/auth, db/operator; startup identity; tsc probe; the caller scan, which
lists 10 tests/db files); pool-seatbelts all refusals; rollback-failure 5 of 13.

Seams named:
- `db/startup` exports `configure`, `close`, `type PoolConfig` (the pool.ts functions by identity). The caller scan fails while any
  tests/ apps/ packages/ file names `configure` or `close` on a binding it got from the index, db/auth or db/operator.
- N3-5: `appPool()` throws `AppPoolRefused` (name) with message `the app pool requires DATABASE_USER=poly_app`;
  `workerPool()` throws `WorkerPoolRefused`, `the worker pool requires DATABASE_USER=poly_worker`. Same shape as AuthPoolRefused.
  If a test or config uses another user for those pools, stop and tell the lead (the lead's rule).
- L-2 (the lead's final form): nothing is added to the original error (no `cause`, no named property); the caller gets it by
  identity, also when it is frozen or a primitive. `client.release(rollbackError)` with the raw error (an undefined argument counts
  as none on success). The lost-connection callback gets one `{ pool, type, code }` per failed ROLLBACK, for `withContextFreeTx`
  pool `auth`, for `schemaStatus('app')` pool `app`. The backend-not-reused check is `release(err)` with the raw error (pg-pool
  destroys on a truthy argument); a pid-level check needs a container and is not in this batch.

## Checked against a scratch reference (not committed) and mutants

A throwaway reference build (lexer in both copies, S4 splitter, W1 to W3, `poly/no-html-sink`, L-2, N3 surface) took every test
above to green except the N3 caller scan (the tests/db moves) and the lint-clean check on the real db sources (finding 2 below,
the reference's own message string); it was then reverted. The table lost three wrong expectations on the way (a dollar body's own `--` and `/*` are stripped too, so
`$x$--$x$` strips to `$x$ $x$`) and gained a row (`$1$` is no tag).

Mutants shown red (each by a named test): lexer (non-nesting block comments, no E escapes, E after an identifier char, digit tags,
dollar after an identifier char, body kept verbatim, body dropped, no dollar quotes, no quoted identifiers, line comment not one
space, unterminated dollar body dropped or stripped, unterminated block comment kept); S4 (argument count unchecked, true at any
depth, unbalanced call passes); W1 (each of BEGIN, THEN, ELSE, LOOP removed; no word boundary); W2 (off; non-literal part
dropped); W3 (off; case-sensitive); HTML (no key visitor, no string visitor, no `+` fold, no `.concat` fold, no `window.` path, no
alias rule, no `srcdoc`, member-assign only for one name, a read flagged); L-2 (release gets a made-up error, enumerable pg error on
the original, a wrapped error); N3 (an alias `setup` on the index).
Not shown red: the 37-db-startup fixtures (they ride the existing allow-list and relative-import rules; no mutant of
layers.json was run) and the S4 case "inner call of a nested pair".

## Findings for the lead

1. The two lint hits on existing code that the reference build showed (migrations-check.test.ts line 30, and the check's message
   naming the setting) are now ruled (seceng bb476dec, lead 167b19c9). `sql-lexer.test.ts` "the real db sources are clean" now also
   lints `packages/db/src/migrations-check.test.ts`, so it stays red until those fixtures move to `.sql` files.
2. After the lead's final L-2 form the earlier `rollbackFailure` property tests were replaced by a "nothing is added" test.
3. Per the lead's form, the changed existing pins (the nine `24-svelte-html` fixtures whose expected rule name changed, and the
   moved migrations-check fixtures) are reviewed as-was against as-now at the gate.

## Closed on 9ff035e0: the guards not shown red before

Mutants applied to the built tree one at a time and reverted; each went red by the named test.
- L-2 (rollback-failure.test.ts, 13 green on 9ff035e0): property added to the original; `cause` added; release given a synthetic
  error; client released healthy (context.ts and startup.ts); original wrapped; channel not told; channel given the message.
- 37-db-startup / N3 allow list: ledger allowed `db/startup` (fixture `fail-static-import-in-ledger` and the apps-only test red);
  ledger allowed `db/migrate` (new fixture `fail-migrate-import-in-ledger` and the apps-only test red).
- S4: the inner call of a nested pair skipped (case "the inner call of a nested pair is false" red); the inner call's arguments taken
  for the third argument (true cast and dollar-quoted true red).

## Architect build review: B1, B2, B4, B5 (reds)

- B1: `sql-lexer.test.ts` generates rows with a dollar tag of 4094, 4095, 4096, 4097, 5000 and 20000 characters (`--` inside, a SET
  after the closing tag), run through both strippers, checkSql and the lint in all three modes. Red today: 4097, 5000, 20000 (18
  tests); 4094 to 4096 pass (the old window's edge). The only fixed bounds in the three lexer sites are the three
  `slice(i, i + 4096)` calls (sql-text.mjs twice, migrations-check.ts once).
- B2: `rollback-failure.test.ts` asserts the channel label for withSession (app), withAuthSession, withSignInTx,
  withContextFreeTx (auth), withSystem (worker), withOperatorTx (operator). Green on the build; shown red with `withSignInTx` mapped
  to 'app'. The test cannot tell a missing entry from the fallback until the build drops the fallback: a missing key throws then.
- B4: `pool-seatbelts.test.ts`: `assertSchemaNotBehind('app'|'worker')` with a wrong user rejects with `AppPoolRefused` /
  `WorkerPoolRefused` and the exact message (not SchemaBehindError); `schemaStatus` resolves `unreachable`. Red today.
- B5: `tests/layers/tsc/db-index.ts` gained three `@ts-expect-error` imports (PoolConfig type, configure, close) from the index.
  Compiles today; shown red when the index re-exports PoolConfig (TS2578 unused directive).

## Security build review: F1, F2, F4 (reds)

- F1: table rows (tag F1): lone CR, CR LF, a CR inside a dollar body (role and session-setting forms), and a positive that the text
  after the CR is kept. Red today in both strippers, the lint and the file check; with a CR-or-LF line-comment end in both copies
  (scratch patch, reverted) every F1 row is green.
- F2 (`poly-131-lint.test.ts`, W1 block): EXECUTE of a quoted, E and dollar-quoted SET string, lowercase execute, and a function
  body that starts with SET (empty and named tag) refuse; EXECUTE of a non-SET string, of an UPDATE holding SET, `EXECUTE stmt`, and a
  body not starting with SET pass.
- F4: in .ts (two paths) and .svelte (two paths): `const { document: d } = window`, a renamed and a plain destructured sink name,
  destructured `writeln`, `ownerDocument.write`, `contentDocument.write`, `document.open().write`. Positives: destructuring unrelated
  names (`id`, `className`, a renamed `title`), reading `ownerDocument.title` and `contentDocument.body`.

## B1 third window: set_config arguments (callArguments)

`poly-131-lint.test.ts`, S4 block: a dollar tag of 4094, 4095, 4096, 4097, 5000 and 20000 characters as the second argument, holding
`, true)`. A false third argument must be refused; a true third argument must pass. Red on 9ff035e0-era build for 4097, 5000 and
20000 in both directions (6 tests: the real false reads as true, the real true as false); 4094 to 4096 pass.

## F7, F9, F10 (reds)

- F9: the N3 caller scan skips four exact paths (pool.ts, startup.ts, its own file, the tsc probe), and a test asserts they exist.
  A caller planted in a new `packages/db/src/pool-other.ts` is found, and the plant is removed in a `finally`. The scan lists
  untracked files too. Under the old `startsWith('packages/db/src/pool')` skip that plant is never read.
- F7: `const { ownerDocument: d } = el; d.write(x)` and `const { contentDocument } = frame` refused, .ts and .svelte (red).
- F10: the destructuring refusal's message must name the key (document, insertAdjacentHTML, setHTMLUnsafe, writeln, ownerDocument,
  contentDocument), in .ts and .svelte (red: the name is empty today).

## B4 for the auth role

`pool-seatbelts.test.ts`: `assertSchemaNotBehind('auth')` with a wrong user rejects with `AuthPoolRefused` and the exact message
`the auth pool requires DATABASE_USER=poly_auth`, not SchemaBehindError; `schemaStatus('auth')` still resolves `unreachable`. Green at
once on the build (no build change needed). Shown red against a mutant that swallows the pool getter's refusal in
`assertSchemaNotBehind` (3 tests red: app, worker, auth).

F9, revised: the planted caller is a virtual `packages/db/src/pool-other.ts` (`callers(files, read)` takes a reader), so the test writes
nothing to the tree. A virtual file without a lever call is not reported.

## Unknown pool name; review of checks.test.ts:91

- Red (`pool-seatbelts.test.ts`, 11 tests): `assertSchemaNotBehind` and `schemaStatus` given `poly_app`, `poly_worker`, `application`, an
  empty string or `APP` throw an error whose message names `app`, `auth` and `worker` (and the refused value), not a `*PoolRefused` and
  not SchemaBehindError. All three pools are configured with a wrong user in those tests, so opening any pool would throw its own
  `*PoolRefused` instead: that is how "no pool opened" is shown. Positives: each of the three valid names reports `unreachable`
  without throwing when there is no database (green).
- Review of the one-token change at `tests/db/checks.test.ts:91` (`assertSchemaNotBehind('poly_app')` to `('app')`), as-was against
  as-now. As-was: the argument was a role name, not a pool name, so the old ternary sent it to `workerPool()`; the guard ran on the
  worker pool with the process env (`DATABASE_USER=poly_app`). It still proved what the five tests assert (current, ahead, behind,
  diverged and missing-table states are read from the same query on any pool), but through a pool other than the one the comment
  names, and it only worked because a worker pool had no user check. As-now: the app pool with `poly_app`, the pool the comment
  ("both pools read it") and the real web start-up use. The assertions are untouched and still catch the same faults; the change makes
  the test prove what it claims. Not run here (needs the container).
