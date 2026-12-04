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
