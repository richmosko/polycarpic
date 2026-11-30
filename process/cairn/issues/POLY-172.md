---
id: POLY-172
title: Remove spikes from the repo
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [spikes/**, prototype/**, .dockerignore, eslint.config.js, infra/ci/**, .github/workflows/ci.yml, tests/ci/**, tests/image/**, process/**, docs/PRD/**]
labels: [infra, process]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/173
created: 2026-11-30
updated: 2026-11-30
---

The Principal, 2026-11-30: "it should be removed. and test experiments should never end up in github. It should be removed locally too." `spikes/` (POLY-76 and POLY-148; 46 files, about 360 KB) is tracked on `main` of a public repository. Both spikes' findings are already recorded (`process/DECISIONS.md` 2026-11-09 and 2026-11-13 to 2026-11-15, ARCH §6.2 and §3.1, `process/cairn/reviews/POLY-148/spike.md`). It was the team-lead's choice to track spike code, never a recorded decision. Taken straight after POLY-169 merges.

## Acceptance criteria

- [x] `spikes/` is deleted from the tree, and nothing tracked refers to it: `.dockerignore`, `eslint.config.js`, `infra/ci/changes.mjs` and its test fixture in `tests/ci/changes.test.ts`, and any workflow path filter. — tests/ci/check-experiments.test.ts: `this repository tracks no experiment directory`; `git ls-files spikes prototype` empty; tests/ci/changes.test.ts and tests/image/dockerfile.test.ts green
- [x] Each review record that points at spike code says where in history to find it (the last commit that held it), so the evidence behind the two decisions is not lost. — pointer to `52cce8f0` atop reviews/POLY-76/ruling.md, POLY-76/spike.md and POLY-148/spike.md; `52cce8f0` is on origin/main and holds both example paths
- [x] `process/WORKFLOW.md` states the rule: experiment code is never committed; it lives in the main checkout's `temp/spikes/<ID>/`, is shared by absolute path, and `/sweep-temp` places its findings and discards it. A CI check refuses a tracked top-level `spikes/` directory. — process/WORKFLOW.md: `Experiment code is never committed`; tests/ci/check-experiments.test.ts: `a repo tracking spikes/x exits 1 and names it`, `the always-on guard job runs it, unconditionally`
- [x] The Principal's decision on `prototype/` (tracked, 46 files, described in STATE as a throwaway look-and-feel reference) is recorded, and carried out if it is to go. — the lead's second comment of 2026-11-30 and DECISIONS 2026-11-30 (`Also decided`); tests/ci/check-experiments.test.ts: `this repository tracks no experiment directory`
- [x] The Principal's decision on git history is recorded: the files stay reachable in `main`'s history unless it is rewritten; a secret scan of `spikes/` found no leak (gitleaks, 2026-11-30). — the lead's first comment of 2026-11-30 and DECISIONS 2026-11-30 `Experiment code is never committed` (history not rewritten, no leak found; scan not re-run for this verdict)
- [x] Local copies are gone: the main checkout, and no teammate worktree holds one after the merge. — lead, 2026-11-30: three teammate worktrees removed before the merge, `find` under the project root finds neither directory (comment below)

## Comments

### @team-lead — 2026-11-30

Decided by the Principal on 2026-11-30: `main`'s history is not rewritten. `spikes/` is deleted from the tree and stays reachable in old commits; gitleaks over the directory found no leak that day. On `prototype/`, facts for the Principal's decision: it was deliberate, from the kickoff (`docs/project_kickoff.md` §2; `process/DECISIONS.md` 2026-09-27), and its own README sets the trigger: "Delete `prototype/` once the real app's first screens ship. DESIGN keeps the screenshots (`docs/DESIGN/styled-screens/thumbs/`) as the durable record." The real app's first screens have shipped. DESIGN does not link into it: the sample screens are `docs/DESIGN/styled-screens/` (the prototype imports DESIGN's `tokens.css` and `screen.css` and generates its routes from those pages, never the reverse); DESIGN/index.html mentions it in prose only. Other references to update if it goes: `eslint.config.js`, `tests/ci/changes.test.ts` and `infra/ci/changes.mjs`, STATE's Current Phase line, PRD's milestone table.

### @team-lead — 2026-11-30

Decided by the Principal on 2026-11-30: `prototype/` is removed in this same change, by its own deletion trigger (the real app's first screens have shipped). DESIGN keeps `docs/DESIGN/styled-screens/` and its thumbnails as the record. Told to the Principal and accepted: the ledger, reports, tax and allocation screens then exist only as DESIGN's static pages until they are built. Update with it: `eslint.config.js`, `infra/ci/changes.mjs` and `tests/ci/changes.test.ts`, DESIGN/index.html's prose mentions, STATE's Current Phase line and PRD's milestone table (current-state wording only; `docs/project_kickoff.md` is a dated record and stays). Local copies go too, including `prototype/node_modules`.

### @team-lead — 2026-11-30

Feature started. Branch: `feature/poly-172-remove-spikes-and-prototype`. Sub-issues: POLY-172a (qa: failing check test, verdict), POLY-172b (devops: removal, references, CI check, record pointers), POLY-172c (pm: PRD row). The lead writes the WORKFLOW rule and STATE. No seceng or architect stage: no security control or component boundary changes; the gitleaks scan of `spikes/` is already on record.

### @team-lead — 2026-11-30

PR opened: https://github.com/richmosko/polycarpic/pull/173. QA verdict is a pass at 35a736ff; awaiting CI.

### @team-lead — 2026-11-30

Criterion 6 checked before the merge: the three teammate worktrees are removed (clean, nothing unmerged), the main checkout holds neither directory, `temp/spikes/` does not exist, and a search four levels deep under the project root finds no `spikes` or `prototype` directory. Full CI green on 35a736ff (dispatch 46460009812) and on the PR head 9900f9cd after one rerun of the db job for the known port flake (POLY-143). Validate passed; merging via PR #173. Closing.
