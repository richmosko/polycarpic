---
id: POLY-225
title: Header search
status: done
milestone: POLY-M2d
parent: null
blocked_by: []
assignee: null
labels: [search, dashboard]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/255
created: 2026-12-15
updated: 2026-12-16
---

Split from POLY-63 on 2026-12-15 (the lead's decision under the POLY-M2 grant). Search from the header across accounts and transactions of the entities the caller can see.

Needs before the build: the screens designed first (ux-designer); a full-text migration; the architect's ruling on what a viewer sees. ARCH places search at POLY-M3. Source: process/cairn/reviews/POLY-63/inventory.md §2.

## Acceptance criteria
- [x] A member finds an account, a posted entry or a transaction not posted yet by text from the header, in the entities they hold a seat in and no other. Proved by `tests/db/search-reads.test.ts`, `search-rls.test.ts` (scope, SC1 plant, locked seat, SC2) and `apps/web/tests/e2e/search.spec.ts` at 1280 and 390.
- [x] A viewer sees only what the ruling allows, with an account's last four characters as on Custodial Accounts; the refusal cases are tested red on a planted fault. Proved by `search-reads.test.ts` SC7 (viewer = manager, last four from number_mask) and `search-rls.test.ts`; plants P1–P5 and F1–F18 each red, in `reviews/POLY-225/validation.md`.
- [x] The screens are designed first, with phone width and the empty and no-result states. DESIGN § Search (ux-designer, 0.60.1 @ 1cb9c47bc); `search.spec.ts` checks #open, #no-match and the foot at 390.

## Comments

### @team-lead — 2026-12-16

Carries POLY-236's last criterion: at this loop's close, compare the lead with the POLY-212 period. Baseline over 2026-12-15 and 16 (`cairn loop-stats`): 1,334 lead steps, 316 idle-only, 430 direct messages to the lead; lead $239 of $842 (28%); on POLY-212, 121 of 152 idle notices repeated a message.

### @team-lead — 2026-12-16

Tier Full (the Principal, 2026-12-16: "approve all three tiers, start POLY-M2d"). The drawings come first, on `phase/plan-m2d-design`, with POLY-226's. Open for the Principal, one at a time: what a viewer sees of an account number in search (ARCH says none, the issue note of 2026-10-02 says masked); the search surface itself.

### @team-lead — 2026-12-16

Decided by the Principal, 2026-12-16 ("approve, show viewers the last four digits"): form B. A viewer sees an account's last four characters in search, as on Custodial Accounts (SECURITY §4.2, "Read linked-account name and last-4"). The architect corrects the Search row of ARCH §2.4, which says the opposite. Still open: pending drafts in search (the designer left them out).

### @team-lead — 2026-12-16

Decided by the Principal, 2026-12-16 ("A"): search covers accounts and posted entries only. Drafts are out; the no-match state points to For review. The architect corrects the Search row of ARCH §2.4 ("and pending drafts") with the viewer line.

### @team-lead — 2026-12-16

Changed by the Principal, 2026-12-16 ("approve both"), after they asked that every choice be judged against the finished app with live feeds: search also covers transactions not posted yet, as their own group marked "Not posted yet", each opening its row in For review. This replaces the posted-only answer of the same day. ARCH §2.4 keeps drafts; only its viewer line changes.

### @team-lead — 2026-12-16

Feature started, tier Full. Branch `feature/poly-225-header-search`, cut from the drawings' branch (DESIGN 0.60.0). Order: architect's ruling, seceng's conditions on the pushed ruling, then the test and build sub-issues with paths from the ruling's table. Judge every choice against the finished app: daily feeds, several people per entity, years of entries.

### @architect — 2026-12-16

Gate 1, ruling: process/cairn/reviews/POLY-225/ruling.md (measurements in measure/). Full-text, simple config, word prefix; stored generated tsvector columns in 0062 (no GIN index: unusable under RLS, measured); POST /api/v1/me/search, no entity id from the client, RLS alone scopes; viewer response equals manager's; ARCH §2.4 Search row corrected. Open for seceng: instance-size timing residual (§3).

### @seceng — 2026-12-16

Security conditions on ruling @ fb96861f5: process/cairn/reviews/POLY-225/security.md (SC1–SC8; measurements measure/seceng.md). Build after one architect addendum, no Principal decision: (1) 0062 must replace app.refuse_raw_change, else every post of a bank row is refused 42501 (NEW.payee_search is NULL in a BEFORE trigger, measured S8); (2) ruling §3 changes from policy-only to a bound membership array per statement (SC1): policy-only seq-scans the whole instance, so a one-seat caller's time reads other entities' volume (1.4 ms → 142 ms with 600k foreign rows); with the array 1.9 ms, heavy callers faster. Premise checked: @@ is never an index condition under RLS (restriction_is_securely_promotable). Added: in-flight caps 1 per account, 3 per process (SC5).

### @team-lead — 2026-12-16

Gate 1 closed: ruling c5a0a87f5, with seceng's conditions SC1 to SC8 (8a1782172); seceng agreed to that sha, so it is frozen. Nothing for the Principal to accept. Build sub-issues POLY-225e (qa), f (backend), g (frontend) filed from the ruling's table. Every statement inside one search shares the 3 s budget in the Principal's finished app: backend-lead takes seceng's optional `transaction_timeout` if it is one line.

### @team-lead — 2026-12-16

PR opened: https://github.com/richmosko/polycarpic/pull/255. Closes when it merges, and closes POLY-M2d.

POLY-236's measurement, for the POLY-226 and POLY-225 builds together (2026-12-16T20:12Z to 22:30Z): lead about $24 of $102 (23%, against 28%); 24 direct messages to the lead (against 430 over two days); 28 of 144 idle notices repeated a message (against 121 of 152). Idle-only lead steps are 191 of 265, because a report now arrives as the idle notice itself.
