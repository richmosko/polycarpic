# POLY-255: review

Reviewer: a fresh `Plan` agent briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. It read `843a36216..e534147f9`, surfaces box, tests and gate, and ran nothing.

## Blocking, fixed in `09f7bf846`

| Finding | Fix |
|---|---|
| INFRA said a killed long-running service turns `polycarpic-ops status` RED. Status reads the restart count and `oom_kill` for `auth` only; a kill in `web`, `worker` or a Postgres backend leaves status OK | INFRA §2.2 now says which process is killed and what follows, that status shows it for `auth` only, and where a kill is read (the kernel log, `memory.events`). Widening status is POLY-288 |

## Notes

| Note | Outcome |
|---|---|
| "A container is killed" was imprecise: the kernel kills one process in the cgroup | Fixed in the same text |
| A `migrate` killed at staging's 256 MB quarantines the release for good (`migrate-137`), and the repair is another §8.15 release | Stated in INFRA. The cap stays at 256 MB, unmeasured; staging is where it would show first |
| ARCH §3.4c gives staging web's 384 MiB as the reason one export per web process is safe; at 256 MB an export beside 512 held connections is not shown to fit | Fixed: staging `web` keeps 384 MB and `tests/db/web-server-limits.test.ts` is unchanged. The room comes from staging `postgres` (384 MB, `shared_buffers` 96 MB) |
| INFRA did not say what the first deploy of a cap change needs | Fixed: "Changing a cap" points at §8.15 and says the deploy recreates Postgres |
| No plant for staging `shared_buffers`, the service list or a missing cap; the pin plant does not isolate one test | Three plants added; the pin plant's limit is stated in plants.md |
| The box and host figures are constants from one idle read | Stated in INFRA, with the instruction to read again after a change to the host's services |

## Found sound by the reviewer

All 17 pins equal the compose caps; the fixtures carry the same values and nothing else changed; the arithmetic; no port, socket, capability or read-only change; no test weakened; only the parser sets a Node heap flag; no `work_mem` or `max_connections` is set.

## Not checked by the reviewer

Any test run; Node's default heap under a 256 MB or 512 MB cgroup; Postgres at the default 100 connections in its new caps; the box.

The caps changed after the review (staging `web` and `postgres`), in answer to its third note. Those values, their pins and fixtures are covered by the budget test, the deploy guard tests and CI's real-render comparison; no second read was run.
