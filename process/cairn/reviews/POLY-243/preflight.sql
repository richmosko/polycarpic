-- POLY-243 pre-flight for migration 0067 (backend-lead, 2026-12-19). READ ONLY: no write, no SET ROLE, no temp object.
--
-- Who runs it: the operator, the way infra/ops reads staging (infra/ops/lib/ts.py psql(): `docker compose -p polycarpic-<project> exec -T
-- postgres psql -U postgres -d polycarpic -XAtq -v ON_ERROR_STOP=1`, SQL on stdin). `postgres` is the superuser. A superuser bypasses
-- row-level security, FORCE included, so it sees every tenant's rows and no owner role is needed. Read as any other role (poly_app, poly_owner
-- with FORCE on), the counts read through policies and can show 0 by filtering. Line 1 of the output names the role so the reader can check.
--
-- Output: one line per check, `check|count|expected`. Every count is expected to be 0 except the system-data rows (P2b), whose expected
-- figure is given. Any other value means 0067 would raise that check and roll back whole: nothing changes, but the deploy stops.
-- Counts only: no entity id, account id or name leaves the database.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

SELECT 'role' AS "check", current_user::text AS count, 'postgres (superuser: ' || (SELECT rolsuper::text FROM pg_roles WHERE rolname = current_user) || ')' AS expected
UNION ALL
-- The schema is at 0066 (0067 not yet applied): the newest applied migration's tag, from drizzle's own table.
SELECT 'schema_head', (SELECT count(*) FROM drizzle.__drizzle_migrations)::text, '67 rows before 0067 (0000-0066)'
UNION ALL
-- SC16: accounts of an entity that is not live (a purge left half-done, or no entity row).
SELECT 'SC16_accounts_of_non_live_entity', count(*)::text, '0'
  FROM public.ledger_account a WHERE NOT EXISTS (SELECT 1 FROM public.entity e WHERE e.id = a.entity_id AND e.purged_at IS NULL)
UNION ALL
-- P1: a live entity without exactly one root of each expense group, with a group row that is not a root, or with an Expenses row already.
SELECT 'P1_live_entity_group_roots', count(*)::text, '0'
  FROM public.entity x WHERE x.purged_at IS NULL
   AND ((SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.id AND a.system_key = 'investment_expense' AND a.parent_id IS NULL) <> 1
     OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.id AND a.system_key = 'deductible_expense' AND a.parent_id IS NULL) <> 1
     OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.id AND a.system_key = 'living_expense' AND a.parent_id IS NULL) <> 1
     OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.id AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')) <> 3
     OR EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = x.id AND a.system_key = 'expenses'))
UNION ALL
-- P2 (R6): numbers the new shape reads differently: 5001-5049 (5010 among them), 5010-..., 5000-...
SELECT 'P2_numbers_5001_5049_5010x_5000x', count(*)::text, '0'
  FROM public.ledger_account a WHERE a.number ~ '^50(0[1-9]|[1-4][0-9])$' OR a.number LIKE '5010-%' OR a.number LIKE '5000-%'
UNION ALL
-- P3: deeper than 11 under an expense group (the group at 0).
SELECT 'P3_deeper_than_11_under_a_group', count(*)::text, '0' FROM (
  WITH RECURSIVE d AS (
    SELECT a.id, a.entity_id, 0 AS depth FROM public.ledger_account a
     WHERE a.parent_id IS NULL AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')
    UNION ALL
    SELECT c.id, c.entity_id, d.depth + 1 FROM public.ledger_account c JOIN d ON c.entity_id = d.entity_id AND c.parent_id = d.id WHERE d.depth < 13)
  SELECT 1 FROM d WHERE d.depth > 11) q
UNION ALL
-- P5 (postcondition, decided by today's data): a live entity whose roots are not exactly today's seven. After 0067 the three groups sit under
-- Expenses, so any other root (a non-system root, a missing or doubled base root) leaves the five-root check unmet. Also catches P6's only
-- possible change: an untagged category under a non-group root becomes refused once it sits under Expenses.
SELECT 'P5_live_entity_roots_not_the_seven', count(*)::text, '0'
  FROM public.entity e WHERE e.purged_at IS NULL
   AND (SELECT array_agg(a.system_key ORDER BY a.system_key) FROM public.ledger_account a WHERE a.entity_id = e.id AND a.parent_id IS NULL)
       IS DISTINCT FROM ARRAY['assets', 'deductible_expense', 'equity', 'income', 'investment_expense', 'liabilities', 'living_expense']
UNION ALL
-- P7 (postcondition): a tagged account whose group on its path is not its tag's group.
SELECT 'P7_tag_not_in_its_group', count(*)::text, '0' FROM (
  WITH RECURSIVE up AS (
    SELECT a.id AS acct, a.entity_id, a.tax_tag, a.id, a.parent_id, a.system_key, 0 AS steps FROM public.ledger_account a WHERE a.tax_tag IS NOT NULL
    UNION ALL
    SELECT up.acct, up.entity_id, up.tax_tag, p.id, p.parent_id, p.system_key, up.steps + 1
      FROM public.ledger_account p JOIN up ON p.entity_id = up.entity_id AND p.id = up.parent_id WHERE up.steps < 14)
  SELECT q.acct FROM (
    SELECT up.acct, up.tax_tag, array_agg(up.system_key) FILTER (WHERE up.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')) AS grp
      FROM up GROUP BY up.acct, up.tax_tag) q
    JOIN public.tax_tag t ON t.code = q.tax_tag
   WHERE q.grp IS DISTINCT FROM ARRAY[t.chart_group]) z
UNION ALL
-- SC16 (postcondition, whole table): an account with two group ancestors.
SELECT 'SC16_two_group_ancestors', count(*)::text, '0' FROM (
  WITH RECURSIVE up AS (
    SELECT a.id AS acct, a.entity_id, a.parent_id, a.system_key, 0 AS steps FROM public.ledger_account a
    UNION ALL
    SELECT up.acct, up.entity_id, p.parent_id, p.system_key, up.steps + 1
      FROM public.ledger_account p JOIN up ON p.entity_id = up.entity_id AND p.id = up.parent_id WHERE up.steps < 14)
  SELECT up.acct FROM up WHERE up.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')
   GROUP BY up.acct HAVING count(*) > 1) z
UNION ALL
-- P9 (postcondition): per entity, number order (COLLATE "C") is not the depth-first order of the tree (an out-of-block number). 0067 moves
-- 5000 to 5010 and puts 5000 above it, so today's order decides it.
SELECT 'P9_number_order_not_tree_order', count(*)::text, '0' FROM (
  WITH RECURSIVE w AS (
    SELECT a.id, a.entity_id, a.number::text COLLATE "C" AS path, 0 AS steps FROM public.ledger_account a WHERE a.parent_id IS NULL
    UNION ALL
    SELECT c.id, c.entity_id, (w.path || ' ' || c.number) COLLATE "C", w.steps + 1
      FROM public.ledger_account c JOIN w ON c.entity_id = w.entity_id AND c.parent_id = w.id WHERE w.steps < 14)
  SELECT row_number() OVER (PARTITION BY w.entity_id ORDER BY w.path COLLATE "C") AS t,
         row_number() OVER (PARTITION BY w.entity_id ORDER BY a.number COLLATE "C") AS n
    FROM w JOIN public.ledger_account a ON a.entity_id = w.entity_id AND a.id = w.id) q WHERE q.t <> q.n
UNION ALL
-- P9's second half: an account no walk from a root reaches (a cycle, or deeper than 14).
SELECT 'P9_unreached_accounts', ((SELECT count(*) FROM public.ledger_account) - (
  WITH RECURSIVE w AS (
    SELECT a.id, a.entity_id, 0 AS steps FROM public.ledger_account a WHERE a.parent_id IS NULL
    UNION ALL
    SELECT c.id, c.entity_id, w.steps + 1 FROM public.ledger_account c JOIN w ON c.entity_id = w.entity_id AND c.parent_id = w.id WHERE w.steps < 14)
  SELECT count(*) FROM w))::text, '0'
UNION ALL
-- P11: a number outside the number form.
SELECT 'P11_number_form', count(*)::text, '0' FROM public.ledger_account a WHERE a.number !~ '^[1-7][0-9]{3}(-[0-9]{3})*$'
UNION ALL
-- P10's input: ledger_account triggers that are not ALWAYS today (0067 re-enables only the two it disables; any other stays as it is).
SELECT 'P10_ledger_account_triggers_not_always', count(*)::text, '0'
  FROM pg_trigger t WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal AND t.tgenabled <> 'A'
UNION ALL
SELECT 'P10_ledger_account_trigger_count', count(*)::text, '13'
  FROM pg_trigger t WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal
UNION ALL
-- P2b (system data, written by migrations only): the figures 0067's step 2 counts before it changes them.
SELECT 'P2b_template_rows_on_parent_5000', count(*)::text, '29 (person 4, trust 6, corporation 19)'
  FROM public.chart_template_account WHERE template_key <> 'base' AND parent_number = '5000'
UNION ALL
SELECT 'P2b_template_rows_on_parent_5000_by_key',
       coalesce(string_agg(template_key || '=' || n, ',' ORDER BY template_key), ''), 'corporation=19,person=4,trust=6'
  FROM (SELECT template_key, count(*)::text AS n FROM public.chart_template_account WHERE template_key <> 'base' AND parent_number = '5000' GROUP BY 1) g
UNION ALL
SELECT 'P2b_investment_rows_at_5000', count(*)::text, '2 (base, corporation)'
  FROM public.chart_template_account WHERE template_key IN ('base', 'corporation') AND system_key = 'investment_expense' AND number = '5000'
UNION ALL
SELECT 'P2b_base_rows', count(*)::text, '18 (19 after 0067)' FROM public.chart_template_account WHERE template_key = 'base'
UNION ALL
SELECT 'P2b_base_groups_as_roots', count(*)::text, '3'
  FROM public.chart_template_account WHERE template_key = 'base' AND system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND parent_number IS NULL
UNION ALL
SELECT 'P2b_trust_corporation_category_rows', count(*)::text, '125'
  FROM public.chart_template_account WHERE template_key IN ('trust', 'corporation') AND system_key IS NULL
UNION ALL
-- For the record, not a refusal: live entities 0067 will reshape (one chart.reshaped event each), and the group rows K7 will rename.
SELECT 'info_live_entities', count(*)::text, 'any' FROM public.entity WHERE purged_at IS NULL
UNION ALL
SELECT 'info_group_rows_to_rename', count(*)::text, 'any'
  FROM public.ledger_account a JOIN public.entity e ON e.id = a.entity_id AND e.purged_at IS NULL
 WHERE (a.system_key = 'investment_expense' AND a.name = 'Investment and income-producing expenses')
    OR (a.system_key = 'deductible_expense' AND a.name = 'Deductible personal and itemized expenses')
    OR (a.system_key = 'living_expense' AND a.name = 'Non-deductible living expenses');

-- Not checked here, because they compare 0067's own before and after and no reading of today's data predicts them: P6 (the postable
-- answer; its only data-driven change is counted under P5), P8 (sums, line counts, chain heads unchanged), SC3/SC4 (the window rows),
-- SC6/SC17 (FORCE back on, nothing left behind) and SC10 (the audit events).
ROLLBACK;
