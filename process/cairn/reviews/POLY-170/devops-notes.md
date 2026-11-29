# POLY-170f: devops notes before the ruling (devops-170, 2026-11-29)

Read from the code at 98811962. No container run and no change to compose, ops or workflow. `(unmeasured)` marks a claim with no run behind it.

## 0. Two findings that affect the ruling

**F1. The queue's 503 cannot be reached from sign-in as the code stands.** `/sign-in/email` runs inside `withSignInTx` (`packages/auth/src/handler.ts`), which takes a pool client before BetterAuth runs and holds it through scrypt. `configureAuthPool` gets no `max`, so pg's default of 10 applies, and `connectionFrom` sets no `connectionTimeoutMillis`. So at most about 10 of these requests can be at the hash (2 running, about 8 waiting). The rest wait for a client with no bound and no deadline. A queue of 32 would never overflow, and waiting requests hold open transactions that other database requests need. The sign-up paths also run in a transaction (`withContextFreeTx`). Not run (unmeasured). The ruling should put admission (slot or queue refusal) before the transaction opens, or size the queue below the pool and say what bounds the pool wait.

**F2. The healthcheck runs inside the limit.** Compose runs `node -e fetch(...)` in the auth container every 30 s, so a second Node process shares the 192 MiB cgroup. POLY-168's stand-in had none. Its light helper had 19 MiB anon. If the healthcheck costs about as much, the branch peak at 2 hashes goes from 150 to about 170 MiB, leaving about 22 spare, under the 32 required (unmeasured). The measurement must run the healthcheck during the burst.

## 1. Measuring the real service on amd64

- **Harness: the `deploy-real` job.** It already runs on amd64 the real `staging.yml`, with the built image, the installed deploy tool, a migrated Postgres, and auth with its pool, listener and compose limit. The `image` job would need a second copy of that stack. New file `tests/infra/deploy-real/1-z-auth-memory.test.ts`: files run in name order, so it uses the box left by `1-web-served` and runs before `2-rollback`. A new file needs no workflow edit. The job has `timeout-minutes: 15`; the room left is unmeasured.
- **The driver stays outside the auth cgroup.** Requests are sent from the `web` container to `http://auth:3000`, each with its own `x-forwarded-for` (5 a minute per address) and the right `origin`. A driver inside auth would be charged to the limit (the POLY-168 failure).
- **Healthcheck:** the compose healthcheck command, read from the container's config, is also run by `docker exec` timed to overlap each burst.
- **Swap:** `docker update --memory <L> --memory-swap <L>` on the auth container; assert `memory.swap.max` is 0.
- **Read from the host** (cgroup v2, the container's scope): `memory.peak`, `memory.events` (`oom`, `oom_kill`), `memory.current` at idle; from `docker inspect`: `HostConfig.Memory`, `RestartCount`, `StartedAt`.
- **Fresh cgroup per run:** `docker restart` auth, wait for healthy, re-apply and re-check the limit and swap setting. `memory.peak` is a lifetime maximum and includes file cache, so it errs high.
- **Levels:** 1, 2, 3 and 4 requests at once, a wrong password for a seeded user (verify) and an unknown email (timing hash). Levels 3 and 4 only mean something **without the cap**, so the baseline runs before backend's change lands, with the limit raised to 1g so the kernel cannot cut the peak short. Levels 1 and 2 then repeat at 192m and 256m, because V8 sizes its heap from the limit.
- **Overlap proof:** the rise of peak over idle is reported per level (about 32 MiB per concurrent hash expected). A level that does not rise did not overlap and does not count.
- **Runs:** 5 fresh containers per level per job, over 3 CI jobs (15 samples). The limit is set from the **maximum**, not the mean. Figures go to the step summary and harness log, then to `process/cairn/reviews/POLY-170/` with run URLs. The sampling loop is temporary; the check in 2 and 3 stays.
- This needs CI runs before the limit is chosen, so a PR (or a dispatch) early.
- CI is not the box (kernel and host differ). After the deploy, one read of `memory.peak` and `memory.events` on staging confirms; it needs the user's SSH key and go-ahead.
- A run on this Mac (arm64) is a first look only.

## 2. The burst test

Same file, on the final build at the compose limits.

- Load: 3 rounds of 60 simultaneous sign-ins (above 2 running plus a queue of 32; follow the ruled constants), mixed known and unknown email, distinct addresses, healthcheck overlapping.
- Asserts: every answer is 200, 401 or 503 (no 500, no dropped connection); at least one 503 and at least one 401; `oom_kill` 0; `RestartCount` and `StartedAt` unchanged; peak at most `limit - margin`; peak at least idle plus about 50 MiB (the load really hashed); afterwards health answers and a correct password signs in.
- If sign-up, reset or password change use separate limiter paths, one of them joins the burst so the shared cap is exercised (backend's unit tests cover each call site).
- **Shown red:** one run with the cap constant raised out of the way, recorded with its numbers: expect `oom_kill` of at least 1 or a margin breach. The harness already overlays a file onto the image (`badWeb`), so the same method can build the no-cap image, with no product knob and no env override. Whether that stays as a permanent control or is a one-time record is for the ruling; I prefer one-time plus the load assertion above.

## 3. The check that keeps the limit honest

- **Runtime assertion (the truth):** the burst runs at staging's limit (read from `docker inspect`, equal to `staging.yml`), then again after `docker update` to prod's value read from `prod.yml`. Each: `oom_kill` 0 and `limit - memory.peak >= 32 MiB` (or seceng's figure). It fails on a larger service, a cap raised, scrypt parameters raised, or a limit lowered. A stored "measured peak" number would go stale, so none is asserted.
- **Static:** `staging.yml` / `prod.yml`, the pins in `infra/deploy/compose-allow.json`, `tests/infra/baseline.ts` and the guard fixtures already have to agree (confirm each is red on a mismatch during the build).
- **Trigger gap:** the `deploy` filter in `infra/ci/changes.mjs` lacks `packages/auth/`, most of `apps/auth/src/` and `pnpm-lock.yaml` (a better-auth upgrade). Without them the check misses the changes most likely to break it. Add them, with cases in `tests/ci/changes.test.ts`. Cost: `deploy-real` runs on more PRs. Not a workflow edit.
- Limit: a dependency of auth elsewhere in `packages/` that grows memory is caught only when a deploy path also changes, or by a full dispatch.

## 4. Alert: nothing fires today

An OOM kill of auth (node is PID 1 through `exec`, so exit 137, then `restart: unless-stopped`) raises **no** alert on staging.

- `polycarpic-ops status` item `app` (`infra/ops/status/02_app.py`) reads only state and health from `compose ps`. It is run by hand, shows OK again once auth is back, and does not read `RestartCount`.
- The deploy poll ends at "same digest as current"; its `alert` file covers deploy refusals only, is read by `status`, and is sent nowhere.
- The units installed are backup, uploader and deploy. There is no 5-minute alive ping and no mail from host scripts. The only outside ping is `spool.ping`, for the prod backup check.
- INFRA §6.5 describes both alert paths and the 5-minute ping in the present tense. That is design, owned by POLY-103 (backlog, POLY-M6). I will correct the section in this loop.
- Healthchecks.io is not set up (the team-lead's operator note, 2026-11-27; user's report).

**Smallest change that is an alert** (a slice of POLY-103):

1. `polycarpic-ops watch`, a command run by a one-minute systemd timer: for each deployed project's auth container read `RestartCount`, `StartedAt` and the cgroup's `oom_kill`. Compare with a root-written state file. A higher `RestartCount` or `oom_kill` pings `<url>/fail`, otherwise `<url>`. A new container from a deploy resets the baseline and is not a failure. `oom_kill` also catches the case where the kernel kills the healthcheck process and the service survives. A failed docker read sends no success ping, so silence alerts through the grace period.
2. A host-only secret for that check's URL (the `spool.ping` pattern: URL to curl on stdin), units in `infra/provision.sh`, and a `status` line.
3. Fake-input and clean-input tests in `tests/infra/ops/`.

**Needs the user:** a Healthchecks.io account and one check. Alternative with no new account: the timer mails through Resend, with root reading the mounted key and a new recipient setting; more code and a second use of that key (seceng). A `status` line alone does not meet the acceptance criterion. Installing either on the box takes `install.sh`, `provision --stage host` and the secret. Until then the AC is met in code and tests only. 503s from the cap alert nothing, by design here.

## 5. What a `mem_limit` change needs on the box

**A normal deploy is not enough.** The installed `compose-allow.json` pins `mem_limit` exactly (staging auth `201326592`; `compose_guard.py` F14), and the box reads its own copy, never the release's.

1. After the merge, the staging poll refuses the new release as `guard-pinned`, quarantines it with the installed bundle id, and keeps running the old one. Staging auto-deploys, so this happens within minutes.
2. The operator runs `infra/ops/install.sh <target> --ssh-key <file> --commit <merge sha>`. The new bundle id lifts the quarantine and the next poll deploys; compose recreates auth with the new limit. No `provision` stage is needed for the limit alone.
3. **No rollback for that first deploy.** `restore()` judges `current`'s render with the installed policy, and the old release's 192m no longer matches, so it returns False. An unhealthy new release then ends `rollback-unhealthy` and web, auth and worker are stopped. A manual rollback to the older release is refused the same way, until two releases carry the new value. From the code, not run on a box (unmeasured).

Options for the ruling: (a) no limit change, if the measured peak leaves 32 MiB (F2 makes this doubtful); (b) accept the gap once on staging, with the operator present for the deploy (my recommendation: staging only, prod has no `current` yet); (c) let a pin accept the old and new value for one release, a change to the guard, which is the trust boundary (seceng).

**Swap:** compose sets no `memswap_limit`, so on a host with swap Docker allows swap up to the limit again. The boxes have none (`provision.sh` `no_swap`, `provision-check` H5), so on the box the limit is the hard ceiling. CI runners may have swap (unmeasured), which would let the burst pass falsely: hence the swap step in 1. Adding `memswap_limit` to compose is not needed, and a new key would itself need a guard policy change.

## 5a. How the baseline is run

- File: `tests/infra/deploy-real/1-z-auth-baseline.test.ts`, temporary. It departs from section 1 in one way: each level keeps N requests in flight for 3 s (twice: without, then with the healthcheck back to back), not one shot of N, so the healthcheck is sure to overlap the hashing.
- `deploy-real` last took 11 min 13 s of its 15 (run 46307676610, 2026-11-29), and `2-rollback` was 394 of the suite's 515 s. While the baseline runs, `tests/infra/vitest.deploy-real.config.ts` leaves that one file out; no workflow edit. The exclusion and the baseline file are removed before the PR.
- Trigger: `workflow_dispatch` on the branch with `base` set to the commit before the harness, so `deploy-real` and `image` run and no PR is needed. Three runs, one after another (the concurrency group cancels an earlier run on the same ref).
- 5 samples per level per run, 40 samples; no new sample starts after 8.5 min. Results: the step log, the step summary and the `deploy-real-log` artifact. The baseline is taken (`baseline-amd64.md`); the file and the exclusion are removed.

## 6. What I need

**From architect-170:**
- Where admission happens relative to the transaction and pool (F1), whether the pool gets a `max` or a connection timeout, and which paths answer 503.
- The constants (cap, queue length, deadline), the one file that holds them (the red-proof seam), and the 503 body and headers.
- Order: the amd64 baseline (uncapped, limit raised) before backend's change merges into the branch, and the limit chosen after it, as an addendum or a rule such as "next multiple of 64 MiB with margin above the 15-sample maximum".
- The section 5 option, the alert option, and whether prod's limit is checked in the same run.
- Agreement to widen the `deploy` filter.

**From seceng-170:**
- The margin (32 MiB unless changed), and whether it applies to the maximum with the healthcheck overlapping.
- The alert channel: Healthchecks ping (new host secret) or Resend from root; whether one minute is soon enough.
- A ruling on the rollback gap, and on option (c) if wanted.
- Whether the no-cap red proof must be permanent.

**For the team-lead / user:** a Healthchecks account for a live alert, and an operator `install.sh` run at merge time if the limit changes.
