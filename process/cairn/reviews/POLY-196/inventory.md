# POLY-196 inventory: the import path's parse points (backend-lead)

Stage 1, no build. Line numbers are at `e20e5f33d`. The compose and deploy side is in `inventory-infra.md` (devops-engineer), not repeated here.

## 1. Where provider data is parsed today, and what that process holds

| Point | Runs in | What it does |
|---|---|---|
| `packages/import/src/adapter.ts:50-60` | (interface) | `ImportAdapter`: `connect`, `listAccounts`, `fetchTransactions`, `fetchBalances`, `revoke`. It has one method for fetch and parse together; there is no byte stage. |
| `packages/import/src/fake.ts:33-52, 54-67` | worker | The `fake` source generates `RawTxn[]` from (ref, date) through a sha256. There are no bytes and nothing is parsed. |
| `packages/import/src/personas/index.ts:31-50`, `generate.ts:48-70` | worker | The four persona adapters generate rows from a profile. There are no bytes and nothing is parsed. |
| `packages/import/src/ingest.ts:25-30` | worker | `adapterFor` sends `fake` and `fake-*` to the in-process adapters only. Any other id throws. |
| `packages/import/src/ingest.ts:76` | worker | `adapter.fetchTransactions(null, ref, range)` is the one call that brings provider rows in. It runs inside the `withSystem` transaction. |
| `packages/import/src/ingest.ts:79-102` | worker | The ordinal, the dedup hash (`hash.ts:26-39`), category cleaning (`text.ts:7`), and the INSERT into `raw_transaction` and `raw_transaction_payload`. |
| `packages/import/src/link.ts:123-129` | **web** | `discoveredAccounts(provider)` (`adapters.ts:73-77`) gives the account list at link time. For the fakes it is code constants. `providerAccountLabels` (`link.ts:42-52`) cleans the type and institution. |
| `packages/import/src/unlink.ts:48` | worker (`connection-revoke.ts:18`) | `adapter.revoke(sealed)`. No response is parsed. |
| `fetchBalances`, `listAccounts`, `connect` | — | Nothing outside the adapters and their tests calls these today. |
| `packages/import/src/list.ts` | web | Reads our own tables only. It parses no provider data. |

Today no parser parses untrusted bytes. Every source is a generator in our own code. The first real parser is POLY-77.

**What the worker process holds** (`infra/compose/prod.yml:119-145`): `DATABASE_USER: poly_worker` with `/run/secrets/db_password_worker`; `/run/secrets/credential_keyring`, which `createOpener` opens (`import-poll.ts:21-22`); `/run/secrets/resend_api_key`; `networks: [default]` with egress; `mem_limit: 768m`; uid 10002, `read_only`, `cap_drop: [ALL]` (`prod.yml:5-7`). Inside the poll, the opened 32-byte job grant is live in memory while `ingest` runs (`import-poll.ts:24-31`). The config registry allows `PLAID_SECRET_FILE`, `PRICE_API_KEY_FILE` and `BLS_API_KEY_FILE` in the worker too (`packages/config/src/registry.ts:33-35`). A parser exploit in that process reaches every one of these.

## 2. What crosses the boundary, and what the writer must check

**In** (per call, from `ingest.ts:76`): provider id, `providerAccountRef` (≤ 200 chars, `schema/import.ts:72`), `Range {from,to}` (ISO days, `adapter.ts:6-9`, built at `ingest.ts:39-44` and `import-poll.ts:18`). For a real provider the input is also the response bytes the worker fetched. For the fakes there are no bytes yet (see choice C2).

**Out** is `RawTxn` (`adapter.ts:25-39`). Measured with `node --experimental-strip-types` running each generator over 730 days (2024-12-18 to 2026-12-18) and summing `JSON.stringify` bytes:

| Source | Accounts | Rows, 730 d | Most rows on one account | JSON bytes |
|---|---|---|---|---|
| fake-persona-1 | 4 | 1,329 | 1,010 | 421,153 |
| fake-persona-2a | 3 | 1,075 | 721 | 344,186 |
| fake-persona-2b | 3 | 932 | 618 | 303,828 |
| fake-persona-2h | 2 | 890 | 842 | 285,618 |
| fake, 30 d window | 3 | 64 | — | 18,543 |

The largest single persona row is 360 bytes.

**The proposed typed row contract.** All fields are plain JSON. There is no `unknown` except `payload`, and the writer bounds that.

| Field | Type | The writer refuses when | Today's check |
|---|---|---|---|
| `providerAccountRef` | string | it is not the ref that was asked for | none: `ingest` trusts the adapter |
| `postedDate` | `yyyy-mm-dd` | it is not a real date, or it is outside the requested range | DB `isfinite` only (`schema/import.ts:135`) |
| `amount` | decimal string | it does not match `^[+-]?\d{1,16}(\.\d{1,4})?$` | `canonicalAmount` throws (`hash.ts:12-14`); DB numeric(20,4), not NaN (`:113,134`) |
| `currency` | string | it does not match `^[A-Z]{3}$` | DB (`:133`) |
| `payee` | string | it is over 200 chars after cleaning | DB ≤ 200 (`:136`). **Not cleaned today** (`ingest.ts:96`) |
| `memo` | string | it is over 500 chars after cleaning | DB ≤ 500 (`:139`). **Not cleaned today** |
| `providerTxnId` | string \| null | it is over 200 chars or empty | DB ≤ 200 (`:140`) |
| `providerCategory` | string? | — (it is cleaned and cut to 100, as today, `ingest.ts:93`) | DB (`:137-138`) |
| `payload` | JSON object | its serialized length is over 65,536 bytes, or it is not an object | DB `pg_column_size ≤ 65536` (`:155`) |
| unknown keys, or a wrong type on any field | — | always | none |

The writer also refuses a whole answer whose frame is malformed, whose byte or row count is over the caps (C5), or that arrives after the timeout.

## 3. Routing the fakes, and what POLY-204 needs

- **Routing.** The worker would call the sandbox where it now calls `adapter.fetchTransactions` (`ingest.ts:76`), through a transport interface, with `{kind:'transactions', provider, accountRef, range, bytes}`. The fake and persona generators move into the sandbox's entrypoint, behind the same registry (`adapters.ts:41`, `ingest.ts:25-30`). The worker keeps `isFakeProvider` and the refusal of unknown ids. C2 below decides whether the fakes cross as bytes.
- **The due filter** (`import-poll.ts:39-51`, `import-due.ts:21`) needs nothing new. It reads batches and the attempt log.
- **The attempt log** records before the call, whatever follows (`import-poll.ts:60`, `import-attempts.ts:1-3`). A sandbox failure already counts against the gap and the allowance. This is correct for a real provider, because the provider was already called before the parse.
- **The provider allowance** (`adapters.ts:26-35`): unchanged. A sandbox failure must still end in `recordFailedBatch` (`import-poll.ts:27-29`), so that `last_run_at` and the allowance see the run.
- **Failure codes the path needs:** `sandbox_unavailable` (connect refused or no socket), `timeout`, `input_too_large`, `output_too_large`, `frame_invalid`, `row_invalid` (the first refused row's index and field, with no value), and `parse_failed` (the sandbox reported an error). Today none of these exists. See C4.

## 4. Size and time limits today, and where bad input fails

- **Time:** there is none on the import path. `withSystem` (`packages/db/src/context.ts:273-276`) sets no `statement_timeout`. The only one in the worker is `verifyChain`'s 60 s (`jobs.ts:80`). The scheduler skips overlapping ticks (`apps/worker/src/jobs/schedule.ts:19-22`), so a hung adapter stalls every later import tick, indefinitely.
- **Size:** there is no input or row-count cap. The only bounds are the DB checks listed in §2, and `dedupHash`'s 65,535-byte field limit (`hash.ts:34`). The fetch result is held whole in memory (`ingest.ts:76`), under the worker's 768 MB limit.
- **How bad input fails:** a bad amount throws `TypeError` (`hash.ts:14`). A long payee, a bad currency or a large payload is a `23514` at INSERT. In every case the whole `withSystem` transaction rolls back, nothing of the batch is kept, and then:
  - `recordFailedBatch` writes `status='failed'` with **no reason and no count** (`ingest.ts:116-128`);
  - the poll logs `import_poll.target` with `err` (`import-poll.ts:66`) and returns `{failed}` in the job's fields (`:69`);
  - the card shows the failed-sync result, with a title and the start time only (`apps/web/src/lib/connections/ConnectionCard.svelte:71, 131-134`; `list.ts:101-103`).
- The failure is visible as "a sync failed". Nothing records why, and there is no count of refused rows. The acceptance criterion's "counted, visible failure" needs new storage (C4).

## 5. Open choices for the ruling (9)

**C1. How bytes cross to a service with no network.**
- (a) Run a container per import, with stdin and stdout. The worker would need the Docker socket, which is root on the host. **Refuse.**
- (b) A unix socket on a shared named volume (a tmpfs), with the sandbox listening and the worker connecting. Frames are length-prefixed JSON: one request, then one answer.
- (c) A spool directory, where the worker drops a file and the sandbox writes a result. That needs polling, with cleanup and races.

**Recommend (b).** `network_mode: none` still allows a unix socket on a mounted volume. The worker mounts the volume read-write, because it connects to the socket. Confirm the volume mode with devops.

**C2. Do the fakes cross as bytes?**
- (a) The worker's fake "fetch" writes a small JSON wire format, and the sandbox's fake parser reads it.
- (b) The sandbox runs the generator from `{provider, ref, range}`.

**Recommend (a).** Split the adapter into `fetch → bytes` (worker) and `parse(bytes) → rows` (sandbox). The byte cap, the frame and the timeout are then tested on real bytes before POLY-77. The largest input measured is 421 KB, for a two-year persona.

**C3. Does the service stay up, or start per import?** The worker cannot start containers (C1a), so the service stays up. Inside it, **recommend a fresh child process per request**, with the same uid, no network and no secrets. Each child has a `--max-old-space-size` limit and is killed at the timeout. A compromised parse then cannot keep state into the next entity's import. Exiting the whole container after each request is not workable: Docker's restart backoff doubles for containers that run for less than 10 s.

**C4. A refused row: fail the batch, or skip and count?** **Recommend failing the whole batch.** Skipping one of two twin rows shifts the ordinal (`ingest.ts:79-86`), so the next import inserts a duplicate. To store the reason, add `import_batch.failure_code` (the §3 set, with a CHECK) and `refused` (an int: the rows the writer refused in that answer). `recordFailedBatch` takes both. The card can then name the reason in a later design pass. The log line gains `failure_code`, so the count is a metric.

**C5. The limits** (recommended, all well above the §2 measurements):

| Limit | Value | Multiple of the largest measured |
|---|---|---|
| Input bytes per request | 8 MiB | 19× the largest persona |
| Output bytes per request | 16 MiB | — |
| Output rows per request | 20,000 | 19× the largest account |
| Time per request | 10 s | — |
| Child heap | 128 MB | — |

The container's memory is measured in the build.

**C6. The writer's validator.** zod 4.6.7 is a dependency of web only (`apps/web/package.json:40`). Recommend explicit checks, written by hand in `packages/import`, that mirror the DB CHECKs, plus a pin test that keeps them equal to the CHECKs. The alternative is adding zod to `packages/import`.

**C7. Cleaning payee and memo.** Recommend that the writer applies `cleanBankText` to payee (200) and memo (500) before hashing, rather than refusing control characters. A real bank's stray control character should not fail the batch. The payee is part of the hash, so cleaning changes the hash only for rows that hold control characters. The fakes and personas have none. (The staging data was not checked: unmeasured.)

**C8. The DB transaction around the call.** Today the fetch runs inside the open `withSystem` transaction (`ingest.ts:51-76`). **Recommend keeping it there for this issue, bounded by the 10 s timeout per request** (the smallest change). Splitting the read transaction, the fetch and parse, and the write transaction is for POLY-77, when the real network fetch arrives.

**C9. Account discovery and test transport.**
- Link-time account discovery runs in **web** (`link.ts:123`), from constants. Recommend that web stays off the socket. The contract reserves a `kind:'accounts'` request for POLY-77, run through a worker job.
- Tests use an in-process transport, injected explicitly. In staging and production, the worker refuses to start without the sandbox socket variable, in the config registry. There is no silent in-process fallback.
