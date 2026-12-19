# POLY-196 security-condition plants (qa-196)

A plant is a fault put into the code under test. It is run against the named test, which must go red, and is then reverted with `git checkout -- <file>`; a clean `git status` was read after each revert. "Commit" is the tree the plant was put into. Where the exact sha was not recorded at the time, the row gives the range and says so.

| SC | Plant (fault put in) | Test | Commit | Red assertion |
|---|---|---|---|---|
| SC1 | guard: name-only check `(network_mode is not None) != listed` | `tests/infra/ops/test_deploy_guard_parser.py` | b1a1c1e00 | 6 cases: host, bridge, container:x, service:worker, "None", " none" on parser |
| SC1 | guard: value-only check `network_mode not in (None, "none")` | same | b1a1c1e00 | "parser with no network_mode". "none on worker" stayed green: the keys allowlist refuses it first. Covered by seceng's Isolating case (SC1 b) |
| SC1 | lint: value test dropped (BYPASS and rendered rules) | `tests/infra/lint-parser.test.ts` | b1a1c1e00 | 4 cases: host, bridge, container:x, "None" on parser |
| SC1 | lint: name test dropped | same | b1a1c1e00 | "none on worker" |
| SC2 | guard: secrets check deleted | guard file | b1a1c1e00 | none red on its own (the keys allowlist refuses first). The Isolating class (seceng 34655431c) calls `_networks` with a widened policy; each per-key plant goes red there: secret, port, env_file, dependency, network |
| SC2 | guard: env check off (`if False`) | guard file | b1a1c1e00 | 4 cases: DATABASE_HOST, *_FILE, TZ, no PARSER_SOCKET |
| SC2 | guard: `_policy_self_check` removed | guard file (PolicySelfCheck) | b1a1c1e00 | 10 widenings (5 × prod, staging) and worker-in-noNetwork |
| SC5 | scan exempts any process with ppid 0 (no chain walk) | `apps/parser/src/residue.test.ts` | dfd4bab8f | "an outside exec and what it forks {40:0, 41:40, 42:41} is clean" |
| SC5 | chain walk passes through PID 1 | same | dfd4bab8f | 4 cases: stray {50:1}, stray {60:1} own session, "never passes through PID 1", broken then reparented to PID 1 |
| SC5 | scan exempts a process whose cmdline contains `health` | `tests/infra/image/parser-sandbox.test.ts` | dd6e20146; again at 563c25928 | "a detached grandchild looping `parser health` … exit 70". The unit file stays green, since an injected table has no cmdline |
| SC5 | `handle()`'s finally clears `live` on every connection (Addendum 4) | `apps/parser/src/slot.test.ts` | 563c25928 | (12) a ping while Running; (13) a busy connection while Running |
| SC5 | `exempt` includes Draining (Addendum 4, SC5 @ bbea08dc6) | same | 563c25928 | (15) a ping in Draining: a new ppid-1 process at the old pid is residue |
| SC7 | frame cap removed (server relays a 65,537-byte frame) | `apps/parser/src/server.test.ts` | build 0e9f42b1f to acc3eebac (sha not recorded) | "a child frame over 65,536 bytes": max frame size ≤ 65,536. Green until that assertion was added |
| SC7 | 16 MiB total count removed | same | as above | "a child total over 16 MiB": no end reached the worker |
| SC7 | connection deadline removed | same | as above | the stalled-reader case stays green: the child deadline also frees the server. See the isolating case below |
| SC12 | child OOM-score read skipped (`oomReady` returns true) | image test | 563c25928 | "a child that does not set its OOM score to 1000 is refused before a byte is piped" |
| SC12 | server holds the whole body before piping | image test (memory gate) | 563c25928 | "the server's own peak is flat: 8 MiB minus 1 MiB is under 10 MiB": the plant measured +15.6 to +18.6 MiB; ten clean runs measured +3.4 to +6.7 |

## Second round, on the branch head (lead's order: one plant per remaining condition)

Every plant below was run on tree 199fb4a82. The image was rebuilt from that tree, and the database cases ran on a fresh test Postgres. Each was reverted, with a clean `git status` read after. The control (no plant) passed for each image and database plant.

| SC | Plant (fault put in) | Test | Commit | Red assertion |
|---|---|---|---|---|
| SC3 | `pids_limit: 32` deleted from staging's parser service | image test | 199fb4a82 | "P12: the task limit holds (a spawn past it fails EAGAIN)" |
| SC4 | `process.umask(0o117)` before listen becomes `0o002` | `apps/parser/src/server.test.ts` | 199fb4a82 | "a plain environment starts and listens, with the socket 0660" |
| SC6 | the client drops the `end.rows` comparison | `packages/import/src/parser-client.test.ts` | 199fb4a82 | "end.rows above the rows counted", "end.rows below", "end.rows not an integer", "a second head" (4 red) |
| SC7 | body cap removed (`bodyLen > PARSER_INPUT_MAX_BYTES` check deleted) | `apps/parser/src/server.test.ts` | 199fb4a82 | "a body prefix over 8 MiB is input_too_large from the prefix alone, no body sent". This is the 8 MiB + 1 refusal |
| SC7 | connection deadline's timer does nothing | `server.test.ts`, new isolating case (pushed with this record) | 199fb4a82 + the case | "a stalled reader's socket is destroyed by the connection deadline, even after a child timeout answered on a frame boundary": `expected 1 to be +0` sockets held 8 s after a 2 s deadline. Red 3 of 3 with the plant, green 3 of 3 without |
| SC8 | each row is validated and written as it arrives (an `onRow` hook in the client, set by `ingest`) | `tests/db/import-writer.test.ts`, SC8 section | 199fb4a82 | "N rows then a pause: zero INSERT attempts while paused …": `no INSERT before end: expected 5 to be +0`. The control case went red too (it times out) |
| SC9 | the worker logs `err` for every failure, an ImportFailure included | `apps/worker/src/jobs/import-poll-failure.test.ts` | 199fb4a82 | "an ImportFailure is logged without its err.message (SC9)" |
| SC10 | `ingest.ts` imports `parseInput` from `@poly/parse` | `tests/layers` | 199fb4a82 | "outside packages/parse, only apps/parser imports parseInput" (also "web: its vitest tests run alone", a knock-on) |
| SC11 | the `DATABASE_*` start refusal deleted | `apps/parser` units | 199fb4a82 | "with any DATABASE_* variable it refuses" |
| SC12 | the line cap is `Number.MAX_SAFE_INTEGER` | `packages/parse` units | 199fb4a82 | "a line of exactly PARSER_LINE_MAX_BYTES is read; one byte more is ParseError", "one 8 MiB line with no newline is ParseError once the line passes the cap" |
| SC13 | `polycarpic status` accepts NetworkMode `bridge` for the parser | `tests/infra/ops/test_status.py` | 199fb4a82 | `test_app_red_when_the_parsers_hardening_drifted` |

**About the SC7 isolating case:** a child timeout that falls on a frame boundary is answered with `sock.end(parser_timeout)`, not a destroy. If the worker never reads, the socket stays open with its unsent bytes after the slot is free, and only the connection deadline (read + child) destroys it. The case writes 65,536-byte frames so the relay pauses on a boundary. On a system that reads the pipe in other chunk sizes the pause can fall mid-frame. That path ends in a destroy, so the case passes without proving anything there; it can never fail falsely. Measured on macOS only.

## Not run as a plant (first round; the second round above covers each)

- **SC3** (container pins), **SC4** (only the worker mounts), **SC11** (start refusal, exit 78), **SC13** (drift): covered by the guard, lint and image tests (P1–P15, P10, SC11 exit 78), each shown red first against the tree before the build. No fault was put into a built tree.
- **SC6** (client trusts nothing per frame): `packages/import/src/parser-client.test.ts`, shown red first before the build (17 answer_invalid cases, caps, deadlines). No plant on the built client.
- **SC8** (zero INSERTs before end): `tests/db/import-writer.test.ts` has a control case (end gives 5 INSERTs) beside the zero case. No writer plant was run.
- **SC9** (failure record leaks nothing) and **SC10** (every failure counts): red-first tests only (`import-poll-failure.test.ts`, the failure-code cases). No plant.
- **SC12** line cap and 8 MiB + 1 refusal: tests pass. No plant.

## Third round: seceng's "Before merge" list (security-review.md @ ab661252c)

All plants ran on tree dd3e9f548 and were reverted, with a clean `git status` after. The list's SC9 (`err` logged for an ImportFailure), SC10 (`ingest` imports `parseInput`) and SC11 (the `DATABASE_` refusal removed) are in the second round above, at 199fb4a82.

| SC | Plant (fault put in) | Test | Commit | Red assertion |
|---|---|---|---|---|
| SC6 | the deadline is reset on each chunk (`timer.refresh()`) | `packages/import/src/parser-client.test.ts` | dd3e9f548 | "dribble (one row every 200 ms, never end): parser_timeout on the TOTAL deadline"; "a whole answer dribbled past the deadline is parser_timeout, though every frame came in time" |
| SC6 | the 16 MiB total is checked only when the socket ends, not per frame | same | dd3e9f548 | "a running total over PARSER_ANSWER_MAX_BYTES in small rows is answer_too_large when it passes, with no end"; "the client holds at most one frame: memory bounded while rows stream to the cap" |
| SC6 | the `lstat` socket check dropped | same | dd3e9f548 | "a symlink to a live listener is parser_unavailable, and the listener sees no connection (SC6: lstat)" |
| SC8 | payee cleaned with `cleanBankText(s, 200)` (cut, not refused) | `packages/import/src/writer.test.ts` | dd3e9f548 | "201 payee code points are row_field, not cut to 200" (plus 4 more: 201 astral, NFC expansion, three-of-five count, no value echoed) |
| SC8 | `codePoints` counts `s.length` (UTF-16 units) | same | dd3e9f548 | "200 payee code points pass, counted as code points not UTF-16 units" |
| SC8 | `row_account` drops `ref !== ask.accountRef` | same | dd3e9f548 | "a row naming another account is refused, not filed under the asked one" (plus 3 more: case and whitespace, three-of-five count, first refused row's code) |
| SC10 | the attempt is recorded after `pollOne` succeeds | `apps/worker/src/jobs` | dd3e9f548 | "a failed run still records the attempt before the call, so the next tick does not retry at once"; "ingest and recordFailedBatch both throw; importPoll at now and now + 60 s … calls ingest once" |
