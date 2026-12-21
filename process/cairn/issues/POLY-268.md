---
id: POLY-268
title: Staging box: old images never removed
status: in-progress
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

## Comments

### @team-lead — 2026-12-20

Feature started on the Principal's word of 2026-12-21 ("run POLY-268 now"). Branch: `feature/poly-268-staging-image-cleanup`. Tier: Standard; this comment is the plan that stands in for a ruling.

1. The keep set is the one `_prune` already builds in `infra/ops/lib/deployer.py`: the `current` and `previous` pointers of prod, staging and, until prod has a `current`, edge. An image is removed only if it belongs to a release no pointer names. It is named by the digests that release's `images.env` lists, never by tag, age or "dangling".
2. Fail closed: an unreadable or damaged pointer removes nothing; a release folder whose `images.env` cannot be read removes none of its images. No `docker image prune`, `system prune` or `rmi -f`. Docker's own refusal to remove an image a container uses is kept as a second guard, not the only one.
3. Order: images go before their release folder, so a failed removal leaves the folder and its image list for the next run.
4. A removal failure never fails or unwinds a healthy deploy; it is reported once, as type and count, never an image's full reference list in an alert.
5. The 450 images already on the box belong to release folders long since removed, so step 1 cannot name them. The one-time cleanup is a runbook step for the Principal: list every image id, subtract the ids the kept releases and running containers use, remove the rest by id; disk read before and after; complete and pasteable, marked not run.
6. `polycarpic-ops status`: the disk line says how much image space is reclaimable and warns below RED.
7. qa's reds first, on the ops container harness; one container suite at a time, with the lead's slot. One seceng read of one sha. INFRA states the behaviour; no history text.

This session runs with the shell sandbox on and not yet restarted (POLY-224 stage 2). A refused tool call is reported, never retried another way.
