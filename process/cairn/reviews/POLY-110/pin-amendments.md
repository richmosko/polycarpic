# POLY-110 pin amendments (Addendum G3): pin -> was -> now

Each row adds objects from G3's list and nothing else. "Confirmed" means the test ran green on backend's build.

| Pin (file: test) | Was | Now (added only) | Confirmed |
|---|---|---|---|
| second-step-gates: N1 poly_app EXECUTE set | the listed functions | + `begin_export(uuid)`, `complete_export(uuid,text,bigint)`, `recheck_export(uuid,bigint,text)` | pending |
| offers: each new definer has its owner... | `member_role` EXECUTE: poly_govern | `member_role` EXECUTE: poly_govern,poly_verify (`seat_locked` is not in that test's list; its pin is elsewhere) | pending |
