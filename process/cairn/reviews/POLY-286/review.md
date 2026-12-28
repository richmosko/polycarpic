# POLY-286 review

Risk script: `high`, surface gate (`.claude/`, `process/WORKFLOW.md`, `process/DECISIONS.md`, `tests/workflow/`, `docs/SECURITY/`) and, after the fix, box (comments under `scripts/`); `.gitignore` is `reviewed unlisted`. A path under `docs/SECURITY/` is listed, so two reviewers, each a `Plan` agent started with `model: "fable"`: the general one briefed from `risk-review`'s `assets/reviewer-brief.md`, the security one from `security-read`'s `assets/security-brief.md` only. Neither saw the other's answer.

## Reviewed shas

- general: `87e65cd08469efe48257f43008edefbd91615b0a`
- security: `87e65cd08469efe48257f43008edefbd91615b0a`
- blocking open: none

## General reviewer, first read: `f6ca5a6fb..367f17c9c`

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. Criterion 1 has no test, though the plan promised one | Left, with the reason on the issue: a test that reads the real DECISIONS must join CI's ledger-test list (`infra/ci/anchor.mjs`). The entry is the record; the plan is corrected |
| NOTE. The two finish skills were held only to the PDF rule | Fixed: a test holds both to the doc-edit rule; two plants |
| NOTE. STATE said "waiting for the Principal's two decisions" while DECISIONS said approved, and the issue recorded no answer | Fixed: the two answers (B, then A) are a comment on the issue, and STATE agrees. It is the lead's record of the session, not a quote |
| NOTE. Criterion 3: nothing said whether the docs are trimmed | Fixed: DECISIONS says they are not, so no trim issue is filed |
| NOTE. No isolating plant for "no tracked PDF", for the work-issue `assertNotIn`, and for the finish-feature half | Partly: finish-feature has its own plants now. "No tracked PDF" cannot be planted by a text replace; it was red in the red commit `118aa7b36`, while the five PDFs were tracked. The work-issue `assertNotIn` and WORKFLOW's "bumps the minor" and "SECURITY first" sentences stay unplanted |
| NOTE. Stale text in `print-pdf.mjs`, `export-pdf.sh`, `pdf-fetch.sh`; DECISIONS said "from any commit" while the fetch takes HEAD or an ancestor | Fixed: comments only, and the wording in DECISIONS and WORKFLOW |

## Security reviewer, first read: `f6ca5a6fb..367f17c9c`, against SECURITY 1.80.0

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. C-99 still said the lead fetches the PDF "and commits it", false after this change; this pull request's own rule calls for the edit | Fixed: C-99 says a PDF is fetched on request and never committed. SECURITY 1.81.0 |
| NOTE. The approval could not be confirmed from the tree | Recorded on the issue, as above |
| NOTE. `docs/*/*.pdf` hides any PDF at that depth from `git status`, not only the five names | Left: reaching it needs a process already running as the Principal's user (R-46), and nothing executes these files |

Controls it read: C-99 kept. Accepted risks R-10 and R-46 unchanged.

## Second reads: `367f17c9c..87e65cd08`

**General reviewer:** no blocking finding. Answered notes found answered; the notes left are the ones marked left above.

**Security reviewer, against SECURITY 1.81.0:** no blocking finding. C-99 matches the head. One new optional note: C-99's "Tested by" names no test for "never committed". Left: under the rule this pull request adds, test names stay in the code; `test_no_doc_pdf_is_tracked` is the test.

## Not checked

Neither reviewer ran anything. The measurements in DECISIONS are the author's. A PDF artifact is kept 7 days, so "a request is usually a fetch of a run that already exists" holds only for a doc pushed within that time; otherwise the request starts a run.

## Evidence

`tests/workflow/test_poly286_doc_and_pdf_rule.py`: 9 tests. `plants.json`: 10 of 10 caught. `pnpm pre-pr` green on `87e65cd08`.
