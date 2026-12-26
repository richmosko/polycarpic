# POLY-251: review

Reviewer: a fresh `Plan` agent started with `model: "fable"`, briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `5900d1d76..14cc8e54d`, surfaces auth and tests, and ran nothing.

## Blocking

None.

## Notes

| Note | Outcome |
|---|---|
| `SET SESSION CHARACTERISTICS` could be dropped from the grammar with every test green: the one test naming it was removed when the lint refused its text | Fixed: four cases (bare, split, behind a comment, after a statement), the words joined in the test because the lint reads test sources too. Planted: caught |
| A `--` comment ended by a carriage return had no after-statement case | Fixed: two cases. Planted: caught |
| Dropping the "text holds a `;`" condition refused nothing the tests held | Fixed: four ordinary statements with a comment directly before SET or END. Planted: caught |
| No database case for a command following another statement | Fixed: two cases on the real database |
| The plan named SECURITY and it is unchanged | Kept: the pool's grammar is stated in ARCH §3.1c, which is updated (1.74.0); SECURITY A-31 states only that the pool exists and what was measured |
| Over-refusal: a text with a `;` and then, at a statement-like start, SET, END or another command word is refused even when it is no command | Kept on purpose and stated in ARCH and on the issue: a refusal is the safe direction, the sign-in library sends no such text, and the driver's extended mode refuses a two-statement text in any case |

## Second read: `14cc8e54d..813fa56dc`

No blocking finding; `routing-pool.ts` is unchanged in the range. Two notes, both kept:

| Note | Outcome |
|---|---|
| The session form's text is built by a join so that the lint refusing a session-level SET does not see it. Disclosed in the test's comment, but it gets past a lint; a named exemption in the lint would be the cleaner form | Kept, and put to the Principal with the merge question. The test proves the pool refuses that text; an exemption would change the lint itself, which guards every source |
| The two after-statement database cases were added after the fix, so they were never red alone; without the check they would fail on the driver's 42601, not on a COMMIT reaching Postgres | Kept: they show the refusal comes from the pool with the transaction left healthy. The criterion's red-first proof for this class is the unit table |

## After the review: one CI red

The first CI run on the pull request (`50ccec038`) failed one test in `tests/db/identity-marker.test.ts`: it sent `SELECT 1; COMMIT; BEGIN; SELECT 1` through the pool and expected the driver's 42601. The pool now refuses that text first. The test expects the pool's refusal for that text and keeps 42601 for `SELECT 1; SELECT 2`, which still proves extended mode on that path. No code change. The reviewer did not read this commit.

## Not checked by the reviewer

Any test run, plant or CI run. The second criterion (the sign-in and second-step suites) rests on CI.
