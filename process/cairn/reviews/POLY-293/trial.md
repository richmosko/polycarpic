# POLY-293: a live trial of the security reviewer

A `Plan` agent started with `model: "fable"`, given `.claude/skills/security-read/assets/security-brief.md` with its blanks filled and nothing else. Range: POLY-251's merged change, `5900d1d76..05f001a73`, surface auth. It ran nothing. The general reviewer's record for the same change is `process/cairn/reviews/POLY-251/review.md`; the trial agent was not shown it.

## What it answered

Read against SECURITY 1.79.0. No blocking finding: the change only adds refusals, and it found no text that still reaches Postgres as a transaction command inside a transaction of ours. It tried a leading comment, nested comments, a line comment ended by a carriage return, a split two-word form, a leading semicolon, a semicolon then comments then a command, a trailing comment after a bare form, and a text that is not a string.

Five notes, none with a use for an attacker:

| Note | In the general review? |
|---|---|
| C-87's "Tested by" still says the two-statement text with a COMMIT is refused 42601 through the pool; the pool now refuses it first, so extended mode on that handle is proved by one text | No. The general review noted SECURITY was unchanged and accepted that ARCH carries the grammar |
| A-31 still describes a "30-line routing pool"; the new refusal has no entry in SECURITY | In part (the same acceptance) |
| The grammar's list does not name the setting forms of transaction control, nor SET ROLE and SET SESSION AUTHORIZATION | No |
| The refusal's message carries the first 40 characters of the refused text, and more texts are refused now | No |
| The later-statement pattern is quadratic on a long run of dashes | No |

Controls it read: C-87 kept, C-86 kept and stronger, C-84 kept, A-31 kept, C-44 not touched. Accepted risks: R-2 unchanged and slightly narrower, R-24 unchanged.

## What the trial shows

- The brief alone was enough: the agent loaded the skill, found the controls by their "Lives at" lines, and answered in the skill's shape.
- It read differently from the general reviewer: four of its five notes are not in that review. The general review's findings (tests that did not isolate a guard) are not in this one.
- Follow-up filed: POLY-294.

## What it does not show

One change, one surface, no blocking finding to test how a real one is handled, and a change already merged. The trial agent ran on the model the session runs on; a session on another model has not been tried.
