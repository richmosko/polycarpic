---
id: POLY-255
title: Box memory caps measured
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/287
created: 2026-12-18
updated: 2026-12-26
---

The container memory caps on the one box are overcommitted on paper: long-running services sum to 7,360 MB of 8,192, and with the one-shot containers at their caps (migrate 512, operator 256, backup 256, uploader 128) the total is 8,512 MB. Only the auth and parser caps rest on a measurement (POLY-196 memory.md). Staging uses under 1 GB.

## Acceptance criteria
- [ ] Each service's peak is measured under a stated load and recorded. — deferred to POLY-288
- [x] Caps are set from the measurements, and the sum with every one-shot container at its cap fits the box with stated headroom. — tests/infra/memory-budget.test.ts: every cap together, plus the host, leaves the stated spare
- [x] INFRA states the budget and what happens when it is exceeded. — docs/INFRA/index.html §2.2: The memory budget; When a cap is exceeded; How a kill shows

Found in POLY-196 by devops-engineer. Do before production carries real load.

## Comments

### @team-lead — 2026-12-25

Started with /work-issue (POLY-280 pilot, issue 1). Branch `feature/poly-255-box-memory-caps`. First read of the box: process/cairn/reviews/POLY-255/box-read.md.

Premise check: the box has 7,751 MiB, not 8,192. Caps: long-running 7,360, one-shots 1,152, host about 720 in use: 9,232 against 7,751. No load tool exists for web, worker or postgres, and production is not provisioned, so its caps cannot be measured.

Plan is held on one Principal decision: the size of the production box (an outside-provider cost), which decides whether caps are cut or left.

### @team-lead — 2026-12-25

Plan. The Principal chose B on 2026-12-26: stay on the 8 GB plan and cut caps to fit ("if it comes down to it, we can focus later on streamlining some of this").

New caps (MiB). prod: postgres 2,048 (was 3,072), web 512 (768), worker 512 (768); auth 256, parser 160, migrate 512, operator 256, backup 256, uploader 128 unchanged. staging: postgres 512 (1,024), web 256 (384), worker 256 (384), migrate 256 (512); auth 256, parser 160, operator 256 unchanged. caddy 128. Staging `shared_buffers` 128 MB (384). Every cap at once: 6,720; host 768; spare 263 of 7,751.

Criteria and proof:
1. Each service's peak measured under a stated load: box-read.md (start-up and idle, the only load that exists); web under 512 held connections (tests/db/web-server-limits.test.ts S7); auth and parser from POLY-170 and POLY-196. Production and the one-shot containers cannot be measured yet: stated, with a follow-up issue.
2. Caps fit with stated headroom: tests/infra/memory-budget.test.ts (red on today's caps: 9,280 + 768 + 256 against 7,751).
3. INFRA states the budget and what happens when it is exceeded: docs/INFRA §2.2.

Files: infra/compose/{prod,staging}.yml, infra/deploy/compose-allow.json, infra/postgres/postgresql.staging.conf, tests/infra (budget test, guard fixtures, S7 bound), docs/INFRA, process/DECISIONS.md. Expected risk: high (box). The deploy follows INFRA §8.15: install.sh before the release deploys, and the first deploy has no rollback.

Decisions taken: the production cuts rest on no measurement (the Principal's choice); staging migrate 256 is also unmeasured, and staging is where a too-small cap shows first. Estimate: 90 minutes, $25.

### @team-lead — 2026-12-26

Criterion 1 is partly met and deferred to POLY-288: staging and caddy are measured at start-up and idle on the box (box-read.md), auth, parser and web's connection limit by earlier tests. Production and the one-shot containers cannot be measured until production carries load. Caps differ from the plan after review: staging web keeps 384 MB (the export, ARCH 3.4c) and staging postgres takes 384 MB with shared_buffers 96 MB. Review: process/cairn/reviews/POLY-255/review.md.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/287. Closes when it merges.

### @team-lead — 2026-12-26

Pilot record (POLY-280, issue 1). Start 2026-12-26 07:19Z, PR open 08:08Z (49 min), merged 08:25Z as a81f4fb2e (PR #287), staging healthy 08:37Z (78 min). One CI run on the PR (19 pass), one pdf run, about $10. The Principal was asked twice: the box size (B) and install.sh (yes); the merge was given as "merge it when green".

Box: install.sh from a81f4fb2e gave ops git-a81f4fb2e9b1 (previous git-1fe007084938). Deploy log: candidate 08:35:16Z, up 08:35:57Z, healthy 08:37:00Z, digest 1068674f7619, STATUS GREEN. Caps read back from the box: postgres 384 MiB, web 384, worker 256, auth 256, parser 160; shared_buffers 96MB; no out-of-memory kill in the kernel log; host 999 MiB used of 7,751. Staging web's RestartCount is 1 after this deploy and after the 07:16Z one (for POLY-288).
