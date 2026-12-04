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
