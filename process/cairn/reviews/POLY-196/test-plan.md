# POLY-196 test plan (qa-196, stage 1, 2026-12-18)

Read against the issue's four criteria (C1 to C4) and the lead's five scope items (S1 to S5) in the 2026-12-18 comment, and reconciled
with `inventory.md` (backend) and `inventory-infra.md` (devops). It assumes their recommendations: a unix socket in a host-provisioned bind
dir (infra route A), fakes crossing as bytes (backend C2a), a fresh child per request (C3), whole-batch refusal with
`import_batch.failure_code` + `refused` (C4, **a migration**), hand-written checks pinned to the DB CHECKs (C6), payee and memo cleaned (C7).
Where the ruling picks otherwise, the affected rows are marked **(ruling)**. No test is written until the ruling lands. Every test title
carries `[red if: ...]`; every planted fault is run once at tests-red and once at build-green.

**Reconciled with ruling.md @ 954a64fd.** The codes are the ruling's 15 `ImportFailureCode`s (§3) and the writer's four `RowRefusal`s
(`row_shape`, `row_field`, `row_range`, `row_account`); every `row_*` test asserts the code **and** `first.field`. Where the tables below
use earlier names, read: `deadline` → `parser_timeout`, `bytes_too_many` → `answer_too_large`, `rows_too_many` → `too_many_rows`,
`encoding` → `answer_invalid`, `service_down` → `parser_unavailable`, `service_crash` → `answer_invalid` (socket) or `parser_crashed`
(child). Settled by the ruling: duplicate txn ids are counted duplicates (Q3); payee and memo are cleaned then refused over length, never
cut (C7); the count is `failure_rows` in migration 0066; `network_mode: none`; the code lives in `packages/parse` and `apps/parser`.

Red tests at stage 2 (no container): `packages/parse/src/{limits,frame,parse}.test.ts`; `packages/import/src/{writer,parser-client,
failure,fake-wire}.test.ts`; `apps/parser/src/server.test.ts`; `apps/worker/src/jobs/import-poll-failure.test.ts`;
`packages/config/src/parser-socket.test.ts`; `tests/layers/poly-196-parser.test.ts`; `tests/db/import-failure.test.ts`,
`tests/db/import-writer.test.ts`. Container (later, under the lead's slot): `tests/infra/image/parser-sandbox.test.ts` (§3) and the memory
step (§5).

Facts read from the tree at e20e5f33 that shape the plan:
- `packages/import/src/ingest.ts` calls `adapter.fetchTransactions` and inserts each row in the same loop. It **ignores `t.providerAccountRef`**:
  a row naming another account is filed under the account the loop asked for. Only `providerCategory` is cleaned; payee and memo go in raw.
- The database already refuses some shapes (`raw_transaction` checks: currency `^[A-Z]{3}$`, payee 200, memo 500, txn id 200, numeric(20,4),
  finite date). A writer test must therefore assert the **writer's own code**, so that removing a writer check turns the test red with a
  SQLSTATE (23514, 22003, 22P05) in place of the writer code. A test that asserts only "it failed" stays green with the writer check deleted.
- CI caps (ci.yml today) and the POLY-204 branch's last run: `image` 9 min 26 s of 20; `deploy-real` 12 min 45 s of 15 (**within 20% of its
  cap**: nothing in this loop goes into `deploy-real`); `db` shards 7.3 / 7.6 / 9.9 min of 15; `lint` 6.6 min of 10; `unit` 1.3 min of 15.

## 1. Criteria and scope: proving tests and planted faults

| # | Proving test (layer, file) | Planted fault that must turn it red, for its own reason |
|---|---|---|
| C1 no secret file | image: `tests/infra/image/parser-sandbox.test.ts` (§3, P1 to P3); static: `tests/infra/baseline.ts` + `wiring.test.ts` pins (no `secrets`, no `env_file`, no `*_FILE` env) | override adds `secrets: [db_password_worker__worker]` to the sandbox → in-container probe finds `/run/secrets/*` and the static pin fails on `secrets` |
| C1 no network | image P4 to P6; static pin: the ruled form (`network_mode: none` with the lint and guard rule changed, or an `internal` net whose only member is the parser; infra §6.2) | override sets `networks: [default]` → probe reaches `postgres:5432` by name and by address |
| C1 no database socket | image P7; static pin: the one bind mount is the parser socket dir; nothing under `/var/run/postgresql` | override mounts the postgres socket tmpfs → probe finds `.s.PGSQL.5432` and connects |
| C1 socket reach (infra A) | image P10: only the worker's uid/gid connects to the parser socket | socket dir mode 0777 → a third uid (web's) connects |
| C1 no state between requests (backend C3) | service unit + image: request 1 sets a global in its child, request 2 cannot read it; a child over its heap cap or the deadline is killed and the next request still answers | reuse one child → request 2 reads the global |
| C1 no silent fallback (backend C9) | unit `packages/config` registry test: staging/production refuse to start the worker without the socket variable; only an explicit test transport is in-process | default to the in-process transport → the start is admitted |
| C1 read-only | image P8; static pin `read_only: true` (via `*hardened`) | override `read_only: false` → probe's write to `/app` succeeds |
| C1 non-root | image P9; static pin `user` uid ≥ 10000, distinct from every other service's uid | override `user: "0:0"` → probe reads uid 0 |
| C2 malformed refused, counted, visible | unit: `packages/import/src/writer.test.ts` (one case per hostile row in §2, asserting code and message); db: `tests/db/import-writer.test.ts` (refused run leaves `import_batch` `failed` with the refusal code and count, zero `raw_transaction` rows); unit log test in `apps/worker/src/jobs/import-poll.test.ts` (one `import_poll.refused` line with the code, no row text) | delete each writer check in turn → the matching case gets a SQLSTATE or a write in place of the writer code. Delete the counter → db count assertion red. Log the row → the no-payee-text assertion red |
| C2 oversized refused | unit: client tests `…/sandbox-client.test.ts` against the fake service (bytes cap, row cap, field caps); service unit tests (input cap) | raise or remove each cap → the at-cap+1 case is admitted; every cap also has an at-cap case that must pass (positive control) |
| C3 every row validated before any write | unit: writer with a recording fake `Tx`: a batch whose **last** row is bad issues **zero** `INSERT INTO public.raw_transaction` statements; db: same batch on a real database leaves 0 rows and 0 payloads | move validation into the insert loop (validate-then-insert per row) → the recording Tx sees N−1 inserts; db sees N−1 rows (if the run's tx commits) |
| C2 writer caps equal the DB | db: `tests/db/import-writer.test.ts` reads `pg_constraint` for `raw_transaction` and `raw_transaction_payload` and compares each cap with the writer's exported constant (backend C6) | change one writer constant, or one CHECK in a migration → red naming the field |
| C2 count stored | db: `import_batch.failure_code` CHECK admits each code and refuses `bogus` with 23514 and the constraint name; `refused` ≥ 0 | drop the CHECK → `bogus` admitted |
| C3 only the writer writes rows | layers: `tests/layers/poly-196-writer-only.test.ts`: `INSERT INTO public.raw_transaction` and `raw_transaction_payload` appear in the writer module alone (reservedLiterals / confined entry) | add the insert back to `ingest.ts` → red, naming the file |
| C4 memory measured and recorded | image job: measurement step (§5) emits `parser-memory {json}`; `process/cairn/reviews/POLY-196/memory.md` records three CI runs; unit band test on the recorded figures | harness reads a ballast container (node allocating 150 MiB) and must read ≥ 150 MiB, proving it reads the container's own cgroup; `memory.max` must equal the compose `mem_limit` (plant: no limit → red) |
| S1 service in the compose stack | static: `tests/infra/baseline.ts`, `wiring.test.ts`, `compose-real.test.ts` (prod, staging; edge has no worker) and the compose policy (`infra/lint/compose-policy.mjs`) refusing a sandbox with a network, secret, or writable root | remove the service from `staging.yml` → baseline red; give it `networks: [default]` → policy refuses, test asserts the policy's message |
| S2 bytes in, typed rows out, size and time limits | unit: service tests `apps/<parser>/src/*.test.ts` **(ruling: where the service lives)**: input over cap refused before parse; parse over its deadline aborted; output only the row type | delete the input cap → oversized input parsed; delete the deadline → a parser stub that loops never returns (test times out at its own short timeout with the code asserted, not the vitest default) |
| S3 the writer | = C2 and C3 | as above |
| S4 fake and persona through the sandbox | db: `tests/db/import-sandbox-feeds.test.ts`: (a) a spy service counts one request per tracked account per run; (b) parity: `fake` and `fake-persona-1` over a fixed range give the same set of `dedup_hash`es and counts as main's direct path (pinned digest taken from main before the build); image: the persona bytes through the **real** container give byte-identical rows to the in-process parse | revert `ingest` to call the adapter directly → spy sees 0 requests; drop the ordinal in the writer → parity digest differs; a container whose parser build differs from the in-process one → image parity red |
| S5 memory recorded | = C4 | as above |

## 2. Hostile input (writer and service)

Each row is one `it`, asserting the refusal code **and** message, with a passing neighbour (the nearest valid value). The refused run is
all-or-nothing (backend C4). The table's short names map to backend's codes: `row_shape`/`row_field`/`row_range`/`row_account` →
`row_invalid` + field; `rows_too_many`/`bytes_too_many` → `output_too_large`; `deadline` → `timeout`; `encoding` → `frame_invalid`;
`service_down` → `sandbox_unavailable`; `service_crash` → `frame_invalid` or `parse_failed` **(ruling: which)**. Limits under test are
backend's C5 (8 MiB in, 16 MiB / 20,000 rows out, 10 s, 128 MB child heap); each at cap passes and cap+1 is refused.

| Case | Input | Expected | Layer |
|---|---|---|---|
| malformed rows | truncated JSON / NDJSON line; a row that is an array, `null`, a number; missing required key; **unknown extra key** (e.g. `entityId`) | `row_shape` | writer unit |
| wrong types | amount as number `12.5`; date as epoch; `providerTxnId` as number; payee as object | `row_field` naming the field | writer unit |
| oversized fields | payee 201 chars (200 passes), memo 501, category 101, txn id 201, payload over its byte cap **(ruling)**, nesting depth over cap | `row_field` (writer code, not 23514) | writer unit + db |
| too many rows | row cap + 1 in one response (cap passes) | `rows_too_many` | client unit |
| endless stream | fake service writes forever | `bytes_too_many` at the cap, socket destroyed, memory flat (heap delta bound, wide margin) | client unit |
| slow producer | one byte per 200 ms (slowloris) never finishing inside the deadline | `deadline` on the **total** deadline, not an idle one | client unit |
| non-UTF-8 | service output with an invalid byte (0xC3 0x28), overlong encoding, lone surrogate `\ud800` in JSON; service **input** with invalid bytes | client: `encoding` (fatal decoder); service: its own refusal, no crash | client + service unit |
| control and bidi | NUL in payee (Postgres 22P05 otherwise), U+202E, U+2066, U+0007, CR/LF in memo | cleaned by `cleanBankText` before the hash (backend C7); db test reads the stored payee and memo free of them; a payee that is only controls becomes empty: **(ruling: refused or stored empty)** | writer unit + db |
| another entity | row carrying an entity field | `row_shape` (contract has no entity; strict keys) | writer unit |
| another provider account | row whose `providerAccountRef` is not the account asked for (today silently filed under the asked one) | `row_account` | writer unit + db (other account's row count unchanged) |
| duplicate ids | two rows with one `providerTxnId` in one response | **(ruling: `row_duplicate`, or counted duplicate as today's ON CONFLICT)**; across runs stays a counted duplicate | writer unit + db |
| numbers beyond range | `1e400`, `NaN`, `Infinity`, `+1.00`, ` 1.00`, `0x10`, 17 integer digits (16 pass), 5 decimals (4 pass), `-0` | `row_field`; never 22003 from the database | writer unit + db one case |
| dates | `2026-02-30`, `infinity`, `+275760-…`, a date outside the requested range | `row_field` / `row_range` | writer unit |
| currency | `usd`, `USDX`, `` | `row_field` | writer unit |
| service crashes | fake service closes mid-row; real container killed mid-response (image job) | `service_crash`; no rows written; batch `failed` | client unit + image |
| service never answers | accepts, sends nothing | `deadline` | client unit |
| service absent | socket path missing / connection refused | `service_down`, immediate, batch `failed`, poll continues with the next connection | client unit + worker unit |
| reply for another request | response echoes a different request id **(ruling: whether replies carry one)** | `row_shape` | client unit |

Prototype keys (`__proto__`, `constructor`) in a row or payload must not change the parsed object's prototype: one unit case.

## 3. Container properties on the running container (C1)

Bring the **real** sandbox service up from `prod.yml` (and `staging.yml`) rendered by `docker compose config`, host paths redirected as
`tests/infra/image/stack.ts` does for postgres, next to a real `postgres` service on the project's default network. Probes run as the
service's own user through `docker exec <sandbox> node -e …` (the app image's node; no shell assumed). Every probe has a **control**: the
same probe against the same service with one planted override must see the property, so an absence result is proven able to fail.

| P | Property | Probe on the running container | Control override |
|---|---|---|---|
| P1 | no secret file | `/run/secrets` absent or empty; no file under `/` (excluding `/proc`, `/sys`) whose name matches the secret names in `prod.yml` | `secrets:` added |
| P2 | no secret in env | `process.env` keys: none matching `PASSWORD|KEY|TOKEN|SECRET|_FILE|DATABASE_` | `env_file: host.env` stand-in |
| P3 | inspect | `docker inspect`: `HostConfig.NetworkMode` is `none` or the parser-only internal net, and `docker network inspect` of that net lists the parser alone; `ReadonlyRootfs`, `CapDrop == [ALL]`, `SecurityOpt` no-new-privileges, `Mounts` = the socket dir only | none (read, not proof alone) |
| P4 | no route out | with `none`: `os.networkInterfaces()` is `lo` only; with an internal net: `/proc/net/route` has no default route and the net has no other member | `networks: [default]` |
| P5 | no name, no address | `dns.lookup('postgres')` fails; `net.connect(5432, <postgres container IP>)` fails within 2 s with ENETUNREACH/EHOSTUNREACH | as P4: must connect |
| P6 | no egress | `net.connect(443, '1.1.1.1')` fails | as P4 |
| P7 | no database socket | no `.s.PGSQL.*` anywhere outside `/proc`; `net.connect({path})` to the postgres socket path fails | postgres socket tmpfs mounted |
| P8 | read-only | `fs.writeFileSync('/app/x')` and `/etc/x` throw EROFS; the only writable places are the ruled tmpfs and the socket dir, each checked by name | `read_only: false` |
| P9 | non-root | `process.getuid() !== 0`, matches compose `user` (10008 / 10108 proposed); `/proc/self/status` CapEff = 0, also in a request's child | `user: "0:0"` |
| P10 | socket reach | from a throwaway container with the dir mounted: uid 10002 connects, uid 10001 is refused (EACCES) | dir mode 0777 |

Runs in the `image` job (has docker, builds `polycarpic:ci`; 9.5 of 20 min). Locally runnable with Colima under the lead's "yours".
**CI-only:** the memory record (§5, amd64 cgroup v2 figures for the box); the guard's judgement of the new mount and network, the host
socket dir mode, and the container count in `deploy-real` (`1-first-deploy.test.ts:57-60` expects exactly four services today and must be
updated in this loop). Static compose pins and the lint's new rules (lint job, compose CLI, no daemon) run everywhere.

## 4. Seam needed before the build

Published by backend-196 in one commit, named in the ruling, before I write tests:
1. **Row contract type** and its validator's export: `ParsedRow` (fields today's `RawTxn` has, minus nothing, plus nothing; strict keys),
   the field caps as exported constants (payee 200, memo 500, category 100, txn id 200, payload bytes, depth), the row cap and byte cap and
   deadline as exported constants, so tests read the cap and test at cap and cap+1.
2. **Writer function**: e.g. `writeRows(tx, target, account, rows): Promise<IngestResult>` and `validateRows(rows, account, range)` →
   `{ok:true, rows} | {ok:false, code, field?, index}` (pure, no Tx), so unit tests reach validation without a database.
3. **Refusal codes** as an exported string union (backend §3's seven) with the message text for each; the migration name adding
   `import_batch.failure_code` and `refused`; `recordFailedBatch`'s new signature.
4. **Transport and fake service**: the transport interface; the socket client taking a path; an in-process transport for tests; and a test
   fake `startFakeParser({ path, behaviour })` with behaviours `rows`, `forever`, `dribble`, `silent`, `crash`, `bytes` (raw), so client
   unit tests and db tests run with no container. The pure `parse(bytes)` the real service's child wraps.
5. **Socket path, length-prefixed frame layout** and the env var the worker reads it from; the **limits injectable** by the test (the
   10 s deadline and 8 MiB cap as parameters with the ruled defaults), so a timeout test takes 200 ms, not 10 s.
6. **The fakes' wire format** (backend C2a) and the fetch-to-bytes split of the adapter, so the parity test can pin main's hashes first.

## 5. Memory (C4) and local suites

**Measure.** In the `image` job, the sandbox at its compose `mem_limit` with `--memory-swap` equal to it. Read the container's own cgroup
from inside (`/sys/fs/cgroup/memory.peak`, `memory.current`, `memory.max`, `memory.events` oom_kill) via `docker exec`; assert
`memory.max` equals the compose value. Samples: idle after start; then 5 rounds each of (a) the largest admitted input (at the byte cap),
(b) `fake-persona-2h` two years, (c) four requests at once if the service admits concurrency **(ruling)**. Emit one
`parser-memory {limit, idle, peak, oomKill, round, load}` line per sample. The health check runs beside every sample (infra §5). The peak counts the container's whole cgroup, so the per-request
child is included. **Record** three CI runs in `process/cairn/reviews/POLY-196/memory.md` (run URL, head sha, kernel, arch, idle and peak
per load, max of all) as POLY-170's `baseline-amd64.md` did, and the lead's one read on the staging box. A recorded peak above 200 MB goes
to the Principal. A unit band test pins `mem_limit` ≥ max peak + 32 MiB (infra §6.5). Expected cost: about 1 to 2 min added to `image`.
**Not in `deploy-real`**, which infra §5 suggests: that job ran 12 min 45 s of its 15-minute cap on POLY-204's last run.

**Local before the PR** (CI is the gate; these are the lead's rule's local exceptions and my red/green runs):
| Suite | Slot | Expected |
|---|---|---|
| unit: `packages/import`, `apps/worker`, parser service src | no | under 1 min |
| `tests/layers`, `tests/ci` (if ci.yml changes), `tests/config` | no | about 2 min |
| `tests/infra` static files touched (baseline, wiring, compose-real) | yes (tests/infra) | about 1 min |
| `tests/db/import-writer`, `import-sandbox-feeds`, `import-poll`, `import-fault-500` | yes | about 2 min |
| whole `tests/db` battery (backend C4 adds a migration; catalog pins will move) | yes | 25 to 30 min (CI shards 7.3 / 7.6 / 9.9) (unmeasured locally) |
| `tests/infra` provision and ops python tests touched by the new uid and host dir | yes | 3 to 5 min (unmeasured) |
| `tests/infra/image/parser-sandbox.test.ts` incl. controls | yes | 3 to 5 min (unmeasured) |
| memory record | CI only | 3 runs by `workflow_dispatch` |

## Questions for the ruling

Duplicate txn ids within one response (refuse, or a counted duplicate as today); a payee empty after cleaning; which code a crashed child
gives; payload depth cap (backend gives bytes only); concurrency in the service (one child at a time, or N); the "no network" form (infra §6.2);
where the service code lives (`apps/parser` per infra §3); whether the deploy-real container count change fits its 15-minute cap.
