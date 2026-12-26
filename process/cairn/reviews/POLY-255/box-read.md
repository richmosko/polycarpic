# POLY-255: memory read on the staging box

Read 2026-12-26T07:20Z over ssh, read-only (`docker inspect`, cgroup v2 files, `free -m`). The box: 4 CPUs, 7,751 MiB of memory in total, no swap, up 14 days. Staging had been redeployed 4 minutes earlier (`843a36216`), so each staging peak covers start-up, health checks and 4 idle minutes only. Caddy had run 9 days.

| Container | Cap (MiB) | Now (MiB) | Peak (MiB) | OOM kills | Up |
|---|---|---|---|---|---|
| staging postgres | 1,024 | 37.5 | 67.3 | 0 | 4 min |
| staging web | 384 | 45.6 | 67.8 | 0 | 4 min |
| staging worker | 384 | 44.1 | 69.9 | 0 | 4 min |
| staging auth | 256 | 82.4 | 108.7 | 0 | 4 min |
| staging parser | 160 | 26.7 | 56.4 | 0 | 4 min |
| edge caddy | 128 | 21.1 | 30.7 | 0 | 9 days |

Host: 977 MiB used, 6,774 MiB available. The containers hold about 260 MiB of that, so the kernel, Docker and the host's own services use about 720 MiB. The kernel log holds no out-of-memory kill in 30 days.

What this read does not show: any service under load, any one-shot container (migrate, operator, backup, uploader), or production, which is not provisioned.

Two facts the issue did not have:
- The box has 7,751 MiB, not 8,192. With the long-running caps at 7,360 MiB, 391 MiB is left, not 830; the host alone uses about 720.
- Docker reports each container's swap limit as twice its memory cap where the compose file sets none. The box has no swap, so the cap is the ceiling.
