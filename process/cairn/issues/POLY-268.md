---
id: POLY-268
title: Staging box: old images never removed
status: todo
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P1
pr: null
created: 2026-12-20
updated: 2026-12-20
---

The staging box keeps every image it ever pulled. Read 2026-12-21 00:45Z: `/` 57 GB of 75 GB (80%, `polycarpic-ops status` RED on disk); `docker system df` 453 images, 3 active, 58.69 GB, 57 GB reclaimable (97%). Each build's four images (`polycarpic`, `-caddy`, `-tools`, `-postgres`) stay as untagged `<none>` entries. Disk went 67% (12-17), 74% (12-20), 80% (12-21), about 1 GB a deploy; 15 GB is left.

Cause, read from the code: `infra/ops/lib/deployer.py` `_prune` removes release folders no pointer names and their saved renders. Nothing removes the Docker images of those releases.

## Acceptance criteria
- [ ] After a healthy deploy, images named by no `current` or `previous` pointer of prod, staging or edge are removed; images of a kept release stay, so a rollback needs no pull.
- [ ] An unreadable or damaged pointer removes nothing (the same rule as the release folders).
- [ ] The removal names images by digest from the pointers; it never runs a blanket `docker image prune -a` or `system prune`.
- [ ] A removal failure does not fail or unwind a healthy deploy, and is reported once.
- [ ] `polycarpic-ops status` shows reclaimable image space, and warns before the disk line goes RED.
- [ ] A one-time cleanup of the existing 450 images is a runbook step with its complete command, run by the Principal, with disk read before and after.
- [ ] seceng reads the removal: what it can delete if a pointer is forged, and that it cannot remove a running container's image.

Tier: Standard; devops-engineer builds, qa-engineer tests on the container harness, seceng reads.
