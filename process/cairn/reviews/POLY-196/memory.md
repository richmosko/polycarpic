# POLY-196 parser memory record

Criterion 4: the added container's memory is measured and recorded (the issue's guess: 100 to 200 MB).

## Measurement

qa-196's container gate (`tests/infra/image/parser-sandbox.test.ts`, run on the built image, commit f9c5f618d, image from 563c25928), cgroup v2 read from inside the container, amd64 runner or the lead's Docker host (not the staging box):

| Reading | Result |
|---|---|
| `memory.peak`, largest accepted input (8 MiB body) | at most 100.3 MiB |
| `pids.peak` | 14 |
| swap | 0 |
| health check running at the peak | not always: the peak is without one health process in some rounds |

qa's per-size rows (1, 4, 8 MiB, idle, over-size and malformed inputs) are in the gate's `parser-memory` lines for that run; qa-196 appends the table to this file when it reruns the gate at the new limit.

## Limit, and why

`mem_limit` and `memswap_limit` are 160 MB (167,772,160 bytes) in `staging.yml` and `prod.yml`, pinned by the guard policy.

- The peak is 100.3 MiB without a health process. One health check (a second node process) adds about 20 MiB (INFRA §2.2, as measured for `auth`), so the peak that counts is about 120 MiB.
- The rule is limit at least peak plus 32 MiB spare (as for `auth`): 120 + 32 = 152 MiB, so 160 MiB.
- 128 MB, the ruling's start value, left under 32 MiB spare at the peak.
- Under 200 MB, so no Principal decision is needed (the issue's bound). The task limit stays at 32: `pids.peak` is 14, under the 24 the ruling sets as the line for keeping 32.

## The box's 8 GB

Long-running caps: prod 5,024 MB (postgres 3,072; web 768; worker 768; auth 256; parser 160), staging 2,208 MB (postgres 1,024; web 384; worker 384; auth 256; parser 160), caddy 128 MB: **7,360 MB** of 8,192 MB, leaving about 830 MB. With the one-shot containers at their caps (migrate 512, operator 256, backup 256, uploader 128) the nominal total passes 8,192 MB, so the plan relies on the host never being fully busy at once, as INFRA states. Only the `auth` and `parser` caps are measured; the parser is two containers, 320 MB of the cap sum. Real use on the box is not measured: the lead's `docker stats --no-stream` after the first staging deploy (staging-steps.md step 7) gives the first reading (OQ-INFRA-5).

## qa-196's per-size table

The image gate (`tests/infra/image/parser-sandbox.test.ts`, "memory") runs on the CI image, with cgroup v2 read from inside the container. The figures come from the lead's Docker host (Colima), not the staging box. Server peak is the server's own VmHWM (PID 1). The child's and the health process's shares are not read apart; both are inside `memory.peak`.

| Body | `memory.peak` | Server peak | `pids.peak` | Swap | Runs | Limit | Health check | Sha, date (UTC) |
|---|---|---|---|---|---|---|---|---|
| 1 MiB | 74.2–90.5 MiB | 79.2–82.0 MiB | 14 | 0 | 10 | 128m | separate execs, not always running at the peak | image 563c25928, 2026-12-19 |
| 4 MiB | 91.7–97.7 MiB | 83.1–84.7 MiB | 14 | 0 | 10 | 128m | as above | as above |
| 8 MiB | 91.3–100.3 MiB | 84.7–86.7 MiB | 14 | 0 | 10 | 128m | as above | as above |
| 1 MiB | 86.3–93.4 MiB | 80.4–83.1 MiB | 13 | 0 | 10 | 160m | one held running through the request | a311ec5bd, 2026-12-19 |
| 4 MiB | 94.7–98.2 MiB | 83.3–84.6 MiB | 13 | 0 | 10 | 160m | as above | as above |
| 8 MiB | 96.0–101.8 MiB | 85.8–88.9 MiB | 13 | 0 | 10 | 160m | as above | as above |

At 160m the smallest spare over the peak is 58.2 MiB (160 − 101.8), with a health check running. The gate asserts at least 32 MiB. 8 MiB + 1 is refused, and an unbounded child dies while the server lives. The full image test passed 34/34 at a311ec5bd.

**One `parser health` process** is measured on an idle server at 160m (idle `memory.peak` 32.3 MiB). Ten health checks one after another raise it to 60.4 MiB, so about 28 MiB each. Two at once add 29.4 MiB each, and three at once add 29.0 MiB each. The health process's own VmHWM is 75–76 MiB, which includes shared file pages. So it costs about 29 MiB, not the 20 MiB measured for `auth`. Docker runs one health check at a time, so the case that counts is peak with one health check: at most 101.8 MiB, plus 32 MiB, gives 134 MiB. 160m covers it.

## The staging box's first reading

Read by the lead on the staging box at 2026-12-19 03:58Z, release 2c02d3c7 (staging-steps.md step 7, `docker stats --no-stream`), the parser at rest: **27.5 MiB of its 160 MiB** limit, **4 pids** (of 32). This is the first figure from the box itself; the table above is from the lead's Docker host. It is a resting figure, so it does not test the 134 MiB peak with one health check; a reading during an import would. Recorded in POLY-221 (C9).
