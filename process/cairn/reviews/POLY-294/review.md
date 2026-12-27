# POLY-294 review

Risk script: `high`, surfaces auth, gate (`docs/SECURITY/`) and tests. Two reviewers, each a `Plan` agent started with `model: "fable"`: the general one briefed from `risk-review`'s `assets/reviewer-brief.md`, the security one from `security-read`'s `assets/security-brief.md` only. Neither saw the other's answer.

## General reviewer, first read: `a87cf5e47..7aff3b54e`

| Finding | Outcome |
|---|---|
| BLOCKING. `SET LOCAL TRANSACTION READ ONLY` (also `ISOLATION LEVEL …`, `SNAPSHOT …`, and `SET LOCAL SESSION CHARACTERISTICS …`) matched no pattern and reached Postgres, while A-31 and ARCH §3.1c said no text changes the transaction's mode | Fixed by removing the list: the pool refuses every `SET` and `RESET` as a first statement, `SET LOCAL` included. Tests for each form; planted |
| NOTE. `SET LOCAL U&"transaction_read_only"` passed: a Unicode-escaped name was not read | Gone with the list. Unit and real-database cases |
| NOTE. A-31's "who the transaction runs as" was wider than the code: `SET LOCAL` of `search_path` or of our own custom settings passed | Gone with the list; the sentence now says every SET and RESET is refused and names `set_config()` as what no text check closes |
| NOTE. `SET SESSION AUTHORIZATION` and `SET SESSION ROLE` had no case that isolated their arm | The arms no longer exist; one pattern, planted per family |
| NOTE. `RESET` in the later-statement words had no harmless text pinned | A pass case that reaches the word boundary; its plant survived once, which showed the first case did not reach it |
| NOTE. ARCH.pdf and SECURITY.pdf are not in the range | Rendered in CI before the pull request's last run |
| NOTE. `routing-pool-config.test.ts` unchanged though the plan named it | The object form's cases are in `routing-pool.test.ts`; nothing is uncovered |

## Security reviewer, first read: `a87cf5e47..7aff3b54e`, against SECURITY 1.80.0

| Finding | Outcome |
|---|---|
| BLOCKING. Both patterns asked for whitespace after the keyword; Postgres needs none before a quoted name, so `SET"search_path" = …` (session level) and `SET LOCAL"role"` passed. Reach: whoever controls a text BetterAuth sends (R-2). Gain: a session-level value left on the pooled backend | Fixed: the one pattern reads the first word to its boundary. Six cases; planted |
| BLOCKING. `SET LOCAL TRANSACTION …` and `SET LOCAL SESSION CHARACTERISTICS …` passed (the same hole the general reviewer found) | Fixed as above |
| NOTE. The pool's grammar was promised only in A-31's prose; no controls-catalog row named `routing-pool.ts` | C-87's "Lives at" names the file and its "Tested by" names what the two test files prove |
| NOTE. `SET LOCAL` of any other setting passed by design | No longer: every SET is refused |
| NOTE. Outside a transaction of ours the plain pool is not held to the grammar, and a test pins that | Kept. The document scopes the promise the same way; there a session-level SET rests on lint and C-87 |

Controls it read: A-31 weakened against its new text (the two findings), C-87 kept, C-86 kept, C-11 and the session-SET lint kept. Accepted risks R-2 and R-24 unchanged.

## A test expectation that changed

`packages/auth/src/routing-pool.test.ts` (POLY-251) listed `set local statement_timeout = 5`, bare and behind a comment, among ordinary statements that pass. It pinned that the hidden-command check was not too wide; nothing in `packages/auth` or `apps/auth` sends a SET through the pool. Those three texts are now refused, and are listed under "a transaction-local SET is refused too".

## Reviewed sha

Filled at the final reads.
