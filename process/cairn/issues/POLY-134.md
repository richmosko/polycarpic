---
id: POLY-134
title: Shell security follow-ups
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
paths: [apps/web/**, apps/migrate/**, packages/**, scripts/layers/**, scripts/**, tests/**, docs/SECURITY/**, docs/PRD/**, docs/ARCH/**, docs/INFRA/**, docs/DESIGN/**, process/cairn/issues/POLY-134*.md, process/cairn/reviews/POLY-134/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, .github/workflows/**, infra/ci/**]
labels: [frontend, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/180
created: 2026-11-10
updated: 2026-12-01
---

Non-blocking follow-ups from the POLY-128 loop, batched: seceng's pre-merge review (`reviewed @ 5229d9b`, `@ daac457`, `@ 89f020a`) and one doc line the loop could not touch. None is reachable by a user until POLY-88 serves the shell.

## Acceptance criteria

- [x] The CSP test compares each directive exactly, so a loosened directive fails; today it checks three substrings (`frame-ancestors 'none'`, `object-src 'none'`, no `'unsafe-inline'` in `script-src`). — tests/db/web-server.test.ts: "S3, B36: the CSP, by value, exactly one header" (met since POLY-161c, 94469cd5)
- [x] Lint refuses the other HTML-injection routes in `.svelte` files, `innerHTML` and `bind:innerHTML`, with fail fixtures beside the `{@html}` ones (SECURITY C-41). — tests/layers/lint.test.ts: the ten `24-svelte-html/fail-*.svelte` fixtures (assign innerHTML, computed innerHTML, outerHTML, `bind:innerHTML`, createContextualFragment, document.write, writeln, insertAdjacentHTML, setHTMLUnsafe, a disable comment) and `pass-textcontent-and-read.svelte`; red e7c9b64b, green a1e4f9fa
- [x] `hooks.server.test.ts` covers the `sidebar:state` cookie as it covers `poly-theme`: hostile values are never echoed into the page, and the placeholder is never left in it. — apps/web/src/hooks.server.test.ts: "cookie false -> collapsed", "true, none, or anything else -> expanded, value never echoed", "leaves no placeholder in the page"; plants in red-run.md
- [x] The test for SvelteKit's cross-origin form check (a forged form post is refused, SECURITY C-06) exists; it lands with the first route that changes data, and this criterion names that issue when it is known. — tests/db/web-server.test.ts: "POLY-134 B3: a forged post to the revoke action of /settings/sessions" (first data-changing route: the `revoke` action, POLY-86); red with `csrf.trustedOrigins` planted, 4c8bb8f3
- [x] PRD says eight sidebar items, with Tax, matching DESIGN §5.10 and ARCH §2.4 (`docs/PRD/index.html` still says "seven nav items"). The product-manager owns that line. — no test; commit 1c645060 (`docs/PRD/index.html`)
- [x] The migration scan refuses an `EXECUTE` whose argument is not one plain literal, in plain SQL and dollar-quoted bodies; a literal `EXECUTE` still passes and is read by the role checks (POLY-91 AD7). — packages/db/src/migrations-check.test.ts: the "B5: a dynamic EXECUTE is refused as dynamic-execute: …" cases, "B5 E1", "B5 E2", "V1: … is refused as dynamic-execute"; red c093abf2, green ea4b983d, ccbaf947, 57d7db80
- [x] A CI check in the `guard` job fails any tracked text file holding a literal U+202A–U+202E or U+2066–U+2069, with path:line and no allowlist; U+200E, U+200F and U+061C pass; the tracked files holding them today are rewritten (POLY-129). — tests/ci/check-bidi.test.ts: "refuses U+202A" … "refuses U+2069", "accepts U+200E", "accepts U+200F", "accepts U+061C", the NUL and upper-case-extension cases; red 353c5a6b, green eb123845 (job in `.github/workflows/ci.yml`)
- [x] The offer mail leaves out a name holding a dotted IPv4 address; names such as "Fund 2.0" are kept (POLY-174 F2). — packages/mail/src/mail.test.ts: "neither mail carries %j, as the inviter or the entity [red if: a link-shaped name is mailed]" (1.2.3.4, 10.0.0.1, the U+3002 quad, "Host 192.168.0.1 now"; Fund 2.0, v1.2.3, Trust 2024.1 kept); red e7c9b64b, green a1e4f9fa
- [x] The held press, the client-address corpus, C5.3's returned press and SC 7.14's token-prefix case are each shown red by a planted fault, recorded in `process/cairn/reviews/POLY-134/red-run.md` (POLY-174 F6). — process/cairn/reviews/POLY-134/red-run.md, section B8 (offer.test.ts, client-ip-corpus.test.ts, offers.spec.ts C5.3 at line 320, offers-api.test.ts "SC 7.14")
- [x] `sidebar:state` and `poly-theme` are written with `Secure` on https, tested in the form of `entity-hint.test.ts` (POLY-133). — apps/web/src/lib/shell/sidebar-state.test.ts and theme.test.ts: "on https adds Secure and nothing else [red if: Secure is dropped]"; red 39fd977f, green 71b0ec88
- [x] SECURITY's C-06, C-07 and C-41 lines and the CI controls name what this loop built. — docs/SECURITY/index.html, seceng B9 lines: afb512f7, 9dc61a13, d02633b0 (the R-row for in-memory limits waits for the Principal and is not a criterion here)

Inventory and sort of every item: `process/cairn/reviews/POLY-134/inventory.md`. Decided elsewhere: `email_verified` at the first set-up code (its own issue), a sign-in as Confirm it's you (Principal), the in-memory rate limits as an Open Risk row (Principal); filed: `accept_offer`'s check order (POLY-112), R-38 (its own trigger).

## Comments

### @team-lead — 2026-11-30

From POLY-91 (seceng Addendum 1, AD7): the migration scanner now refuses quoted and schema-qualified `set_config` forms and quoted or `U&` role names. Left for this issue: other ways to change the role setting that the scan does not see, such as a dynamic `EXECUTE`.

### @team-lead — 2026-11-30

From POLY-129 (seceng's re-check, `process/cairn/reviews/POLY-129/security-review.md` @ ef576e76; 2026-12-01). Add a CI guard against literal bidirectional control characters in source. A builder's editor wrote literal U+202A–U+202E / U+2066–U+2069 into source where escapes were typed, including a migration; it was caught by the builder and rewritten before merge. The guard: scan every tracked text file for U+202A–U+202E and U+2066–U+2069, fail with path:line, no allowlist, on every PR (the `guard` job). Test shown red first: a planted U+202E fails; the escape `\u202E` written as text passes. U+200E, U+200F and U+061C are allowed (marks; real Hebrew and Arabic names use them).

### @team-lead — 2026-12-01

From POLY-174 (PR #176, 2026-12-01), security follow-ups to fold in here; sources `process/cairn/reviews/POLY-174/security-review.md` F1–F6 and DECISIONS 2026-12-01. (1) Mark `email_verified` at the first passed set-up code: it would unlock `/link-social` for password accounts and needs a new writer of the flag, so it gets its own seceng review before any build. (2) The mail's link-shaped-name filter (M1) does not cover a bare dotted IPv4 or a digits-only dotted name; check whether mail clients link those. (3) `accept_offer` checks the row before the step-up stamp, the reverse of the ruled order; it leaks nothing. (4) Not shown red by a planted fault: the held press, the client-address corpus, C5.3's returned press, and B2's token-prefix variant. (5) Risk R-38 (mail caps answer "sent" and mail nothing): if a delayed invitation is ever reported, hold capped mail until the next day instead of dropping it. (6) Whether a sign-in with the code or a passkey should count as Confirm it's you (DECISIONS 2026-12-01, not taken): it changes every step-up action and needs its own review. (7) The rate limits live in memory and reset on a restart.

### @team-lead — 2026-12-01

From POLY-133 (seceng, `process/cairn/reviews/POLY-133/security-conditions.md`, 2026-12-01): the two older browser-written cookies, `sidebar:state` and `poly-theme`, are set without `Secure` on https. The new `poly-entity` cookie sets it (`entity-hint.ts`, tested in `entity-hint.test.ts`); bring the other two to the same form with the same test.

### @team-lead — 2026-12-01

Feature started. Branch: `feature/poly-134-shell-security-follow-ups`. This umbrella holds five criteria from POLY-128 and about twelve items added from POLY-91, POLY-129, POLY-174 and POLY-133. First step is seceng's inventory (POLY-134a): each item checked against the tree as it is now, then sorted into build in this loop, needs its own review or a Principal decision, or stays filed. Nothing is built before that sort; the estimate follows it.

### @team-lead — 2026-12-01

Lead decisions after the inventory (`reviews/POLY-134/inventory.md` @ e90178f1), under the Principal's per-loop grant.
1. **This loop builds the nine build-now rows (B1–B8, B10) and seceng's SECURITY lines (B9), as sorted.** Owners and paths are the inventory's sub-issue table; no migration, no definer, no policy change.
2. **B5 (the migration scan refuses a built `EXECUTE`) waits for the architect's one-line confirmation** (POLY-134g); backend-lead builds B1 and B7 first.
3. **Not built here:** 174.1 (`email_verified` from the first set-up code) becomes its own issue with a seceng review before any build; 174.3 (`accept_offer` order) becomes a note on POLY-112; 174.5 stays on risk R-38's trigger.
4. **Left for the Principal, not decided by me:** 174.6 (whether a sign-in counts as Confirm it's you) stays as DECISIONS 2026-12-01 has it, theirs to reverse; 174.7 (rate limits held in memory reset on a restart) needs their approval before it is written as an accepted risk. seceng drafts the R-row text; it lands in SECURITY only as they approve it.
5. Estimate: $35–45 across six sub-issues.

### @team-lead — 2026-12-01

PR opened: https://github.com/richmosko/polycarpic/pull/180. Verdict pass (verdict.md @ ff53bb80, V1 closed at 57d7db80); security pass unconditional at 57d7db80; gate green (gate.md @ a4fb63d4); head-match PASS from 99edfe87. Awaiting the PR's own CI run.

### @team-lead — 2026-12-01

Validate passed (gate.md @ a4fb63d4, verdict pass @ f853ea07, security pass unconditional at 57d7db80, PR CI run 46790526575 green on 27ef992c); merging via PR #180. Closing. Open after the merge: the rate-limit risk row (R-39) waits for the Principal's answer on the web limits; seceng's draft in both forms is held in temp/.
