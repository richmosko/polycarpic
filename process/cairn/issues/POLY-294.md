---
id: POLY-294
title: SECURITY behind the sign-in pool
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/297
created: 2026-12-26
updated: 2026-12-27
---

Found by the security reviewer's trial read of POLY-251's merged range (`process/cairn/reviews/POLY-293/trial.md`). No attacker use found in any of them; the document is behind the code.

**Effort:** S.

## Acceptance criteria
- [x] C-87's "Tested by" names the text that still proves extended mode on the routing-pool handle (`SELECT 1; SELECT 2`), and says a text with a later transaction command is refused by the pool itself. — docs/SECURITY/index.html C-87 "Tested by"; the proof it names is tests/db/identity-marker.test.ts: (i)(b) the routing-pool handle inside withSession
- [x] A-31 states the pool's closed grammar and the hidden-command refusal, or points at ARCH §3.1c for it. — docs/SECURITY/index.html A-31 (Connection); docs/ARCH/index.html §3.1c
- [x] Decide, and record, whether the pool should also refuse the setting forms of transaction control and `SET ROLE` / `SET SESSION AUTHORIZATION` (first-word visible today, not in the list). — decided: refused, every SET and RESET (plan and review on this issue; SECURITY A-31). packages/auth/src/routing-pool.test.ts: a SET or RESET is refused, whatever it sets (POLY-294); tests/db/auth-routing-pool.test.ts: no SET or RESET reaches Postgres through the pool inside a transaction of ours (POLY-294)
- [x] The refusal's message no longer carries the start of the refused text, or a reason it may is recorded. — packages/auth/src/routing-pool.test.ts: the refusal does not carry the refused text (POLY-294)

## Comments

### @team-lead — 2026-12-27

Plan (single session, `/work-issue`).

**Criteria and proof**
1. C-87 "Tested by" names `SELECT 1; SELECT 2` as the text that proves extended mode on the routing-pool handle, and says the pool itself refuses a text with a later transaction command. Proof: the doc text, checked against `tests/db/identity-marker.test.ts` (i).
2. A-31 states the closed grammar and the hidden-command refusal in one sentence and points at ARCH §3.1c for the detail. Proof: the doc text; ARCH §3.1c updated for criterion 3.
3. Decided: **the pool refuses them.** Inside a transaction of ours, a first statement that is `RESET …`, a `SET` that is not `SET LOCAL`, or a `SET LOCAL` of `role`, `session authorization` / `session_authorization`, or a `transaction_*` / `default_transaction_*` setting is refused as `UnsupportedTransactionControl`. A plain `SET LOCAL name` still passes. Proof: new unit cases in `packages/auth/src/routing-pool.test.ts` (bare, behind a comment, split by one, quoted name, object form) and real-database cases in `tests/db/auth-routing-pool.test.ts`.
4. The refusal's message is a fixed sentence with no part of the text. Proof: a unit test that the message of a refused text holding a marker string does not contain it.

**Files:** `packages/auth/src/routing-pool.ts`, its two unit test files, `tests/db/auth-routing-pool.test.ts`, `docs/SECURITY/index.html`, `docs/ARCH/index.html`, their PDFs.

**Expected risk:** high (auth; `docs/SECURITY/` is gate). Two reviewers on Fable, the second briefed from the security skill; the Principal's word at the merge.

**Decisions**
- Refuse over record-and-allow (criterion 3). No attacker use is known: Postgres already refuses a role change for `poly_auth`, lint bans a session-level SET in source, and C-87 refuses a second statement. The refusal is still the default because the pool's purpose is that nothing BetterAuth sends changes who the transaction is or outlives it, and a session-level SET outlives it on a pooled backend.
- `SET LOCAL` of an ordinary setting stays allowed: an existing test pins it, and it ends with the transaction.
- `set_config()` is a function call no text check can close; the doc says so.
- Not in scope: the later-statement pattern being quadratic on a long run of dashes (the trial's fifth note). Only a caller who already runs SQL as `poly_auth` can send that text.
- No domain skill exists for auth or backend work; `.claude/agents/backend-lead.md` and `seceng.md` are the reference (gap for POLY-282).

**Estimate:** 90 minutes, about $20.

### @team-lead — 2026-12-27

PR opened: https://github.com/richmosko/polycarpic/pull/297. Closes when it merges.
