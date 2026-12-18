# POLY-196 security conditions (seceng, at the ruling)

Read against `ruling.md` @ 954a64fd9, both inventories, `test-plan.md`, ARCH 1.70.0 §2.3 and §7.9, and the tree at 954a64fd9
(`infra/lint/compose-policy.mjs`, `infra/ops/lib/compose_guard.py`, `infra/deploy/compose-allow.json`, `packages/import/src/text.ts`, `bin/polycarpic`).
The ruling stands except where a condition below adds to it; **SC3 and SC5 change the ruling's compose block**; SC6, SC7, SC8 and SC12 follow Addendum 3's streamed answer (no `/tmp` tmpfs; `pids_limit` is a gate; `ipc: none`, `cpus`, `memswap_limit` added).
Thirteen conditions. Each names the test that proves it and the planted fault that must turn that test red for its own reason
(the asserted code or message, never a bare failure). A plant run is read only against a green parent run of the same file.
**Each check holds alone.** Where a second check would also refuse the case (the guard's per-service `keys` list, mostly), the test that proves the first check widens the second in its own fixture, so only the check under test can refuse. Two checks together are not enough: `keys` and `noNetwork` sit in the same installed policy and one edit can widen both.
SECURITY 1.67.0 carries them as C-98 and threats T-116 to T-120.

## Boundary (compose, lint, guard)

**SC1. `network_mode` allowed only as the exact value `none`, only on a service the installed policy names.**
One list: `compose-allow.json` `projects.<p>.noNetwork: ["parser"]`. The lint reads it from there (as it already reads `env_files`); no second list in `policy.json`.
Both lint checks change: the raw `BYPASS` loop and the rendered rule. The guard's `_networks` `fail("key")` admits `network_mode` only when `name in noNetwork` and the value is `"none"`.
- Test: lint and guard cases, each asserting the rule id: `none` on `worker` → refused; `host`, `bridge`, `container:x`, `service:worker`, `None`, `" none"` on `parser` → refused; `network_mode: service:parser` on `worker` → refused; `none` on `parser` → admitted (control).
- Plants: (a) guard drops the value test (name only) → `host` on `parser` admitted, red; (b) guard drops the name test (value only) → `none` on `worker` admitted, red; (c) lint keeps its own list in `policy.json` with `worker` added → the lint/guard agreement test red.
- Isolating case for (b): a policy fixture whose `worker.keys` includes `network_mode`, judged directly (no policy load), `none` on `worker` → refused by the noNetwork name rule; plant (b) → admitted, red.

**SC2. A no-network service carries nothing else, and the installed policy cannot say otherwise.**
Guard, on load: a `noNetwork` entry with any `secrets`, `env_files`, `networks`, `ports`, or more than one bind → `guard-policy` refusal (the policy refuses itself).
Guard and lint, on render: the parser with `networks`, `secrets`, `env_file`, `ports`, a second bind, `volumes_from`, `links`, `extra_hosts`, `dns`, `pid`, `uts`, `cgroup`, `userns_mode`, or any environment key but `PARSER_SOCKET` (`env_exact: ["PARSER_SOCKET"]`) → refused.
- Test: one case per key, asserting the rule; one policy-load case per field.
- Plants: delete the `secrets` check → `secrets: [db_password_worker__worker]` on `parser` admitted, red; delete `env_exact` → `DATABASE_HOST` admitted, red; delete the policy self-check → a policy granting `parser` a secret loads, red.
- Isolating case for the `secrets` plant: a policy fixture whose `parser.keys` includes `secrets` and whose `parser.secrets` lists `db_password_worker__worker`, judged directly (the load-time self-check is not run), `secrets: [db_password_worker__worker]` on `parser` → refused by the no-network rule; plant → admitted, red. The same pattern for any other SC2 key whose plant stays green.

**SC3. The parser's container pins, held by lint, guard and the running container.**
`user` 10008:10008 / 10108:10108 (no other service has either id); `read_only`; `cap_drop: [ALL]`; `no-new-privileges:true`; `ulimits core 0`; `mem_limit` = `memswap_limit` (no swap); **`pids_limit` required (a gate: a fork bomb otherwise exhausts the box's pids); 32, or 64 if the recorded `pids.peak` exceeds 24 (ruling Addendum 2: the limit counts threads; child and health exec run with `--v8-pool-size=1`)**; **`ipc: none`** (no `/dev/shm`); **`cpus: 1`**; **no `tmpfs`** (SC5). All pinned values in the guard's `pins`, not keys alone.
- Test: image job, `tests/infra/image/parser-sandbox.test.ts`, P1–P10 of the test plan, plus: P11 `/dev/shm` absent; P12 task limit + 1 fails `EAGAIN`, and `pids.peak` at the largest input with a health check running is recorded; P13 `CapEff` 0 in a request's child; P14 for every rw mount in `/proc/self/mounts` but proc, sys and dev nodes, creating a file as the parser uid fails except in the socket dir; P15 `/proc/1/cmdline` is the parser server (node is PID 1, via `exec` in `bin/polycarpic`).
- Plants (one override each, the probe sees the property): `read_only: false`, `user: "0:0"`, `networks: [default]`, `tmpfs: [/tmp]` (P14 red), no `ipc` (P11 red), no `pids_limit` (P12 red).

**SC4. Only the worker connects; nothing else mounts the directory.**
Host dir `parser-prod` 10008:10002, `parser-staging` 10108:10102, mode 2750 with setgid. The server sets umask 0117 before `listen`, so the socket is 0660 from creation (no window), group = worker gid by setgid. The bind is allowed for `parser` (rw) and `worker` (`:ro`) of the same project only.
- Test: P10 (worker uid connects; uid 10001 and the other project's worker gid get `EACCES`); `provision-check` refuses wrong owner, mode, or missing setgid (one case each); lint and guard refuse the bind on `web`, and prod's dir on a staging service; server unit test reads the socket mode at the `listening` event = 0660.
- Plants: dir 0777 → uid 10001 connects, red; setgid removed → worker refused, red (setgid is load-bearing); umask dropped → mode at `listening` ≠ 0660, red.

## Socket and process

**SC5. No state survives from one request to the next (the "fresh child" claim).**
A child with native code in it can leave a detached process, a file, or a SysV object for the next entity's child. So:
(a) child: `env: {}`, `cwd: '/'`, its own process group; the server SIGKILLs the group at answer or deadline;
(b) before every child and on every health ping the server checks for **residue**: a process other than PID 1, the live child, and an **exec tree** (below); any entry in the socket dir but its own socket (same inode as bound); any entry in `/proc/sysvipc/{shm,msg,sem}` or `/dev/mqueue`. Residue → exit 70; Docker restarts the container (new namespaces, strays killed). On start the server removes every entry of the dir, then listens;
(c) the parser has no writable path but the socket dir (SC3, P14); the server keeps no request bytes after the answer (no cache, no log);
(d) box `kernel.yama.ptrace_scope` ≥ 1 (`provision-check`), so a child cannot read the server's memory.
The test child script is a `serve()` option used by tests only; the shipped entrypoint takes no script from env or request.
- Test: service unit and image: a test child that (i) leaves a `setsid` grandchild, (ii) writes a file in the socket dir, (iii) creates a SysV segment where the test can (image job) → the next request or ping ends the server with 70, and the request after restart answers with no stray alive; a global set by child 1 is not read by child 2.
- **Exec tree (how the scan tells a health check from a stray).** A process belongs to an exec tree when its chain of ppids, followed through `/proc/<pid>/stat`, reaches a process with ppid 0 **that is not PID 1** before it reaches PID 1. Docker's exec (the health check, an operator's `docker exec`) enters from outside the pid namespace, so its first process has ppid 0, and its descendants (the `$(…)` subshell and `dirname` in `bin/polycarpic`, which caused the exits at 252 of 300) chain to it. A process left by a child is orphaned and reparented to PID 1, so its chain reaches PID 1 first, and no process inside the container can make a ppid-0 process its parent (Yama ≥ 1 and no capabilities, SC3 and SC5 (d)). The walk stops at PID 1: PID 1 itself has ppid 0, so a walk that passes through it would exempt every orphan. Name, `cmdline`, session, process group and uid decide nothing: a stray chooses all of them. A process whose chain breaks (a parent gone from the snapshot) is residue, but a `process` verdict exits only if a **fresh full scan** 50 ms later also finds a process residue (any pid): `/proc` is not read atomically, and an exec's `$(…)` subshell can exit between the listing and the read. A stray cannot use the gap: to act later it must exist, and the second scan sees whatever exists.
- **Reap bound.** A request ends only once its child is reaped, so a killed child stays the live child until then. A child not reaped within 2 s of its SIGKILL, or a request busy past the child deadline plus 2 s, ends the server with 70: the health check reads `parser_busy` as healthy, so a server stuck busy would otherwise never be restarted. Test: an injected child that ignores reaping (a fake `ChildProcess` that never emits `exit`) → exit 70 within the bound. Plant: no bound → the server stays `parser_busy`, red.
- Test: unit, `residueCheck` with an injected process table: an exec tree {40: ppid 0, 41: ppid 40, 42: ppid 41} → no residue; a stray {50: ppid 1} whose `cmdline` and `comm` copy the health check's → residue; a stray {60: ppid 1} with its own session and process group → residue. Image job: 300 requests with health checks looping beside them → 300 answered, no exit 70; and a test child that leaves a `setsid` grandchild which execs `/app/bin/polycarpic parser health` in a loop → the next request ends the server with 70.
- Plants: exempt ppid 0 only (no walk) → the exec tree's 41 and 42 are residue, red (today's bug); a walk that passes through PID 1 → the dressed stray 50 is exempt, red; exempt by `cmdline` → the dressed stray is exempt, red; skip the process check → grandchild alive after the next request, red; skip the dir check → file still there, red; kill the child pid, not the group, with the process check also skipped → grandchild alive, red.

**SC6. The worker trusts nothing the socket returns, frame by frame.** (Addendum 3: a head frame, one frame per row, an end frame.)
The worker enforces its own caps and never relies on the server's (the server sits inside the untrusted container): each frame's length prefix over `PARSER_ROW_MAX_BYTES` (65,536) is refused before its body is read (`answer_too_large`, socket destroyed); running totals over 16 MiB or 20,000 rows refused as they pass the cap, not at `end`. One total deadline from connect to EOF after `end` (never an idle timer, never reset per frame), and the run deadline. UTF-8 `fatal` per frame. The first frame must be a head with the request's id; a row before the head, a second head, a frame after `end` or after a refusal frame, `end.rows` ≠ rows counted, a refusal code outside `ParserRefusal`, or an extra key → `answer_invalid`. Close before `end` → `parser_crashed`; no EOF after `end` inside the deadline → `parser_timeout`. A refusal frame after rows drops every row received. `lstat(PARSER_SOCKET)` must be a socket, not a link, else `parser_unavailable`.
The worker's peak for 20,000 rows at the costliest legal shape is measured once and recorded in `memory.md`.
- Test: client unit against `startFakeParser` (it bypasses the server, so the worker's caps stand alone): a frame of 65,537; 20,001 rows; 16 MiB + 1 total in small rows; `dribble` (one row every 200 ms, never `end`); `silent` after the head; rows then close; rows then a refusal frame; `end` with a wrong count; a frame after `end`; `end` then no close; a row before the head; a symlink to a fake listener.
- Plants: read a frame body before its prefix check → 65,537 frame read, code ≠ `answer_too_large`, red; deadline reset per frame → `dribble` never times out within the test's bound, red; cap checked at `end` only → 20,001 rows all read before refusal (assert the refusal comes at row 20,001), red; accept close-before-`end` as complete → rows kept, red; drop the `end.rows` comparison → wrong count admitted, red; drop the `lstat` → symlinked listener reached, red.

**SC7. The server relays, holds nothing, and trusts nothing the worker sends.**
Header over 4,096 and body over 8 MiB refused from the length prefix before reading; it pipes exactly `len` body bytes to the child, with backpressure; it reads only frame prefixes on the way out and kills the child group and destroys the socket on a frame over 65,536 or a total over 16 MiB. One deadline per connection covers both directions, so a worker that stops reading cannot hold the server. A worker that disconnects mid-answer gets the child group killed before the next accept. A second connection gets `parser_busy` with no body read; a ping never starts a child. The server runs with `--max-old-space-size=32`.
- Test: server unit, one case each; server RSS flat (within a wide band) across 1 and 8 MiB bodies in the image job.
- Plants: remove the connection deadline → a stalled reader keeps the next connection `parser_busy`, red; remove the body cap → 8 MiB + 1 reaches the child, red; keep the child alive on worker disconnect → the next request finds residue (exit 70) or `parser_busy`, red; buffer the body before piping → server peak at 8 MiB over the band, red.

## The writer

**SC8. Every row is checked before any write, and only the writer writes.** As ruling §5, plus:
**nothing reaches the database before `end` is read, counted and matched:** rows are checked as they arrive, refusals are counted to the end, and the first INSERT follows `end`; lengths in code points, equal to the DB's `char_length` (200 astral characters pass writer and DB; 201 → `row_field`); cleaning is `cleanBankText` without its cut (the writer must not call it with a max), then the length test, so a 201-character payee is refused, never cut; an NFC expansion past the cap is refused; the payload depth walk stops at depth 33 (10,000 deep → `row_field`, not `RangeError`); `__proto__` in a row or payload changes no prototype; U+0000 anywhere in payload → `row_field`, not 22P05.
- Test: a fake parser that sends N valid rows and pauses: zero INSERTs while paused, then a refusal frame: zero INSERTs ever; `writer.test.ts` and `tests/db/import-writer.test.ts`, asserting the writer's code and field, with a passing neighbour; the recording-Tx last-row-bad test (zero inserts); the layer test (only `writer.ts` holds the INSERTs); the cap pin test against `pg_constraint`.
- Plants: delete each check in turn → SQLSTATE or a write in place of the code; `cleanBankText(s, 200)` → the 201-character payee is stored, red; `.length` for code points → 101 astral characters refused, red; unbounded recursive depth walk → `internal`, red; validate inside the insert loop → N−1 inserts, red; insert each row as it arrives → the recording Tx sees INSERTs while the fake parser is paused before `end`, and a later refusal frame leaves them, red; drop `row_account` → the other account's row filed under the asked one, red.

**SC9. A failure record leaks nothing.**
`ImportFailure.message` is a fixed string per code, never built from a parser, `ParseError` or `JSON.parse` message (V8's quotes the input). The `import_poll.target` line carries `failure_code`, `failure_rows`, `index`, `field`, and no `err.message` for an `ImportFailure`. `failure_*` columns are updatable by `poly_worker` only.
- Test: an invalid-JSON answer and a refused row, each holding a marker string → no captured log line and no `import_batch` column holds the marker; `poly_app` `UPDATE … failure_code` → 42501.
- Plants: log `err.message` from the `JSON.parse` error → marker in the log, red; grant the columns to `poly_app` → no 42501, red.

**SC10. Every failure counts, and nothing parses outside the parser.**
Each of the 15 producible codes (all 16 but `unrecorded`) → batch `failed` with that code, attempt recorded before the call; a `parser_timeout` run is followed by no run inside the allowance gap (POLY-204 SC5, SC6); the worker starts and runs other jobs with no socket. `parseInput` is imported by `apps/parser` alone; `@poly/parse/testing` by tests alone; `PARSER_SOCKET` required for `worker` in every `APP_ENV`.
- Test: `import-poll` db and unit cases per code; layer rules; registry test.
- Plants: record the attempt after the call → the timeout case leaves no attempt, red; `ingest` imports `parseInput` → layer red naming the file; worker imports `testing` → layer red.

**SC11. The parser refuses to start with anything secret in reach.**
`PARSER_SOCKET` unset; any `*_FILE`, `DATABASE_*` key; `/run/secrets` present and non-empty → exit non-zero with the reason; never imports `db`, `secrets`, `config` (layer rule).
- Test: unit per refusal. Plants: remove each refusal → start admitted, red.

**SC12. Memory: the child is always the kernel's victim; the server never grows.**
Child: `--max-old-space-size=32`, NDJSON read through a line buffer of at most 65,536 bytes (a longer line → `parse_failed`), each row frame written after `drain`. The V8 flag does not bound Buffers, so the cgroup limit and `oom_score_adj` do: the child writes 1000 before reading stdin, and the server reads `/proc/<child>/oom_score_adj` = 1000 before piping the first byte (else kills it, `parser_crashed`). Without `CAP_SYS_RESOURCE` (SC3) no child can lower it; a stray inherits it. The server and a health exec stay at 0. A crash → `parser_crashed`, a kill at 8 s → `parser_timeout`; the next request answers.
- Test: image job (Addendum 3's gate): bodies of 1, 4, 8 MiB answer; 8 MiB + 1 is refused; one 8 MiB line with no newline → `parse_failed`; a test child allocating Buffers without bound → `parser_crashed`; after each, the server's pid is unchanged and the next request answers; peaks recorded with a health exec running.
- Plants: skip the `oom_score_adj` write and the server's read of it → the allocating child takes the server (pid changes or `parser_unavailable`), red; no line cap → the no-newline body gives `parser_crashed`, not `parse_failed`, red.

## Deploy gate

**SC13. Drift in the parser's properties fails the deploy or the box check.**
The guard (installed policy, render time) holds SC1–SC4 against a hostile release; `provision-check` holds the dir owner, mode, setgid, no entry but the socket, `ptrace_scope` ≥ 1, and the Docker daemon's seccomp on (`docker info` SecurityOptions); `polycarpic status` reads `docker inspect` of `parser` (NetworkMode `none`, ReadonlyRootfs, CapDrop ALL, no-new-privileges, PidsLimit, Memory = MemorySwap, IpcMode `none`, one bind) and fails its line on any mismatch.
- Test: guard cases (SC1–SC3); `provision-check` cases; status unit test with inspect fixtures.
- Plants: an inspect fixture with NetworkMode `bridge` → status line still green, red; `ptrace_scope` 0 fixture admitted, red.

## Not gated here, said plainly

- **Residual, no acceptance needed:** a compromised parser can return wrong but valid rows for the account it was asked about, from that same request's bytes. No writer can tell a lie that is well formed. Reach is the one entity whose input carried the exploit; SC5 stops it reaching the next. A kernel escape from the container is the shared-kernel posture every service already has.
- **In this loop (lead's decision, ruling Addendum 2):** `CONTROLS` in `packages/import/src/text.ts` adds U+2028, U+2029, U+200B–U+200D, U+2060, U+FEFF and U+E0000–U+E007F (T-109). Test: one writer case per added range, the character removed before the hash. Plant: drop one range → that case stores it, red.
- **No new accepted risk** comes from this ruling with these conditions.
