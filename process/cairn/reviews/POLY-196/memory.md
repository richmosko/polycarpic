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
