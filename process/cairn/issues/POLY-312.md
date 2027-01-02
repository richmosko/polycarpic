---
id: POLY-312
title: Scope sections and the scope-check skill
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [workflow]
priority: P3
pr: null
created: 2026-12-30
updated: 2027-01-02
---

Moved out of POLY-S by the Principal's choice of 2026-12-30 (option A): the scope-check skill is not written under POLY-282, because the release sections it would read do not exist yet. It is done at the opening of the next milestone, together with the sections.

- Write the release sections the skill reads: what each V1 release (1.0 to 1.3) holds and what waits for V2, with the Principal confirming each placement. `process/cairn/majors/POLY-V1.md` is a pointer today and there is no V2 major.
- Write the `scope-check` skill against those sections: given a proposed issue, it says which release the work belongs to, or that it is out of scope.
- Design notes: the Principal's notes on the move from the roster to skills (the release map and the V1 scope sections), left out of POLY-S on purpose (see the milestone file).

## Acceptance criteria
- [ ] The release sections exist and the Principal has confirmed each placement.
- [ ] The `scope-check` skill reads them, with a test that every file it names exists.
- [ ] The skill is used once on a real proposed issue, and the result is recorded on that issue.
