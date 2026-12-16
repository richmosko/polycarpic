---
id: POLY-234
title: Caddy image: Go and x/net CVEs
status: done
milestone: POLY-M2a
parent: null
blocked_by: []
assignee: devops-engineer
paths: [infra/caddy/**, infra/lint/**, infra/ci/**, tests/infra/**, tests/ci/**, docs/INFRA/**, docs/SECURITY/**, process/STATE.md, process/cairn/issues/POLY-234.md, process/cairn/reviews/POLY-234/**, infra/backup/**]
labels: [infra, security]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/248
created: 2026-12-16
updated: 2026-12-16
---

The CI `image` job fails since 2026-12-16 08:43Z (run 49755490850, PR #247): Trivy reports seven HIGH findings with a fix in `/usr/bin/caddy` of our Caddy image. The same job passed at 08:26Z on the same Dockerfile, so the advisories are new.

- `golang.org/x/net` v0.62.0: CVE-2026-97044, CVE-2026-97047; fixed in 0.64.0.
- Go standard library 1.27.4: CVE-2026-97044, CVE-2026-97047, CVE-2026-97048, CVE-2026-97049, CVE-2026-97053; fixed in 1.27.5 (and 1.26.12).

The backup tools image has the same seven findings, in rclone v1.76.0 (x/net v0.62.0, Go 1.27.3); the scan reads it after Caddy, so CI had not reached it. The app and Postgres images are clean (devops-234, 2026-12-16).

Until it is fixed, every PR that runs the `image` job is red, PR #247 (POLY-212) included, and the `build` run on `main` would be red too, so nothing deploys. INFRA's patch rule applies: high with a fix, within 7 days.

Tier: Light with seceng's review of the exact sha, as POLY-213. Roster: devops-engineer, seceng.

## Acceptance criteria

- [x] The Caddy binary is built with `golang.org/x/net` at v0.64.0 or later and with Go 1.27.5 or later, each pinned; the Dockerfile's comment says why and when to drop each. — infra/caddy/Dockerfile @ 7327f04d0 (builder re-push digest 409a9e51 for Go 1.27.5, x/net v0.64.0); tests/infra/image/caddy-build.test.ts reads both out of the binary
- [x] Trivy on the built Caddy image reports no fixable critical or high finding, shown locally with the pinned Trivy; the other images we build are scanned too, and any finding in them is named. — `bash infra/ci/image.sh scan` with Trivy 0.76.2 (local arm64): before, Caddy 7 HIGH and tools 7 HIGH (rclone), app 0, postgres 0 on a --no-cache build; after, Caddy 0 and tools 0
- [x] The rclone binary in the tools image has the same two fixes, each input pinned by checksum, and the backup and restore tests pass with it. — infra/backup/tools.Dockerfile builds rclone v1.76.0 from source (golang 1.27.5 by digest, source SHA-256, x/net v0.64.0 by module hash); tests/infra/image/tools-build.test.ts green. Open: the backup and restore tests run only in CI (they cannot run on this machine)
- [x] The tests that pin the build line and the binary's versions are updated, with a case for the Go version that goes red on 1.27.4. — tests/infra/edge-static.test.ts, tests/infra/image/caddy-build.test.ts and tools-build.test.ts (Go >= 1.27.5, red on 1.27.4 and 1.27.3 before the fixes), tests/infra/shipped-apt.test.ts (the planted upgrade moved to the build stage; the unzip allowance removed)
- [x] seceng reviews the exact sha, and says what the running Caddy on staging is exposed to until an edge tag is deployed. — process/cairn/reviews/POLY-234/security-review.md: PASS on 90c808122, merge on a green PR `image` job (within its cap) and green backup and restore jobs; edge tag due by 2026-12-23 08:43Z
- [x] After the merge the `build` run on `main` is green and staging deploys it. — build run 49763979621 green on 7b53290cc; staging healthy on 7b53290cc at 09:37Z (`polycarpic-ops status`, deploy.log)
- [x] Left for the Principal: the running edge keeps the old binary until a signed `edge-<n>` tag is cut and deployed. — `edge-6` cut on 66a0b6a72 and deployed by the Principal 2026-12-16; read on the box 17:28Z: healthy, Go 1.27.5, x/net v0.64.0

## Comments

### @team-lead — 2026-12-16

Feature started. Branch: `feature/poly-234-caddy-go-cves`. Tier: Light with seceng's review of the exact sha; roster devops-engineer and seceng. It blocks PR #247 (POLY-212), the last of POLY-M2a.

### @team-lead — 2026-12-16

PR opened: https://github.com/richmosko/polycarpic/pull/248. CI runs now; seceng reviews 90c808122. The merge waits for the Principal's word.

### @team-lead — 2026-12-16

CI run 49761130422 green on c4d27caee: the image job in 8 min 45 s (cap 20), all four backup shards, provision and deploy-real. That run is criterion 3's proof. seceng passed 90c808122. Merging via PR #248 on the Principal's word (2026-12-16). Closing; the build on main and the edge tag (criteria 5 and 6) are noted here on the next branch.
