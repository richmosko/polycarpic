---
id: POLY-174i
title: Offers: Caddy image OpenSSL fix
status: done
milestone: POLY-M1
parent: POLY-174
blocked_by: []
assignee: devops-engineer
paths: [infra/caddy/**, infra/ci/**, tests/infra/**, .trivyignore, docs/INFRA/**, process/cairn/reviews/POLY-174/**, process/cairn/issues/POLY-174i.md, process/cairn/issues/POLY-174.md]
stage: execute
estimate.cost_usd: "4.00"
estimate.gate_cycles: 1
actual.cost_usd: "1.0177"
actual.tokens: 3534008
actual.gate_cycles: 1
actual.wall_clock: 121
ratio: "0.25"
labels: []
priority: null
pr: null
created: 2026-12-01
updated: 2026-12-01
---

CI's image job fails its Trivy scan on the branch (run 46702265725): CVE-2026-124709, HIGH, in libcrypto3 and libssl3 3.5.9-r0 of the Caddy derivative's Alpine 3.24.4 base; fixed in 3.5.9-r2. Not caused by the offers build; it blocks this PR's CI. Bring the image to the fixed packages with the pin discipline INFRA already uses, no scanner exemption.