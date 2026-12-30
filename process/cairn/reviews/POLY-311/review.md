# POLY-311 review

Risk script: `high`, surface gate (`.claude/`, `tests/workflow/`). One reviewer, a `Plan` agent started with `model: "fable"`. It ran nothing: it read the diff, the tests' code and each cited record.

## Reviewed shas

- general: `5a0eb67f6`
- blocking open: none

## General reviewer

Two reads: `d35fb0ea7..de730fa01` (one blocking), `de730fa01..5a0eb67f6` (none, no new note).

| Finding | Outcome |
|---|---|
| BLOCKING. The named-file test selected only paths under a folder, so the root `layers.json` could be renamed and the test stayed green; nothing checked that a path in the guard's map exists | Planted first: survived, as the reviewer said. Fixed in `5a0eb67f6`: a backticked bare file name counts as a named file, and a new test fails when a mapped folder or file is missing. Three plants added, each caught |
| NOTE. Three rules restated the checklist's questions 1 and 4 and a `risk-review` gotcha in the author's form | Fixed in `5a0eb67f6`: the two search rules now sit under a line that names them as how two of the checklist's questions are answered; the CHECK rule keeps only the author's step |
| NOTE. The POLY-216 grant rule said a required lock was built; the record holds a security condition and a question to the Principal, both withdrawn | Fixed in `5a0eb67f6` |
| NOTE. "trigram" is not in the POLY-225 record as non-leakproof | Fixed in `5a0eb67f6`: removed |
| NOTE. "a ledger guard trigger" was narrower than the pin, which is every ENABLE ALWAYS trigger of `public` and `app` | Fixed in `5a0eb67f6` |
| NOTE. The description is wider than the mapped paths: a changed read, `infra/postgres/gate-check.sql` and `infra/backup/always-triggers.txt` have no map entry; nothing pins the checklist's count of seven | Left: a changed read has no path that names it, and the description still triggers the skill there. The two infra files are a gap with the missing infra skill (noted on POLY-310) |

The reviewer checked all 14 citations against the records and found each holds its failure and its numbers, apart from the two wording notes above.

One test was changed after the red commit: the migration case now loads `architecture` alone before it expects `backend` (a plant had survived behind the architecture refusal). The named-file floor went from 6 to 7 with the root-file fix.

Plants: 14 of 14 caught on `5a0eb67f6` (`plants.json`).

Not checked by the reviewer: the plant runs, CI. The guard is inert until the settings lines of POLY-310 exist, so no live refusal has been seen.
