---
name: infra
description: Use when changing anything under infra/ (the box's operator tool, the deploy, compose files, provisioning, the backup and restore scripts, CI helper scripts), a workflow under .github/workflows, or any Dockerfile, a test image's included. Holds the author's rules for shell on the box, images, CI jobs and what a merge does not deploy, each from a recorded failure; the reviewer's questions are in risk-review and the read after a merge is in verify.
---

# infra

What to settle before a change to the box, the images or the CI workflows is written. Every rule has a recorded failure behind it.

The reviewer reads the same paths against `.claude/skills/risk-review/references/box.md`: read its questions first and build so each answers well. What is read after the merge, and when the box needs `infra/ops/install.sh`, is `.claude/skills/verify/SKILL.md`. Which suite runs where is `.claude/skills/testing/references/suites.md`. None of the three is repeated here.

## Shell that runs on the box or the laptop

- Under `pipefail`, never pipe into a reader that leaves early (`grep -q`, `awk '… exit'`, `head`): the writer dies of SIGPIPE and the line fails or, inside an `if`, reads as the other answer. Read to the end (POLY-104: `provision --stage host` exited 141 on the box, and `infra/drill.sh` DR3 could report PASS with a password in the file).
- A fake of a tool prints as much as the real one. Three lines fit in a pipe and hide the fault above (POLY-104: the fake `apt-cache` listed three versions; the box lists about fifty).
- Check a producer's output before it is sent anywhere. `ssh`'s exit 0 says nothing of the command that fed it (POLY-104: a failed `git archive` was hidden and the install could report success after sending part of the tree).
- A check does not read the table it checks. Give it its own statement of what must be true (POLY-104: `provision.sh` gave staging secrets the prod groups, and `infra/provision-check.sh`, using the same table, passed it).
- A check that covers prod and staging is tested with each project's own config (POLY-104: the settings check asked prod's list of staging and failed after a correct deploy; its test had started "staging" with the prod file).
- Nothing runs as root on bytes another process could have written. Check the content, not the folder (POLY-269: the box ran `install_box.py` as root from a temp folder with no content check).
- Whatever prints server or bucket output goes through a filter that is pinned by a test, and stays where no row data can reach it (POLY-190: the scratch server's log print is safe only before a load; `tests/infra/restore-log-print.test.ts` holds it to `scratch_wait` in `infra/backup/restore-lib.sh`).
- A restore check proves where replay ended, not only that the base promoted: compare the segment holding `pg_last_wal_replay_lsn()` with the newest one listed (POLY-190: a segment missing from the middle ends recovery there and the base still promotes).

## Images

- A red scan on `main` with no change of ours is a new advisory. The fix is a version floor in the image's existing install line and nothing else in the Dockerfile (POLY-183: a busybox advisory arrived three hours after a green build; three floors in one line fixed it).
- A base pinned by digest stays as old as its pin. The image upgrades its packages on top, or the pin has something that refreshes it (POLY-167: `infra/backup/tools.Dockerfile` pinned a digest older than a fix and installed no upgrades; no build of `main` passed).
- Start a changed image once under the compose settings it ships with: `cap_drop`, `read_only`, the user (POLY-104: the Caddy binary carried a file capability, `infra/compose/edge.yml` drops them all, and the first edge deploy ended in a rollback).
- Anything a deploy adds, something removes (POLY-268: the box kept every image it pulled and reached 80% of its disk at about 1 GB a deploy).
- Set a memory cap from how the peak grows with input (measure 1, 4 and 8 MiB), not from one size: a V8 heap flag does not bound Buffers, and `pids_limit` counts threads (POLY-196: the parser server recopied its buffer per chunk and was OOM-killed inside its caps).
- Check a pinned digest against upstream with no container run: `docker buildx imagetools inspect <image>@sha256:<digest>`. Look it up by digest, since the tag may have moved after the pin (POLY-234's review ran the check; POLY-284: `postgres:17.12` now answers a newer digest, and the pinned one still resolves).

## CI workflows

- A job's path filter names everything the job runs or imports (POLY-102: a change to the tenancy package skipped the row-level-security tests, and the `db` job was broken on `main` unseen).
- A script that `.github/workflows/ci.yml` and `.github/workflows/build.yml` both call is read in both settings before it changes. The `build.yml` jobs that call `infra/ci/image.sh` run no `pnpm install` (POLY-186: the script gained an import, every pull request was green, and on `main` the scan, the SBOM and the attestations were skipped).
- A step that runs only on `main` gets one real run before the merge (POLY-132: the first `build.yml` run pushed the image and failed with "No such image"; nothing was scanned or attested).
- After a change to `infra/ci/changes.mjs` or a new test file, run `tests/ci`: `tests/ci/db-areas.test.ts` fails on a file in no list (POLY-147: a new database test was in no area and nobody had run `tests/ci`).
- A required job downloads nothing it could carry in the image or the cache (POLY-86: `playwright install --with-deps` could not reach Ubuntu's package hosts on three attempts).
- When a change touches `infra/backup/`, the drill or a typed count the backup tests hold, dispatch CI at the first build push and read the `backup` job's minutes against its cap. This Mac cannot run those tests (POLY-188: a typed trigger count reached the pull request red; POLY-229: nine new drill cases at 33 s each took the job to its 20-minute cap).

## What a merge does not do

- A new mounted secret file needs its value, or `none`, in the prod root and the staging root: write both in the steps, and say what `provision-check` prints for each (POLY-77: after a staging-only step, H6 failed on the prod root and was left standing).
- A Caddy or edge change reaches the running edge only when the Principal cuts and deploys an edge tag. Say so in the pull request, with what stays exposed until then (POLY-106: the edge kept the flawed busybox after the fix merged, until `edge-4`).
- A release that changes a pinned compose value such as `mem_limit` is quarantined until the operator installs the new policy, and the first deploy after it has no rollback. Name it in the plan (POLY-165).

## Gotchas

- A test fixture or a review note written as a credential assignment trips the secret scan, and editing the line later does not clear it: the commit stays in the scanned range. Write fixtures so they do not look like one (POLY-97, POLY-150).
- On this Mac `pnpm pre-pr` cannot exit 0 for a change under `.github/`; the one allowed push on that red is in `work-issue` (POLY-295).
