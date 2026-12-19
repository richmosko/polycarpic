# POLY-196 security review (seceng, built code)

**Reviewed sha: `e587d362f`** (code), with qa's plant record `plants.md` at `199fb4a82` (`e587d362f..199fb4a82` is that file alone).
Read against `security-conditions.md` SC1–SC13 as rewritten for Addenda 3 and 4. Read by hand; I ran nothing and do not have CI run 50425465543's result.
A code change after `e587d362f` needs its diff re-read before this verdict covers it.

**Verdict: pass on the code; conditional on the plant runs below.** Every condition is met in the code and has its test.
Five conditions have not yet been shown red on a planted fault in the built tree (SC6, SC8, SC9, SC10, SC11). The tests were red first, before the build, but that only shows a test fails while the feature is missing, not that it fails for its own reason. The plants in "Before merge" close that gap.
**Nothing here needs a risk accepted.**

| SC | Code | Test | Plant (built tree) | Result |
|---|---|---|---|---|
| SC1 network_mode `none`, listed only | guard `_networks` exact `none` iff `name in noNetwork`; lint raw and rendered rules read `noNetwork` from `compose-allow.json` (one list) | guard py + `lint-parser.test.ts` | both guard plants red (value-only via the isolating case); both lint plants red | **pass** |
| SC2 bare no-network service | `_policy_self_check` (secrets, env_files, networks, ports, >1 bind); render refuses joined nets, secrets, ports, env_file, depends_on; `env_keys` exact `PARSER_SOCKET`; per-service `keys` refuses pid/uts/cgroup/userns/links/dns/extra_hosts/volumes_from | guard py | secrets plant red only through the isolating case (as ruled); env plant red; self-check plant red | **pass** |
| SC3 container pins | `prod.yml`/`staging.yml`: uid 10008/10108, hardened anchor, `ipc: none`, `cpus: 1`, `mem_limit` = `memswap_limit` 160m, `pids_limit: 32`, no tmpfs; guard pins all eight values | image P1–P15 | override plants in the image test (read_only, user 0, networks, tmpfs, ipc, pids) run on every image job | **pass** |
| SC4 only the worker connects | 2750 dir, umask 0117 around `listen`, worker bind `:ro`, only parser and the same project's worker in the bind allowlist | image P10; provision-check | setgid plant in the image test | **pass** |
| SC5 no residue between requests | `residueCheck`: exec-tree walk that stops at PID 1, broken chain counts, fresh full rescan after 50 ms, dir entries by inode, SysV and mqueue; `ChildSlot` exempts only in Running/Killing; dir emptied on start; group SIGKILL; reap bound and busy bound → 70 | `residue.test.ts`, `slot.test.ts` (15 orderings), image SC5 block (detached, file, health-dressed grandchild, SysV) | ppid-0-only, walk-through-PID-1, cmdline exemption, `live` cleared in `finally`, Draining exempt: all red | **pass** |
| SC6 worker trusts nothing per frame | `parser-client.ts`: prefix checked before body; 64 KiB per frame, 16 MiB running total, row cap lowers the next frame's cap to an end; one timer from connect to EOF; head/id/keys/end count; frame after end or refusal; `lstat` socket-only | `parser-client.test.ts` (25) | **not run** | **pass on code; plant owed** |
| SC7 server relays, holds nothing | relays with backpressure, reads prefixes only; header 4 KiB / body 8 MiB from prefix; worker close settles `destroy` (group killed); busy answered without reading a body; ping starts no child; `--max-old-space-size=32` | `server.test.ts`; image memory gate (server flat) | frame and total caps red; buffer-the-body red; connection-deadline plant green (below) | **pass** |
| SC8 nothing written before `end` | `requestRows` returns rows only after a matched `end`; `ingest` validates all rows, then `writeRows`; code-point lengths; `cleanBankText(s, Infinity)`; depth walk stops at 33; `__proto__` refused as unknown key; U+0000 refused; `row_account`; `row_duplicate` | `writer.test.ts` (52), `tests/db/import-writer.test.ts` with a 5-INSERT control beside the zero case | **not run** | **pass on code; plant owed** |
| SC9 failure record leaks nothing | `ImportFailure.message` = the code; log line `failure_code`, `failure_rows`, `index`, `field`; `err` for anything else is reduced to `{type, code}` by `@poly/config/log`; columns granted to `poly_worker` only | `import-poll-failure.test.ts` marker; `tests/db/import-failure.test.ts` 42501 | **not run** | **pass on code; plant owed** |
| SC10 every failure counts; no parse outside the parser | every path in `ingest`/`requestRows` throws or returns a code; `failureOf` maps the rest to `internal`; `parseInput` and `@poly/parse/testing` confined by layer rules; `PARSER_SOCKET` required for the worker | failure-code cases; `tests/layers/poly-196-parser.test.ts` | **not run** | **pass on code; plant owed** |
| SC11 start refusals | `startRefusal`: socket unset or relative, any `*_FILE`/`DATABASE_*`, non-empty `/run/secrets` → 78 | unit; image exit-78 cases | **not run** | **pass on code; plant owed** |
| SC12 child is the OOM victim | child writes 1000 first; server polls `/proc/<child>/oom_score_adj` = 1000 before a byte; 32 MB heaps; NDJSON line cap 64 KiB | image: OOM child, no-adj child, 8 MiB line, 1/4/8 MiB gate | `oomReady` skip red; whole-body plant red | **pass** |
| SC13 drift fails deploy or box check | guard pins; provision-check dir `2750 uid:gid` and only `parser.sock` as a socket, H28 `ptrace_scope` ≥ 1, daemon seccomp on; `status/02_app.py` `_parser_drift` reads `docker inspect` | guard, provision-check and status unit tests | covered by the guard plants; status fixture plant not recorded | **pass** |

## Before merge (qa, unit level unless named; each reverted after)

1. SC6: reset the deadline on each frame → `dribble` stays green past the bound; check the total only at `end` → 16 MiB + 1 in small rows admitted; drop the `lstat` → symlink case reaches the listener.
2. SC8: `cleanBankText(s, 200)` → the 201-character payee is admitted; `.length` for code points → 101 astral characters refused; drop `row_account` → the other account's row admitted. (Rows are written per account after that account's `end`, inside the run's one transaction, so a later refusal rolls them back; the db zero-INSERT case with its 5-INSERT control stands without a plant.)
3. SC9: log `err.message` for an `ImportFailure` → the marker test red.
4. SC10: record the attempt after the call → the timeout case leaves no attempt; `ingest` imports `parseInput` → the layer test names the file.
5. SC11: remove the `DATABASE_` refusal → the unit case red.

Record each in `plants.md` with the sha and the assertion that went red.

## Findings, none blocking

- **SC7 connection deadline (qa's green plant).** The slot frees the server at the child deadline whatever the socket does, so the server is never held. The connection deadline only closes a socket left half open by a worker that stopped reading. The worker is the only client, so no gate; recorded so nobody reads the green plant as a missing control.
- **Unknown refusal code mid-stream.** `{v, id, ok:false, code:"nope"}` after rows is kept as a row and then refused by the writer as `row_shape`, not `answer_invalid` (SC6 wording). Either way the batch fails with a fixed code and no text crosses, so I accept it as built. The fix is one line in `requestRows` if the architect wants the codes exact.
- **Policy self-check scope.** `_policy_self_check` refuses secrets, env files, networks, ports and a second bind for a `noNetwork` service. It does not refuse a policy that adds `pid`, `uts`, `cgroup`, `userns_mode`, `volumes_from`, `links`, `extra_hosts`, `dns`, `privileged`, `cap_add` or `devices` to that service's `keys`. Today the `keys` list refuses them on render; only a policy edit could widen it. Follow-up: the self-check holds a `noNetwork` service's `keys` to the parser's set.
- **Migration 0066 widens two provider-category CHECKs** to the new invisible-character class. Existing rows are validated when the constraint is added. A staging category holding U+200B, U+2060, U+FEFF or a tag character (cleaned by the old class, which kept them) fails the migration and therefore the deploy. Unmeasured on staging; not a security risk, a deploy risk for the lead.

## Not reviewed

The deploy tool beyond `compose_guard.py` and `status/02_app.py`; `provision.sh` (I read only provision-check's side); the web card's copy.
