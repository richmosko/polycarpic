# POLY-107 inventory (backend-lead, step 1)

Scope: the six acceptance criteria. The hash chain (C-24 hash, `journal_chain`, verifier, head) is POLY-109; custodial accounts and the chart by nature are POLY-108. Sizes are build time, tests excluded.

## What the tree has (read at a34b2b34)

- Roles: `poly_journal` exists (NOLOGIN, listed in `infra/postgres/gate-check.sql`). Its grants: USAGE on schema `app`, EXECUTE on `app.current_user_id()`, SELECT on `app.tx_identity` (migrations 0001, 0011, 0014). It owns nothing and holds no table grant.
- RLS helpers: `app.has_role(uuid, text)`, `app.visible_entities()`, `app.current_user_id()`, `app.refuse_truncate()` (0003). Entity triggers are in 0003 (`entity_check`, `entity_seat_creator` AFTER INSERT).
- Migrations run 0000 to 0032; the next is 0033. The file check is `packages/db/src/migrations-check.ts`.
- Matrix (`packages/tenancy/permission-matrix.json`): rows `read-books` and `chart-rules-edit` already name `public.journal_entry`, `public.journal_line`, `public.ledger_account`. I did not check that a posting row names the journal tables for write; the architect owns the file.
- `packages/ledger/src`: `index.ts` is one line, plus `index.test.ts`. Deps already `@poly/db` and `@poly/tenancy`. `packages/db/src/schema/` has auth, second-step, tenancy; no ledger schema.
- `app.purge_entity` does not exist in any migration, and no ledger table has a `poly_purge` grant. Only `infra/ci` and `tests/ci/db-areas.test.ts` mention it.
- `tests/db` has no ledger file. A new file needs a `DB_AREAS` entry (`tests/ci/db-areas.test.ts`).

## Contradictions between ARCH/SECURITY and the tree

1. OQ-36 says the matrix names `public.account`; the tree's matrix already says `public.ledger_account`. The OQ text is stale on that point. The table name and schema stay the architect's ruling.
2. ARCH 3.2.2 and C-21 make `poly_purge` the one DELETE exception for the GUC entity, but `app.purge_entity` (3.4) is not built. The exception can be built here (trigger branch, `TO poly_purge` DELETE policy and grant) and tested with SET ROLE and the GUC set; the whole purge is another issue. Needs a ruling that this is the scope.
3. C-21's pgTAP line says DELETE raises for `poly_app`, `poly_worker` and `poly_owner`. Under FORCE RLS, a row the DELETE policy does not admit never reaches the BEFORE DELETE trigger, so the result is zero rows and no error. To raise, a permissive DELETE policy must admit the row so the trigger decides. Seceng's call; I recommend that, since the tests assert SQLSTATE and message.
4. ARCH 3.2.2 lists nine append-only tables. Only `journal_entry` and `journal_line` exist this loop; the others belong to later issues.
5. ARCH 3.2.7 and C-24 describe the numbering trigger and the chain together. This loop builds the counter, the entity AFTER INSERT trigger and the numbering trigger. `head_number`, `head_hash`, `journal_chain` and the line-after-chain trigger are POLY-109. Confirm the counter here carries `last_number` only.
6. Existing entity rows need counter rows; the AFTER INSERT trigger covers only new ones. The migration needs a backfill, and a ruling on tombstoned entities (`purged_at` not null).
7. C-24 "created by an AFTER INSERT trigger on entity" means `poly_journal` must INSERT on the counter while the entity inserter is `poly_app`: the trigger function is SECURITY DEFINER owned by `poly_journal`.

## Items

| # | Item | Lives in | Plan | Size |
|---|---|---|---|---|
| 1 | Tables `journal_entry`, `journal_line`, GL account table (name per OQ-36), forced RLS, grants, no TRUNCATE grant | migration 0033, `packages/db/src/schema/ledger.ts` | Hand-edited SQL; read viewer+, write manager+ through `app.has_role`, per the matrix | M |
| 2 | Balanced at commit (3.2.1, G1): Σ base_amount = 0, at least 2 lines | 0033, `app.check_entry_balanced()` | Deferred constraint triggers on `journal_line` and on `journal_entry`, so a lineless entry also fails | M |
| 3 | Append-only (3.2.2, C-21): row UPDATE/DELETE and statement TRUNCATE triggers; purge exception for `poly_purge` with matching `app.purge_entity` | 0033 | Reuse `app.refuse_truncate()`; new refuse function; DELETE policy `TO poly_purge`; depends on contradiction 3 | M |
| 4 | Same-entity composite FK (3.2.5, G2) | 0033 | Unique `(entity_id, id)` on the GL table; line holds `entity_id`; a second composite FK `(entity_id, entry_id)` ties the line to its entry | S |
| 5 | Forced actor (3.2.6, C-23, A-5) | 0033 | BEFORE INSERT on the entry; `user` requires `app.current_user_id()`; needs a ruling on non-user kinds and overwrite versus reject | M |
| 6 | Counter and gapless numbering (3.2.7, A-23): `entity_journal_counter`, SECURITY DEFINER BEFORE INSERT trigger owned by `poly_journal`, AFTER INSERT trigger on `entity`, unique `(entity_id, journal_number)`, role-targeted policies, no write grant to `poly_app` or `poly_worker`, backfill | 0033 (or 0034) | `SET ROLE poly_journal` for the functions, back to `poly_owner`; `search_path = ''`; C-15 allowlist entry | L |
| 7 | Multi-entity lock order | SQL helper plus `packages/ledger` | A trigger cannot reorder rows it receives. Proposal: `app.lock_counters(uuid[])` takes the counters `ORDER BY entity_id FOR UPDATE`, called by multi-entity posters (POLY-64); two crossing transactions as the test. Needs a ruling | M |
| 8 | `posting_date_allowed(entity, date)` returns true | 0033 | Plain SQL function called from an entry check | S |
| 9 | `correctEntry()` and internal `reverseEntry()` | `packages/ledger/src` | One caller transaction; mirror entry with `reverses_entry_id`, replacement with `replaces_entry_id`; two numbers in order; refusing a second correction of a reversed entry needs a ruling | L |
| 10 | Property test, trial balance zero (G2) | `packages/ledger` or `tests/db` | Needs a property library; `fast-check` is not confirmed in the lockfile (I did not check). A dependency add needs seceng's nod | M |
| 11 | Plumbing: `DB_AREAS` entry, `layers.json` check for `@poly/ledger`, matrix rows | qa, architect | tests are qa's; the matrix file is the architect's | S |

Total build: roughly 14 to 18 hours across items 1 to 10, items 6 and 9 the long ones. One migration (0033); a second (0034) if the architect wants numbering split from the tables. Not run: nothing was executed, this is a read of the tree.

## Open for the rulings

OQ-36 name and schema; contradictions 2, 3, 5 and 6; the actor rule for non-user sessions; the lock-order helper; the property-test dependency.
