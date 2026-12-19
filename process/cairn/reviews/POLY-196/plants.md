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
| SC7 | connection deadline removed | same | as above | **stays green**: the child deadline also frees the server, so no test tells them apart. Design note, not a gap in the guard |
| SC12 | child OOM-score read skipped (`oomReady` returns true) | image test | 563c25928 | "a child that does not set its OOM score to 1000 is refused before a byte is piped" |
| SC12 | server holds the whole body before piping | image test (memory gate) | 563c25928 | "the server's own peak is flat: 8 MiB minus 1 MiB is under 10 MiB": the plant measured +15.6 to +18.6 MiB; ten clean runs measured +3.4 to +6.7 |

## Not run as a plant

- **SC3** (container pins), **SC4** (only the worker mounts), **SC11** (start refusal, exit 78), **SC13** (drift): covered by the guard, lint and image tests (P1–P15, P10, SC11 exit 78), each shown red first against the tree before the build. No fault was put into a built tree.
- **SC6** (client trusts nothing per frame): `packages/import/src/parser-client.test.ts`, shown red first before the build (17 answer_invalid cases, caps, deadlines). No plant on the built client.
- **SC8** (zero INSERTs before end): `tests/db/import-writer.test.ts` has a control case (end gives 5 INSERTs) beside the zero case. No writer plant was run.
- **SC9** (failure record leaks nothing) and **SC10** (every failure counts): red-first tests only (`import-poll-failure.test.ts`, the failure-code cases). No plant.
- **SC12** line cap and 8 MiB + 1 refusal: tests pass. No plant.
