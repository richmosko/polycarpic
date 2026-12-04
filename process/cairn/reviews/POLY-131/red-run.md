# POLY-131 red run (qa-engineer, POLY-131c)

Run on c7314bc7 sources (the branch tip carries no build commit). Command per batch below. A test that already passes on the
old code is a pin: it is listed, and shown red against a mutant once the build exists.

## Seams the tests name (the builder implements these; a different name needs my word)

- Lint lexer: `scripts/layers/sql-text.mjs` exports `stripComments(text)`.
- File-check lexer: `packages/db/src/migrations-check.ts` exports `stripComments(sql)`; `checkSql` gains the check name
  `standard-conforming-strings` (LX-3; detail mentions `standard_conforming_strings`). The lint refuses the same mention with a
  `poly/no-session-set` message that mentions `standard_conforming_strings`.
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
- L-2: the original error gets an own property `rollbackFailure` = `{ type, code }` (the same sanitised values the lost-connection
  callback gets; `unknown` / `undefined` when not plain text); never `cause`, never the pg error; a frozen or primitive thrown
  value is still rethrown by identity. `client.release(rollbackError)` with the raw error (an undefined argument counts as none on
  success). The lost-connection callback gets one `{ pool, type, code }` per failed ROLLBACK, for `withContextFreeTx` pool `auth`,
  for `schemaStatus('app')` pool `app`. The backend-not-reused check is `release(err)` with the raw error (pg-pool destroys on a
  truthy argument); a pid-level check needs a container and is not in this batch.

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

## Findings for the lead (the standing limit applies)

1. W1 flags existing code: `packages/db/src/migrations-check.test.ts:30`, the string `DO $$ BEGIN RESET ROLE; END $$;`
   (BEGIN then RESET). The file already builds its other statements with a variable (`${S}`), so the build can avoid it without an
   exemption, but the call is the lead's.
2. LX-3 trap for the builder: `packages/db/src/migrations-check.ts` is linted in mode all, so a string literal there that spells
   `standard_conforming_strings` (the check's detail message) trips the lint. Build the message without that spelling in one
   literal, or use a regex literal for the match. `sql-lexer.test.ts` "the real db sources are clean" holds this.
