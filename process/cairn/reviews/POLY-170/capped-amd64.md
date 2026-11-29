# POLY-170f: the capped amd64 measurement of auth's memory (devops-170, 2026-11-29)

The real `auth` service with the cap on the branch (HASH_CAP 2, queue 4), on `staging.yml` in `deploy-real`, under the burst of `tests/infra/deploy-real/1-z-auth-memory.test.ts`. Each sample is a fresh container (`docker restart`), at 192 MiB (staging's limit then) or 256 MiB (prod's), `memory.swap.max` required to be 0. A round is waves of 50 sign-ins sent at once from `web` for 1.5 s (wrong password for a seeded address, and unknown addresses, mixed), with the Compose health-check command run back to back inside `auth`, then a 1 s pause. Measurement mode (5 samples a limit, kill and margin assertions off, `2-rollback` left out) was temporary and is removed.

## Runs, and which compare

All `workflow_dispatch` with base `ed46a067`; `deploy-real` passed in each.

| run | link | head | rounds | runner kernel, host swap | hashed answers a second | what it records | for H18 |
|---|---|---|---|---|---|---|---|
| C1 | https://github.com/richmosko/polycarpic/actions/runs/46316008044 | eab16a73 | 10 | 7.0.0-1020-azure, 3 GiB | 10.1 to 11.1 | no record of Docker's own check | counts |
| C2 | https://github.com/richmosko/polycarpic/actions/runs/46317239385 | 6d959ed9 | 10 | 7.0.0-1018-aws, none | 17.1 to 17.7 | counts Docker's check per round (0 everywhere; the counter had not yet shown a positive) | does not set the limit: no double state shown (seceng @ a001a9d2) |
| C3 | https://github.com/richmosko/polycarpic/actions/runs/46318242111 | d83a9c37 | **12** | 7.0.0-1020-azure, 3 GiB | 10.7 to 11.3 | the count per round and Docker's health log | counts |

C1 and C2 share the 10-round load. C3's load is two rounds longer, so that its end falls past 30 s on a fast or slow runner. The heads differ by diagnostics, the status line's lint fix and a web dialog fix; none touches what `auth` does.

## Final peak per sample (MiB, cgroup `memory.peak`)

**Bold:** Docker's own health check ran while a round's load and devops's health check were running, so two health-check processes were in the container at once.

| run | limit | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| C1 | 192 | 179.5 | 182.1 | 181.3 | 183.7 | **died** in round 10 (181.6 at round 9) |
| C1 | 256 | 177.4 | 177.2 | 179.0 | 184.6 | 192.5 (double not recorded) |
| C2 | 192 | 182.0 | 180.3 | 177.8 | 180.2 | 178.2 |
| C2 | 256 | 178.0 | 180.6 | 178.2 | 178.2 | 178.0 |
| C3 | 192 | **188.7** | 179.2 | 178.6 | **182.7** | 183.0 |
| C3 | 256 | **195.0** | **195.5** | **187.9** | 179.8 | **197.2** |

- **H18 samples:** 15 at each limit across the three runs, each with devops's health check in every round; seceng accepted them as complete (@ e7e38070). Its earlier entry (@ a001a9d2) holds C2 not valid for showing the double state, so C2 neither sets the limit nor argues for a lower one. Six samples are shown double: C3 at 192, samples 1 and 4; C3 at 256, samples 1, 2, 3 and 5.
- **Docker's check:** in C3 the health log shows it starting 30.14 to 30.16 s after the container in all ten samples; in four of them it fell in a 1 s pause. Where it ran beside the load, the final peak was up to about 17 MiB higher.
- **Maximum: 197.2.** 197.2 + 32 = 229.2, so the limit is **256 MiB** (58.8 spare). At 192 the spare ran from 14.2 down to 3.3, and one container died.

## The run-C1 death at 192

Sample 5 of C1 restarted in round 10, about 30 s after its start: 4 requests got a network error and 3 health checks failed; the service came back and a correct sign-in answered 200. **Cause not established:** that run kept neither `memory.events` of the dead container, nor an exit code, nor the kernel log, and the runner is gone, so nothing further can settle this instance. It is **counted as an OOM kill** (ruling A2). What fits that: its time, Docker's first check; samples with two checks rising by up to 17 MiB; a C3 sample at 188.7 under 192. Nothing seen points to another cause. The test now prints the kernel's OOM account on a death; no later sample died, so that print has not been exercised.

## Other results (all samples but the dead one)

- Every answer was 401 or the exact busy 503 (status, body, `retry-after: 2`, `cache-control: no-store`, no cookie); both occurred in every sample. No other 5xx, no network error.
- No health check failed. A correct sign-in answered 200 after every sample, the dead one included. No `oom_kill` in any surviving container.
- **Queue (ruling R3):** under the flood at least 10.1 hashed answers a second, so 4 waiting requests clear well inside the 2 s wait.

## H19: settled `anon` across rounds in one container (MiB)

| run | after round 1 | after the last round | largest after any round |
|---|---|---|---|
| C1 (10 rounds) | 84.1 to 87.2 | 89.8 to 95.3 | 98.2 |
| C2 (10 rounds) | 85.9 to 88.2 | 90.5 to 93.2 | 96.3 |
| C3 (12 rounds) | 84.5 to 86.9 | 91.1 to 96.6 | 97.6 |

It rises over the first rounds, by about 5 to 12 MiB, and then stays level or falls. It does not climb toward one 32 MiB buffer per libuv thread. No allocator setting is needed.

## The band after round 6

Across all 30 containers the peak after round 6 (before Docker's first check) was 175.3 to 182.9, over an idle of 81.8 to 87.3: a rise of roughly 90 to 98 (per-container rises were not tabulated; the standing check prints each). The final rise reached 110.6 where two checks overlapped, close to the band's 112, which is why the band is read after round 6 (seceng @ e7e38070).

## The recorded no-cap red run (ruling R4.4, A2; seceng @ 2ebf6a6d, e7e38070)

Run https://github.com/richmosko/polycarpic/actions/runs/46319952650, head 8067c856 (temporary, since reverted), base 9fd60364: the standing check, with the release's image carrying `hash-limit.ts` at `HASH_CAP = 1000` (a harness overlay; no product file changed). Both limits were 256 MiB. `deploy-real` **failed, as it must**. 7.0.0-1020-azure, 3 GiB host swap, pinned off in the container.

| compose file | read after round 6 (age, Docker's checks, rounds with devops's check) | **rise after round 6** (band 75 to 112) | killed, restarts, `oom_kill` | final peak, spare | answers |
|---|---|---|---|---|---|
| staging, 256 | 23.8 s, 0, 6 of 6 | **162.2: failed high** | no, 0, 0 | 249.7, **6.3** | 600 × 401, no 503 |
| prod, 256 | 22.5 s, 0, 6 of 6 | **160.2: failed high** | no, 0, 0 | 250.1, **5.9** | 600 × 401, no 503 |

Six assertions failed, the same three for each file: the rise after round 6, above 112; no busy 503 among the answers; spare under 32 MiB. The assertion on the state the band is read in **passed** for both, so the reads are valid. The healthcheck passed throughout and the sign-in afterwards answered 200. The suite stops at its first failing file, so `2-rollback` and the sweep part did not run.

Nothing was killed, so the test's kernel OOM print was **not** exercised and is still unproven. No 192 MiB container was run without the cap.

## Still open

- A read of `auth`'s peak on the staging box after the deploy.
