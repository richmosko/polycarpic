---
id: POLY-268
title: Staging box: old images never removed
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: devops-engineer
labels: []
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/279
created: 2026-12-20
updated: 2026-12-20
---

The staging box keeps every image it ever pulled. Read 2026-12-21 00:45Z: `/` 57 GB of 75 GB (80%, `polycarpic-ops status` RED on disk); `docker system df` 453 images, 3 active, 58.69 GB, 57 GB reclaimable (97%). Each build's four images (`polycarpic`, `-caddy`, `-tools`, `-postgres`) stay as untagged `<none>` entries. Disk went 67% (12-17), 74% (12-20), 80% (12-21), about 1 GB a deploy; 15 GB is left.

Cause, read from the code: `infra/ops/lib/deployer.py` `_prune` removes release folders no pointer names and their saved renders. Nothing removes the Docker images of those releases.

## Acceptance criteria
- [x] After a healthy deploy, images named by no `current` or `previous` pointer of prod, staging or edge are removed; images of a kept release stay, so a rollback needs no pull.
- [x] An unreadable or damaged pointer removes nothing (the same rule as the release folders).
- [x] The removal names images by digest from the pointers; it never runs a blanket `docker image prune -a` or `system prune`.
- [x] A removal failure does not fail or unwind a healthy deploy, and is reported once.
- [x] `polycarpic-ops status` shows reclaimable image space, and warns before the disk line goes RED.
- [x] A one-time cleanup of the existing 450 images is a runbook step with its complete command, run by the Principal, with disk read before and after.
- [x] seceng reads the removal: what it can delete if a pointer is forged, and that it cannot remove a running container's image.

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

### @qa-engineer — 2026-12-20

**Validate: pass at `c50599c13`, with one CI job still to be confirmed (`cairn`, below).** The build is `b70601c3f`; the commits after it add only a test and seceng's reread.

Tests are in `tests/infra/ops/`: P = `test_deploy_image_prune.py`, S = `test_status.py`, W = `test_runbook_image_sweep.py`.

| Criterion | Proved by |
|---|---|
| 1. Unnamed images go, kept ones stay, rollback pulls nothing | P `test_the_four_images_of_a_release_no_pointer_names_go_...`, `test_the_images_of_current_and_previous_of_prod_and_staging_stay_...`, `test_the_third_deploy_removes_the_first_ones_images_and_a_rollback_then_pulls_nothing` |
| 2. A damaged pointer removes nothing | P `test_a_damaged_or_unreadable_pointer_removes_no_image_and_no_folder_...`, `test_a_kept_release_whose_images_env_cannot_be_read_stops_every_removal` |
| 3. By digest, never a blanket prune | P `test_no_run_ever_uses_a_blanket_removal_or_a_force_option`; every P deploy also checks each removal's exact form |
| 4. A failed removal does not fail the deploy, reported once | P `test_a_failed_removal_leaves_the_deploy_healthy_and_is_one_line_...`, `test_failures_in_two_releases_are_still_one_line_...` |
| 5. Status shows reclaimable space, warns before RED | S `test_disk_warns_from_70_to_79_...`, `test_disk_shows_the_images_row_alone_...`, `test_disk_image_space_that_cannot_be_read_...` |
| 6. One-time cleanup is a runbook step | INFRA 8.17: complete, disk read before and after, marked not run. W runs the page's own text (8 tests). **The tick covers the step, not a run: the Principal has not run it** |
| 7. seceng's read | `process/cairn/reviews/POLY-268/security-read.md`, reread at `b70601c3f`: nothing blocks |

Also covered: a candidate that will be retried keeps its images and is not pulled again; one refused for good loses them (P classes `Held`, `Refused`, `RefusedShared`).

**Runs**
- Local, macOS sandbox: 796 tests in 69 files, 22 failures, all from the sandbox (`sandbox-test-breaks.md`).
- 16 faults planted in the real build: all 16 turned a test red.
- CI run 50711652397 on `b70601c3f`: `provision` (the ops tests on Linux) and `deploy-real` (first deploy and rollback on real Docker) passed, as did every other job but `cairn`.
- `cairn` failed on `test_milestone_windows_cache.py`, a count of overlapping git lookups that the lead read as unrelated. **Its rerun is pending; the lead confirms it before the PR.**

**Not tested**
- The 8.17 sweep has run only against a fake `docker` and `flock`, never real ones.
- `deploy-real` has no assertion about image removal; the removal itself is tested against the fake. Docker's answers for an image in use and a missing one were measured on 29.5.2.

### @team-lead — 2026-12-20

PR opened: https://github.com/richmosko/polycarpic/pull/279. Closes when it merges. Validate pass (qa-engineer, 6e05fc4b2); seceng pass at b70601c3f. Still to do after the merge: a disk read before and after the first staging deploy, and the Principal's run of INFRA §8.17.
