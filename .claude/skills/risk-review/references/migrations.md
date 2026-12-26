# Migrations, roles, grants

**Paths:** `packages/db/migrations/`, `packages/db/sql/{roles.sql,definers.json}`, `packages/db/src/{migrate,migrations-check}.ts`, `packages/db/scripts/check-migrations.ts`, `apps/migrate/`, `infra/postgres/`.

**Questions**
1. For each CREATE OR REPLACE FUNCTION, is every branch of the latest earlier body kept?
2. Does a backfill under forced RLS name the role it reads as, or bracket the table with NO FORCE and FORCE, and carry a postcondition from an independent source?
3. Is each new definer in `definers.json` with its owner, `search_path = ''`, and EXECUTE revoked from PUBLIC?
4. Does any claim about who can reach what rest on the latest GRANT or REVOKE?
5. Is there dynamic EXECUTE, `sql.raw`, a TRUNCATE, REFERENCES or TRIGGER grant to a login role, or a new BYPASSRLS?
6. Does a new stored generated column break a trigger that uses `to_jsonb(NEW)`?
7. Will an older image's migrator refuse the database after this migration, and does the rollout say so?

**What should prove it:** `tests/db/replaced-definers.test.ts`, `checks.test.ts`, `runner.test.ts`, `migration-00*.test.ts`, `*-migration.test.ts`, `*-catalog.test.ts`, `tests/layers/{sql-lexer,journal-sql,migrate-run}.test.ts`, `infra/postgres/gate-check.sql`; the `db` job's migrate area. A new migration means every `tests/db` file runs once.

**SECURITY controls:** C-10 role separation; C-85 the migrate client and static EXECUTE; C-87 one statement per query; C-79 only the backup login bypasses RLS.
