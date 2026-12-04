# POLY-131 security review of the build (seceng)

Build read at 9ff035e0 (bb4a080a, a68c2440, 02467ab4, 9ff035e0) against `security-conditions.md` and
`seceng-ruling-lint-hits.md`. Probes ran the real `poly/no-session-set` and `poly/no-html-sink` rules through ESLint's `Linter`,
and `stripComments` from `scripts/layers/sql-text.mjs`, on the strings named below. The probe script stays in the session
scratchpad and is not committed. The `.ts` copy has the same logic line for line, and the shared table holds them equal. No
container suite was run.

## Verdict

**Does not block** (re-review of 9ff035e0..af3e0279). F1, F4 and B1 are closed; nothing new blocks. F7 to F10 are new, Low or
Info, and can wait for a follow-up; fold F7 in if another fix round happens anyway. The first-round table below is kept as the
findings' text; their state is in the re-review section.

## Findings

| Id | Severity | Blocks | Finding |
|---|---|---|---|
| F1 | Medium | yes | **A carriage return ends a line comment in Postgres; the lexer ends it at a newline only.** Postgres's scanner defines a line comment as `--` followed by non-newline characters, with newline being `[\n\r]` (`scan.l`, code-read; not run against a server). Both copies use `indexOf('\n')`, so `SELECT 1 -- a`, a lone CR, then `SET ROLE x;` strips to `SELECT 1  ` and the SET is gone (measured on `sql-text.mjs`). Lint, measured: a `DO` body holding `PERFORM 1; -- x`, a CR, then `SET search_path TO evil;` passes in mode `all`. File check: the same form hides a role switch. It is bounded by the database backstop: no role outside the eight, and the tracking insert refuses a file that ends off poly_owner. This breaks LX's safety property directly. Fix: end a line comment at the first `\n` or `\r` in both copies, and add an LX row (CR alone, and CR LF) to the shared table, shown red first. |
| B1 | Medium | yes (fix ordered) | **Architect's B1: a dollar tag longer than the 4096-character window is missed.** Postgres puts no length limit on a dollar-quote tag (the tag is not an identifier and is not truncated), so this is valid SQL. A `--` in such a body hides a later SET. This is the same class and bound as F1: the lint in `packages/db` and `packages/auth`, and the file check, which the database role backstop also covers. It must be done on purpose. I agree with the ordered fix. Two more requirements: (1) the bound is in three places, not two. `callArguments` in `sql-text.mjs` (line 98) has the same window. There a missed tag lets a `'`, `,` or `)` inside the body move the S4 argument split, so a call whose real third argument is not `true` could read as three arguments ending in `true`. The fix and a red row cover it too (a long-tag body holding `', true)` inside a set_config call whose real third argument is `false`). (2) Table rows with a tag one character under and one over the old window, so a re-introduced bound at any size fails. A grep pin in the lexer test that neither copy holds a numeric slice bound is optional. |
| F2 | Low | no | **Two statement starts that W1 does not anchor.** The lint passes, measured: (a) `DO $$ BEGIN EXECUTE 'SET search_path TO evil'; END $$`, where the session SET runs as dynamic SQL inside one statement; (b) `CREATE FUNCTION f() … AS $$ SET search_path TO evil $$ LANGUAGE sql`, where the body starts with the SET. (b) needs CREATE, which no login role holds, so (a) is the one that matters. The file check is not affected: it scans string text unanchored. Fix if cheap (recommended in this loop): also treat `EXECUTE` followed by a quote, `E'` or a dollar tag, and an opening dollar tag, as statement starts. Otherwise a follow-up. |
| F3 | Low | no | **Mode `all` tests each string literal alone.** A statement split across two literals joined by `+` (the first ends inside a quote, the second starts with `--`) hides a SET, measured in mode `all`. Mode `sql` folds the concatenation (W2) and refuses the same text when passed to `sql.raw`, measured. The trick has to be deliberate, and runs only in `packages/db` and `packages/auth`. Record it as a stated limit of the rule; extended mode still refuses a second statement. |
| F4 | Low | yes | **The H table's alias row is only partly built.** My conditions' H table rules that destructuring `document`, `write`/`writeln` or a sink name from anything is refused. Not refused, measured: `const { document: d } = window; d.write(x)`, and `const { insertAdjacentHTML: f } = el; f.call(el, …)`. Also not refused, and cheap to add in the same change: `el.ownerDocument.write(x)`, `frame.contentDocument.write(x)` and `document.open().write(x)`. Fix: an `ObjectPattern` key named `document`, `write`, `writeln` or a sink name is refused. `isDocument` also accepts a member named `ownerDocument` or `contentDocument`, and a `document.open()` call. Add fixtures for each, in `.ts` and in `.svelte`. |
| F5 | Info | no | **L-2 question (1); the ordered B2 fix closes it.** `POOL_OF_KIND` is typed `Record<string, PoolName>` with a fallback to `'app'`, so a new wrapper kind with no entry reports under the wrong pool name without a word. No data is exposed: only the report's label is wrong. Recommend `Record<Kind, PoolName>` with no fallback, so the compiler demands the entry. The synthetic `Error('rollback failed')` for a non-Error rejection is fine: `release` only needs a truthy value to destroy the client, and the constant carries no data. |
| F6 | Info | no | **L-2 question (2), "reported once": met.** `tell` records each client in a `WeakSet` before reporting. Whichever comes first, the client's own `error` event or `rollbackFailed`, reports, and the second is a no-op for that client. `release(err)` in pg-pool removes the client without emitting a pool `error`. One consequence: the existing 10-second per-pool bound can suppress a ROLLBACK report that follows another loss on the same pool. That is the channel's design, and the report is at most once, never twice. |

## Re-review at af3e0279 (f8c49393, af3e0279)

Probed the same way as round one, on the code at af3e0279.

| Id | State | Evidence |
|---|---|---|
| F1 | closed at af3e0279 | Both copies end a line comment at `\r` or `\n`. Measured in the lint: lone CR, CRLF and a CR inside a dollar body each refuse the hidden SET. The shared table has 10 CR rows. |
| B1 | closed at f8c49393 | The tag is matched in place (sticky regex, `lastIndex` set on each call, so recursion is safe) at all three former sites, `callArguments` included. Measured: a 5000-character tag hiding a SET is refused, and so is a long-tag body that holds `', true)` inside set_config with a real `false` third argument. Rows at 4094, 4095, 4096, 4097, 5000 and 20000 characters in both the lexer table and the lint test. |
| F4 | closed at af3e0279 | Measured refused: `{ document: d } = window`, a destructured `insertAdjacentHTML`, `ownerDocument.write`, `contentDocument.write`, `document.open().write` and `ownerDocument.defaultView.document.write`. Reads (`outerHTML`, a destructured `textContent`) pass. Residual: F7. |
| F2 | closed at af3e0279 | Measured refused: `EXECUTE '…'`, `EXECUTE E'…'`, `EXECUTE $x$…$x$`, `EXECUTE /*c*/ '…'`, and a SQL function body that opens on SET. Pass: `EXECUTE 'SET LOCAL …'` and `EXECUTE 'SELECT 1'`, so no legitimate EXECUTE is flagged. Residual: F8. |
| F5 | closed at f8c49393 | `POOL_OF_KIND` is `Record<Kind, PoolName>` with no fallback (B2). |
| F3 | open, recorded limit | Unchanged. To be stated in C-41's sibling text for the session-SET rule (A-39) when I edit the doc. |
| F6 | met | No change. |
| B4 | checked | `assertSchemaNotBehind` calls the pool getter first, so a wrong `DATABASE_USER` surfaces as the pool's refusal, not as "not reachable". No data in the error. Agreed. |

New in this round:

| Id | Severity | In this loop? | Finding |
|---|---|---|---|
| F7 | Low | follow-up (fold in if another round happens) | The destructuring check misses the two new document names: `const { ownerDocument: d } = el; d.write(x)` and `const { contentDocument } = frame` pass (measured). Fix: add `ownerDocument` and `contentDocument` to `DESTRUCTURED`. C-07 stands in meanwhile. |
| F8 | Low | follow-up | Dynamic SQL the anchors cannot read passes: `EXECUTE format('SET …')`, `EXECUTE 'SE' \|\| 'T …'` and `EXECUTE ('SET …')` (measured). This is the H-8 kind of limit for SQL: a built string cannot be read. Follow-up option: in modes `all` and `sql`, refuse a PL/pgSQL `EXECUTE` whose argument is not one plain literal, as the file check's `dynamic-execute` does. Nothing in the tree uses dynamic EXECUTE from app code. |
| F9 | Low | follow-up | The lead's question on qa's caller-scan skips. `tests/layers/tsc/db-index.ts`, `tests/layers/n3-surface.test.ts` and `packages/db/src/startup.ts` are exact paths, which is fine. `!f.startsWith('packages/db/src/pool')` is a prefix, not a path: it skips `pool.ts`, `pool-errors.test.ts`, `pool-seatbelts.test.ts` and any future `packages/db/src/pool*` file or `pools/` folder. That skip was present at 9ff035e0. The boundary itself is held by the identity surface test and the lint, so this only weakens the "every caller moved" scan inside packages/db. Fix: list the three files exactly. |
| F10 | Info | follow-up | The destructuring report reads "Destructuring  writes or parses…" (empty name). It should name the key. |

## Confirmation at bd1a80c9 (b355d998, 21555a0f, bd1a80c9)

**Does not block.**

- **F7 closed at b355d998.** `ownerDocument` and `contentDocument` are now in the destructured names.
- **F10 closed at b355d998.** The report names the key.
- **F9 closed at 86604057** (qa): four exact paths, no prefix.
- **Unknown pool name: sound.** `poolGetter` maps only `app`, `auth` and `worker` and throws on anything else, before any pool is opened. Before this, any unknown string fell through to the worker pool. That direction failed closed only because of N3-5, so refusing the name is stricter, and it fails closed without leaning on the seatbelt. A database fault still yields `unreachable` and never throws. The four production callers (`apps/web` startup and probe, `apps/auth`, `apps/worker`) pass literals, so no request or environment value reaches the argument.
- **The echoed value is fine for a startup log.** It is a code literal, never a secret, and `JSON.stringify` quotes and escapes it, so a control character cannot forge a log line.
- **SECURITY text at 39e7d1bd matches bd1a80c9.** The C-41 destructuring list already names `ownerDocument` and `contentDocument`, and the pool-safety text makes no claim the unknown-name change contradicts. No doc correction is needed.

## L2-3 at the gate (qa gate.md @ 6d5477cc)

**Met as tested; does not block.** L2-3's "the backend pid is not handed out again" asked for an outcome. The test proves our side of
it: `release` receives the ROLLBACK error by identity, always a truthy Error (the raw one, or a constant one when the rejection is
not an Error), and a mutant that releases the client healthy goes red. Removal is pg-pool's documented contract, read in the
installed pg-pool 3.14.0: `_release` calls `_remove` whenever `err` is truthy, before any idle handling. Forcing a ROLLBACK
failure on a live backend to check a real pid would add cost and no assurance. L2-3's wording is amended to say this.
pg-pool also emits `release` with the error. Nothing in `pool.ts` listens to `release`, so the pg error object goes nowhere else.

Follow-up, Low, not this loop: a test over a real `pg.Pool` with a stub `Client` (no database) that asserts `totalCount` drops,
the stub's `end` is called, and the next `connect` gets a new client. It would pin the contract above against a pg-pool upgrade. It
fits the F8 follow-up issue.

## Conditions checked and met

- **LX lexer:**
  - LX-1, LX-2, LX-4 to LX-9 match the conditions in both copies, one shared table.
  - LX-6 nests.
  - `$1` is not a tag.
  - Dollar bodies are stripped recursively and kept.
  - An unterminated literal or body keeps the rest.
- **LX-3:** narrowed per ruling R5/R6. The file check refuses any mention; the lint refuses the setting only where it is set; the message is a plain literal.
- **S4:**
  - Balanced, quote-aware split.
  - Exactly three arguments, third the bare literal `true`.
  - Every call visited (nested included, measured).
  - Quoted and qualified names, and the `U&` name refused.
- **W1 to W3:** as ruled, with F2 as the gap.
- **H-1, H-2:** H-1 has the product-source scope (`poly/layers` and `poly/svelte` blocks). H-2: `poly/*` is disable-proofed, and inline config is inert in both blocks.
- **H-3 to H-7:** `Reflect.set` with a sink name and `innerHTML +=` refused; outer and `srcdoc` reads pass (measured). A key built at run time (`[…].join('')`) is H-8, with C-07 standing in.
- **N3:**
  - `configure`, `close` and `PoolConfig` are off the index; `close` is off `db/auth` and `db/operator`; all are on `db/startup`.
  - The identity test covers index, auth, operator, jobs and migrate.
  - The allow-list test covers `db/startup` and `db/migrate`.
  - N3-5 seatbelts on the app and worker pools.
- **L-2:**
  - Original error to the caller unchanged, with no property added.
  - The raw ROLLBACK error goes to `release`, and both sites report through `tell` (type and SQLSTATE only).
  - `startup.ts` fixed.
- **Lint-hits ruling:** R1 to R7 as ruled (`.sql` fixtures outside the migrations folder; no new string splitting).
