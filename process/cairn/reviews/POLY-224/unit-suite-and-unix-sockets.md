# POLY-224 stage 2: unit suite under the sandbox, and what `allowUnixSockets` accepts (devops, POLY-224e)

Log read: `temp/poly-224-unit-suite.log` (lead, 5fed5d18d). Re-run by me with `turbo run test --continue` in a sandboxed shell, no Docker.

## 1. The failures, by cause
`@poly/parser#test`: 33 of 57 tests (`server.test.ts` 26, `slot.test.ts` 4, `residue.test.ts` 3). All socket bind.
- 14 show `listen EPERM … /tmp/claude-501/<dir>/parser.sock` at `apps/parser/src/server.ts:435` (`serve()` in the test process): measured, in the log.
- 19 are `parser exited 1` (16) and `runner exited 1` (3): the tests spawn `main.ts` as a child and it exits 1 within the wait. The child's stderr is not in the log, so the cause is **unmeasured**; the child binds the same kind of socket, so EPERM is the expected reading. I did not read it from the child.
Nothing else in the 33.

`--continue` run: 19 of 21 tasks passed; the two that fail are `@poly/parser` (the same 33) and `@poly/import`: 45 of 268 tests in `parser-client.test.ts`, all `listen EPERM` (`srv.listen(path)`, line 62) with 23 of them also timing out at 5000 ms after the failed listen. `@poly/web` (1529), `@poly/auth`, `@poly/worker`, `@poly/db` and the rest pass. So the unit suite has two socket sites, 78 tests in all; turbo's telemetry host is refused (`telemetry.vercel.com`), harmless.

## 2. What `sandbox.network.allowUnixSockets` accepts (docs, read 2026-12-22, settings-reference § sandbox.network.allowUnixSockets)
- "List the Unix socket paths sandboxed commands can connect to on macOS", type "array of strings, each a socket path". Nothing says a folder or a pattern works; nothing says either does not. The wildcard section of the reference (`*`, `?`, `**`) lists only the `sandbox.filesystem` path lists, not this key. A feature request for wildcards in this key (macOS) is open on the Claude Code tracker (secondary source). Reading: **exact socket paths only; folders and patterns unmeasured and not documented.**
- Scope "Any file, with limits on project and local settings" applies under an admin-required sandbox; with none here, a project entry is allowed in principle. Earlier this loop `strictAllowlist` made the project's host list inert, so a project entry for this key is unmeasured too.
- "connect" is the grant the docs name; whether a **bind** (`listen`) on an allowed path is covered is undocumented. The Docker entry only needs connect. The tests need bind.

## 3. Why one fixed project entry does not fit
- Exact paths mean fixed file names. The tests bind a fresh `mkdtemp` folder each (`/tmp/claude-501/ps-XXXX/s/parser.sock`; `residue.test.ts` and `server.test.ts` need a private folder because the parser treats any other entry beside its socket as residue and exits 70). A fixed path breaks that and serialises parallel tests, and teammates' worktrees share one `$TMPDIR` (`/tmp/claude-501`), so two teammates running the suite would collide on one name.
- macOS `sun_path` is 104 bytes. Worktree paths run 80+ bytes, so the socket must live under `$TMPDIR`; `/tmp/claude-501/ps-XXXXXX/s/parser.sock` is 42 bytes and fits, a path under the worktree would not.
- Reach of any such entry: the shared `$TMPDIR` is writable and listenable by every sandboxed session of this user in every project, so a listed fixed path lets any of them bind or connect there.

## 4. Proposal (build nothing yet)
Do not open sockets in settings. Keep the parser security suite (SC5, SC7) running where it runs for real:
1. CI runs it (`@poly/parser`, `@poly/import` are in the unit job: confirm 0 skips there).
2. Gate the 78 tests the E1 way (skip locally only on `listen EPERM` with the sandbox seen and `CI` unset; fail otherwise), one gate per file.
3. (Dropped: a standing `!` run before PRs touching `apps/parser/` or `packages/import/` is not ruled, Addendum 8; CI's Linux runner is the platform that counts.)

## 5. The 19 children measured (stderr, replayed in a sandboxed shell, 2026-12-22)
The tests do not capture the child's stderr, so I replayed each spawn: `env -i … PARSER_SOCKET=<tmp>/s/parser.sock sh bin/polycarpic parser` (the `start()` case, 16) and `node --input-type=module -e "await serve(<path>, { childScript })"` (the SC5 runner, 3). Each prints, then exits:
```
Error: listen EPERM: operation not permitted /tmp/claude-501/meas.PVD74t/s/parser.sock
    at Server.setupListenHandle [as _listen2] (node:net:2369:21)
```
The 19 are the same cause as the 14. The gate is a probe bind per file (`gateFile(await socketRefusal())`), never a child's exit code.
