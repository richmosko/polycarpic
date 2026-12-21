# POLY-268 security read (seceng)

Read at `80aed721e`: `git diff main...80aed721e -- infra/ docs/INFRA/`. No container suite was run. `test_deploy_image_prune.py` was run alone on macOS: 36 pass.

The sweep command was read again at `866970f02`, after the builder replaced it.

**Verdict.** Nothing blocks the merge. The deploy code passes. F1 (the one-time command in INFRA §8.17) was unsafe at `80aed721e` and is closed at `866970f02`. F2 (held images never removed once prod is live) is closed at `15a18d3ef`. The last section covers the changes up to `b70601c3f`.

## Findings

### F1: the §8.17 sweep could remove a kept release's images (closed at `866970f02`; was `docs/INFRA/index.html:1050-1060`)

The script as it stood at `80aed721e` was run against a stub `docker` with releases `cur` and `prev`.

| Case | Result |
|---|---|
| Both lists good | Only the old images go |
| `prev` has no readable `images.env` | **All of `prev`'s images go.** `cat` fails, but nothing checks the exit code of `refs=$(...)` |
| `prev`'s list is one line short | **The unlisted image goes** |
| An image arrives after the keep list is made | **It goes** |
| The keep file cannot be opened | Nothing goes (`comm` fails). A partly written keep file is not checked either |

1. **No deploy lock.** The timer fires every 5 minutes. A deploy that has pulled images but has not yet adopted its folder has them in no `sha256-*` folder and no container, so the sweep removes them. `up` and one-off runs use `--pull never` (`stack.py:48,52`), so the deploy then fails. A failed `check-config` run quarantines the digest for good (`deployer.py:922`), so a good release would be banned.
2. **A missing or short list is ignored.** Docker protects only images that have a container. `tools` images and all of `previous` normally have none. With `--pull never`, a rollback without its images fails; it does not download them.

**At `866970f02`** the command takes the deploy lock itself (it waits up to 10 minutes), requires each remaining release to list exactly the four strict refs, checks every pointer, and prints the ids before it removes them. The keep file is gone. qa's `test_runbook_image_sweep.py` passes (4 tests, fake `docker` and `flock`). Two pointer cases that file does not cover were tried in its harness: a damaged pointer, and a pointer to a missing folder. Each removed nothing.

It has not been run against a real Docker or a real `flock`. It is safe to hand to the Principal. What it can remove on the real box: every image that no container (running or stopped) uses and no release folder lists. Two groups §8.17 does not mention, both harmless:
- Images that are not polycarpic's, such as the upstream Postgres image `restore-lib.sh:196` uses. It is downloaded again when next needed.
- Images in a `held-images` record. The next retry pulls them again.

On a box where prod has a `current` and an old edge pointer remains, the sweep stops with `names a release folder that is missing` (the same cause as F2). It removes nothing.

### F2: after prod's first deploy, held images are never removed (closed at `15a18d3ef`, did not block; was `release.py:622`)

`_prune` ignores edge's pointers once prod has a `current` (`deployer.py:1022`) and removes edge's folders. Nothing removes the pointer files. `kept_names` still counts edge, finds no `images.env` for it, and treats that as an unreadable kept list. From then on `release_held` and `pulled_images_gone` remove nothing, for any project.

Measured with the test harness: with an edge pointer, 4 held images and 4 record lines remain after three calls, with `deploy: images: 4 not removed (error)` each time. Without the edge pointer, all 4 go. With the 5-minute timer that line repeats every poll.

Nothing is wrongly deleted. Fix: `_prune` and `kept_names` share one function for the keep set, with the edge rule in it. Test: prod `current` set, an edge pointer left behind, one held digest; the images and the record go.

## The six questions

**1. Forged or damaged files.** All three are root's: `images.env` and the pointers and record are written 0644 in 0755 folders by the root-run deploy, and the compose guard refuses a container mount of the state folder (`compose_guard.py:19`). Someone who can write them already has root, so nothing here adds reach.

| File | Damaged | Forged but well formed |
|---|---|---|
| Pointer | Removes nothing (`release.py:631`, `deployer.py:1027`) | Naming no folder: removes nothing (`images.py:42`). Naming another release on the box: the real release's images become removable, except those a container uses. The folder removal already had this exposure |
| `images.env`, kept release | Removes nothing (`images.py:42`) | Its real images lose protection. A restore of that release is refused anyway, by the tree hash (`deployer.py:1117`) |
| `images.env`, old release | Its images and folder stay | Can name only the project's four repositories, and never a digest a kept release lists (`images.py:52`) |
| `held-images` | Removes nothing, is not rewritten (`release.py:695`) | The same limit (`images.py:93`) |

The candidate's own `images.env` comes from the release bundle, but each sibling is attested against the same commit before the folder is adopted.

**2. Running, `current` or `previous` images.** No path in the deploy code removes them while the pointers and lists are true. Every removal goes through `remove_releases` or `remove_pulled`, and both subtract the kept digests first. Pointers are saved before the prune runs. Docker's refusal is the second guard for images with a container; qa's fixture records that text as measured on Docker 29.5.2. The sweep now has the same protection: F1.

**3. The docker argv.** One call site, `images.py:60`: `docker image rm <ref>`, no option, no shell, no force, no prune. A ref from a file must match a full-line pattern of fixed registry, one of four repositories and 64 hex digits (`images.py:27`, `release.py:681,708`), so an option, a tag or another repository cannot pass. A ref from the run itself is built from a checked digest.

**4. Skipping the pull.** Safe. `attest` runs on every image in every run, before the inspect (`release.py:430`). The skip needs the exact `repo@digest` in `RepoDigests`, and the second inspect with the commit label check still runs (`release.py:415-424`). The digest names the content, and a pull of a digest the box holds would not download the layers again. Changing the local store needs root.

**5. Failure text.** Counts and one of `in-use`, `timeout`, `error`; or the fixed text `record unreadable`. Docker's stderr is never printed. The status lines add only a size that matches a strict pattern (`01_disk.py:30`) and the fixed words `held` or `held unreadable`.

**6. The sweep command.** Safe to hand over as written at `866970f02`; not as it stood at `80aed721e`. See F1.

## SECURITY doc

No change needed: no new trust boundary, control or accepted risk.

## Reread at `b70601c3f`

Read: `git diff 866970f02..b70601c3f -- infra/ docs/INFRA/ tests/infra/ops/`. **Both are closed, and nothing blocks the merge.**

**F2, one keep set: closed (`15a18d3ef`).** `kept_names` (`release.py:622`) now holds the edge rule, and `_prune`, the refused candidate and the held record all use it. The reproduction above now leaves no held image, no record line and no error. A damaged prod or staging pointer still removes nothing. The keep set is the one `_prune` already used, so no kept release loses protection.

**§8.17, the four repositories only: closed (`b70601c3f`).** The sweep removes an id only when every repository name it carries matches an anchored pattern for the project's four. Any other unused image, `<none>` included, is left and printed as `skipped`. This replaces the note under F1 that it also removes images that are not polycarpic's. It ignores edge pointers once prod has a `current`, so it no longer stops on such a box; a damaged prod pointer still stops it.

The sweep compares ids from three Docker commands, so a difference in format would drop a kept image from the comparison. On a real local Docker the ids from `image inspect` and `image ls --no-trunc` had the same form (read-only commands).

Tests run alone: `test_deploy_image_prune.py` 37 pass, `test_runbook_image_sweep.py` 7 pass. Not run: the sweep as a whole on a real Docker or a real `flock`, and any container suite.
