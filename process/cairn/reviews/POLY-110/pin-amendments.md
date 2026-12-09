# POLY-110 pin amendments (Addendum G3): pin -> was -> now

Each row adds objects from G3's list and nothing else. "Confirmed" means the test ran green on backend's build.

| Pin (file: test) | Was | Now (added only) | Confirmed |
|---|---|---|---|
| second-step-gates: N1 poly_app EXECUTE set | the listed functions | + `begin_export(uuid)`, `complete_export(uuid,text,bigint)`, `recheck_export(uuid,bigint,text)` | pending |
| offers: each new definer has its owner... | `member_role` EXECUTE: poly_govern | `member_role` EXECUTE: poly_govern,poly_verify (`seat_locked` is not in that test's list; its pin is elsewhere) | pending |
| role-raise-refusal: AD(c) "exactly one policy lets poly_govern read membership" | one read policy, `membership_govern_own_read`, qual `(user_id = app.current_user_id())` | two, ordered by policyname: `membership_govern_export_owners` (SELECT, PERMISSIVE, {poly_govern}, qual contains `(role = 'owner'::text)`, `app.export_begun`, `pg_current_xact_id_if_assigned()`, `membership.entity_id`, `app.current_user_id()`) and the unchanged own-read (Addendum H3); column-privilege case and AD6 unchanged | pending |
| role-raise-refusal: AD(a) | two cases (own row with marker; none without), unchanged and kept | + four (H2.1 owners of the begun entity, no viewer/manager rows; H2.2 other entity F reads nothing; H2.3 another transaction's export_begun row widens nothing; H2.4 a row begun by another user widens nothing). Note: the built column is `app.export_begun.for_entity`. Red first on the as-built `USING (role = 'owner')`: H2.2, H2.3, H2.4 | pending |
