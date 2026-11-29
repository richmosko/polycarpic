# POLY-170f: the uncapped amd64 baseline of auth's memory (devops-170, 2026-11-29)

The real `auth` service (database pool and public listener) on `staging.yml`, in the `deploy-real` job, before any cap was on the branch. Harness: `tests/infra/deploy-real/1-z-auth-baseline.test.ts` at d0025880 (temporary, since removed); method in `devops-notes.md` sections 1 and 5a.

## Runs

All three are `workflow_dispatch` runs with base `ea686a87`; `deploy-real` passed in each. Between d0025880 and each head, no build commit was on the branch.

| job | run | head | runner kernel | host swap | `deploy-real` time |
|---|---|---|---|---|---|
| 1 | https://github.com/richmosko/polycarpic/actions/runs/46311447771 | 296bb285 | 7.0.0-1018-aws | none | 11 min 37 s |
| 2 | https://github.com/richmosko/polycarpic/actions/runs/46312685507 | 721d74eb | 7.0.0-1020-azure | 3 GiB | 12 min 17 s |
| 3 | https://github.com/richmosko/polycarpic/actions/runs/46314052538 | d0d57028 | 7.0.0-1020-azure | 3 GiB | 12 min 38 s |

x86_64, about 16 GB RAM, Docker 29.4.2, Compose 5.7.1, Node 26.12.0. `memory.swap.max` was required to be 0 in every sample.

## Controls

120 samples (3 jobs, 40 each, 5 per row per job): 0 killed and 0 `oom_kill`. The suite passed in all three jobs, which requires of every sample: only 401 answers, requests in flight equal to the level, at least one healthcheck passing during the second phase, and, at 1g, four in flight peaking more than 40 MiB above one. No healthcheck failed in any sample (grep of the three logs).

## Peaks over 15 samples (MiB, cgroup `memory.peak`)

Each cell is the maximum of a job's 5 samples, as jobs 1 / 2 / 3, then the maximum of the 15. "Spare" is the limit minus the 15-sample maximum with the healthcheck.

| limit | in flight | no healthcheck | with healthcheck | max, with | spare |
|---|---|---|---|---|---|
| 192 | 1 | 122.6 / 121.6 / 122.4 | 143.1 / 142.1 / 141.6 | 143.1 | 48.9 |
| **192** | **2** | 160.2 / 156.2 / 155.7 | 180.0 / 175.1 / 175.0 | **180.0** | **12.0** |
| 256 | 1 | 122.6 / 123.5 / 121.3 | 143.5 / 141.8 / 141.5 | 143.5 | 112.5 |
| **256** | **2** | 158.6 / 156.9 / 156.6 | 178.9 / 176.0 / 176.1 | **178.9** | **77.1** |
| 1024 | 1 | 151.0 / 152.5 / 152.1 | 168.6 / 169.9 / 169.4 | 169.9 | |
| 1024 | 2 | 183.9 / 184.2 / 185.0 | 201.7 / 201.9 / 202.2 | 202.2 | |
| 1024 | 3 | 216.3 / 216.0 / 216.8 | 234.0 / 233.9 / 234.6 | 234.6 | |
| 1024 | 4 | 248.5 / 249.1 / 249.2 | 265.5 / 265.3 / 261.6 | 265.5 | |

## Settled `anon` and idle (MiB, maximum of the 15)

"Idle" is `memory.current` 1.5 s after the service answers; "anon after" is `anon` 2 s after the last request.

| limit | in flight | idle | anon after |
|---|---|---|---|
| 192 | 1 | 85.2 | 90.2 |
| 192 | 2 | 86.6 | 95.0 |
| 256 | 1 | 87.1 | 90.3 |
| 256 | 2 | 84.8 | 94.0 |
| 1024 | 1 | 118.6 | 116.1 |
| 1024 | 2 | 118.6 | 116.6 |
| 1024 | 3 | 118.7 | 116.7 |
| 1024 | 4 | 119.0 | 117.0 |

## What it shows

- **Each request in flight adds about 32 MiB** (1g, no healthcheck: about 152, 184, 216, 249), so the load did overlap.
- **The healthcheck adds about 18 to 21 MiB** at 1 and 2 in flight.
- **At cap 2, 192 MiB does not keep the 32 MiB margin** (12.0 spare). 256 MiB keeps it (77.1 spare).
- **1g idles about 30 MiB higher** than 192m and 256m. The cause was not measured. So the 1g rows are not what 3 or 4 requests would reach at a compose limit.
- **Uncapped at 3 or 4 in flight was not run at 192m or 256m.**
- **Throughput at 2 in flight**, healthcheck phase included: about 25 sign-ins a second in job 1 and 19 in jobs 2 and 3. The queue of 4 with a 2 s wait is well inside that (ruling R3's check).
- **H19 (allocator retention) is not answered.** Every sample here is a fresh container, so there are no rounds in one process. What can be said: at 192m, `anon` ended up to about 15 MiB above its idle value after two short loads; at 1g, after four in flight, it ended within about 3 MiB of idle, so one 32 MiB buffer per thread was not kept there. The capped burst (at least 10 rounds in one container, `anon` after each) answers it.

## What follows

The limit rule is applied to the capped build (ruling R5), not to this baseline. If its 15-sample maximum matches these 2-in-flight rows, the smallest multiple of 32 MiB at or above 180.0 + 32 is **224 MiB for staging**, and prod's 256 MiB is unchanged. A staging change takes rollout option (b) (ruling R7).

CI runners are not the staging box (kernel and host differ). A read of `memory.peak` on staging after the deploy is still to be done.
