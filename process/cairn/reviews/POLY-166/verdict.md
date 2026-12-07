# POLY-166 — verdict (architect)

Build: code last changed at 5d66452e; gate 3 at 6db7a8fe (`gate.md`). **Verdict: pass. Merge waits for CI run 47934820200.**

| Axis | Result | Evidence |
|---|---|---|
| AC1 — one predicate refuses every role on a shared entity; the own unshared Person stays usable | pass | `seat_locked` (0043), `has_role` (R2), `visible_entities` (R3), `role_entities` (AG2); T1 (14 tables), T2, T3, T4, T5, T6, T10, T11 (12 bodies), T16, T20, T22, AG-eq, T-audit; mutants R2, R3 and the `seat_locked` branches killed (`red-run.md` @ 6db7a8fe) |
| AC2 — count only; a locked owner counts; a shared own Person locks | pass | decisions 2, 3, 4 on POLY-166.md, decision log fa5dd053; T8 (governance count), T9 (`my_locked_count` columns pinned), T5, T15 |
| AC3 — selector and Entities as drawn; colour never alone; map not built | pass | `design-compare.md` (every lock state matches; reset-held label ruled and DESIGN corrected); `locked-entities.spec.ts`, `second-step-locked.spec.ts`; T13 (locked id = never-held id); `layout.server.test.ts` (setUp keys); `locked-copy.ts` text carries the state |
| AC4 — redirect removed for locked-only, kept for a pending reset; neither reads or acts | pass | R8 (`second_step_required` = `reset_pending()`); T12, T17, T23; `entities-api` and `custodial-api` cases (`red-run.md`) |
| Part B1–B17, re-read after Addenda 4–6 | pass | `temp` draft folded here; B4, B6, B7, B13 re-read at 5d66452e (has_role = R2, `role_entities` poly_authz, AG3 cast, definers.json + gate-check) |
| B18 — pre-pr on the combined tip; CI time | pass locally, CI pending | `pnpm pre-pr` @ 51b9b9af ok except the Compose pin (this Mac 5.8.1 vs 5.7.1; the branch does not touch it); `db` and `ops` job times from run 47934820200 |
| Hot path (§6, Addendum 6) | pass | (a) 0.045×, (b) 1.22×, (c) 1.02× (`gate.md`); (b) has little room, one round read 1.25 |
| Mutants | pass | 30 planted, 30 killed at 5d66452e. Weak: `notification_update` without the term is caught only by the policy-text assertion |
| Changed pins still guard their target | pass | every "as was / now" entry in `red-run.md` re-read against the code: each splits into the reset case and the lock case or seeds an enrolled owner where the lock was not the subject; none drops a red-if. `ledger-chain-backfill` and `posting-migration` failed at `journal_entry_10_stamp` (ENABLE ALWAYS, `has_role(manager)`); no migration read changed |
| Full suites | pass | `tests/db` 3297 + 1 skip (453 s), e2e 293, unit 2139, config 106 (`gate.md`) |
| Docs | pass | ARCH §2.4, §3.1c, §3.3, §8 @ ab20f42c; SECURITY @ eb1607e0 |

**What the ruling missed: six addenda.**
1. Unbuildable lines: the own-row reads (audit, notifications, `my_offer_by_token`) and the grants.
2. The layout's `setUp` seam.
3. T2's masked evidence and the `ops` area paths.
4. The 500 for a pending reset with no own Person.
5. and 6. The hot path: §6 named a cost, but nobody measured a form before the build. Each of the two forms tried was built and then measured.

Lesson: measure candidate forms before the ruling, and walk the reset state through every loader before the ruling.

**Open, not blocking:**
- A behavioural test for `notification_update` (a locked user marks 0 rows).
- POLY-112 must decide how an approval treats a locked owner.
- The reset-held Sessions tab stays (seceng, `build-review.md`).
