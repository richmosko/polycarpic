# POLY-131 seceng ruling: the tightened lint's hits on existing code

Question: the tightened session-SET lint flags three refusal fixtures in `packages/db/src/migrations-check.test.ts` (line 30, a
`RESET ROLE` inside a `DO` body, seen by W1; lines 96 and 103, the two `U&` spellings of the settings function, seen by S4-5),
and the file check's own message naming `standard_conforming_strings` (LX-3). No rule is loosened and no code is exempted.

## 1. Refusal fixtures: option (a)

- **R1.** The three flagged fixtures move to `.sql` files read from disk by the test (`fs.readFileSync`), in a fixture folder
  inside `packages/db` that is not `packages/db/migrations` (so `check-migrations` and `checkFolder` on the real folder never
  read them). The lint does not read `.sql` files, and these are SQL inputs to a SQL check, so this is their natural form,
  not a dodge.
- **R2.** Each moved test asserts the file is read and non-empty, the `check` name and the `detail` message, so a missing or
  emptied fixture cannot pass by returning `[]`.
- **R3.** Option (b), a scoped rule or exemption for `*.test.ts` strings, is refused: it loosens the rule for a whole file class,
  and test helpers imported by product code would sit behind it.
- **R4.** No new string splitting. The file already builds older fixtures from pieces (`${S}ROLE`, `${CFG}`, line 5) for the
  same reason. Those pieces pass the current rule and are not a security gap (the rule guards product SQL, not test
  inputs), so this loop leaves them. They are a follow-up for the lead to place: move them to `.sql` fixtures too.

## 2. `standard_conforming_strings`: option (c), narrowed per check

LX-3's "any mention" is narrowed in the lint only. It stays as written for the file check.

- **R5. File check** (`migrations-check.ts`): any mention of the setting in a migration, after comments are stripped, is
  refused (quoted or not, any case). Migrations hold no prose outside comments, so nothing legitimate is lost.
- **R6. Lint** (`poly/no-session-set`): refuses the setting's name only where it is set: after `SET` (including `SET LOCAL`,
  `SET SESSION` and `ALTER ... SET`), quoted or not, any case; and as the literal first argument of the settings function,
  any third argument. A prose string that names it, such as the file check's own message, passes. Reason: in app code a
  session-level change is already refused by the SET rule. The one remaining risk is a transaction-local change that makes
  Postgres read a later statement's backslashes differently from the lexer, and R6 refuses exactly that form.
- **R7.** The file check's message is a plain string literal again; the template split is removed. Tests: R6 fail fixtures
  for `SET LOCAL`, a quoted name, an upper-case name, and the settings-function form. A pass fixture for a prose string naming
  the setting. The file check's message is asserted by its literal text.
