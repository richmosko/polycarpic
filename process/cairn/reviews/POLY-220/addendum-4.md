# POLY-220 ruling, Addendum 4: two statements in 0055 (architect)

Against the frozen ruling @ `130e9662` (§3.1, §3.8). Raised by backend-220. Recipients: backend-220, qa-220, seceng-220, team-lead.

1. **`bump_write_seq` around the write-seq triggers: accepted.** `GRANT EXECUTE ON FUNCTION app.bump_write_seq() TO poly_owner` comes before the three triggers and the matching `REVOKE` after. This is 0044's form, which §3.8 names, and the ACL is unchanged once 0055 ends. Pin: pgTAP 11's EXECUTE list for `bump_write_seq` is unchanged.

2. **`poly_purge`'s read for the purge's DELETE: a column grant, not a table SELECT.** 0055 has `GRANT SELECT (entity_id), DELETE ON public.custodial_feed_range TO poly_purge`. This is `sign_in_record`'s form (`GRANT SELECT (user_id, created_at), DELETE`). The purge's statement is `DELETE … WHERE entity_id IN (purged entities)`, which needs no other column. The table-wide `GRANT SELECT, DELETE` is not taken: it would let the purge role read the move reasons and actor ids it never uses. The policy `custodial_feed_purge_select` stays as ruled in §3.1. If the purge code reads any other column, it is refused (42501); the fix is to name that column here by addendum, never to widen the grant.
   - **Tests (qa):** pgTAP 02/11 list `poly_purge` on `custodial_feed_range` as `SELECT (entity_id)` and `DELETE`, compared whole. As `poly_purge`, `SELECT reason FROM custodial_feed_range` gives 42501. The purge test deletes a purged entity's ranges, and a live entity's ranges survive.

No count changes.
