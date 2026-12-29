# State

> Live dashboard of where the project is. Updated by the team-lead at every phase transition, feature completion, and release.
>
> **Durable work state lives in the tracker, not here.** Majors, milestones (the roadmap), and features are cairn artifacts under [`process/cairn/`](cairn/) — view them on the board (`/cairn`, `http://localhost:8766/`) or list them with `scripts/cairn/cairn ls`. This file keeps only what the tracker deliberately doesn't model: the current phase, the active feature pointer, and shipped releases. **No history accumulates here** — this file is auto-injected into every session, so it holds only current state; work history lives in the tracker (issue comments), the git log, and the PRs.

## Current Phase

**Phase:** Implement — milestone `POLY-M1` Foundations closed 2026-12-02 by POLY-106 (PR [#190](https://github.com/richmosko/polycarpic/pull/190)); `POLY-M2` (Ledger, Import & Dashboard) started 2026-12-04 with POLY-107 and closed 2026-12-15 by POLY-223 (PR [#234](https://github.com/richmosko/polycarpic/pull/234)). POLY-M1 was (L0 platform, L1 identity & tenancy, L6 app shell; `process/cairn/milestones/POLY-M1.md`). Plan gate approved 2026-11-09 (POLY-127): ARCH v1.11, SECURITY v1.4, INFRA v1.2 and DESIGN v0.17 were approved at the gate; current versions are in each doc's header. `POLY-C` closed and archived. The first session's issues (POLY-76, 82, 83, 84, 85) are done; the look-and-feel reference is DESIGN's styled screens (`docs/DESIGN/styled-screens/`).  
**Started:** 2026-11-09  
**Driver agent:** backend-lead (qa-engineer drives Validate)  
**Gate criteria:** _see [`WORKFLOW.md`](WORKFLOW.md)_

## Active Feature

A feature = one cairn issue = one PR = one Implement→Validate loop. Exists only during Implement phase. This is a pointer — the issue file (`process/cairn/issues/<ID>.md`) is the record.

- **Feature:** Seat notices: open review notes
- **Issue:** POLY-305 (cairn)
- **Milestone:** POLY-M2
- **Branch:** `feature/poly-305-seat-notice-follow-ups`
- **Started:** 2026-12-29
- **Goal:** the seat notices' stored rows are guarded by the table's own policy, the reader checks a removal's subject, invitation lines keep their place, and a member is told of their own role change.
- **Status:** In Progress

- **Next:** product or infra issues under `/work-issue`, with domain skills written as gaps show (POLY-282); POLY-283 waits for POLY-282; POLY-257 waits for the Principal's names.

## Releases

**Template base:** bootstrapped 2026-09-23 from [`project_template`](https://github.com/richmosko/project_template) **v0.12.2** — diff template updates against that tag when porting them here.

Full history, every tagged release with its notes, lives at [the GitHub Releases page](https://github.com/richmosko/polycarpic/releases) — this row is a pointer, not a log. Cut via `/merge-pr`; `/merge-pr` **replaces** this row (never appends) on every tag.

| Version | Date | Major line | Milestone shipped | Branch | Notes |
|---|---|---|---|---|---|
| — | — | POLY-V1 | none yet | main | No release cut |

## Decisions

The Decision Log lives alongside this file at [`DECISIONS.md`](DECISIONS.md) (under `process/`) — split out so this file stays compact for auto-loading. Append new entries there; conventions are documented in [`WORKFLOW.md`](WORKFLOW.md) → Decision logging.
