# Tenancy and row-level security

**Paths:** `packages/tenancy/`, `packages/db/migrations/*.sql`, `packages/db/src/{context,pool,extended-client,read-settings}.ts`, `packages/db/src/schema/`, `apps/web/src/routes/api/`, `apps/web/src/lib/server/`, `tests/db/pgtap/`.

**Questions**
1. Does each new tenant table have ENABLE and FORCE row-level security, one policy per command `TO poly_app` using `app.has_role(entity_id, '<role>')` with WITH CHECK (never FOR ALL), and a `refuse_truncate` trigger?
2. Is a row filter sitting in an UPDATE policy's USING clause, where it skips rows silently, instead of WITH CHECK?
3. Does every read, joins included, carry the bound entity filter?
4. Does a definer function that takes an entity and a row id match on both? For another entity's row the answer is 404, never a refusal code that confirms the row exists.
5. Is each exemption from the battery justified by the invariant it drops?
6. Are column grants an allowlist?

**What should prove it:** `tests/db/battery.test.ts`, `rls-policy-pin.test.ts`, `matrix.test.ts`, `wrappers.test.ts`, `per-entity-lock.test.ts`, `search-rls.test.ts`, `tests/db/pgtap/`; the `db` job's tenancy area. A cross-entity test needs a caller in both entities and one in only the other.

**SECURITY controls:** C-11 the session is the first statement; C-13 forced RLS on every tenant table; C-14 per-command policies and column allowlists; C-15 definers allowlisted with an empty search path.
