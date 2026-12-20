---
id: POLY-188
title: Layer lint follow-ups 2
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: backend-lead
labels: []
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-20
---

Lint items left open by the POLY-131 security review (`process/cairn/reviews/POLY-131/security-review.md`). Each is a second layer: control C-87 already denies `DO` blocks and plpgsql to every runtime database role.

## Acceptance criteria

- [ ] F8: the session-SET lint refuses, in both modes, a plpgsql `EXECUTE` whose argument is not one plain string literal (`EXECUTE format(...)`, a string concatenated inside the SQL, a parenthesised string), as the migration file check's `dynamic-execute` already does. Needs seceng's ruling that no legitimate code is refused.
- [ ] F3: decide whether mode `all` should fold a statement split across string literals joined by `+` (mode `sql` already does), or keep it as the stated limit recorded in SECURITY section 4.3.
- [ ] L-2 pin: a test runs a real `pg.Pool` over a stub connection (no database) and shows that `release(err)` drops `totalCount` and ends the client, so a pg-pool upgrade that changed this is caught (seceng, POLY-131 L2-3).
- [ ] F11 (found in the POLY-188 ruling): a template slot directly before `SET` no longer hides it from the lint in either mode; the ruling's three plants are refused and nothing in the tree is.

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
