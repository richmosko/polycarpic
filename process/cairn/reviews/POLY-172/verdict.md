# POLY-172 verdict (qa-engineer)

**PASS** for criteria 1 to 5 at built head `35a736ff`. Criterion 6 (local copies) is the lead's to prove after the merge. The dispatched full CI run on `35a736ff` was not waited for.

| Axis | Result | Evidence |
|---|---|---|
| `tests/ci` (29 files, passed by name) | 922/922 pass, including `check-experiments.test.ts` (20 cases, all red at `6128311b`) | `35a736ff` |
| `tests/image/dockerfile.test.ts` (config `tests/config`) | 34 pass, 7 skipped: the real-build block, gated on `POLY_IMAGE_BUILD=1`, not run here | `35a736ff` |
| Check against this repository | `node infra/ci/check-experiments.mjs` exits 0 | `35a736ff` |
| `git ls-files spikes prototype` | empty | `35a736ff` |
| `git grep -nE '(spikes\|prototype)/'` outside `process/` and the kickoff record | only the new check, its test, and `X.prototype` code | `35a736ff` |
| Word search for `spikes` / `prototype` (also excluding `docs/DESIGN`, `scripts/cairn`) | no reference to either directory; `.dockerignore`, `eslint.config.js`, `infra/ci/changes.mjs` and workflows are clean | `35a736ff` |
| Slash search inside `process/` (issues, archive, DECISIONS excluded) | STATE's active-feature lines, the WORKFLOW rule and review records. The three that point at spike code carry the history pointer. POLY-96 ruling (old path filter) and POLY-128 ruling (names `prototype/` as a reference) are dated records, left as written | `35a736ff` |
| History pointer | `52cce8f0` is an ancestor of `origin/main` and holds `spikes/poly-76/bin/migrate` and `spikes/POLY-148/bin/up` | `52cce8f0` |
| CI wiring | step in the `guard` job, no `if:` on the step or the job | `35a736ff` |

Limit: only lower-case top-level `spikes/` and `prototype/` are refused. A differently named or cased experiment directory passes; the WORKFLOW rule covers it, not the check.

The worktree guard refused two compound commands. The first was reported to the lead before going on; after the lead's approval, the work was split into plain single commands.
