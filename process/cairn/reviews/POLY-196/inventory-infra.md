# POLY-196 infra inventory (devops-196, 2026-12-18)

Read-only survey of the tree at e20e5f33d. Nothing measured on a box; the server is not read (lead's). "(unmeasured)" marks every guess.

## 1. The stack today, and what a parser service needs

- Staging (`infra/compose/staging.yml`): postgres :14, web :39, auth :74, worker :115, migrate :147 (profile), operator :174 (profile). Prod (`prod.yml`) adds backup :206 and uploader (profiles) and caddy lives in `edge.yml:7`.
- Shared hardening anchor `x-hardened` (staging.yml:4-9, prod.yml same): `read_only`, `cap_drop ALL`, `no-new-privileges`, `restart: unless-stopped`, `ulimits core 0`. The lint also requires explicit non-root `uid:gid` (compose-policy.mjs:238), healthcheck (:243), image by digest (:244), no `build:` (:245), no `network_mode` (:246).
- Users: prod 10001 web, 10002 worker, 10003 migrate, 10004 backup, 10005 uploader, 10006 operator, 10007 auth, 10010 caddy; staging is +100 (`compose.py:9-10`, `provision.sh:49`, `provision-check.sh:47`).
- Networks: `default` per project (staging 10.202.1.0/24 :202-206, prod 10.201.1.0/24), `backup-net` internal (prod.yml, 10.201.10.0/29), `upload-net`, shared `edge-*` external. Postgres is on `default` with web, auth, worker.
- Volumes: no top-level `volumes:` allowed (compose-policy.mjs:158). Only bind mounts and tmpfs, judged by `compose_guard.py:498-512`; docker.sock refused (`compose_guard.py:19,508`, lint :287).
- Secrets: file secrets named `<secret>__<service>`; the matrix is pinned in `infra/lint/policy.json:20-` and in `infra/deploy/compose-allow.json` (worker blocks :568 and :932). worker holds db_password_worker, credential_keyring, resend_api_key (staging.yml:135-138).
- Limits: staging postgres 1g, web 384m, auth 256m, worker 384m; prod 3g / 768m / 256m / 768m, caddy 128m (edge.yml). Sum of long-running limits: staging about 2.0 GB, prod about 4.9 GB, on one 8 GB box (INFRA doc §2.1), so about 6.9 GB of limits already (limits, not use; use unmeasured).
- `operator` (staging.yml:174-200) is the closest model: an app-image service with its own entrypoint, profile, no ports.

A parser service meets criterion 1 with: image = app image (or minimal, §3), `user` its own uid (propose 10008 prod / 10108 staging), `<<: *hardened`, `secrets:` absent, no `env_file`, `environment` with no DATABASE_*, `volumes` none or the one transport mount (§2), `networks` per §2, `mem_limit` set, `tmpfs: [/tmp]`, a healthcheck that needs no network, `restart` kept.
**The catch:** "no network" cannot be written as `network_mode: none`. The lint refuses it (compose-policy.mjs:246) and the box guard refuses it (`compose_guard.py:566`); `_networks` (:550-566) also fails any service on a network the policy does not name. Compose has no other "no network" key. The lint's own rule is the one to change, or the service joins an `internal: true` network (as `backup-net`) that nothing else leaves from.

## 2. How the worker reaches a service with no network

| Route | What it needs | Cost in deploy tool / gate / image |
|---|---|---|
| A. Unix socket on a bind-mounted host dir shared by worker and parser | A host dir (e.g. `/srv/polycarpic/parser-sock`, per project) provisioned by `provision.sh`, checked by `provision-check.sh`, allowed in `compose-allow.json` for both services (`_mounts`, compose_guard.py:498). Parser listens on the socket; worker connects. | Guard policy edit and operator `install.sh` (a release needing a new mount is refused until installed; first deploy after has no rollback, INFRA doc line 1007). Socket mode and uid must let uid 10002 reach it and nothing else: needs a shared gid or mode 0660 and a new check. Container has no network interface beyond lo. A real "no network": `networks` can be an `internal` network with no other member, or none (to be tested: Compose attaches `default` when `networks` is omitted, so an explicit internal-only net is needed). |
| B. Run-per-import container: worker calls `docker run` with stdin/stdout | The Docker socket in the worker. | **Refused today** (docker.sock never allowed: compose_guard.py:19,508; compose-policy.mjs:287). Mounting it gives the worker root on the host (it can start any container, mount any host path, read every secret file): it breaks the very boundary the sandbox adds. Not recommended; no variant of it is cheap. |
| C. Shared tmpfs between the two | Compose tmpfs is per container; two containers cannot share one without a volume. A named volume is refused (compose-policy.mjs:158). A host tmpfs bind needs the same host-dir work as A. | No gain over A, and no accept/response semantics (polling files). |
| D. TCP over an `internal` network shared by worker and parser | New network entry in policy and lint (like `backup-net`, prod.yml); parser gets an interface and an IP. | Smaller change than A (no host dir) but the parser is then on a network with the worker: criterion 1 says "no network", so it fails the letter; a compromised parser could scan that network (worker port). Worker would need a listener-free design (it only connects out). |
| E. Parser as a long-lived stdin/stdout child of a helper that holds the socket | Another process in the worker image. | Same uid as the worker in the same container reads `/run/secrets` (pricing.md:119 of POLY-145 already rules this out). Not an option. |

Recommendation: A, with the socket directory writable by the parser's uid only and group-readable/connectable by the worker's gid; a framing of length-prefixed bytes in, typed rows out (backend's), a size cap at the socket, a time cap by the worker.

## 3. The image

- One image today: `Dockerfile:42-63`, entrypoint `/app/bin/polycarpic` (bin/polycarpic:8-16 dispatches web|auth|worker|migrate|cli|status). Another case `parser` costs one line and one `apps/parser` module, no build-job change: the SBOM (`build.yml:271`), the attestations (`:273-285`) and the scan (`image.sh scan`) already cover the one image; `release-scan` (`build.yml:307`) too.
- Cost of the same-image choice: the parser container carries the whole app tree, node_modules and `/release` files (the Dockerfile copies `/app` whole, :56) and every credential-handling package is readable on disk (code, not secrets). Disk and scan surface: no change; attacker toolbox: bigger. Memory: the process loads only what `parser/main.ts` imports (unmeasured).
- Cost of a separate minimal image: a new Dockerfile target and image name (like caddy and tools: build.yml:25-150, `images-env.sh:12`, `POLY_*_IMAGE` var in `policy.json:allowedVars`, `compose-policy`, `compose-allow.json`, `stack.py:82` want-map, `release/images.env`, the guard's "four images verified" rule, INFRA doc §4.4). Roughly one build step, one scan, one attestation, one more env var, about the same again as POLY-100's sibling images: M-sized, and a release-gate change (verify the fifth image).
- Recommendation: same image, new entrypoint word, first. Revisit a minimal image when the real parsers (POLY-77) pull heavy dependencies. A separate image only helps if its tree holds less than the app tree; that needs a bundling step the repo does not have.

## 4. What changes outside compose

polycarpic-ops (`infra/ops`):
- `lib/stack.py:16` APP_SERVICES, `:82` want-images map, `:112-114` `services_for`; `lib/deployer.py:113` STOP_SERVICES and `:902` loop; `lib/compose.py:9-10` GIDS and `:20` LONG_RUNNING; `status/02_app.py:1,8,78,83` (NEED and the "same image" line); `commands/restart.py:4` help text; `commands/gate_check.py` only if the parser reads the database (it must not, so no change).
- `infra/provision.sh:49,60-61` (gid table, service lists), `provision-check.sh:41-47` (same, plus secret matrix :64: the parser's entry is empty, and a check that its secret dir is absent). New host dir for route A: `provision.sh` host stage, `provision-check.sh` check.
- Policy: `infra/deploy/compose-allow.json` (new service entry prod and staging, networks, mount), `infra/lint/policy.json` (secretMatrix: parser `[]`), `infra/lint/compose-policy.mjs` (a rule that the parser has no secrets, no env_file, no `DATABASE_*`, no db network; the network-mode rule if "none" is chosen). Operator `install.sh` ships policy; first deploy after has no rollback (INFRA doc 1007).
- `infra/ci/deploy-real-undo.sh:51` (container name list `pdr-*`), `tests/infra/deploy-real/1-first-deploy.test.ts:57-60` (expects exactly auth, postgres, web, worker) and the health sweep.
- Docs: INFRA doc §2.2 table, §4.4 guard text.

CI jobs and who exercises what:
- `image` (ci.yml:720): builds the image and checks it; a new entrypoint word is exercised there only if a test starts it (add one).
- `deploy-real` (ci.yml:949, 15-minute cap): the only job that renders with the pinned Compose and the real guard; it brings up the stack and counts containers. CI only: the guard's new-mount/new-network judgement, the "parser healthy and on the release image" status line, the service count.
- `backup` (ci.yml:845, 5 shards) and the restore drill (`infra/drill.sh`, `restore.sh`): the parser has no data and no secret, so no change except a check that the backup and drill never include the socket dir; it does not touch the database. The drill should not need the parser; confirm it does not call `services_for`.
- `lint` job: runs `compose-policy.mjs` with a local Compose render (the one place the new lint rules are exercised locally).
- Only CI exercises (not the laptop pre-pr): deploy-real, provision tests that need a real Docker daemon, backup shards. On the box only: the guard against the installed policy, the host socket dir mode, real memory.

## 5. Memory

- Server: 4 vCPU / 8 GB (INFRA doc §2.1, line 94). Limits already summed in §1; actual per-container use is unmeasured here (the lead reads staging, `docker stats --no-stream`, with the Principal's go-ahead).
- Add the parser at a first `mem_limit` of 256m (guess; the issue's guess is 100-200 MB (unmeasured), Node idle about 40-60 MB (unmeasured)). Prod and staging each get one: +512 MB of limit, or +256 MB if only prod is long-running.
- How to measure: (1) idle: run the service in the `deploy-real` or a dedicated test, read cgroup `memory.peak` and `memory.current` from `/sys/fs/cgroup` of the container after 60 s idle; (2) under input: feed the largest accepted input (the size cap) and a 10x-over input (refused) and a malformed one, 12 rounds, record peak with the health check running beside (as the auth-memory test does, `tests/infra/deploy-real/1-z-auth-memory.test.ts`); fail on an OOM kill, restart, or less than 32 MiB spare. A GitHub runner is not the box: record both, and re-read on the box once.
- Stay up or start per import: stay up. A per-import start needs the Docker socket (route B, refused) or a supervisor. A long-lived process costs about 50 MB idle (unmeasured) and the sum of limits fits on 8 GB only if the size cap keeps the peak low; the real danger is the staging plus prod sum, not this container. If the measured peak is over 200 MB the issue says it goes to the Principal.

## 6. Open choices for the architect (7)

1. Transport: A unix socket on a host-provisioned bind dir (recommended), D internal-network TCP, B Docker socket (refused). Recommend A.
2. How "no network" is written: an `internal: true` network no other service joins, or relax the `network_mode: none` ban in lint and guard for this service only. Recommend a pinned `networks: {}` check if Compose renders it without `default` (to test), else an internal network named `parser-net` with the parser alone (no peer, no egress).
3. Image: same image + `parser` entrypoint (recommended) or a fifth minimal image. Recommend same image now, minimal when POLY-77 adds dependencies.
4. Always-up service (recommended) or per-import start. Recommend always up; per-import needs route B.
5. Memory limit to pin: 256m first (guess), then set from the measurement with 32 MiB spare, as for auth (INFRA doc line 218).
6. Staging and prod both get the service in this loop, with uid 10008/10108 and the policy edit shipped through `install.sh` (the no-rollback window noted); or staging first. Recommend both together, so the release gate is the same.
7. Health check: a socket probe by a small node one-liner (no network needed, the check runs in the container). Recommend a ping frame on the socket, not a file check, so a dead listener is unhealthy.
