---
id: POLY-131
title: Layer lint follow-ups
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: backend-lead
paths: [scripts/layers/**, tests/layers/**, tests/db/**, tests/ci/**, layers.json, eslint.config.js, packages/db/**, apps/**, infra/ci/**, docs/ARCH/**, docs/SECURITY/**, process/cairn/reviews/POLY-131/**, process/cairn/issues/POLY-131.md, process/cairn/issues/POLY-130.md, process/cairn/issues/POLY-188.md, process/DECISIONS.md]
labels: [enabler]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/195
created: 2026-11-09
updated: 2026-12-03
---

Umbrella for the non-blocking findings from the architect's POLY-82 review (verdict comment on POLY-82 @ 173952f). One loop for the batch, not one issue each; add later layer-lint nits here.

## Acceptance criteria

Scope set by the Principal on 2026-12-04. The comments below give each finding's source; SecEng's sign-off on the HPKE library moved to POLY-130.

- [x] **S4, `set_config` false positive.** The session-SET rule (`scripts/layers/plugin.mjs`) splits the arguments with balanced parentheses, so `set_config('a', coalesce(x, ''), true)` passes and a non-literal third argument still fails. Pass and fail fixtures. — proved by `tests/layers/poly-131-lint.test.ts` (S4 block: pass and refuse tables, long-tag rows) and the lexer table's lint rows in `tests/layers/sql-lexer.test.ts`; gate.md.
- [x] **S6, comment stripping is quote-aware.** A `--` inside a single-quoted string or a dollar-quoted body no longer strips the rest of the line, so a later `SET ROLE` is still seen. Fail fixture. — proved by `tests/layers/sql-lexer.test.ts` over `fixtures/sql-lexer-cases.json` (lint copy, byte-for-byte strip, literal, template and sql-tag modes).
- [x] **L-1, migration file check.** `packages/db/src/migrations-check.ts` sees SQL after a comment marker inside a `$tag$...$tag$` body or a `"quoted identifier"`. Tests assert the refusal's code and message, with a positive case. — proved by the same table through `checkSql` (check name and detail text) and `packages/db/src/migrations-check.test.ts` with its `.sql` fixtures; every migration passes `checkFolder`.
- [x] **HTML-injection lint gaps (POLY-134 F2, F5, F1).** The lint refuses `window.document.write(...)`, `Object.assign(el, { innerHTML })`, a computed or template-literal key that spells an HTML sink, and each refused form in a `.ts` file as in a `.svelte` file; or a gap that cannot be closed by a lint is recorded with seceng's reason. — proved by `tests/layers/poly-131-lint.test.ts` (`poly/no-html-sink`: every form in .ts, .js, .mjs and .svelte, disable comments inert, positives) and the nine `24-svelte-html` fixtures; what a lint cannot refuse is recorded in SECURITY C-41 with C-07 as the control.
- [x] **N3, `configure()`.** `@poly/db`'s index no longer lets any package re-point the pools: `configure` is reachable only through the apps-only startup path, and the layer lint or a module-graph test holds it there. — proved by `tests/layers/n3-surface.test.ts` (identity surface of index, db/auth, db/operator, db/jobs, db/migrate; startup identity; apps-only allow list; caller scan), the tsc probe `tests/layers/tsc/db-index.ts` and `fixtures/37-db-startup`.
- [x] **L-2, the runner's failed ROLLBACK.** When ROLLBACK itself fails, the migration runner releases the connection as broken and reports both errors; a test shows it. — proved by `packages/db/src/rollback-failure.test.ts` (both pooled sites: original by identity, nothing added, `release` gets the ROLLBACK error, the channel gets pool, type and SQLSTATE, every wrapper's label); the migration runner holds no pooled connection (lead's reading).
- [x] `const GLOBALS =Object` in `scripts/layers/generate.mjs` has its space. — proved by `scripts/layers/generate.mjs` line 29 (`const GLOBALS = Object`), format only; eslint clean.
- [x] `spikes/poly-76/` and `prototype/` are deleted. — met before this loop: no tracked file under either at 2a9d21af (`git ls-files spikes prototype` is empty); `tests/ci` guard for tracked experiment code (POLY-172) holds it.

## Comments

### @team-lead — 2026-11-09

Add to the batch: delete `spikes/poly-76/` once POLY-83 has merged. It is the throwaway migration-chain spike (25 files) kept as evidence behind the architect's POLY-76 ruling and as the runner's reference while POLY-83 builds; `process/cairn/reviews/POLY-76/ruling.md` is the durable record. Same treatment for `prototype/` when the first real screens ship (POLY-128).

### @team-lead — 2026-11-09

Add to the batch, from the POLY-83 reviews (architect review 1 N3; seceng verdict L-1, L-2 @ b126ce4): **N3** `configure()` on the `@poly/db` index lets any package re-point the pools — revisit when POLY-85 lands, consider moving it to the apps-only `db/startup` subpath. **L-1** the migration file check misses SQL hidden after a comment marker inside a `$tag$…$tag$` body or a `"quoted identifier"` (seceng reproduced it; the DB-side privilege backstop still rolls such a file back). **L-2** the runner's `release(err)` path when ROLLBACK itself fails. This umbrella now covers both the layer lint (POLY-82) and the db checks (POLY-83).

### @team-lead — 2026-12-01

From POLY-134 (PR #180, 2026-12-02; verdict.md F2, F5 and security-review.md F1). The HTML-injection lint added there (`poly/svelte` block in `scripts/layers/generate.mjs`) covers the forms seceng listed, in `.svelte` files only. Not refused: `window.document.write(…)`, `Object.assign(el, { innerHTML })`, a computed key such as `el['inner' + 'HTML']` or a template-literal key, and any of the forms in a `.ts` file. None is in the source today, and the script policy still blocks injected script. Also a format nit: `const GLOBALS =Object` in generate.mjs is missing a space.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-131-layer-lint-follow-ups`. Checked against the tree at 2a9d21af: `spikes/` and `prototype/` are already gone (no tracked file under either), so that item is met; every other item is still open as written.

### @team-lead — 2026-12-03

Scope confirmed by the Principal, 2026-12-04: the seven open items as acceptance criteria; the HPKE library sign-off moved to POLY-130. The Principal also gave the word to drive this loop to its merge. Estimate before inventory: $35 to $55. Standing limit: a lint rule is not loosened, and no existing code is exempted, without seceng's ruling; a finding that the tightened lint makes on existing code comes to the lead first.

### @team-lead — 2026-12-03

Lead decisions after the inventory (8a12940e), the architect's review (203333b3) and seceng's conditions (99904003). This is the form to build; a point not listed here is as those three files say, and where they differ this comment decides.

- **Lexer (S4, S6, L-1).** Two implementations (`scripts/layers`, `packages/db/src/migrations-check.ts`), one shared case table in `tests/layers` that drives both and expects the same result (architect section 2; seceng LX conditions). In scope with it: `E''` backslash strings, nested block comments, `$1` is a parameter and not a dollar quote, a dollar body is still scanned and its own comments removed.
- **W1** (a `SET` after `BEGIN`, `THEN`, `ELSE`, `LOOP` or `DO` inside a body): in scope.
- **W2** (`sql.raw` and its siblings with a concatenation of literals) and **W3** (`set_config` with a literal `'role'` or `'session_authorization'` first argument): in scope if they flag nothing in the tree. If either flags existing code, the builder stops on that item and tells the lead what it flagged.
- **HTML sinks.** One custom rule, `poly/no-html-sink`, in `.ts`, `.mjs`, `.js` and `.svelte`, not liftable by a disable comment (seceng H-2; architect section 2). `bind:innerHTML` keeps its selector in the svelte block. What a lint cannot refuse is recorded with seceng's reason and the control that stands in (H-8 onward). Hits on existing files, the lint's own source and fixtures included, come to the lead before any exemption.
- **N3.** `configure`, `close` and `PoolConfig` leave the `@poly/db` index; `close` leaves `db/auth` and `db/operator`; all are exported from `db/startup` only (architect R1 to R4). Tests import them from `packages/db/src/startup.ts`. **N3-5** (the app and worker pools refuse a configured user other than their own) is in scope if no test or config uses another user for those pools; if one does, stop and tell the lead.
- **L-2.** Two sites: `inTransaction` in `context.ts` and the schema check in `startup.ts`. The caller gets the original error object by identity, never wrapped or replaced. The raw ROLLBACK error goes to `client.release(err)`, so the connection is destroyed. It is reported once through the existing sanitised lost-connection channel (error type and SQLSTATE only). "Both errors reach the caller" is met by a named property on the original error holding the ROLLBACK error's type and SQLSTATE only, never the pg error object, which carries the connection's password and row values. This settles the difference between architect section 3 and seceng L2-2.
- The criterion's word "runner" for L-2 is read as these two pooled sites; the migration runner holds no pooled connection.

Not decided here: any exemption, any disable comment, any loosened rule. Estimate after the inventory: $50 to $70.

### @team-lead — 2026-12-03

Two points fixed after seceng's revised conditions (8f935da2); they replace the matching lines of my earlier comment, and nothing else changes.

- **L-2, final.** No property of any kind is added to the original error: not `cause`, not a named property, not a sanitised summary. The caller gets the original error object unchanged. The ROLLBACK error is passed to `client.release(err)` and reported once through the sanitised lost-connection channel (pool name, error type, SQLSTATE; no message text). That is what "reports both errors" means here (seceng L2-2, L2-3; the architect's section 3). My earlier "named property" is withdrawn: it added a surface a logger could serialise and bought nothing the channel does not already give.
- **Lexer, block comments nest.** `/* /* */ */` is one comment in both implementations, as Postgres reads it (seceng LX-6, measured in the lint). The shared case table carries the two gate fixtures. Both strippers return the same output text byte for byte (LX-T).

### @team-lead — 2026-12-03

Form for the lint's hits on existing code, after seceng's ruling (`process/cairn/reviews/POLY-131/seceng-ruling-lint-hits.md`, bb476dec) and the architect's view. No exemption, no disable comment, no rule loosened for test files.

- The refusal fixtures of `packages/db/src/migrations-check.test.ts` that the lint reads as SQL move to `.sql` files read from disk, outside `packages/db/migrations`. Each test asserts the fixture file is not empty, and the check's name and message. This covers the three newly flagged lines (30, 96, 103) and, in the same change, the two older pieced-together fixtures in that file (`${S}ROLE` near line 29, `"${CFG}"` near line 95), so the file holds no string built to get past the lint.
- The lint refuses the name of the string-escaping setting only where it is set (after `SET` or `SET LOCAL`, after `ALTER ... SET`, or as `set_config`'s first argument). The file check keeps refusing any mention. The builder's template split of the name is removed and the file check's message is asserted by its literal text.
- qa reviews every changed existing pin as-was against as-now, the nine `24-svelte-html` fixtures whose expected rule name changed included.

### @team-lead — 2026-12-03

PR opened: https://github.com/richmosko/polycarpic/pull/195. Awaiting Validate.

### @team-lead — 2026-12-03

Validate passed; merging via PR #195. Closing.
