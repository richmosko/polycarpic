---
id: POLY-286
title: Doc versioning and PDF rule per PR
status: done
milestone: POLY-S
parent: null
blocked_by: [POLY-280, POLY-292, POLY-293]
assignee: team-lead
labels: [workflow, skills]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/299
created: 2026-12-25
updated: 2026-12-27
---

Today a doc version bump and a PDF render ride most PRs; each costs a render run, a commit and a restart of CI. Decide whether a doc changes only when a boundary, invariant or control changes, and whether PDFs render at milestone close. Trimming the docs themselves is a separate, larger piece (L) and is filed only if the decision calls for it.

**Effort:** S.

## Acceptance criteria
- [x] DECISIONS records the versioning rule and when PDFs render. — process/DECISIONS.md: the entry "2026-12-28 — POLY-286"; the entry is the record (no test, reason in the comments)
- [x] WORKFLOW and the finish skills follow the rule. — tests/workflow/test_poly286_doc_and_pdf_rule.py: test_workflow_states_both_rules_in_the_doc_header_section, test_the_two_finish_skills_state_the_doc_edit_rule, test_no_closing_skill_tells_the_session_to_commit_a_pdf
- [x] If the docs are to be trimmed, one issue per doc is filed, SECURITY first. — not called for: the decision does not trim the docs (stated in the DECISIONS entry), so none is filed

## Comments

### @team-lead — 2026-12-27

Plan (`/work-issue`, one session). The rule is the Principal's: two questions go to them before anything is written into DECISIONS.

**Measured on `main` at f6ca5a6fb:**
- Of the last 60 merges, 32 changed a doc's `index.html`, and the same 32 changed a PDF.
- 281 commits in the history touch a doc PDF. The five PDFs are 0.7 to 16 MB each (34 MB together), and the repository's pack is 1.45 GiB.
- Each PDF change costs a `pdf` run (waited for), a fetch, a commit of its own, and one more full CI run on the pull request (about 14 minutes).
- Nothing checks that a committed PDF matches its `index.html`; `pdf.yml` renders on every push that touches a render input.

**Question 1, PDFs.** Options: (A) no PDF on a pull request; render and commit at milestone close and on request; (B) PDFs leave the repository, rendered on request only; (C) as today. Recommended: A.

**Question 2, versioning.** Options: (A) a pull request edits a doc only when a boundary, an invariant, a control or an accepted risk changes, or when the doc would otherwise state something false; each such edit bumps the minor, as today; (B) as today (any substantive edit). Recommended: A.

**Criteria and proof:**
1. DECISIONS records both rules: a text test pins the entry's two sentences.
2. WORKFLOW (Doc header section), `work-issue` step 5, `finish-feature` 1b, `finish-doc-update` step 2 and `export-doc` follow them: text tests.
3. Doc trimming: filed only if the decision calls for it.

**Files:** `process/DECISIONS.md`, `process/WORKFLOW.md`, `.claude/skills/{work-issue,finish-feature,finish-doc-update,export-doc,merge-pr}/SKILL.md`, a workflow text test, tracker and STATE.

**Expected risk:** `high` (gate: DECISIONS, WORKFLOW, `.claude/`). One reviewer on Fable; the Principal's word at the merge.

**Estimate:** 60 minutes, $8.

### @team-lead — 2026-12-27

The Principal's two answers, given in the session on 2026-12-28 after the plan was posted:
- Question 1 (PDFs): **B**. PDFs leave the repository and are rendered on request only. The lead had recommended A.
- Question 2 (doc edits): **A**. A doc is edited only when what it states changes.
The lead told the Principal that neither option trims the docs; no trim issue is filed (criterion 3).

Plan corrected: criterion 1 has no text test. A test that reads the real `process/DECISIONS.md` must join CI's ledger-test list (`infra/ci/anchor.mjs`, pinned in `tests/ci/anchor.test.ts`), which is more machinery than one entry warrants; the entry is the record, and the tested WORKFLOW and skill texts cite it by date.

### @team-lead — 2026-12-27

PR opened: https://github.com/richmosko/polycarpic/pull/299. Closes when it merges.

Capture: a change that removes a rule's artifact must grep the design docs for sentences that describe it (C-99 said the PDF is committed; the security reviewer found it). A decision of the Principal is recorded on the issue when it is given, before the DECISIONS entry is written.
