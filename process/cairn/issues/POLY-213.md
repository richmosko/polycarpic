---
id: POLY-213
title: Caddy image: compress CVE
status: done
milestone: POLY-M2
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-213.md, infra/caddy/**, infra/lint/**, tests/infra/**, tests/ci/**, docs/INFRA/**, docs/SECURITY/**, docs/*/*.pdf, process/STATE.md, process/cairn/reviews/POLY-213/**]
labels: [infra, security]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/220
created: 2026-12-10
updated: 2026-12-11
---

The `build` workflow on `main` fails since 2026-12-11 05:57Z (run 48724196952, commit c8f9100d): the Trivy scan of the Caddy image reports CVE-2026-116591 (HIGH, fixed) in `github.com/klauspost/compress` v1.20.1, compiled into `/usr/bin/caddy`; the fixed version is 1.20.2 (denial of service through crafted zstd input). The build of 8abe4745 passed on 2026-12-10, so the advisory is new. Nothing is built or signed while the scan is red, so staging stays on the 8abe4745 image and no later merge deploys. INFRA's patch rule applies: high with a fix, within 7 days.

Tier: Light with seceng's review of the exact sha (a dependency patch inside an image already pinned and scanned; no ledger, auth or tenancy path). Roster: devops-engineer, seceng.

## Acceptance criteria

- [x] The Caddy binary in the image is built with `github.com/klauspost/compress` at v1.20.2 or later, by the means the Dockerfile's build stage already uses for `golang.org/x/net` (an `xcaddy --replace`), or by a newer pinned Caddy release if one carries the fix; devops says which and why, and the Dockerfile's comment says when to drop it. — infra/caddy/Dockerfile (`--replace github.com/klauspost/compress=…@v1.20.2` beside the x/net one; 2.11.9 is the newest release); tests/infra/edge-static.test.ts: the build also replaces klauspost/compress with v1.20.2 (CVE-2026-116591), red with the replace removed
- [x] Trivy on the built Caddy image reports no fixable critical or high finding, shown locally with the pinned Trivy before the PR. — local `bash infra/ci/image.sh scan` with Trivy 0.76.2: before exit 1 (CVE-2026-116591 HIGH), after exit 0; CI image job of run 48735676303 green on ec42f6b5
- [x] Every guard that reads the Dockerfile still passes (`check-pins`, the infra lint fixtures, `tests/ci`, `tests/infra`), and any test that pins the build line is updated, not removed, with a case that goes red when the replace is taken out. — check-pins green; tests/infra/edge-static.test.ts, tests/infra/image/caddy-build.test.ts (parsers: klauspost/compress replacement wins, 1.20.1 below the fix), tests/ci/changes.test.ts, backup-job, deploy-key green; run 48735676303 green
- [x] seceng reviews the exact sha: the change adds nothing but the fixed module, and says what the running Caddy on staging is exposed to until an edge tag is deployed. — process/cairn/reviews/POLY-213/security-review.md @ 41f7cb78
- [x] After the merge the `build` run on `main` is green and staging deploys it; the lead reads the run at once and notes it here (the box is read only with the Principal's `ssh-add` and go-ahead). — run 48833815951 green on 544b3ef7; staging read over SSH 2026-12-11 17:25Z (comment of 2026-12-11)
- [x] Left for the Principal: the running edge keeps the old binary until a signed `edge-<n>` tag is cut and deployed (the tag is cut in the Principal's own terminal). — `edge-5` cut and deployed by the Principal 2026-12-11; read back on the box (comment of 2026-12-11)

## Comments

### @team-lead — 2026-12-10

Feature started. Branch: `feature/poly-213-caddy-compress-cve`. Tier: Light with seceng's review of the exact sha; roster devops-engineer and seceng.

### @team-lead — 2026-12-10

PR opened: https://github.com/richmosko/polycarpic/pull/220. CI run 48735676303 green on ec42f6b5; seceng passed it (review @ 41f7cb78). Awaiting the Principal's word to merge.

### @team-lead — 2026-12-11

PR run green on 3580c0a1 (image job included); seceng passed ec42f6b5. Merging via PR #220 on the Principal's word (2026-12-11). Closing; the build on main is read right after the merge and noted here on the next branch.

### @team-lead — 2026-12-11

After the merge (2026-12-11): the `build` run on `main` for 544b3ef7 (48833815951) is green, the Caddy scan included; staging deployed it at 17:21Z and was healthy at 17:22Z (`polycarpic-ops status` GREEN, read over SSH at 17:25Z). The Principal cut and pushed the signed tag `edge-5` on 544b3ef7 (release run 48836963736 green) and ran `edge-deploy edge-5`; read back on the box about 19:30Z: edge `edge-5`, Caddy healthy, `caddy build-info` shows klauspost/compress v1.20.1 => v1.20.2. Criteria 5 and 6 are met.
