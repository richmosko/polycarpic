---
id: POLY-183
title: Caddy image: busybox CVE
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: devops-engineer
paths: [process/cairn/issues/POLY-183.md, process/cairn/issues/POLY-180.md, process/cairn/issues/POLY-106.md, infra/caddy/**, infra/lint/**, tests/infra/**, tests/ci/**, docs/INFRA/**, docs/SECURITY/**, docs/*/*.pdf, process/STATE.md, process/cairn/reviews/POLY-183/**]
labels: [infra, security]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/189
created: 2026-12-02
updated: 2026-12-02
---

The `build` workflow on `main` fails since 2026-12-02 08:25Z (run 46840681756, commit c36da2e9): the Trivy scan of the Caddy image reports CVE-2026-140044 (HIGH, fixed) in `busybox`, `busybox-binsh` and `ssl_client` 1.37.0-r31 of its Alpine 3.24.4 base; the fixed version is 1.37.0-r32. The build of f465afae passed at 05:40Z the same day, so the advisory is new. Nothing is built or signed while the scan is red, so staging stays on the last good image and POLY-181 (PR #187) is not deployed. INFRA's patch rule applies: high with a fix, within 7 days, dispatched by the team-lead.

## Acceptance criteria

- [x] The Caddy image's final stage carries busybox, busybox-binsh and ssl_client at 1.37.0-r32 or later, by the same means the Dockerfile already uses for `libcrypto3` and `libssl3` (or a newer pinned base digest, if one carries the fix; devops says which and why). — `apk info -v` on the rebuilt image shows all three at 1.37.0-r32; the pinned base digest is still the registry's 2.11.9, so the floor line is the route.
- [x] Trivy on the built Caddy image reports no fixable critical or high finding; shown locally with the pinned Trivy before the PR, and by the `build` run on `main` after the merge. — local: pinned Trivy 0.76.2, 3 HIGH before and exit 0 after (devops hand-off, recorded in `process/cairn/reviews/POLY-183/security-review.md` §2); the `build` run on `main` after the merge is read under POLY-106 and noted in a comment here
- [x] Every guard that reads the Dockerfile still passes (`check-pins`, the infra lint fixtures, `tests/ci`), and any test that pins the `apk add` line is updated, not removed. — `node infra/ci/check-pins.mjs .github infra/ci`: all uses pinned (lead, main checkout); `vitest run -c tests/infra/vitest.config.ts`: 731 pass; `vitest run -c tests/ci/vitest.config.ts`: 978 pass; `tests/infra/edge-static.test.ts`: the WANT line updated, one new red case
- [x] seceng reviews the exact sha: the change adds nothing but the fixed packages, and says what the running Caddy on staging is exposed to until an edge tag is deployed. — `process/cairn/reviews/POLY-183/security-review.md` @ ffd071c6: four verdicts on 43146051; the box fact is in the comment of 2026-12-02
- [ ] After the merge the `build` run on `main` is green and staging deploys it; the lead reads `polycarpic-ops status` on the box. — deferred to POLY-106 (it can only be read after the merge; the lead reads it at once and notes it here)
- [ ] Left for the Principal: the running edge keeps the old packages until a signed `edge-<n>` tag is cut and deployed (INFRA; the tag is cut in the Principal's own terminal). — deferred to POLY-106 (the Principal cuts `edge-4`; due by 2026-12-09 under INFRA's patch rule)

## Comments

### @team-lead — 2026-12-02

Feature started. Branch: `feature/poly-183-caddy-busybox-cve`.

### @team-lead — 2026-12-02

Box fact for seceng's review point 3 (read-only, 2026-12-02 08:40Z, `polycarpic-edge-caddy-1` on staging): `docker top` shows one process, `caddy run --config /etc/caddy/Caddyfile --adapter caddyfile`, as uid 10010; `docker inspect` shows Entrypoint null, Cmd `caddy run …`, User 10010:10010, read-only root, CapDrop ALL, no-new-privileges. No shell, `httpd` or `wget` runs in it. Staging's app was `sha256:d5f0bf246925`, deployed 05:51Z, healthy: still the image from before POLY-181.

seceng's verdict (`process/cairn/reviews/POLY-183/security-review.md` @ ffd071c6): the change adds only the fixed packages; the local scan is enough to merge on; nothing reaches the flaw on the running edge; the signed edge tag can wait for the Principal and is due by 2026-12-09 under INFRA's patch rule.

### @team-lead — 2026-12-02

Checks green on 275df889 (run 46843686855); seceng passed 43146051. Merging via PR #189 on the Principal's word (2026-12-02). Closing; the build on main and the box are read under POLY-106.

### @team-lead — 2026-12-02

After the merge (2026-12-02): the `build` run on `main` for 55f3b054 (46846080075) is green, the Caddy scan included. Staging deployed it at 09:05Z and was healthy at 09:07Z (`polycarpic-ops status`: app `549f4742bb8e`, deploy `55f3b05`). Criterion 5 is met; `edge-4` stays with the Principal, tracked on POLY-106.
