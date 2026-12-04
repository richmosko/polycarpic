-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-108 (arch-ruling §1, Addendum 1; security-conditions S0 to S6): the rules over custodial_account and the new ledger_account columns of 0035.
-- Order: (1) custodial_account: RLS, grants, policies, purge, append-only, (2) ledger_account: the widened INSERT grant and the parent lock,
-- (3) poly_journal's seed function and its trigger on entity, (4) the clash pre-check and the backfill of the live entities.
-- Ends on poly_owner, with CREATE on app revoked, and with no temporary grant or policy left.

-- (1) custodial_account (S0.1, S0.4, S0.5, S1).
ALTER TABLE public.custodial_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.custodial_account FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.custodial_account TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, name, institution, account_type, number_mask) ON public.custodial_account TO poly_app;--> statement-breakpoint
GRANT UPDATE (name) ON public.custodial_account TO poly_app;--> statement-breakpoint
CREATE POLICY custodial_account_select ON public.custodial_account FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY custodial_account_insert ON public.custodial_account FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY custodial_account_update ON public.custodial_account FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
-- poly_purge: as for ledger_account. The row trigger below lets the DELETE through for a tombstoned entity only.
GRANT SELECT, DELETE ON public.custodial_account TO poly_purge;--> statement-breakpoint
CREATE POLICY custodial_account_purge_select ON public.custodial_account FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY custodial_account_purge_delete ON public.custodial_account FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
-- The functions are 0034's, reused. poly_app may UPDATE name, so only DELETE and TRUNCATE are guarded.
CREATE TRIGGER custodial_account_05_refuse BEFORE DELETE ON public.custodial_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER custodial_account_90_append_only BEFORE DELETE ON public.custodial_account FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER custodial_account_91_no_truncate BEFORE TRUNCATE ON public.custodial_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE public.custodial_account ENABLE ALWAYS TRIGGER custodial_account_05_refuse, ENABLE ALWAYS TRIGGER custodial_account_90_append_only, ENABLE ALWAYS TRIGGER custodial_account_91_no_truncate;--> statement-breakpoint

-- (2) ledger_account (S3): the three new columns are set at INSERT and never updated, so poly_app's UPDATE grant stays (name, parent_id).
GRANT INSERT (nature_class, custodial_account_id, tax_tag) ON public.ledger_account TO poly_app;--> statement-breakpoint
-- The parent lock (O2): SECURITY INVOKER, reads OLD and NEW only.
CREATE FUNCTION app.refuse_custodial_reparent() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id AND (OLD.nature_class IS NOT NULL OR OLD.custodial_account_id IS NOT NULL) THEN
      RAISE EXCEPTION 'ledger account % is a custodian sub-account; its parent cannot change', OLD.id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_custodial_reparent() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER ledger_account_40_parent_lock BEFORE UPDATE ON public.ledger_account
  FOR EACH ROW EXECUTE FUNCTION app.refuse_custodial_reparent();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock;--> statement-breakpoint

-- (3) The seed (S4). poly_journal inserts the chart rows of the entity just made, and nothing else: INSERT only, the columns named, no
-- custodial_account_id, no SELECT, no RETURNING (the ids come from gen_random_uuid() inside the statement).
GRANT INSERT (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag) ON public.ledger_account TO poly_journal;--> statement-breakpoint
CREATE POLICY ledger_account_seed_insert ON public.ledger_account FOR INSERT TO poly_journal WITH CHECK (true);--> statement-breakpoint
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.seed_chart() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    WITH s (num, nm, cls, side, par, nat, tag) AS (VALUES
      ('1', 'Assets', 'asset', 'debit', NULL::text, NULL::text, NULL::text),
      ('11', 'Cash and cash equivalents', 'asset', 'debit', '1', 'cash', NULL::text),
      ('12', 'Fixed income securities', 'asset', 'debit', '1', 'fixed_income', NULL::text),
      ('13', 'Marketable securities', 'asset', 'debit', '1', 'marketable', NULL::text),
      ('14', 'Alternative investment assets', 'asset', 'debit', '1', 'alternative', NULL::text),
      ('15', 'Cash in Transit', 'asset', 'debit', '1', NULL::text, NULL::text),
      ('19', 'Suspense', 'asset', 'debit', '1', NULL::text, NULL::text),
      ('2', 'Liabilities', 'liability', 'credit', NULL::text, NULL::text, NULL::text),
      ('21', 'Credit cards', 'liability', 'credit', '2', NULL::text, NULL::text),
      ('3', 'Equity', 'equity', 'credit', NULL::text, NULL::text, NULL::text),
      ('31', 'Opening Balance Equity', 'equity', 'credit', '3', NULL::text, NULL::text),
      ('4', 'Income', 'income', 'credit', NULL::text, NULL::text, NULL::text),
      ('41', 'Realized gains, short-term', 'income', 'credit', '4', NULL::text, 'st_gain'),
      ('42', 'Realized gains, long-term', 'income', 'credit', '4', NULL::text, 'lt_gain'),
      ('5', 'Expenses', 'expense', 'debit', NULL::text, NULL::text, NULL::text)),
    ids AS MATERIALIZED (SELECT pg_catalog.gen_random_uuid() AS id, s.* FROM s)
    INSERT INTO public.ledger_account (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag)
    SELECT i.id, NEW.id, i.num, i.nm, p.id, i.cls, i.side, 'USD', i.nat, i.tag
      FROM ids i LEFT JOIN ids p ON p.num = i.par;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.seed_chart() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.seed_chart() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
-- After entity_90_journal_counter, by name. ENABLE ALWAYS: a chart with no counter, or a counter with no chart, is a half-made entity.
CREATE TRIGGER entity_91_seed_chart AFTER INSERT ON public.entity
  FOR EACH ROW EXECUTE FUNCTION app.seed_chart();--> statement-breakpoint
ALTER TABLE public.entity ENABLE ALWAYS TRIGGER entity_91_seed_chart;--> statement-breakpoint

-- (4) S4.5, S4.6, Addendum 1 M1: the live entities get the same chart. poly_journal reads entity and the two seed columns of ledger_account
-- through temporary column-exact grants and policies, all gone again in this file. There is no ON CONFLICT: a clash fails the migration.
GRANT SELECT (id, purged_at) ON public.entity TO poly_journal;--> statement-breakpoint
GRANT SELECT (entity_id, number) ON public.ledger_account TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_seed_backfill ON public.entity FOR SELECT TO poly_journal USING (purged_at IS NULL);--> statement-breakpoint
CREATE POLICY ledger_account_seed_backfill ON public.ledger_account FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
DO $chk$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(DISTINCT a.entity_id) INTO v_n
    FROM public.ledger_account a JOIN public.entity e ON e.id = a.entity_id
    WHERE e.purged_at IS NULL AND a.number IN ('1', '11', '12', '13', '14', '15', '19', '2', '21', '3', '31', '4', '41', '42', '5');
  IF v_n > 0 THEN
    RAISE EXCEPTION 'chart seed: % live entities already hold an account numbered as the seeded chart (1, 11, 12, 13, 14, 15, 19, 2, 21, 3, 31, 4, 41, 42, 5); renumber them and migrate again', v_n USING ERRCODE = 'P0001';
  END IF;
END
$chk$;--> statement-breakpoint
WITH live AS (SELECT e.id FROM public.entity e WHERE e.purged_at IS NULL),
    s (num, nm, cls, side, par, nat, tag) AS (VALUES
      ('1', 'Assets', 'asset', 'debit', NULL::text, NULL::text, NULL::text),
      ('11', 'Cash and cash equivalents', 'asset', 'debit', '1', 'cash', NULL::text),
      ('12', 'Fixed income securities', 'asset', 'debit', '1', 'fixed_income', NULL::text),
      ('13', 'Marketable securities', 'asset', 'debit', '1', 'marketable', NULL::text),
      ('14', 'Alternative investment assets', 'asset', 'debit', '1', 'alternative', NULL::text),
      ('15', 'Cash in Transit', 'asset', 'debit', '1', NULL::text, NULL::text),
      ('19', 'Suspense', 'asset', 'debit', '1', NULL::text, NULL::text),
      ('2', 'Liabilities', 'liability', 'credit', NULL::text, NULL::text, NULL::text),
      ('21', 'Credit cards', 'liability', 'credit', '2', NULL::text, NULL::text),
      ('3', 'Equity', 'equity', 'credit', NULL::text, NULL::text, NULL::text),
      ('31', 'Opening Balance Equity', 'equity', 'credit', '3', NULL::text, NULL::text),
      ('4', 'Income', 'income', 'credit', NULL::text, NULL::text, NULL::text),
      ('41', 'Realized gains, short-term', 'income', 'credit', '4', NULL::text, 'st_gain'),
      ('42', 'Realized gains, long-term', 'income', 'credit', '4', NULL::text, 'lt_gain'),
      ('5', 'Expenses', 'expense', 'debit', NULL::text, NULL::text, NULL::text)),
    ids AS MATERIALIZED (SELECT pg_catalog.gen_random_uuid() AS id, l.id AS eid, s.* FROM live l CROSS JOIN s)
INSERT INTO public.ledger_account (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag)
    SELECT i.id, i.eid, i.num, i.nm, p.id, i.cls, i.side, 'USD', i.nat, i.tag
      FROM ids i LEFT JOIN ids p ON p.eid = i.eid AND p.num = i.par;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY ledger_account_seed_backfill ON public.ledger_account;--> statement-breakpoint
DROP POLICY entity_seed_backfill ON public.entity;--> statement-breakpoint
REVOKE SELECT (entity_id, number) ON public.ledger_account FROM poly_journal;--> statement-breakpoint
REVOKE SELECT (id, purged_at) ON public.entity FROM poly_journal;--> statement-breakpoint

-- poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.seed_chart() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;
