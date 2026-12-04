---
id: POLY-131
title: Layer lint follow-ups
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: backend-lead
paths: [scripts/layers/**, tests/layers/**, tests/db/**, tests/ci/**, layers.json, eslint.config.js, packages/db/**, apps/**, infra/ci/**, docs/ARCH/**, docs/SECURITY/**, process/cairn/reviews/POLY-131/**, process/cairn/issues/POLY-131.md, process/cairn/issues/POLY-130.md, process/DECISIONS.md]
labels: [enabler]
priority: P3
pr: null
created: 2026-11-09
updated: 2026-12-03
---

Umbrella for the non-blocking findings from the architect's POLY-82 review (verdict comment on POLY-82 @ 173952f). One loop for the batch, not one issue each; add later layer-lint nits here.

## Acceptance criteria

Scope set by the Principal on 2026-12-04. The comments below give each finding's source; SecEng's sign-off on the HPKE library moved to POLY-130.

- [ ] **S4, `set_config` false positive.** The session-SET rule (`scripts/layers/plugin.mjs`) splits the arguments with balanced parentheses, so `set_config('a', coalesce(x, ''), true)` passes and a non-literal third argument still fails. Pass and fail fixtures.
- [ ] **S6, comment stripping is quote-aware.** A `--` inside a single-quoted string or a dollar-quoted body no longer strips the rest of the line, so a later `SET ROLE` is still seen. Fail fixture.
- [ ] **L-1, migration file check.** `packages/db/src/migrations-check.ts` sees SQL after a comment marker inside a `$tag$...$tag$` body or a `"quoted identifier"`. Tests assert the refusal's code and message, with a positive case.
- [ ] **HTML-injection lint gaps (POLY-134 F2, F5, F1).** The lint refuses `window.document.write(...)`, `Object.assign(el, { innerHTML })`, a computed or template-literal key that spells an HTML sink, and each refused form in a `.ts` file as in a `.svelte` file; or a gap that cannot be closed by a lint is recorded with seceng's reason.
- [ ] **N3, `configure()`.** `@poly/db`'s index no longer lets any package re-point the pools: `configure` is reachable only through the apps-only startup path, and the layer lint or a module-graph test holds it there.
- [ ] **L-2, the runner's failed ROLLBACK.** When ROLLBACK itself fails, the migration runner releases the connection as broken and reports both errors; a test shows it.
- [ ] `const GLOBALS =Object` in `scripts/layers/generate.mjs` has its space.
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
