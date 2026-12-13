# POLY-220 ruling, Addendum 4: two statements in 0055 (architect)

Against the frozen ruling @ `130e9662` (§3.1, §3.8). Raised by backend-220. Recipients: backend-220, qa-220, seceng-220, team-lead.

1. **`bump_write_seq` around the write-seq triggers: accepted.** `GRANT EXECUTE ON FUNCTION app.bump_write_seq() TO poly_owner` comes before the three triggers and the matching `REVOKE` after. This is 0044's form, which §3.8 names, and the ACL is unchanged once 0055 ends. Pin: pgTAP 11's EXECUTE list for `bump_write_seq` is unchanged.

2. **`poly_purge`'s read for the purge's DELETE: a column grant, not a table SELECT.** 0055 has `GRANT SELECT (entity_id), DELETE ON public.custodial_feed_range TO poly_purge`. This is `sign_in_record`'s form (`GRANT SELECT (user_id, created_at), DELETE`). The purge's statement is `DELETE … WHERE entity_id IN (purged entities)`, which needs no other column. The table-wide `GRANT SELECT, DELETE` is not taken: it would let the purge role read the move reasons and actor ids it never uses. Ruling §3.1 names no purge policy, so 0055 creates two, as 0044 does for the ledger tables:
   - `custodial_feed_purge_select ON public.custodial_feed_range FOR SELECT TO poly_purge USING (true)`;
   - `custodial_feed_purge_delete ON public.custodial_feed_range FOR DELETE TO poly_purge USING (true)`.

   **Why both (seceng's condition).** Under FORCE RLS, a DELETE with no DELETE policy matches zero rows and raises nothing. So the purge would leave the ranges behind silently. If the purge code reads any other column, it is refused (42501); the fix is to name that column here by addendum, never to widen the grant.
   - **Tests (qa):** pgTAP 02/11 list `poly_purge` on `custodial_feed_range` as `SELECT (entity_id)` and `DELETE`, compared whole, and pgTAP 02 lists both policies. As `poly_purge`, `SELECT reason FROM custodial_feed_range` gives 42501. The purge test deletes a purged entity's ranges, and a live entity's ranges survive. This is the red case for a missing DELETE policy: it fails by counting the purged entity's ranges after the purge, which must be 0, not by waiting for an error. The purge deletes an entity's ranges before its `custodial_account` rows, because of the foreign key. The test purges an entity that has both, and the purge finishes with no 23503.

   **Seceng's word:** this column form is the binding one, and the table-wide form seceng gave backend is withdrawn.

No count changes.
