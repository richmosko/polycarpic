---
id: POLY-166
title: Per-entity second-step lock
status: done
milestone: POLY-M2
parent: null
blocked_by: [POLY-91]
assignee: backend-lead
paths: [infra/postgres/**, packages/db/**, packages/tenancy/**, packages/auth/**, packages/ui/**, apps/web/**, apps/auth/**, apps/migrate/**, tests/**, layers.json, eslint.config.js, apps/*/package.json, packages/*/package.json, pnpm-lock.yaml, package.json, pnpm-workspace.yaml, .gitignore, process/cairn/reviews/POLY-166/**, .github/workflows/**, infra/ci/**, scripts/layers/**, docs/ARCH/**, docs/SECURITY/**, docs/DESIGN/**, docs/INFRA/**]
labels: [auth, security]
priority: null
pr: https://github.com/richmosko/polycarpic/pull/203
created: 2026-11-24
updated: 2026-12-08
---

A user who must have a second step and has none can view and manage their own Person; shared entities where they are owner or manager are greyed out until they set one up, enforced in the database (`app.has_role` refusing manager and owner rights on a shared entity while the user has no second step; option (c)). Decided by the Principal on 2026-11-19 (`process/DECISIONS.md`) and placed in POLY-91; split out of POLY-91 by the Principal on 2026-11-25 so that POLY-M1 closes on the held raise alone. **Designed in POLY-91's ruling as one mechanism with the held raise; built here.** Until this ships, POLY-150's single redirect stays: a user who needs a second step and has none is sent to set one up before anything else. It must land before shared entities become common, so POLY-110 and POLY-144 are blocked by it. Sources: POLY-91's comments of 2026-11-19 and 2026-11-20 (the designer's greyed-out state), `process/cairn/reviews/POLY-91/seceng-per-entity-gate.md`. seceng reviews the ruling and the build. Guessed at $45 to $80.

## Acceptance criteria

- [x] The database refuses every role (viewer, manager, owner) on a shared entity while the user has no MFA method: `app.has_role` returns false and `app.visible_entities` leaves the entity out, through one shared predicate. The user's own unshared Person stays usable. Never per-loader checks on their own. (Amended 2026-12-07 from "manager and owner rights": the read policies use `visible_entities`, and a reset viewer is held today.)
- [x] Decided with seceng and recorded: a locked entity shows only a count; a reset sole owner still counts as an owner and the entity has no acting owner until they enrol; a shared own Person locks like any shared entity.
- [x] The locked state in the entity selector and the Entities screen as drawn in DESIGN for this issue (a count of locked entities and the MFA set-up prompt); colour never carries the state alone. The roll-up map is not built; its locked state is drawn in DESIGN and built with the map.
- [x] POLY-150's redirect is removed for a user who is only locked, in the same change as the lock, and kept for a pending reset; with a test that neither state lets an unenrolled member read or act on a shared entity.

## Comments

### @team-lead — 2026-11-27

From POLY-90 (ruling `process/cairn/reviews/POLY-90/ruling.md` §F @ 80607cfa). If an unenrolled owner stops counting as effective, the gate's count and `effective_owner_count` become one.

### @team-lead — 2026-12-07

Feature started. Branch: `feature/poly-166-per-entity-mfa-lock`. The Principal delegated this loop's decisions to the lead on 2026-12-07 ("you are authorized to go with your recommendations on decisions directed to me on this Issue"); risk acceptances stay theirs.

### @team-lead — 2026-12-07

**Decisions before the ruling** (team-lead under the Principal's delegation of 2026-12-07; each open to reversal). Sources: `process/cairn/reviews/POLY-166/seceng-conditions.md` and `inventory.md`. The acceptance criteria above are amended to match.

1. **Decided: the lock covers every role and reads** (inventory D-4 (b); seceng F1, F2, L1 to L3). One predicate; `has_role` and `visible_entities` both use it. A lock on manager and owner rights alone would let a reset member read shared books with a password once the redirect goes, which is weaker than today.
2. **Decided: count, not names** (D-1 (b); seceng open point 1). The web definer returns a count of locked entities and nothing else: no ids, names, types or roles. Today a password-only session after a reset learns nothing; names would widen that and need a risk acceptance by the Principal. Passed over: names (the architect's recommendation, closer to the designer's first sketch). Reversal later is one definer column and the list rendering, plus an R- entry.
3. **Decided: a locked owner still counts as an owner** (D-2 (a); seceng L6). Counts stay on the role rows. Passed over: not counting them, which would let a co-owner have the other owner reset and then act alone. This answers the comment of 2026-11-27: no, the two counts do not change.
4. **Decided: a shared own Person locks like any shared entity** (D-3 (a); seceng option A). Web shows the set-up prompt when nothing is usable.
5. **Decided: a pending reset keeps today's full redirect, and the database locks every entity for that user, own Person included** (seceng L4 and W1; stricter than inventory D-7 (a), which kept the redirect alone).
6. **Decided: the three caller checks by `member_role` take the lock too** (seceng F3, L5), and `issue_invitation` and `issue_offer` check it ahead of step-up.
7. **Decided: `job_targets` skips a linker who is locked on that entity** (D-6 (b)); a linker reset mid-job ends the job once, without a retry loop (seceng L8). The architect rules the exact outcome from the code.
8. **Decided: a locked entity's id answers exactly as an id the user never held** (seceng W2), on pages and on the API. With count only, web never learns a locked id.
9. **Decided: the hot path is measured, not assumed** (D-9; seceng L10): enrolled callers pay one primary-key read; qa measures before and after on seeded rows; the ruling states the threshold.

**Not decided here:** notifying co-owners when a member is reset (seceng A1) is out of this loop and goes to a follow-up issue. The roll-up map's locked state is drawn but not built, because the map does not exist yet. The CI `db` job stands at 779 s of 900 s; qa times the new tests before the PR and the lead decides on the cap then.

### @team-lead — 2026-12-07

**Decision 8 corrected** (team-lead, 2026-12-07, on seceng's read of 870c3af1). "Web never learns a locked id" was not true as written: `membership_select` (0003) keeps the user's own rows through `user_id = app.current_user_id()`, so a locked user's own membership rows still give web each locked entity's id and role (`packages/tenancy/src/invitation.ts:89` reads them).

**Decided:** the own-row clause leaves out a locked entity too, so that count-only holds in the database and not by web's restraint. The architect rules the mechanics and names anything that relied on reading one's own row for a locked entity (the landing entity, leaving an entity, the count definer). Passed over: allowing web to see locked ids and roles, which would be a wider disclosure than the count decided in 2.

### @team-lead — 2026-12-07

**Decision 10: decision 5 stands; the web part is cut to what a locked-only user needs** (team-lead under the Principal's delegation, 2026-12-07; on ruling.md §0.1 and §2 @ da30e0f7).

The ruling found that a reset row lasts until enrolment (0027:273; nothing purges it), so every reset user is "pending" until they enrol, and a reset is the only real path into holding a shared seat with no MFA. Under decision 5 the redirect therefore still holds every user a real path produces; the locked-only state (no MFA, shared seat, no reset row) is reachable only by a fixture today.

**Decided:** keep decision 5. The pending state is not shortened to "until the read-out code is confirmed", and the own Person does not open during a pending reset. Why: until enrolment nothing has proved the mailbox, and a reset removes a protection the user may have chosen for their own Person; opening it to a password-only session would be a new risk that only the Principal can accept. The lock in the database is built in full: it is what makes the rule hold if web's one check fails, which is the weakness seceng named on POLY-91.

**Web, decided:** build only the rows the ruling marks buildable: the selector's one locked row with the count and the set-up item, the Entities banner with the count and the set-up button, the "nothing usable" set-up prompt, and the redraw after set-up. Dropped: the reset banner (`#reset`), the locked-link page (`#link-b`), the "Included under N locked" line. The held set-up page stays in DESIGN and in web, with MFA wording that covers a viewer seat.

**For the Principal at the close:** the behaviour asked for on 2026-11-19 (own Person usable, shared entities greyed) reaches no real user while a reset holds everything until enrolment. Opening the own Person during a pending reset is available as a later change with a risk acceptance.

### @team-lead — 2026-12-08

PR opened: https://github.com/richmosko/polycarpic/pull/203. Awaiting Validate.

### @team-lead — 2026-12-08

Validate passed (qa gate.md, architect verdict.md, seceng build-review.md unconditional; PR CI run 48109229417 green, db 660 s); merging via PR #203. Closing. Follow-ups on POLY-200.

### @team-lead — 2026-12-08

Close-out, 2026-12-08: the Principal confirmed the hold during a pending reset and the count (no names). Their 2026-11-19 intent (no lock-out of the own entity when invited to another's; acceptance may wait) is met by the offer flow, which seats nobody before first enrolment. Record: `process/DECISIONS.md`, 2026-12-08.
