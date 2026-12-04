---
id: POLY-131
title: Layer lint follow-ups
status: in-progress
milestone: POLY-D
parent: null
blocked_by: [POLY-82]
assignee: backend-lead
paths: [scripts/layers/**, tests/layers/**, layers.json, docs/ARCH/index.html, docs/SECURITY/index.html]
labels: [enabler]
priority: P3
pr: null
created: 2026-11-09
updated: 2026-12-03
---

Umbrella for the non-blocking findings from the architect's POLY-82 review (verdict comment on POLY-82 @ 173952f). One loop for the batch, not one issue each; add later layer-lint nits here.

## Items

- [ ] **S4 — `set_config` false positive.** The session-SET rule's argument split stops at the first `)`, so `set_config('a', coalesce(x, ''), true)` fails although its third argument is the literal `true`. Fails closed today; fix the split (balanced parentheses) and add the pass fixture.
- [ ] **S6 — comment stripping is not quote-aware.** A `--` inside an SQL string literal (`'a -- b'`) strips the rest of the line, hiding a later `SET ROLE` from the rule. Strip comments with a tokenizer that respects single-quoted strings and dollar-quoting; add the fail fixture.
- [ ] **SecEng sign-off on the HPKE library.** ARCH v1.15 names `@hpke/core` + `@hpke/dhkem-x25519` (architect's pick, POLY-82 ruling). SecEng confirms or replaces it in the M2 secrets design; SECURITY §6.3 records the decision. The lint already bans `hpke-js` and `@hpke/*` outside packages/secrets, so the ban needs no change unless the pick does.

## Comments

### @team-lead — 2026-11-09

Add to the batch: delete `spikes/poly-76/` once POLY-83 has merged. It is the throwaway migration-chain spike (25 files) kept as evidence behind the architect's POLY-76 ruling and as the runner's reference while POLY-83 builds; `process/cairn/reviews/POLY-76/ruling.md` is the durable record. Same treatment for `prototype/` when the first real screens ship (POLY-128).

### @team-lead — 2026-11-09

Add to the batch, from the POLY-83 reviews (architect review 1 N3; seceng verdict L-1, L-2 @ b126ce4): **N3** `configure()` on the `@poly/db` index lets any package re-point the pools — revisit when POLY-85 lands, consider moving it to the apps-only `db/startup` subpath. **L-1** the migration file check misses SQL hidden after a comment marker inside a `$tag$…$tag$` body or a `"quoted identifier"` (seceng reproduced it; the DB-side privilege backstop still rolls such a file back). **L-2** the runner's `release(err)` path when ROLLBACK itself fails. This umbrella now covers both the layer lint (POLY-82) and the db checks (POLY-83).

### @team-lead — 2026-12-01

From POLY-134 (PR #180, 2026-12-02; verdict.md F2, F5 and security-review.md F1). The HTML-injection lint added there (`poly/svelte` block in `scripts/layers/generate.mjs`) covers the forms seceng listed, in `.svelte` files only. Not refused: `window.document.write(…)`, `Object.assign(el, { innerHTML })`, a computed key such as `el['inner' + 'HTML']` or a template-literal key, and any of the forms in a `.ts` file. None is in the source today, and the script policy still blocks injected script. Also a format nit: `const GLOBALS =Object` in generate.mjs is missing a space.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-131-layer-lint-follow-ups`. Checked against the tree at 2a9d21af: `spikes/` and `prototype/` are already gone (no tracked file under either), so that item is met; every other item is still open as written.
