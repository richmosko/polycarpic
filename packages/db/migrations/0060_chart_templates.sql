-- Custom SQL after the generated DDL. Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-209 ruling §1 (reviews/POLY-209/ruling.md, Addenda 1 and 2; seceng-209-read.md W1-W4): the Trust and Corporation templates and the
-- template chosen at setup. (0) the column (generated, above), (1) system data: tags, templates, the type map, the rows, (2) the column grant,
-- (3) the reads for poly_app, (4) the template writer and the seed trigger. Ends on poly_owner, with CREATE on app revoked.
ALTER TABLE "entity" ADD COLUMN "chart_template" text;--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "entity_chart_template_chart_template_key_fk" FOREIGN KEY ("chart_template") REFERENCES "public"."chart_template"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity" ADD CONSTRAINT "chart_template_not_base" CHECK ("entity"."chart_template" IS NULL OR "entity"."chart_template" <> 'base');--> statement-breakpoint

GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint

-- (1) System data (§1.1 to §1.3). The owner has no policy on these tables, so FORCE comes off for this block alone and goes back on after it.
ALTER TABLE public.tax_tag NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- §1.1: the 17 codes the rows reference; every one sits in the 5000 group but section_1231 (income).
INSERT INTO public.tax_tag (code, chart_group) VALUES
  ('fiduciary_fee', 'investment_expense'), ('professional_fees', 'investment_expense'), ('cost_of_goods', 'investment_expense'),
  ('compensation', 'investment_expense'), ('officer_compensation', 'investment_expense'), ('repairs_expense', 'investment_expense'),
  ('bad_debt', 'investment_expense'), ('rent_expense', 'investment_expense'), ('taxes_licenses', 'investment_expense'),
  ('business_interest', 'investment_expense'), ('depreciation', 'investment_expense'), ('advertising', 'investment_expense'),
  ('employee_benefits', 'investment_expense'), ('meals_50', 'investment_expense'), ('pension_plan', 'investment_expense'),
  ('amortization', 'investment_expense'), ('section_1231', 'income');--> statement-breakpoint
-- §1.2: the two templates and the type map; holding stays bare.
INSERT INTO public.chart_template (key) VALUES ('trust'), ('corporation');--> statement-breakpoint
UPDATE public.chart_template_for_type SET template_key = 'trust' WHERE system_key = 'trust';--> statement-breakpoint
UPDATE public.chart_template_for_type SET template_key = 'corporation' WHERE system_key = 'business';--> statement-breakpoint
-- §1.2: the 125 rows of template-rows.md @ f78bc359, verbatim. Class from the first digit; side from the class, flipped for a contra row.
-- trust: 55 rows.
INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra, tax_tag) VALUES
  ('trust', '3300', 'Contributions to principal', '3000', 'equity', 'credit', false, NULL),
  ('trust', '3305', 'Gifts to the trust', '3300', 'equity', 'credit', false, NULL),
  ('trust', '3310', 'Inheritance and estate distributions', '3300', 'equity', 'credit', false, NULL),
  ('trust', '3315', 'Return of capital', '3300', 'equity', 'credit', false, NULL),
  ('trust', '3320', 'Life insurance proceeds', '3300', 'equity', 'credit', false, NULL),
  ('trust', '3400', 'Distributions to beneficiaries', '3000', 'equity', 'debit', true, NULL),
  ('trust', '4250', 'Section 1256 contracts, gain or loss', '4000', 'income', 'credit', false, 'section_1256'),
  ('trust', '4350', 'Business income', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4400', 'Interest', '4000', 'income', 'credit', false, 'interest'),
  ('trust', '4405', 'Tax-exempt interest', '4400', 'income', 'credit', false, 'tax_exempt_interest'),
  ('trust', '4410', 'Bond discount accretion', '4400', 'income', 'credit', false, 'bond_discount'),
  ('trust', '4415', 'Bond premium amortization', '4400', 'income', 'credit', false, 'bond_premium'),
  ('trust', '4450', 'Dividends', '4000', 'income', 'credit', false, 'ordinary_dividend'),
  ('trust', '4455', 'Qualified dividends', '4450', 'income', 'credit', false, 'qualified_dividend'),
  ('trust', '4500', 'Rental and royalty income', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4510', 'Royalties', '4500', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4520', 'Income from partnerships and S corporations (K-1)', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4525', 'Rental income from K-1', '4520', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4530', 'Interest and dividends from K-1', '4520', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4550', 'Other income', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('trust', '4560', 'Federal income tax refund', '4550', 'income', 'credit', false, 'not_taxable'),
  ('trust', '5050', 'Margin and investment interest', '5000', 'expense', 'debit', false, 'investment_interest'),
  ('trust', '5100', 'Investment advisory fees', '5000', 'expense', 'debit', false, 'investment_expense'),
  ('trust', '5150', 'Rental property', '5000', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5155', 'Repairs and maintenance', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5160', 'Property tax', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5165', 'Mortgage interest', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5170', 'Insurance', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5175', 'Management fees', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5180', 'Utilities', '5150', 'expense', 'debit', false, 'rental_expense'),
  ('trust', '5200', 'Fiduciary fees', '5000', 'expense', 'debit', false, 'fiduciary_fee'),
  ('trust', '5205', 'Trustee fees', '5200', 'expense', 'debit', false, 'fiduciary_fee'),
  ('trust', '5210', 'Co-trustee and special trustee fees', '5200', 'expense', 'debit', false, 'fiduciary_fee'),
  ('trust', '5250', 'Legal, accounting and tax preparation', '5000', 'expense', 'debit', false, 'professional_fees'),
  ('trust', '5255', 'Legal fees', '5250', 'expense', 'debit', false, 'professional_fees'),
  ('trust', '5260', 'Accounting', '5250', 'expense', 'debit', false, 'professional_fees'),
  ('trust', '5265', 'Tax return preparation', '5250', 'expense', 'debit', false, 'professional_fees'),
  ('trust', '5270', 'Appraisal and valuation', '5250', 'expense', 'debit', false, 'professional_fees'),
  ('trust', '5300', 'Trade or business expenses', '5000', 'expense', 'debit', false, 'business_expense'),
  ('trust', '5305', 'Wages', '5300', 'expense', 'debit', false, 'business_expense'),
  ('trust', '5310', 'Supplies', '5300', 'expense', 'debit', false, 'business_expense'),
  ('trust', '5315', 'Rent', '5300', 'expense', 'debit', false, 'business_expense'),
  ('trust', '5320', 'Other', '5300', 'expense', 'debit', false, 'business_expense'),
  ('trust', '6050', 'Charitable donations', '6000', 'expense', 'debit', false, 'charitable'),
  ('trust', '6055', 'Charitable paid from gross income per the trust instrument', '6050', 'expense', 'debit', false, 'charitable'),
  ('trust', '6150', 'Property tax', '6000', 'expense', 'debit', false, 'state_local_tax'),
  ('trust', '6160', 'State and local income tax', '6150', 'expense', 'debit', false, 'state_local_tax'),
  ('trust', '6165', 'Foreign taxes', '6160', 'expense', 'debit', false, 'state_local_tax'),
  ('trust', '7050', 'Trust-held personal property upkeep', '7000', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7055', 'Maintenance and repairs', '7050', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7060', 'Insurance', '7050', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7065', 'Utilities', '7050', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7070', 'Property tax', '7050', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7100', 'Expenses allocable to tax-exempt income', '7000', 'expense', 'debit', false, 'not_deductible'),
  ('trust', '7150', 'Fines and penalties', '7000', 'expense', 'debit', false, 'not_deductible');--> statement-breakpoint
-- corporation: 70 rows.
INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra, tax_tag) VALUES
  ('corporation', '1600', 'Fixed assets', '1000', 'asset', 'debit', false, NULL),
  ('corporation', '1605', 'Accumulated depreciation', '1600', 'asset', 'credit', true, NULL),
  ('corporation', '2200', 'Shareholder loans', '2000', 'liability', 'credit', false, NULL),
  ('corporation', '3300', 'Capital stock', '3000', 'equity', 'credit', false, NULL),
  ('corporation', '3400', 'Additional paid-in capital', '3000', 'equity', 'credit', false, NULL),
  ('corporation', '3500', 'Shareholder distributions', '3000', 'equity', 'debit', true, NULL),
  ('corporation', '4250', 'Section 1256 contracts, gain or loss', '4000', 'income', 'credit', false, 'section_1256'),
  ('corporation', '4300', 'Gross receipts or sales', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4305', 'Product sales', '4300', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4310', 'Services', '4300', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4315', 'Sales returns and allowances', '4300', 'income', 'debit', true, 'ordinary_income'),
  ('corporation', '4400', 'Interest', '4000', 'income', 'credit', false, 'interest'),
  ('corporation', '4405', 'Tax-exempt interest', '4400', 'income', 'credit', false, 'tax_exempt_interest'),
  ('corporation', '4410', 'Bond discount accretion', '4400', 'income', 'credit', false, 'bond_discount'),
  ('corporation', '4415', 'Bond premium amortization', '4400', 'income', 'credit', false, 'bond_premium'),
  ('corporation', '4450', 'Dividends', '4000', 'income', 'credit', false, 'ordinary_dividend'),
  ('corporation', '4500', 'Rental income', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4510', 'Royalties', '4500', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4550', 'Other income', '4000', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4560', 'Gain on sale of business assets', '4550', 'income', 'credit', false, 'ordinary_income'),
  ('corporation', '4565', 'Gain on sale of business property, section 1231', '4550', 'income', 'credit', false, 'section_1231'),
  ('corporation', '5050', 'Margin and investment interest', '5000', 'expense', 'debit', false, 'investment_interest'),
  ('corporation', '5100', 'Investment advisory fees', '5000', 'expense', 'debit', false, 'investment_expense'),
  ('corporation', '5150', 'Cost of goods sold', '5000', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5155', 'Opening inventory', '5150', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5160', 'Purchases', '5150', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5165', 'Direct labor', '5150', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5170', 'Freight in', '5150', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5175', 'Other direct costs', '5150', 'expense', 'debit', false, 'cost_of_goods'),
  ('corporation', '5200', 'Officer compensation', '5000', 'expense', 'debit', false, 'officer_compensation'),
  ('corporation', '5205', 'Officer salary', '5200', 'expense', 'debit', false, 'officer_compensation'),
  ('corporation', '5210', 'Officer bonus', '5200', 'expense', 'debit', false, 'officer_compensation'),
  ('corporation', '5250', 'Salaries and wages', '5000', 'expense', 'debit', false, 'compensation'),
  ('corporation', '5300', 'Repairs and maintenance', '5000', 'expense', 'debit', false, 'repairs_expense'),
  ('corporation', '5350', 'Bad debts', '5000', 'expense', 'debit', false, 'bad_debt'),
  ('corporation', '5400', 'Rent', '5000', 'expense', 'debit', false, 'rent_expense'),
  ('corporation', '5450', 'Taxes and licenses', '5000', 'expense', 'debit', false, 'taxes_licenses'),
  ('corporation', '5455', 'Payroll taxes', '5450', 'expense', 'debit', false, 'taxes_licenses'),
  ('corporation', '5460', 'State franchise and income tax', '5450', 'expense', 'debit', false, 'taxes_licenses'),
  ('corporation', '5465', 'Business licenses and permits', '5450', 'expense', 'debit', false, 'taxes_licenses'),
  ('corporation', '5500', 'Interest paid', '5000', 'expense', 'debit', false, 'business_interest'),
  ('corporation', '5550', 'Depreciation', '5000', 'expense', 'debit', false, 'depreciation'),
  ('corporation', '5600', 'Amortization', '5000', 'expense', 'debit', false, 'amortization'),
  ('corporation', '5650', 'Advertising', '5000', 'expense', 'debit', false, 'advertising'),
  ('corporation', '5700', 'Employee benefits', '5000', 'expense', 'debit', false, 'employee_benefits'),
  ('corporation', '5705', 'Health insurance', '5700', 'expense', 'debit', false, 'employee_benefits'),
  ('corporation', '5750', 'Pension and profit-sharing', '5000', 'expense', 'debit', false, 'pension_plan'),
  ('corporation', '5800', 'Professional fees', '5000', 'expense', 'debit', false, 'professional_fees'),
  ('corporation', '5805', 'Legal', '5800', 'expense', 'debit', false, 'professional_fees'),
  ('corporation', '5810', 'Accounting and tax preparation', '5800', 'expense', 'debit', false, 'professional_fees'),
  ('corporation', '5850', 'Vehicle and equipment', '5000', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5855', 'Fuel', '5850', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5860', 'Leases', '5850', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5865', 'Maintenance', '5850', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5900', 'Other deductions', '5000', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5905', 'Insurance', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5910', 'Utilities', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5915', 'Office supplies', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5920', 'Software and subscriptions', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5925', 'Travel', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5930', 'Meals', '5900', 'expense', 'debit', false, 'meals_50'),
  ('corporation', '5935', 'Bank and merchant fees', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5940', 'Dues and training', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5945', 'Workers'' compensation insurance', '5900', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '5950', 'Contract labor (1099)', '5000', 'expense', 'debit', false, 'business_expense'),
  ('corporation', '6050', 'Charitable contributions', '6000', 'expense', 'debit', false, 'charitable'),
  ('corporation', '7050', 'Fines and penalties', '7000', 'expense', 'debit', false, 'not_deductible'),
  ('corporation', '7100', 'Political contributions', '7000', 'expense', 'debit', false, 'not_deductible'),
  ('corporation', '7150', 'Personal expenses paid for owners', '7000', 'expense', 'debit', false, 'not_deductible'),
  ('corporation', '7200', 'Expenses allocable to tax-exempt income', '7000', 'expense', 'debit', false, 'not_deductible');--> statement-breakpoint
-- §1.3: Corporation's label rows. Each carries a base row's system_key and number, parent NULL, the base class and side. The writer never inserts
-- them (step 4); they only name the base row.
INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, contra, tax_tag, system_key) VALUES
  ('corporation', '5000', 'Operating expenses', NULL, 'expense', 'debit', false, NULL, 'investment_expense'),
  ('corporation', '6000', 'Deductible contributions', NULL, 'expense', 'debit', false, NULL, 'deductible_expense'),
  ('corporation', '7000', 'Non-deductible expenses', NULL, 'expense', 'debit', false, NULL, 'living_expense');--> statement-breakpoint
DO $chk$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM public.chart_template_account WHERE template_key IN ('trust', 'corporation') AND system_key IS NULL;
  IF v_n <> 125 THEN
    RAISE EXCEPTION 'chart templates: % template rows, 125 expected', v_n USING ERRCODE = 'P0001';
  END IF;
END
$chk$;--> statement-breakpoint
ALTER TABLE public.tax_tag FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (1b) Addendum 4: every live Trust and Business was seeded bare under 0050's map; record it, so NULL keeps meaning the type's template under
-- 0060's map. The owner has no policy on entity or entity_type, so FORCE comes off for this block alone. The UPDATE queues the deferred founder
-- trigger's events, which are run (named, never ALL) before FORCE goes back on: ALTER TABLE refuses a table with pending events (55006).
ALTER TABLE public.entity_type NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_live bigint;
  v_joined bigint;
  v_types bigint;
  v_before bigint;
  v_done bigint;
  v_left bigint;
BEGIN
  -- seceng A4-1: the checks below read through entity_type; under FORCE they would all read 0 and pass.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid IN ('public.entity'::regclass, 'public.entity_type'::regclass) AND c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'POLY-209 backfill: entity or entity_type is still forced' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_types FROM public.entity_type t WHERE t.system_key IN ('trust', 'business');
  IF v_types <> 2 THEN
    RAISE EXCEPTION 'POLY-209 backfill: % trust and business types visible, 2 expected', v_types USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_live FROM public.entity e WHERE e.purged_at IS NULL;
  SELECT count(*) INTO v_joined FROM public.entity e JOIN public.entity_type t ON t.id = e.type_id WHERE e.purged_at IS NULL;
  IF v_live <> v_joined THEN
    RAISE EXCEPTION 'POLY-209 backfill: % of % live entities join a visible type', v_joined, v_live USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_before FROM public.entity e
   WHERE e.purged_at IS NULL AND e.type_id IN (SELECT t.id FROM public.entity_type t WHERE t.system_key IN ('trust', 'business'));
  UPDATE public.entity e SET chart_template = 'bare'
   WHERE e.purged_at IS NULL AND e.type_id IN (SELECT t.id FROM public.entity_type t WHERE t.system_key IN ('trust', 'business'));
  GET DIAGNOSTICS v_done = ROW_COUNT;
  SELECT count(*) INTO v_left FROM public.entity e
   WHERE e.purged_at IS NULL AND e.chart_template IS DISTINCT FROM 'bare'
     AND e.type_id IN (SELECT t.id FROM public.entity_type t WHERE t.system_key IN ('trust', 'business'));
  IF v_done <> v_before OR v_left <> 0 THEN
    RAISE EXCEPTION 'POLY-209 backfill: % of % live trusts and businesses set bare, % left', v_done, v_before, v_left USING ERRCODE = 'P0001';
  END IF;
END
$mig$;--> statement-breakpoint
SET CONSTRAINTS public.entity_z91_founder_holds_owner IMMEDIATE;--> statement-breakpoint
SET CONSTRAINTS public.entity_z91_founder_holds_owner DEFERRED;--> statement-breakpoint
ALTER TABLE public.entity_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (2) §1.4: poly_app names the template on INSERT only. No role is granted UPDATE on the column.
GRANT INSERT (chart_template) ON public.entity TO poly_app;--> statement-breakpoint

-- (3) §1.5: the chooser and Preview read the templates. The USING (true) policies hold only while every row of the three tables is system data
-- written by migrations; no login role gets INSERT, UPDATE or DELETE on them. A template saved from an entity's chart (POLY-233) does not go into
-- these tables under these policies: it needs its own ruling and a policy scoped to its owner first (seceng W1).
GRANT SELECT ON public.chart_template, public.chart_template_account, public.chart_template_for_type TO poly_app;--> statement-breakpoint
CREATE POLICY chart_template_app_select ON public.chart_template FOR SELECT TO poly_app USING (true);--> statement-breakpoint
CREATE POLICY chart_template_account_app_select ON public.chart_template_account FOR SELECT TO poly_app USING (true);--> statement-breakpoint
CREATE POLICY chart_template_for_type_app_select ON public.chart_template_for_type FOR SELECT TO poly_app USING (true);--> statement-breakpoint

-- (4) §1.6, §1.7: the template writer takes the template whose label rows name the base groups. The two-argument form is dropped first, so no call
-- is ambiguous; seed_chart is replaced in the same transaction. Owner poly_journal, definer, EXECUTE held by its owner only (W4): nothing calls
-- it but entity_91_seed_chart, so poly_owner is never granted it here.
SET ROLE poly_journal;--> statement-breakpoint
DROP FUNCTION app.apply_chart_template(uuid, text);--> statement-breakpoint
CREATE FUNCTION app.apply_chart_template(p_entity uuid, p_template text, p_names text DEFAULT NULL) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_d integer;
    v_max integer;
    v_nums text[];
    v_depths integer[];
    v_ids uuid[];
    v_orphan text;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.chart_template c WHERE c.key = p_template) THEN
      RAISE EXCEPTION 'chart template % does not exist', p_template USING ERRCODE = '22023';
    END IF;
    SELECT x.number INTO v_orphan FROM public.chart_template_account x
     WHERE x.template_key = p_template AND x.parent_number IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.chart_template_account y WHERE y.template_key = p_template AND y.number = x.parent_number)
       AND NOT EXISTS (SELECT 1 FROM public.chart_template_account b WHERE b.template_key = 'base' AND b.number = x.parent_number AND b.system_key IS NOT NULL)
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'chart template % row % has no parent', p_template, v_orphan USING ERRCODE = '23514';
    END IF;
    -- (a) A label row (a base row's system_key in another template) is left out of the walk, so its children resolve to the base row by number
    -- and no generated id stands for a row that is never inserted. The ids are made here; depth counts inside the template.
    WITH RECURSIVE lbl AS (
      SELECT x.number FROM public.chart_template_account x
       WHERE x.template_key = p_template AND p_template <> 'base' AND x.system_key IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.chart_template_account b WHERE b.template_key = 'base' AND b.system_key = x.system_key)),
    own AS (
      SELECT x.number, x.parent_number FROM public.chart_template_account x
       WHERE x.template_key = p_template AND NOT EXISTS (SELECT 1 FROM lbl WHERE lbl.number = x.number)),
    t AS (
      SELECT o.number, 0 AS depth FROM own o
       WHERE o.parent_number IS NULL OR NOT EXISTS (SELECT 1 FROM own y WHERE y.number = o.parent_number)
      UNION ALL
      SELECT c.number, t.depth + 1 FROM own c JOIN t ON c.parent_number = t.number)
    SELECT pg_catalog.array_agg(t.number), pg_catalog.array_agg(t.depth), pg_catalog.array_agg(pg_catalog.gen_random_uuid())
      INTO v_nums, v_depths, v_ids FROM t;
    IF v_nums IS NULL THEN RETURN; END IF;
    SELECT pg_catalog.max(d) INTO v_max FROM pg_catalog.unnest(v_depths) AS d;
    FOR v_d IN 0 .. v_max LOOP
      INSERT INTO public.ledger_account (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag, system_key, contra)
      -- (b) A base row takes the name its label row in p_names gives it, if any.
      SELECT m.id, p_entity, x.number,
             coalesce((SELECT o.name FROM public.chart_template_account o
                        WHERE o.template_key = p_names AND o.system_key = x.system_key AND x.system_key IS NOT NULL), x.name),
             CASE WHEN x.parent_number IS NULL THEN NULL
                  ELSE coalesce(pm.id, (SELECT a.id FROM public.chart_template_account b
                                          JOIN public.ledger_account a ON a.entity_id = p_entity AND a.system_key = b.system_key
                                         WHERE b.template_key = 'base' AND b.number = x.parent_number)) END,
             x.class, x.normal_side, 'USD', x.nature_class, x.tax_tag, x.system_key, x.contra
        FROM public.chart_template_account x
        JOIN ROWS FROM (pg_catalog.unnest(v_nums), pg_catalog.unnest(v_depths), pg_catalog.unnest(v_ids)) AS m (num, depth, id) ON m.num = x.number AND m.depth = v_d
        LEFT JOIN ROWS FROM (pg_catalog.unnest(v_nums), pg_catalog.unnest(v_ids)) AS pm (num, id) ON pm.num = x.parent_number
       WHERE x.template_key = p_template
         AND (x.system_key IS NULL OR NOT EXISTS (SELECT 1 FROM public.ledger_account e WHERE e.entity_id = p_entity AND e.system_key = x.system_key));
    END LOOP;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.apply_chart_template(uuid, text, text) FROM PUBLIC;--> statement-breakpoint

-- §1.7: the chosen template, else the type's, else bare; base first, named by it.
CREATE OR REPLACE FUNCTION app.seed_chart() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_t text;
  BEGIN
    v_t := NEW.chart_template;
    IF v_t IS NULL THEN
      SELECT m.template_key INTO v_t
        FROM public.entity_type t JOIN public.chart_template_for_type m ON m.system_key = t.system_key
       WHERE t.id = NEW.type_id;
    END IF;
    v_t := coalesce(v_t, 'bare');
    PERFORM app.apply_chart_template(NEW.id, 'base', v_t);
    PERFORM app.apply_chart_template(NEW.id, v_t);
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
