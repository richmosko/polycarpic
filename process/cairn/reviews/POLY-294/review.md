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

## Second reads: `7aff3b54e..f546ebe79`

**General reviewer:** no blocking finding. Its blocking finding is fixed, and it found its seven first-read findings recorded truthfully.

| Finding | Outcome |
|---|---|
| NOTE. The family titles still said "the role forms / transaction settings are not in the grammar" though one pattern refuses them all | Fixed: the titles name the one pattern |
| NOTE. "BetterAuth sends none" could not be confirmed from `node_modules` | Checked by the author: no SET or RESET statement text in the JavaScript of `better-auth` 1.7.18, its `@better-auth` packages or the Postgres path of `kysely` 0.29.8 (710 files; the one hit is Kysely's MySQL driver). The whole database suite, which runs BetterAuth's flows through the pool, is the run that proves it |
| NOTE. The PDFs are not in the range | Rendered in CI (run 52133168625) and committed in `3db75c50c` |
| NOTE. The reviewed sha was a placeholder (raised by both reviewers) | Filled below |

**Security reviewer, against SECURITY 1.80.0:** no blocking finding. Both first-read blockers closed; A-31 and ARCH §3.1c match the code. Controls: A-31 kept, C-87 kept (now names `routing-pool.ts`), C-86 and C-11 kept. R-2 and R-24 unchanged.

| Finding | Outcome |
|---|---|
| NOTE. Its first blocker also named the `U&"…"` name form, which this record listed only under the general reviewer | Said here: both reviewers found it; closed and tested |
| NOTE. The `U&` role case sat in the list titled for transaction control | Moved to the role list |

Not checked by either: nothing was run; the plants were read by name (the author ran them: 16 of 16); the lint on the no-space form; ARCH beyond its paragraph.

## A test expectation that changed

`packages/auth/src/routing-pool.test.ts` (POLY-251) listed `set local statement_timeout = 5`, bare and behind a comment, among ordinary statements that pass. It pinned that the hidden-command check was not too wide; nothing in `packages/auth` or `apps/auth` sends a SET through the pool. Those three texts are now refused, and are listed under "a transaction-local SET is refused too".

## Final reads: `f546ebe79..27f4f5d38`

Test titles, this record, the ticked criteria, the two PDFs and the closing commit. Both reviewers: no blocking finding; no code, SECURITY text or database test changed in the range.

| Finding | Outcome |
|---|---|
| NOTE (both). This record said the reviewed sha was "filled below" while it was still a placeholder | Filled now |
| NOTE (general). The placeholder note was credited to the security reviewer only | Corrected above |
| NOTE (security). STATE says POLY-294 "merged" while the pull request is open | Kept: the closing commit rides the branch so nothing is pushed after the merge word; it is true on `main` only once merged |

Not checked by the reviewers: nothing was run; the PDFs were not read; the author's search of `node_modules` was not repeated.

## Reviewed sha

`27f4f5d38`, by both reviewers. The one commit after it changes only this record; `risk.py --base 27f4f5d38` prints `low` for it.
