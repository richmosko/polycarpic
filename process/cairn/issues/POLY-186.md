---
id: POLY-186
title: Main build: image check fix
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [.github/workflows/build.yml, .github/workflows/ci.yml, infra/ci/**, tests/ci/**, docs/INFRA/**, process/cairn/reviews/POLY-186/**, process/cairn/issues/POLY-186.md, process/cairn/issues/POLY-184.md]
labels: [ci, release]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/193
created: 2026-12-03
updated: 2026-12-03
---

The `build` workflow on `main` went red on the POLY-143 merge (run 47208645349, d9064d19). Its step "Built-image check of the pushed digest" runs `bash infra/ci/image.sh check`, which since POLY-143 (D8, 0b35cc00) reads the sign-in route count from `packages/auth/src/route-policy.ts` through node. `ci.yml`'s image job runs `pnpm install` before that step; `build.yml`'s `build` job does not, so the import fails (`Cannot find package 'better-auth'`). The steps after it were skipped: the Trivy scan of the pushed digest, the SBOM and both attestations. While it is red there is no signed image of `main` and the post-merge vulnerability scan does not run. Staging and production are unaffected (nothing was deployed).

Decided by the Principal (2026-12-03): fix this first as its own small change, before POLY-184.

## Acceptance criteria

- [x] `infra/ci/image.sh check` passes in `build.yml`'s `build` job as that job is set up, shown by reproducing the failure first (a checkout with no `node_modules`) and then the pass. — tests/ci/shared-script-setup.test.ts: `image.sh check validates EXPECTED_ROUTES by name` (six refusals and the positive case, no node, no container), `privileged jobs call no host-tool mode`
- [x] The route count the check expects still comes from the source list, with no number kept in the script (POLY-143 D8 stands), or the architect rules otherwise with the reason. — tests/ci/auth-route-count.test.ts: `prints exactly Object.keys(AUTH_ROUTES).length from the real module`, `keeps no number`
- [x] A test under `tests/ci` fails when a workflow calls a mode of a shared `infra/ci` script without the setup that mode needs (at least: `image.sh check` with or without an install step), shown red on today's `build.yml`. — tests/ci/shared-script-setup.test.ts: `a host-tool mode follows an install step`, `build.yml: no privileged job calls a host-tool mode` (red on 651ece1d's build.yml, see process/cairn/reviews/POLY-186/red-run.md)
- [x] The release path gains no new privilege: no added permissions, secrets, network fetches or unpinned actions in `build.yml`; lifecycle scripts stay blocked if an install is added. seceng reviews the exact sha. — tests/ci/route-count-pins.test.ts: `build.yml hands the route count to build only through release-lint` (permission, output, literal-env mutants) and `the count step fails at the source`; seceng reviews the exact sha separately
- [x] After the merge, the push `build` run on `main` is green to its end, including the Trivy scan, the SBOM and both attestations. — `build` run 47234474508 on 4bb013c6 (2026-12-03): every step of `release-lint`, `siblings` and `build` succeeded, including the built-image check, the Trivy scan, the SBOM and both attestations

## Comments

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-186-main-build-image-check-fix`.

### @team-lead — 2026-12-03

PR opened: https://github.com/richmosko/polycarpic/pull/193. Awaiting Validate. seceng accepts at 5fb82a75; the finish gate passed at 60aacbd9. Criterion 5 is verified on the push `build` run after the merge.

### @team-lead — 2026-12-03

Validate passed; merging via PR #193. Closing. Criterion 5 (the push `build` run on main green to its end) can only be shown after the merge; the lead watches that run and ticks it on the POLY-184 branch, or reopens this if it is red.
