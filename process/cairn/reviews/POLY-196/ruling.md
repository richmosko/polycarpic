# POLY-196 ruling: import parser sandbox (architect)

Read against `e20e5f33d` and the three stage-1 files: `inventory.md` (backend C1–C9), `inventory-infra.md` (devops I1–I7), `test-plan.md` (qa Q1–Q8).
The lead's eight decisions (L1–L8) bind; this ruling works inside them. ARCH carries the same rules as current state (§2.3 *Parser sandbox contract*, §7.9).
Claims not measured on this tree are tagged **(unmeasured)**; each names the test that measures it. No unmeasured claim gates the build except where the test is named as the gate.

## 1. Choices: all 24 open (backend C1–C9, devops I1–I7, qa Q1–Q8), merged where they overlap, plus L5, L8 and two contract rows; 24 rows

| # | Choice | Decision |
|---|---|---|
| C1 / I1 | Transport | **Unix socket** in a host directory bind-mounted into `parser` (rw) and `worker` (`:ro`). L1. No TCP, no Docker socket. |
| I2 | How "no network" is written | **`network_mode: none`** on `parser` alone. An `internal` network alone was rejected: the container still gets an interface and an address on a bridge the host also sits on **(unmeasured: whether the host bridge answers)**; `none` leaves `lo` only. The rule change is §4, for seceng. |
| C2 | Fakes as bytes | **Yes** (L3). The worker's fake and persona adapters serialize their rows to the `fake-rows/1` wire format; the parser parses it. Generators stay in the worker; they are our code, not input. |
| C3 / I4 | Lifetime | **Service stays up; a fresh child process per request** (L2). Same image, `parser` entrypoint word. One request at a time. |
| I3 | Image | **Same image**, new entrypoint. A minimal image is revisited when POLY-77 adds parser dependencies. |
| C4 / Q1 | Refused row | **Whole batch fails** (L4); the transaction rolls back, nothing of the run is kept. `import_batch.failure_code` and `failure_rows` record why and how many (§3). |
| C5 | Limits | §2 table (L5). All caps are exported constants; tests use injected small values, never wall-clock-tight constants. |
| C6 | Validator | **Hand-written checks** in `packages/import/src/writer.ts`, no zod. A pin test holds each writer cap equal to or below its DB CHECK. |
| C7 / Q2 | Payee and memo text | **Cleaned at the writer** with `cleanBankText` (control and bidi removed, NFC) **before** the ordinal, the hash and the INSERT (L6); then **refused** (`row_field`) if over 200 / 500 code points. Never cut: a cut changes identity. |
| C8 | DB transaction around the call | **Kept inside the `withSystem` transaction** for this issue, bounded by the run deadline (60 s). POLY-77 splits read, fetch-and-parse, and write when the real network fetch arrives. |
| C9 | Account discovery; test transport | Web stays off the socket (link-time accounts are constants). `kind: 'accounts'` is reserved in the header union, not implemented. Tests inject a transport; **no shipped entrypoint has an in-process fallback** in any `APP_ENV`. |
| I5 / L7 | Memory limit | **`mem_limit: 160m`** (see "Memory limit" below); 128m was the starting figure. The measured peak decides: limit ≥ peak + 32 MiB. Over 128m and up to 200m is the lead's call; a measured peak above 200 MB goes to the Principal. See §6 on why 128m is tight. |
| I6 | Staging and prod | **Both in this loop**, uid 10008 (prod) / 10108 (staging), one policy edit shipped through `install.sh` (the no-rollback window applies once). |
| I7 | Health check | **Ping frame on the socket**: `["CMD", "/app/bin/polycarpic", "parser", "health"]`, interval 60 s, timeout 5 s. No child is started for a ping. |
| Q3 | Duplicate `providerTxnId` in one answer | **Refused**: `row_duplicate`, the whole batch fails (Addendum 1). Across runs a repeated id stays a counted `duplicate` (`ON CONFLICT`). POLY-77 re-measures before an OFX parser ships (banks are known to reuse FITIDs). |
| Q4 | Where the count lives | Migration `0066_import_failure.sql`: columns on `import_batch` (§3). |
| Q5 | Payload caps | 32,768 UTF-8 bytes serialized (half the DB's 65,536 `pg_column_size`, margin for jsonb's binary form **(unmeasured; qa row: a payload at the writer cap with many small keys passes the DB CHECK)**), depth ≤ 32. |
| Q6 | Concurrency | One request at a time. A connection while a child runs is answered `parser_busy` and closed. The worker is serial; staging and prod each have their own parser. |
| Q7 | Memory margin | 32 MiB spare at peak, as for auth. |
| Q8 | Where the code lives | `packages/parse` (`@poly/parse`: contract, frames, format parsers) and `apps/parser` (server and child). §5. |
| L5 | Hang or crash counts | Already true and kept: the attempt is recorded before the call (`import-poll.ts:60`); every failure path ends in `recordFailedBatch` with a code. §7. |
| L8 | Real parsers | Out of scope. The contract fits them: `format` names the parser, `RowAsk.range` is null for a file upload, `kind: 'accounts'` reserved. One constraint carried to POLY-77: an import-file upload is capped at `PARSER_INPUT_MAX_BYTES` (8 MiB), below the 10 MB attachment cap. |
| — | Request id | Every request carries a uuid `id`; the answer echoes it; a mismatch is `answer_invalid`. |
| — | Adapter interface | `fetchTransactions → RawTxn[]` is **replaced** by `fetchTransactionInput(cred, accountRef, range) → FetchedInput`. Nothing in the worker calls a parse function. |

## 2. Limits (exported from `@poly/parse`, `src/limits.ts`)

| Constant | Value | Basis |
|---|---|---|
| `PARSER_HEADER_MAX_BYTES` | 4,096 | header JSON only |
| `PARSER_INPUT_MAX_BYTES` | 8,388,608 (8 MiB) | 19.9× the largest persona (421,153 B, inventory §2) |
| `PARSER_ANSWER_MAX_BYTES` | 16,777,216 (16 MiB) | worker refuses a longer answer frame from its length prefix, before reading it |
| `PARSER_ROWS_MAX` | 20,000 | 19.8× the largest account (1,010) |
| `PARSER_CHILD_DEADLINE_MS` | 8,000 | the server SIGKILLs the child |
| `PARSER_REQUEST_DEADLINE_MS` | 10,000 | worker, total from connect to the answer's last byte; not an idle timer (slowloris) |
| `IMPORT_RUN_DEADLINE_MS` | 60,000 | worker, across all requests of one run |
| `PARSER_CHILD_HEAP_MB` | 64 | child `--max-old-space-size` |
| `PAYEE_MAX` 200, `MEMO_MAX` 500, `CATEGORY_MAX` 100, `TXN_ID_MAX` 200, `ACCOUNT_REF_MAX` 200 | code points | equal to the DB CHECKs |
| `PAYLOAD_MAX_BYTES` 32,768, `PAYLOAD_MAX_DEPTH` 32 | | Q5 |

Deadline values are (unmeasured) against child start time on the box; the build records child start-to-answer for the largest persona in the image job.

## 3. Failure record (migration `0066_import_failure.sql`)

- `ALTER TABLE public.import_batch ADD failure_code text NULL, ADD failure_rows integer NULL;`
- Backfill: `UPDATE … SET failure_code = 'unrecorded' WHERE status = 'failed'` **before** the CHECKs.
- `import_batch_failure_check`: `(status = 'failed') = (failure_code IS NOT NULL)` (both sides non-NULL; no NULL pass).
- `import_batch_failure_code_check`: `failure_code IN (<the 16 codes>)`.
- `import_batch_failure_rows_check`: `CASE WHEN failure_code IN ('row_shape','row_field','row_range','row_account','row_duplicate') THEN failure_rows IS NOT NULL AND failure_rows >= 1 ELSE failure_rows IS NULL END`.
- `GRANT UPDATE (failure_code, failure_rows) ON public.import_batch TO poly_worker;` (0038 L106 is the last UPDATE grant on the table; no later migration revokes it, read through 0065).
- `ImportFailureCode` (exported union, `packages/import/src/failure.ts`), 16 values:
  `parser_unavailable`, `parser_timeout`, `parser_crashed`, `parse_failed`, `input_too_large`, `answer_too_large`, `too_many_rows`, `answer_invalid`, `row_shape`, `row_field`, `row_range`, `row_account`, `row_duplicate`, `run_timeout`, `internal`, `unrecorded` (backfill only; no writer path produces it).
- `failure_rows` = the number of rows refused in the failing answer: the writer checks **every** row of that answer, counts, and stops at that answer. The log line `import_poll.target` gains `failure_code`, `failure_rows`, and the first refused row's `index` and `field`, never a value.
- The card: `list.ts` reads `failure_code`, `failure_rows`; `ConnectionCard`'s existing failed-sync note adds one sentence by group. No new screen. Draft copy (ux-designer to confirm wording):
  - rows (`row_*`): "{n} rows from this connection could not be accepted, so nothing from this sync was saved."
  - size (`input_too_large`, `answer_too_large`, `too_many_rows`): "This sync returned more data than Polycarpic accepts at once."
  - read (`parse_failed`, `answer_invalid`): "The data from this connection could not be read."
  - ours (the rest): "Polycarpic could not finish this sync. It will try again on schedule."

## 4. Compose, policy and host (for devops; the rule change is seceng's to review)

```yaml
parser:                                   # staging: user 10108:10108, host dir parser-staging
  <<: *hardened
  image: *app-image
  command: ["parser"]
  user: "10008:10008"
  network_mode: none
  environment: { PARSER_SOCKET: /run/parser/parser.sock }
  volumes: ["/srv/polycarpic/parser-prod:/run/parser"]
  mem_limit: 160m
  memswap_limit: 160m                     # SC3: equal to mem_limit
  pids_limit: 32                          # SC3: a gate
  ipc: none                               # SC3
  cpus: 1                                 # SC3
                                          # no tmpfs (SC3, SC5)
  healthcheck: { test: ["CMD", "/app/bin/polycarpic", "parser", "health"], interval: 60s, timeout: 5s }
worker:  # adds
  environment: { PARSER_SOCKET: /run/parser/parser.sock }
  volumes: ["/srv/polycarpic/parser-prod:/run/parser:ro"]
```

- No `secrets`, no `env_file`, no `networks`, no `depends_on` either way (a down parser fails batches; it never stops the worker).
- **The rule change, narrowest form.** Lint (`compose-policy.mjs` `network-mode`) and guard (`compose_guard.py` `_networks`, `fail("key")`) keep refusing `network_mode` except the exact value `none` on a service in one list, `compose-allow.json` `projects.<p>.noNetwork: ["parser"]`, which the lint reads too (SC1; no list in `policy.json`). Such a service must also have no `networks`, no `secrets`, no `env_file`, no `ports`, and no environment key matching `_FILE$` or `^DATABASE_`. Every other value (`host`, `container:…`, `service:…`) and every other service still fail. **seceng reviews this change.**
- Host dir: `provision.sh` `data_dirs` creates `/srv/polycarpic/parser-prod` `10008:10002` and `parser-staging` `10108:10102`, mode **2750** (setgid: the socket inherits the worker's group); `provision-check.sh` checks owner and mode. The server unlinks a stale socket, listens, then `chmod 0660`. The worker's group can traverse and connect, not create; the other project's worker cannot reach it (TB-10).
- Connecting through the `:ro` mount **(unmeasured: Linux checks `EROFS` for regular files, directories and links, not sockets)**; image test P10 proves it. If it fails, the worker mount is rw and the 2750 mode still denies creation.
- ops: `LONG_RUNNING`, `GIDS`, `STOP_SERVICES`, `APP_SERVICES`, the status line, `provision*.sh` service lists, `deploy-real` counts: devops's list in `inventory-infra.md` §4 stands. Backup and drill never read the socket dir.
- Budget: +160m in each project, box limits about 7.22 GB of 8 GB.

## 5. Seams the build and the tests start from

`@poly/parse` (imports node built-ins only; no `@poly/*`; no `node:net`, `node:child_process`, `node:fs` outside `src/testing.ts`):
- `src/contract.ts`: `ParsedRow` (exactly today's `RawTxn` fields: `providerAccountRef`, `postedDate`, `amount`, `currency`, `payee`, `memo`, `providerTxnId: string | null`, `providerCategory?`, `payload: Record<string, unknown>`); `ParserFormat = 'fake-rows/1'`; `ParseHeader = { v: 1; id: string; kind: 'transactions' | 'ping'; format?: ParserFormat }` (`'accounts'` reserved); `ParseAnswer = { v: 1; id: string; ok: true; rows: ParsedRow[] } | { v: 1; id: string; ok: false; code: ParserRefusal }`; `ParserRefusal = 'parse_failed' | 'unknown_format' | 'input_too_large' | 'frame_invalid' | 'parser_busy' | 'parser_crashed' | 'parser_timeout'`.
- `src/frame.ts`: `encodeFrame(bytes)`, `readFrame(stream, max)`: a frame is a uint32 big-endian length then that many bytes. A request is two frames (header JSON, then raw body); an answer is one JSON frame. UTF-8 decoded with `fatal: true`.
- `src/parse.ts`: `parseInput(format, bytes): ParsedRow[]` (throws `ParseError`); `fake-rows/1` is `{"format":"fake-rows/1","rows":[…]}`.
- `src/limits.ts`: §2. `src/testing.ts`: `startFakeParser({ path, behaviour })`, behaviours `rows`, `forever`, `dribble`, `silent`, `crash`, `bytes`, `busy`.

`apps/parser` (imports `@poly/parse` and node built-ins only; never `@poly/db`, `@poly/secrets`, `@poly/config`):
- `bin/polycarpic parser` → `src/main.ts` `serve(socketPath)`; `parser health` → `src/health.ts`; `parser check-config`. Start refuses if `PARSER_SOCKET` is unset, or the environment holds any `*_FILE` or `DATABASE_*` key, or `/run/secrets` exists non-empty.
- `src/child.ts`: spawned per request as `process.execPath --max-old-space-size=64 --disallow-code-generation-from-strings child.js` with `env: {}`, `cwd: '/'`; writes 1000 to `/proc/self/oom_score_adj` first (an OOM takes the child, not the server); reads header+body from stdin, writes one answer to stdout. Exit without an answer → `parser_crashed`; killed at the deadline → `parser_timeout`.

`packages/import`:
- `src/adapter.ts`: `FetchedInput = { format: ParserFormat; bytes: Uint8Array }`; `ImportAdapter.fetchTransactionInput(cred, accountRef, range): Promise<FetchedInput>` replaces `fetchTransactions`.
- `src/parser-client.ts`: `ParserTransport { exchange(header, body, deadlineMs): Promise<Uint8Array> }`; `socketTransport(path)`; `requestRows(transport, input, deadlineMs): Promise<{ ok: true; rows: unknown[] } | { ok: false; code: ImportFailureCode }>`. Mapping: `parser_busy`/no socket/`ECONNREFUSED` → `parser_unavailable`; `unknown_format` → `parse_failed`; `frame_invalid` → `internal`; bad frame, bad UTF-8, id mismatch, non-array `rows` → `answer_invalid`; length prefix over cap → `answer_too_large`; over `PARSER_ROWS_MAX` → `too_many_rows`; worker deadline → `parser_timeout`. The worker refuses to send a body over the input cap (`input_too_large`).
- `src/writer.ts`: `validateRows(rows: unknown[], ask: RowAsk): RowCheck` (pure); `RowAsk = { accountRef: string; range: Range | null }`; `RowCheck = { ok: true; rows: CleanRow[] } | { ok: false; code: RowRefusal; refused: number; first: { index: number; field: string | null } }`; `RowRefusal = 'row_shape' | 'row_field' | 'row_range' | 'row_account' | 'row_duplicate'`. `writeRows(tx, scope, batchId, accountId, rows: CleanRow[]): Promise<{ read: number; inserted: number }>`: the **only** module with `INSERT INTO public.raw_transaction` or `raw_transaction_payload` (layer test).
- Writer rules: a non-null `providerTxnId` seen earlier in the same answer → `row_duplicate` (every occurrence after the first counts as refused); a payee empty after cleaning is kept as an empty payee, not refused; not a plain object, a missing or unknown key, a wrong type → `row_shape`; ref ≠ ask → `row_account`; date not `yyyy-mm-dd` or not a calendar date, or (range null) year outside 1900–2199 → `row_field`; outside a non-null range, inclusive → `row_range`; amount `^[+-]?\d{1,16}(\.\d{1,4})?$`, currency `^[A-Z]{3}$`, payee/memo over cap after cleaning, txn id empty, over 200 or holding a control character, payload not a plain object or over byte or depth cap or holding U+0000 in any key or string → `row_field`; any string or key not well-formed UTF-16 (lone surrogate) → `row_field`. `CleanRow` is built field by field (no spread), so `__proto__` keys never reach an object prototype.
- `src/failure.ts`: `ImportFailureCode`, `class ImportFailure extends Error { code; rows: number | null }`. `ingest(tx, credentialOpener, transport, target, range)` throws `ImportFailure`; `recordFailedBatch(tx, target, range, failure: { code: ImportFailureCode; rows: number | null })`. `pollOne` passes `e instanceof ImportFailure ? e : { code: 'internal', rows: null }`.
- `@poly/config` registry: `PARSER_SOCKET`, non-secret, required for `worker` and `parser` in every `APP_ENV`.

## 6. Where the lead's decisions are tight

- **L7, 128m.** The container holds the server node process, one child with a 64 MB heap, and during a health check a third node process; node's baseline RSS is about 40 MB each **(unmeasured)**. Two baselines plus a full child heap can pass 128m. The measured peak at the input cap decides; if it leaves under 32 MiB, lower `PARSER_CHILD_HEAP_MB` or the input cap (4 MiB is still 9.9× the largest persona) before raising the limit. Not unsound; likely tight.
- **L5, counting.** Sound as stated: no new reason to run is added. A failed batch leaves `firstImportPending` and `syncRequested` as today; the attempt log and allowance floor any retry.

## 7. Bound check (every failure path, every bound)

Every code in §3 is reached from inside `ingest` or `requestRows`, so `pollOne`'s catch runs `recordFailedBatch` with it, after `attempts.record` (before the call). `run_timeout` and `parser_timeout` stop a hung parser from stalling the scheduler's later ticks. A `recordFailedBatch` that itself fails records nothing in the database; the attempt log still floors the next run (POLY-204 SC6). Tests: one per code that the batch is `failed` with that code, and one that a `parser_timeout` run is followed by no run inside the allowance gap.

## 8. ARCH §2.2 rows land with `layers.json`

`scripts/layers/check.mjs` pairs ARCH §2.2's `data-consumes` with `layers.json`, so the rows for `packages/parse` (consumes nothing) and `apps/parser` (consumes `parse`), and `parse` added to `packages/import`'s and `apps/worker`'s consumes as the build makes them, land in the build commit that adds the `layers.json` entries, not in this ruling's commit. ARCH §2.3 and §7.9 already state the contract and the import rule.

## Addendum 1 (lead's four from qa's plan @ 9c01a595e; 13 lines)

- **(a) Duplicate id in one answer: refuse**, code `row_duplicate` (16 codes; §1 Q3, §3, §5 updated in place). Measured: `fake` and the four personas over 2024-12-18..2026-12-18, per account answer: 0 repeated ids (fake 486 rows with ids, persona-1 96, 2a 48, 2b 266, 2h 48), so no current feed fails. Across runs: unchanged, a counted duplicate.
- **(b) Payee empty after cleaning: kept** as `''` (the column is NOT NULL; no CHECK on emptiness). Measured: 0 empty payees in the same scan. The hash takes the empty normalized payee, as today.
- **(c) Another account's row: refused**, `row_account` (already §5; today's silent re-filing ends).
- **(d) Distinct codes:** a child crash is `parser_crashed`, hang `parser_timeout` (or `run_timeout`), over-limit `input_too_large` / `answer_too_large` / `too_many_rows`; none is a `row_*` code, and only `row_*` codes carry `failure_rows` (the §3 CASE CHECK).
- **Memory record:** CI `image` job only (qa §5), never `deploy-real` (12 min 45 s of 15). The OOM-kill of the child at the heap limit is one sample: the server stays healthy.
- **deploy-real:** its container-count check (`tests/infra/deploy-real/1-first-deploy.test.ts`, exactly auth, postgres, web, worker) becomes five with `parser` in this loop; adds a container start, no new test step.

## Addendum 2 (seceng's SC1–SC13 @ e524bc14b, all accepted by the lead; 15 lines)

- **Compose (§4, ARCH §7.9 updated in place):** no tmpfs; `pids_limit: 32` required; `ipc: none`; `cpus: 1`; `memswap_limit` = `mem_limit`; environment `PARSER_SOCKET` only; `network_mode: none` only for a service in `compose-allow.json` `projects.<p>.noNetwork` (one list; the lint reads it).
- **Server seams:** `serve(socketPath, { childScript? })`, where `childScript` is for tests only; umask `0117` before `listen`; on start, remove every entry in the directory; the child runs in its own process group, and the server SIGKILLs the group. Before every child and on every ping, `checkResidue()` → `process.exit(70)` on a stray process, a directory entry or a SysV/mqueue object. Exit codes: 70 residue, 78 start refusal (SC11).
- **Client seams:** `lstat(PARSER_SOCKET)` must be a socket, else `parser_unavailable`; a refusal code outside `ParserRefusal` or an extra key → `answer_invalid`; `ImportFailure.message` is a fixed string per code (SC9).
- **Writer:** `cleanBankText(s, Infinity)` (no cut), then the code-point length test; the depth walk stops at 33. The 16 codes stand; 15 are producible (seceng's SC10 says 14, before `row_duplicate`).
- **Lead decision, `cleanBankText`:** the one `CONTROLS` class in `packages/import/src/text.ts` adds U+2028, U+2029, the zero-width characters U+200B–U+200D, U+2060 and U+FEFF, and the tag characters U+E0000–U+E007F. `normalizeForRule` shares the class, so rule patterns change with it. Every caller (posting, ledger pair, link labels) gets the same cleaning. A stored payee still holding one of these characters hashes differently on the next import, because the payee is cleaned before the hash. The fakes hold none (ASCII generators); staging rows were not checked (unmeasured). ZWJ emoji sequences lose their joiner, which only changes how they display.
- **One condition is unsound as written: SC3 `pids_limit: 32`.** The pids cgroup counts threads, not processes. An idle `node` has 7 threads, or 4 with `--v8-pool-size=1` (measured on this Mac, 10 cores). On Linux, the server's libuv pool adds 4 more. Server + child + health exec ≈ 25 of 32 (Linux unmeasured). That leaves no room for the SC5 residue window, and SC3's P12 "a 40th process" cannot run under 32. Rule: start the child and the health exec with `--v8-pool-size=1`. The image job records `pids.peak` at the largest input with a health check running at the same time. If that peak is ≤ 24, keep 32. Otherwise the lead sets 64, which still stops a fork bomb. P12 becomes "task limit + 1 fails `EAGAIN`". seceng to confirm.
- The other twelve are sound as written.

## Addendum 3 (parser memory; measurements in `memory-design.md`; 15 lines)

- **The server relays and never holds a body or an answer.** It reads the header frame (≤ 4,096) and the body's length prefix, checks both caps, starts the child, then pipes exactly `len` bytes from the socket to the child's stdin, and the child's stdout to the socket, with backpressure both ways. It reads only frame prefixes on the way out: a frame over `PARSER_ROW_MAX_BYTES` (65,536), or a running total over `PARSER_ANSWER_MAX_BYTES`, kills the child and destroys the socket. `bin/polycarpic parser` execs node with `--max-old-space-size=32 --v8-pool-size=1`.
- **The answer is a stream of frames.** First `{v, id, ok: true}`, or `{v, id, ok: false, code}`, which ends the answer. Then one frame per row. Then `{v, id, end: true, rows: n}`. A refusal frame after some rows ends the answer, and the worker drops those rows. A socket that closes before `end` is `parser_crashed`. `end.rows` not equal to the frames counted, or a frame after `end`, is `answer_invalid`. The worker checks each row as it arrives, keeps counting refusals to the end, applies the 20,000-row and 16 MiB caps to the running totals, and writes nothing until `end` (all-or-nothing is kept). `ParseAnswer` becomes `ParseAnswerHead | ParsedRow | ParseAnswerEnd` frames. `requestRows` keeps its signature.
- **`fake-rows/1` is NDJSON:** one row object per line, UTF-8. A line over `PARSER_LINE_MAX_BYTES` (65,536) is `parse_failed`. The child reads stdin into a line buffer that holds one line at most, and writes each row's frame, waiting on `drain`. Child heap `--max-old-space-size=32`.
- **Every parser works in bounded pieces** whose size does not depend on the input's size. POLY-77 inherits this: CSV by line, OFX by a streaming tokenizer, provider JSON by a streaming tokenizer or by provider pages. A parser that needs the whole document in memory is not admitted.
- **`byteReader`** keeps a list of chunks and copies only the bytes a read returns. No buffer is recopied per chunk, anywhere (worker client included).
- **The server is never the OOM victim.** Its memory no longer grows with any input, inside the caps or over them, and the child keeps `oom_score_adj` 1000. Image-job gate: input at 1, 4 and 8 MiB, at 8 MiB + 1, and a test child that allocates without bound. The server survives every case and answers the next request. qa records the peak of each, with a health exec running at the same time, and `pids.peak`.
- **Memory limit (not a ruling).** On Mac, design B peaks at 114 / 125 / 137 MB for 1 / 4 / 8 MiB, flat within 23 MB. A health exec adds a third node, 37 MB bare on Mac. That gives 137 + 37 + 32 ≈ 206 MB on Mac. Linux runs lower: qa measured the shipped code at 105 MB for a 1.0 MB answer, against 181 here. The container figure after the build decides the limit (limit ≥ peak + 32 MiB). Over 200 MB goes to the Principal, with these options: (a) raise the limit to the figure; (b) move the health exec off node (a `[ -S socket ]` shell test does not catch a dead listener: weaker); (c) a lower input cap, which saves little under B because B's peak barely grows with input.

## Addendum 4 (the child's lifecycle as one state machine; no new behaviour)

Read at `4d262dafe`: `live` has many writers. Every `handle()`'s `finally` sets `live = null`, including a ping or a `parser_busy` connection that arrives while a request's child runs, so the next scan finds the running child as residue. The rule: one owner, `ChildSlot` in `server.ts`. Nothing else writes `live`, `busy` or a child timer. `handle()` asks the slot and never clears it.

Two facts: **`exited`** (set by the child's `'exit'`: libuv has reaped it, so its pid is gone from `/proc`; or by a spawn `'error'` with no pid) and **`settled`** (the answer is over). Node emits the child's `'close'` only after `'exit'`; stdout's own end may come before or after `'exit'`.

| State | Entered by | `live` | `busy` | Timers |
|---|---|---|---|---|
| Free | start; or `settled && exited`; or `release()` from Claimed | null | false | none |
| Claimed | a `transactions` header read in Free (§5: busy is claimed at the header, before the body prefix and the spawn) | null | true | none of the slot's; the connection's read deadline bounds it |
| Running | spawn with a pid, from Claimed | pid | true | child deadline; busy bound (deadline + reap bound) |
| Killing | settle while `!exited` (sends the group SIGKILL) | pid | true | child deadline cleared; reap bound armed **once, here only** |
| Draining | `exited && !settled` (the answer may still be in the pipe) | pid, **not exempt** | true | child deadline kept; reap bound cleared |

| Event (any order) | Action |
|---|---|
| child deadline | `settle('parser_timeout')` |
| worker socket close or error, body read error, over cap | `settle(destroy)` |
| child `'close'` (always after `'exit'`) | `settle(null)` if not settled: a whole answer is ended, a part is destroyed, none is `parser_crashed` |
| oom not ready, spawn error with no pid | `exited = true` (spawn error only); `settle(null)` |
| `'exit'` | `exited = true`; group SIGKILL (ESRCH is fine); clear reap bound; Free if settled |
| `settle(x)` | runs once; sets `settled`; clears child deadline; answers per Addendum 3; if `!exited` → Killing, else → Free |
| → Free | clear every timer; `live = null`; `busy = false`; resolve `runChild`. These are the only lines that clear them. |
| reap bound fires | exit 70 `unreaped` |
| busy bound fires | exit 70 `busy` (any state but Free) |

**Residue scan:** before a spawn, only in Claimed (no child exists yet), exempting nothing; `release()` leaves only Claimed, for a request that ends before its child; on a ping, in any state, exempting `slot.exempt()` = `live` while `!exited` (Running, Killing) and nothing once exited (Draining, Free): a reaped pid can be reused (seceng SC5 @ bbea08dc6). Ping and busy connections read the slot and never write it.

**One unit test per ordering**, on a fake child with emitted events and fake timers:
(1) data, stdout end, exit, close
(2) exit, data, close
(3) deadline, exit, close
(4) exit, deadline, close
(5) socket close while Running
(6) socket close after exit
(7) over cap
(8) spawn error
(9) oom not ready
(10) kill with no exit, so the reap bound gives 70
(11) deadline and socket close both, so one settle and one reap bound
(12) a ping while Running: the slot is unchanged and the child is exempt
(13) a busy connection while Running: the slot is unchanged
(14) a ping after Free: live is null
(15) a ping in Draining, with a new ppid-1 process at the old pid: residue

Plants: restore `live = null` in `handle()`'s `finally` and (12) goes red; exempt `live` in Draining and (15) goes red.

## Memory limit (lead decision on qa's container measurement @ f9c5f618d)

`mem_limit` = `memswap_limit` = **160m** in prod and staging. `pids_limit` stays **32**. Measured in the container: `memory.peak` was at most 100.3 MiB at the 8 MiB input cap, with a health check running beside it (not always at the peak); usage was flat within 10 MiB from 1 to 8 MiB; `pids.peak` was 14. That leaves about 60 MiB spare (the rule is at least 32 MiB). Records: `memory.md` (devops-196). The box's sum of limits rises by 2 × 160m.
