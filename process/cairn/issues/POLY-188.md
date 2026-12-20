---
id: POLY-188
title: Layer lint follow-ups 2
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: backend-lead
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/273
created: 2026-12-03
updated: 2026-12-20
---

Lint items left open by the POLY-131 security review (`process/cairn/reviews/POLY-131/security-review.md`). Each is a second layer: control C-87 already denies `DO` blocks and plpgsql to every runtime database role.

## Acceptance criteria

- [x] F8: the session-SET lint refuses, in both modes, a plpgsql `EXECUTE` whose argument is not one plain string literal (`EXECUTE format(...)`, a string concatenated inside the SQL, a parenthesised string), as the migration file check's `dynamic-execute` already does. Needs seceng's ruling that no legitimate code is refused. Proved by `tests/layers/poly-188-lint.test.ts` → `F8 (…)`, `F8 mode boundaries`, `dynamicExecuteExempt`.
- [x] F3: decide whether mode `all` should fold a statement split across string literals joined by `+` (mode `sql` already does), or keep it as the stated limit recorded in SECURITY section 4.3. Ruled fold; proved by `poly-188-lint.test.ts` → `F3: mode 'all' folds…`.
- [x] L-2 pin: a test runs a real `pg.Pool` over a stub connection (no database) and shows that `release(err)` drops `totalCount` and ends the client, so a pg-pool upgrade that changed this is caught (seceng, POLY-131 L2-3). Proved by `packages/db/src/pg-pool-contract.test.ts` (err test plus the no-err control).
- [x] F11 (found in the POLY-188 ruling): a template slot directly before `SET` no longer hides it from the lint in either mode; the ruling's three plants are refused and nothing in the tree is. Proved by `poly-188-lint.test.ts` → `F11: …` and `F11 rows (…)`; tree lint 0 reports.

## Comments

### @team-lead — 2026-12-09

From POLY-194's pre-pr on the Mac Mini (2026-12-09): two steps fail there for machine reasons, on a branch that touches nothing under `.github/`. (1) "The running Compose is the pinned one": Colima's install gave Compose 5.8.1 against the pin 5.7.1 in `infra/deploy/compose-version`. (2) actionlint: Homebrew's shellcheck 0.12.0 reports SC2337 (grep -q in a pipe under pipefail) at `ci.yml` :136 and :187 and `release.yml` :42 and :114, which CI's pinned shellcheck does not. Every other pre-pr step was green. To do: have `scripts/setup-dev-machine.sh` install the pinned Compose and the shellcheck version CI uses, and decide whether the four `grep -q` pipes should be rewritten anyway (the race the warning names is real under pipefail).

### @team-lead — 2026-12-09

Also from POLY-194 on the Mac Mini (2026-12-09): the `tests/infra/backup` container tests cannot start there, because Colima refuses the compose bind mount under `/var/folders`. CI's `backup` job is the only run of them, which is how a typed trigger count (100, now derived) reached the PR red. To do with the other dev-machine items: a mount Colima accepts (a temp dir under the home directory, or a Colima mount entry in `scripts/setup-dev-machine.sh`).

### @team-lead — 2026-12-09

Three tooling notes from POLY-205 (2026-12-10). (1) Push guard: it judges every push against origin's copy of each author's sub-issue paths, so a sub-issue filed with paths narrower than commits its assignee already pushed refuses every later push, the paths fix included; it took the Principal's one `--no-verify` push. A paths widening should be pushable. (2) `polycarpic-ops list-secrets` reads the deployed release's compose, so a secret added by an unmerged release is not listed until the deploy. (3) A new `provision-check` rule fails on the prod root of a box where prod was never provisioned (H6 after POLY-205); see POLY-77.

### @team-lead — 2026-12-10

From POLY-65 (architect's build review, process/cairn/reviews/POLY-65/architect-build-review.md): SectionNav sits outside the shell folder though the shell now owns it for Transactions | Rules; and apps/web imports the @poly/ledger root, which is not marked server-only, while the browser-safe subpath is @poly/ledger/chart.

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-188-layer-lint-follow-ups-2`. Plan (Standard tier, seceng the one reviewer), under the Principal's POLY-D grant of 2026-12-20.

Roster: seceng (POLY-188a: the ruling first, then one review), qa-engineer (POLY-188b), backend-lead (POLY-188c). qa and the builder start after the ruling.

Scope: the three acceptance criteria only (F8, F3, the L-2 pin). The items in this issue's comments are not in this loop: the dev-machine ones (pinned Compose and shellcheck in setup-dev-machine.sh, the Colima mount) go to POLY-187's local-harness loop; the rest stay filed here as comments for a later pass.

Decided: F3 follows seceng's ruling (fold in mode `all`, or keep the stated limit in SECURITY 4.3); the lead takes seceng's recommendation unless it accepts a risk, which goes to the Principal.

### @team-lead — 2026-12-20

Lead decisions on the ruling (`process/cairn/reviews/POLY-188/ruling.md` @ ec820ce56), under the Principal's POLY-D grant: the ruling stands as written; F3 is folded in mode `all` (seceng's recommendation, the stated limit goes); F11 is folded into this loop as a fourth criterion, with its three plants as tests. No risk is accepted. qa writes the reds from the ruling's texts and counts; no build push before qa's red sha.

### @qa-engineer — 2026-12-20

Validate (qa, POLY-188b) at build ac1a749e2, tests @ 26f939eba. Verdict: **pass**, all four criteria ticked.

| Criterion | Result | Evidence |
|---|---|---|
| F8 | pass | poly-188-lint.test.ts: 9 forms, 12 anchors, permitted forms, in mode all and mode sql (tag and sql.raw); both reports on one node |
| F3 | pass | same file, F3 block: the two ruled strings refused, plain split passes, one report on the outermost + only |
| F11 | pass | F11 plants and the reissued ruling's rows (refused and pass); W2's pass row unchanged |
| L-2 pin | pass | pg-pool-contract.test.ts: release(err) drops and ends; release() keeps (control) |
| Exemption | pass | the two exact paths, block after every restrictions block, SET/set_config/SCS still refused there, both throw texts |

Guard removal, each alone: 45 lint plants (every EXECUTE anchor, each permitted form, slot and ; in the literal form, F3 visitor and outermost check, each F11 keyword and name branch, the option, the else-branch, each generator check, block mode and placement): all red. pg-pool: err patched out of _release turns the err test red; a stub without _queryable passes the err test and turns the control red. Three survivors were found and closed with rows (EXECUTE ON at a start, inner + folded, SET SESSION/NAMES/SEED/XML OPTION after a slot).
Runs: tests/layers whole 1787+ green; eslint over the CI lint paths, 0 no-session-set reports in 1306 files. Old rows the ruling replaces were updated in poly-131-lint, sql-lexer (+ its case file) and structure.
Not run: the db container suites (no migration in this loop); CI is the gate.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/273. Closes when it merges.
