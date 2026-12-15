---
id: POLY-190
title: Restore drill follow-ups 1
status: backlog
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: [infra, ledger, security]
priority: P2
pr: null
created: 2026-12-04
updated: 2026-12-14
---

Follow-ups from the POLY-107 loop on the restore drill's ledger check (DR9, DR12). Sources: `security-review.md` "Drill review" and "Drill fix review", `security-conditions.md` R15 and R15a.

## Acceptance criteria

- [ ] The Principal's ruling on R15a's L5 (newest entry within 20 minutes) is recorded and built: keep it as worded, or move its purpose to DR4's restore-point check. As built, a drill on a ledger with no entry in the last 20 minutes, or an empty ledger, ends `DRILL FAILED: DR9`.
- [ ] D3: the tombstone check also covers `journal_line`, and reports `ledger_account` as information.
- [ ] D4: the L5 FAIL text rounds up from the untruncated difference, so an entry just past the edge never prints a number inside the window.
- [ ] D5: a trigger on a ledger table that is not on the drill's fixed list is reported (with POLY-109, which changes the list).
- [ ] T2 to T4: the other three L3 reads failing; one of the 18 trigger reads failing; the entity and line counts failing; stderr still carries the database's own message.
- [ ] The CI `backup` job took 13 min 56 s on run 47306724790 (about 8 min before) and is now the longest job; bring it back under the next-longest job or record why not.
- [ ] `tests/infra/backup` sits outside `tsc` and eslint; a slip there shows only at run time.
- [ ] POLY-116's drill gate accepts exit 0 only, which cannot happen before POLY-109 gives DR12 a verifier; note the dependency on POLY-116.

## Comments

### @team-lead — 2026-12-04

Principal's ruling, 2026-12-04: **move**. R15a's L5 (newest entry within 20 minutes) is dropped from DR9; its purpose (no recent WAL lost) moves to DR4's restore-point check (replayed WAL end within archive_timeout of T). Not decided here: the exact DR4 wording and result texts, which seceng rules when POLY-190 is built. Until then the drill is as merged: a quiet or empty ledger ends `DRILL FAILED: DR9`.
