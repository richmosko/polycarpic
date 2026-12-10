-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-65 (ruling §1 to §7, Addenda 1 and 2; security-conditions S1 to S26): the rules over the tables of 0049, the renumbering of live rows,
-- the chart templates and the guards on ledger_account and journal_line.
-- Order: (1) the system data (tags, templates), (2) grants and policies, (3) ledger_account: columns, indexes, the shape guard and the parent lock,
-- (4) poly_journal's functions (apply_chart_template, seed_chart, the postability trigger, check_import_entry), (5) the renumbering of live rows
-- with FORCE off, (6) provider_category_map: rules, triggers, audit, (7) the audit of categories, (8) FORCE on the new tables.
-- Ends on poly_owner, with CREATE on app revoked. A failure anywhere rolls back both 0049 and 0050 (one transaction).

GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern;--> statement-breakpoint

-- (1) System data. The tables are not forced yet (step 8), so the owner writes them. Rows change by migration only.
INSERT INTO public.tax_tag (code, chart_group) VALUES
  ('ordinary_income', 'income'), ('interest', 'income'), ('tax_exempt_interest', 'income'), ('ordinary_dividend', 'income'),
  ('qualified_dividend', 'income'), ('st_gain', 'income'), ('lt_gain', 'income'), ('section_1256', 'income'), ('bond_discount', 'income'),
  ('bond_premium', 'income'), ('not_taxable', 'income'),
  ('investment_interest', 'investment_expense'), ('investment_expense', 'investment_expense'), ('rental_expense', 'investment_expense'),
  ('business_expense', 'investment_expense'),
  ('charitable', 'deductible_expense'), ('mortgage_interest', 'deductible_expense'), ('state_local_tax', 'deductible_expense'),
  ('medical', 'deductible_expense'),
  ('not_deductible', 'living_expense');--> statement-breakpoint
INSERT INTO public.chart_template (key) VALUES ('base'), ('person'), ('bare');--> statement-breakpoint
INSERT INTO public.chart_template_for_type (system_key, template_key) VALUES
  ('person', 'person'), ('household', 'person'), ('trust', 'bare'), ('business', 'bare'), ('holding', 'bare');--> statement-breakpoint
-- base: the 17 rows every entity holds (ruling §5). Numbers are the renumbering map of §3; the system_key is the stable handle.
INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, nature_class, tax_tag, system_key) VALUES
  ('base', '1000', 'Assets', NULL, 'asset', 'debit', NULL, NULL, 'assets'),
  ('base', '1100', 'Cash and cash equivalents', '1000', 'asset', 'debit', 'cash', NULL, 'cash'),
  ('base', '1200', 'Fixed income securities', '1000', 'asset', 'debit', 'fixed_income', NULL, 'fixed_income'),
  ('base', '1300', 'Marketable securities', '1000', 'asset', 'debit', 'marketable', NULL, 'marketable'),
  ('base', '1400', 'Alternative investment assets', '1000', 'asset', 'debit', 'alternative', NULL, 'alternative'),
  ('base', '1500', 'Cash in Transit', '1000', 'asset', 'debit', NULL, NULL, 'cash_in_transit'),
  ('base', '1900', 'Suspense', '1000', 'asset', 'debit', NULL, NULL, 'suspense'),
  ('base', '2000', 'Liabilities', NULL, 'liability', 'credit', NULL, NULL, 'liabilities'),
  ('base', '2100', 'Credit cards', '2000', 'liability', 'credit', NULL, NULL, 'credit_cards'),
  ('base', '3000', 'Equity', NULL, 'equity', 'credit', NULL, NULL, 'equity'),
  ('base', '3100', 'Opening Balance Equity', '3000', 'equity', 'credit', NULL, NULL, 'opening_balance_equity'),
  ('base', '4000', 'Income', NULL, 'income', 'credit', NULL, NULL, 'income'),
  ('base', '4100', 'Realized gains, short-term', '4000', 'income', 'credit', NULL, 'st_gain', 'st_gain'),
  ('base', '4200', 'Realized gains, long-term', '4000', 'income', 'credit', NULL, 'lt_gain', 'lt_gain'),
  ('base', '5000', 'Investment and income-producing expenses', NULL, 'expense', 'debit', NULL, NULL, 'investment_expense'),
  ('base', '6000', 'Deductible personal and itemized expenses', NULL, 'expense', 'debit', NULL, NULL, 'deductible_expense'),
  ('base', '7000', 'Non-deductible living expenses', NULL, 'expense', 'debit', NULL, NULL, 'living_expense');--> statement-breakpoint
-- person (also used for household): the approved tree, ruling Addendum 3. ONE list, so a rename or a new row is one edit here. The class and
-- side come from the number's first digit (4 income/credit, everything else expense/debit). Parents are numbers, resolved against the entity.
INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag)
SELECT 'person', v.n, v.nm, v.p,
       CASE WHEN left(v.n, 1) = '4' THEN 'income' ELSE 'expense' END,
       CASE WHEN left(v.n, 1) = '4' THEN 'credit' ELSE 'debit' END,
       v.tag
  FROM (VALUES
    ('4250', 'Section 1256 contracts, gain or loss', '4000', 'section_1256'),
    ('4300', 'Wages and salary', '4000', 'ordinary_income'),
    ('4350', 'Self-employment income', '4000', 'ordinary_income'),
    ('4400', 'Interest', '4000', 'interest'),
    ('4405', 'Tax-exempt interest', '4400', 'tax_exempt_interest'),
    ('4410', 'Bond discount accretion', '4400', 'bond_discount'),
    ('4415', 'Bond premium amortization', '4400', 'bond_premium'),
    ('4450', 'Dividends', '4000', 'ordinary_dividend'),
    ('4455', 'Qualified dividends', '4450', 'qualified_dividend'),
    ('4500', 'Rental income', '4000', 'ordinary_income'),
    ('4550', 'Other income', '4000', 'ordinary_income'),
    ('4555', 'Gifts and inheritances received', '4550', 'not_taxable'),
    ('4560', 'Federal income tax refund', '4550', 'not_taxable'),
    ('5050', 'Margin and investment interest', '5000', 'investment_interest'),
    ('5100', 'Investment advisory and management fees', '5000', 'investment_expense'),
    ('5150', 'Rental property', '5000', 'rental_expense'),
    ('5155', 'Repairs and maintenance', '5150', 'rental_expense'),
    ('5160', 'Property tax', '5150', 'rental_expense'),
    ('5165', 'Mortgage interest', '5150', 'rental_expense'),
    ('5170', 'Insurance', '5150', 'rental_expense'),
    ('5175', 'Management fees', '5150', 'rental_expense'),
    ('5180', 'Utilities', '5150', 'rental_expense'),
    ('5200', 'Self-employment business expenses', '5000', 'business_expense'),
    ('6050', 'Charitable donations', '6000', 'charitable'),
    ('6100', 'Home mortgage interest', '6000', 'mortgage_interest'),
    ('6150', 'Home property tax', '6000', 'state_local_tax'),
    ('6200', 'Medical', '6000', 'medical'),
    ('6205', 'Doctors and dentists', '6200', 'medical'),
    ('6210', 'Health insurance premiums', '6200', 'medical'),
    ('6215', 'Prescriptions', '6200', 'medical'),
    ('7050', 'Auto & Transport', '7000', 'not_deductible'),
    ('7055', 'Fuel', '7050', 'not_deductible'),
    ('7060', 'Auto insurance', '7050', 'not_deductible'),
    ('7065', 'Service and parts', '7050', 'not_deductible'),
    ('7070', 'Rideshare, transit and parking', '7050', 'not_deductible'),
    ('7100', 'Bills & Utilities', '7000', 'not_deductible'),
    ('7105', 'Rent', '7100', 'not_deductible'),
    ('7110', 'Utilities', '7100', 'not_deductible'),
    ('7115', 'Internet and phone', '7100', 'not_deductible'),
    ('7150', 'Cash & ATM', '7000', 'not_deductible'),
    ('7200', 'Entertainment', '7000', 'not_deductible'),
    ('7205', 'Subscriptions and streaming', '7200', 'not_deductible'),
    ('7210', 'Movies and events', '7200', 'not_deductible'),
    ('7215', 'Games and hobbies', '7200', 'not_deductible'),
    ('7250', 'Food, Dining, & Alcohol', '7000', 'not_deductible'),
    ('7255', 'Groceries', '7250', 'not_deductible'),
    ('7260', 'Restaurants', '7250', 'not_deductible'),
    ('7265', 'Coffee shops', '7250', 'not_deductible'),
    ('7270', 'Alcohol and bars', '7250', 'not_deductible'),
    ('7300', 'Gifts & Donations', '7000', 'not_deductible'),
    ('7305', 'Gifts given', '7300', 'not_deductible'),
    ('7310', 'Non-deductible donations', '7300', 'not_deductible'),
    ('7350', 'Health & Fitness', '7000', 'not_deductible'),
    ('7355', 'Gym and fitness', '7350', 'not_deductible'),
    ('7400', 'Home', '7000', 'not_deductible'),
    ('7405', 'Maintenance and repairs', '7400', 'not_deductible'),
    ('7410', 'Homeowners or renters insurance', '7400', 'not_deductible'),
    ('7415', 'Household supplies', '7400', 'not_deductible'),
    ('7450', 'Misc.', '7000', 'not_deductible'),
    ('7455', 'Bank fees and charges', '7450', 'not_deductible'),
    ('7460', 'Childcare', '7450', 'not_deductible'),
    ('7465', 'Education', '7450', 'not_deductible'),
    ('7470', 'Life insurance', '7450', 'not_deductible'),
    ('7475', 'Pets', '7450', 'not_deductible'),
    ('7500', 'Personal Care', '7000', 'not_deductible'),
    ('7550', 'Shopping', '7000', 'not_deductible'),
    ('7555', 'Clothing', '7550', 'not_deductible'),
    ('7560', 'Electronics', '7550', 'not_deductible'),
    ('7600', 'Travel', '7000', 'not_deductible'),
    ('7605', 'Air travel', '7600', 'not_deductible'),
    ('7610', 'Lodging', '7600', 'not_deductible')
  ) AS v (n, nm, p, tag);--> statement-breakpoint

-- (2) Grants and policies (S5 table). PUBLIC holds nothing; no login role writes any system table.
REVOKE ALL ON public.tax_tag, public.chart_template, public.chart_template_account, public.chart_template_for_type, public.provider_category_map FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.tax_tag TO poly_app, poly_journal;--> statement-breakpoint
CREATE POLICY tax_tag_select ON public.tax_tag FOR SELECT TO poly_app, poly_journal USING (true);--> statement-breakpoint
GRANT SELECT ON public.chart_template, public.chart_template_account, public.chart_template_for_type TO poly_journal;--> statement-breakpoint
CREATE POLICY chart_template_select ON public.chart_template FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY chart_template_account_select ON public.chart_template_account FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY chart_template_for_type_select ON public.chart_template_for_type FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (id, system_key) ON public.entity_type TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_type_journal_select ON public.entity_type FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
-- S6, S9: poly_journal reads the three columns its walk needs and writes system_key; poly_app writes none of it (no INSERT column, no UPDATE).
GRANT SELECT (parent_id, system_key, tax_tag) ON public.ledger_account TO poly_journal;--> statement-breakpoint
GRANT INSERT (system_key) ON public.ledger_account TO poly_journal;--> statement-breakpoint
-- S8 (P3): no login role moves an account to another parent. poly_app keeps UPDATE (name).
REVOKE UPDATE (parent_id) ON public.ledger_account FROM poly_app;--> statement-breakpoint
-- The bank's category, on its own column (ruling §1, §7). Viewers read it with the table's other columns.
GRANT INSERT (provider_category) ON public.raw_transaction TO poly_app, poly_worker;--> statement-breakpoint

-- (3) ledger_account. The tag is now a foreign key to the system list; the number has a form; names carry the text class; indexes.
ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_tax_tag_fk FOREIGN KEY (tax_tag) REFERENCES public.tax_tag (code);--> statement-breakpoint
ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check
  CHECK (name !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]') NOT VALID;--> statement-breakpoint
-- One liability account per custodial (ruling §1, S10): the database closes the case lead's call (a) closes in the app.
CREATE UNIQUE INDEX ledger_account_custodial_liability_key ON public.ledger_account (custodial_account_id)
  WHERE class = 'liability' AND custodial_account_id IS NOT NULL;--> statement-breakpoint
-- Sibling names (Addendum 1 a): categories only. Custodial sub-accounts, which may share a name, are outside it.
CREATE UNIQUE INDEX ledger_account_category_name_key ON public.ledger_account (entity_id, parent_id, lower(name))
  WHERE tax_tag IS NOT NULL AND system_key IS NULL;--> statement-breakpoint

-- The parent lock (S8): a custodial sub-account and a tagged account keep their parent.
CREATE OR REPLACE FUNCTION app.refuse_custodial_reparent() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
      IF OLD.nature_class IS NOT NULL OR OLD.custodial_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'ledger account % is a custodian sub-account; its parent cannot change', OLD.id USING ERRCODE = '23514';
      END IF;
      IF OLD.tax_tag IS NOT NULL THEN
        RAISE EXCEPTION 'ledger account % carries a tax tag; its parent cannot change', OLD.id USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- The shape guard (ruling §4, S6, S7, S25, P5). SECURITY INVOKER on purpose: the poly_app branch is told by current_user, and a definer would
-- skip it (a catalog test pins prosecdef = false). Every parent it reads, it reads as the inserter; a parent it cannot see refuses the row.
CREATE FUNCTION app.ledger_account_shape() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_app boolean := (current_user = 'poly_app');
    v_msg constant text := 'new row violates row-level security policy for table "ledger_account"';
    v_pnum text;
    v_pkey text;
    v_gkey text;
    v_cur uuid;
    v_up uuid;
    v_key text;
    v_root text;
    v_i integer := 0;
    v_group text;
    v_n integer;
    v_p integer;
    v_ok boolean := false;
    v_type text;
  BEGIN
    IF NEW.parent_id IS NOT NULL THEN
      SELECT a.system_key, a.parent_id INTO v_pkey, v_up
        FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      IF NOT FOUND THEN
        IF v_app THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
        RAISE EXCEPTION 'ledger account % parent is not visible', NEW.id USING ERRCODE = '23514';
      END IF;
      -- The number is read only for the signed-in user's own insert: poly_journal holds no SELECT on it (P4).
      IF v_app THEN
        SELECT a.number INTO v_pnum FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      END IF;
      v_root := v_pkey;
      WHILE v_up IS NOT NULL LOOP
        v_i := v_i + 1;
        IF v_i > 12 THEN RAISE EXCEPTION 'ledger account % is nested too deep', NEW.id USING ERRCODE = '23514'; END IF;
        v_cur := v_up;
        SELECT a.system_key, a.parent_id INTO v_key, v_up
          FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = v_cur;
        IF NOT FOUND THEN
          IF v_app THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
          RAISE EXCEPTION 'ledger account % parent is not visible', NEW.id USING ERRCODE = '23514';
        END IF;
        IF v_i = 1 THEN v_gkey := v_key; END IF;
        v_root := v_key;
      END LOOP;
    END IF;

    -- What a signed-in user may add (Addendum 6): exactly three shapes, everything else is refused with the row policy's own text.
    --   (a) a custodial sub-account, (b) an other asset under the assets root, (c) a category under a group.
    IF v_app THEN
      IF NEW.system_key IS NOT NULL OR NEW.parent_id IS NULL OR v_pnum IS NULL THEN
        RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
      END IF;
      IF NEW.custodial_account_id IS NOT NULL THEN
        -- (a) the number is P-NNN under the parent; the parent is the nature parent, or the credit cards parent for a card's liability
        IF NEW.tax_tag IS NOT NULL THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
        IF NEW.class = 'asset' THEN
          v_ok := NEW.nature_class IS NOT NULL AND NEW.nature_class = v_pkey AND NEW.normal_side = 'debit';
        ELSIF NEW.class = 'liability' THEN
          SELECT c.account_type INTO v_type FROM public.custodial_account c WHERE c.entity_id = NEW.entity_id AND c.id = NEW.custodial_account_id;
          v_ok := NEW.nature_class IS NULL AND v_pkey = 'credit_cards' AND v_type = 'credit_card' AND NEW.normal_side = 'credit';
        END IF;
        v_ok := v_ok AND left(NEW.number, length(v_pnum) + 1) = v_pnum || '-' AND substr(NEW.number, length(v_pnum) + 2) ~ '^[0-9]{3}$';
      ELSIF NEW.class = 'asset' AND v_pkey = 'assets' THEN
        -- (b) an other asset: no nature, custodial or tag; 1000-NNN
        v_ok := NEW.nature_class IS NULL AND NEW.tax_tag IS NULL AND NEW.normal_side = 'debit'
          AND left(NEW.number, length(v_pnum) + 1) = v_pnum || '-' AND substr(NEW.number, length(v_pnum) + 2) ~ '^[0-9]{3}$';
      ELSE
        -- (c) a category
        IF NEW.class NOT IN ('income', 'expense') OR NEW.tax_tag IS NULL OR NEW.nature_class IS NOT NULL
           OR v_root IS NULL OR v_root NOT IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')
           OR NOT (v_pkey IS NULL OR v_pkey IN ('income', 'investment_expense', 'deductible_expense', 'living_expense'))
           OR (NEW.class = 'income') <> (v_root = 'income')
           OR NEW.normal_side <> (CASE WHEN NEW.class = 'income' THEN 'credit' ELSE 'debit' END) THEN
          RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
        END IF;
        -- The number form (Addendum 2): the level is read from the parent chain, never from the digits.
        IF v_pkey IN ('income', 'investment_expense', 'deductible_expense', 'living_expense') THEN
          IF v_pnum ~ '^[1-7][0-9]{3}$' AND NEW.number ~ '^[1-7][0-9]{3}$' THEN
            v_n := NEW.number::integer;
            v_p := v_pnum::integer;
            v_ok := v_n >= v_p + 50 AND v_n <= v_p + 950 AND (v_n - v_p) % 50 = 0;
          END IF;
        ELSIF v_gkey IN ('income', 'investment_expense', 'deductible_expense', 'living_expense') AND v_pnum ~ '^[1-7][0-9]{3}$' THEN
          IF NEW.number ~ '^[1-7][0-9]{3}$' THEN
            v_n := NEW.number::integer;
            v_p := v_pnum::integer;
            v_ok := v_n >= v_p + 1 AND v_n <= v_p + 49;
          END IF;
        END IF;
        IF NOT v_ok THEN
          v_ok := left(NEW.number, length(v_pnum) + 1) = v_pnum || '-' AND substr(NEW.number, length(v_pnum) + 2) ~ '^[0-9]{3}$';
        END IF;
      END IF;
      IF NOT coalesce(v_ok, false) THEN
        RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
      END IF;
    END IF;

    -- A tag is valid only inside its group (every inserter). For poly_app it runs after the shape allowlist, so a structural refusal is 42501 first.
    IF NEW.tax_tag IS NOT NULL THEN
      SELECT t.chart_group INTO v_group FROM public.tax_tag t WHERE t.code = NEW.tax_tag;
      IF NOT FOUND OR NEW.parent_id IS NULL OR v_root IS DISTINCT FROM v_group THEN
        RAISE EXCEPTION 'ledger account % tax tag % does not belong to its group', NEW.id, NEW.tax_tag USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_shape() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER ledger_account_30_shape BEFORE INSERT ON public.ledger_account
  FOR EACH ROW EXECUTE FUNCTION app.ledger_account_shape();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape;--> statement-breakpoint

-- (4) poly_journal's functions.
SET ROLE poly_journal;--> statement-breakpoint

-- Applies one template to an entity (ruling §5, S6, S20). One depth level per statement, so the shape guard finds each parent (a child listed
-- before its parent seeds correctly). A row whose system_key the entity already holds is skipped, which is what lets the migration run it over
-- the live entities. A parent outside the template is a base row, found by its system_key. An unknown template key raises.
CREATE FUNCTION app.apply_chart_template(p_entity uuid, p_template text) RETURNS void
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
    -- The ids are made here, so no parent has to be read back by number (poly_journal cannot read it). Depth counts inside the template.
    WITH RECURSIVE t AS (
      SELECT x.number, 0 AS depth FROM public.chart_template_account x
       WHERE x.template_key = p_template
         AND (x.parent_number IS NULL OR NOT EXISTS (SELECT 1 FROM public.chart_template_account y WHERE y.template_key = x.template_key AND y.number = x.parent_number))
      UNION ALL
      SELECT c.number, t.depth + 1 FROM public.chart_template_account c
        JOIN t ON c.template_key = p_template AND c.parent_number = t.number)
    SELECT pg_catalog.array_agg(t.number), pg_catalog.array_agg(t.depth), pg_catalog.array_agg(pg_catalog.gen_random_uuid())
      INTO v_nums, v_depths, v_ids FROM t;
    IF v_nums IS NULL THEN RETURN; END IF;
    SELECT pg_catalog.max(d) INTO v_max FROM pg_catalog.unnest(v_depths) AS d;
    FOR v_d IN 0 .. v_max LOOP
      INSERT INTO public.ledger_account (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag, system_key)
      SELECT m.id, p_entity, x.number, x.name,
             CASE WHEN x.parent_number IS NULL THEN NULL
                  ELSE coalesce(pm.id, (SELECT a.id FROM public.chart_template_account b
                                          JOIN public.ledger_account a ON a.entity_id = p_entity AND a.system_key = b.system_key
                                         WHERE b.template_key = 'base' AND b.number = x.parent_number)) END,
             x.class, x.normal_side, 'USD', x.nature_class, x.tax_tag, x.system_key
        FROM public.chart_template_account x
        JOIN ROWS FROM (pg_catalog.unnest(v_nums), pg_catalog.unnest(v_depths), pg_catalog.unnest(v_ids)) AS m (num, depth, id) ON m.num = x.number AND m.depth = v_d
        LEFT JOIN ROWS FROM (pg_catalog.unnest(v_nums), pg_catalog.unnest(v_ids)) AS pm (num, id) ON pm.num = x.parent_number
       WHERE x.template_key = p_template
         AND (x.system_key IS NULL OR NOT EXISTS (SELECT 1 FROM public.ledger_account e WHERE e.entity_id = p_entity AND e.system_key = x.system_key));
    END LOOP;
  END
  $fn$;--> statement-breakpoint

-- The trigger on entity (replaces 0036's body, same trigger): the base chart, then the template the entity's type maps to.
CREATE OR REPLACE FUNCTION app.seed_chart() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_template text;
  BEGIN
    PERFORM app.apply_chart_template(NEW.id, 'base');
    SELECT m.template_key INTO v_template
      FROM public.entity_type t JOIN public.chart_template_for_type m ON m.system_key = t.system_key
     WHERE t.id = NEW.type_id;
    PERFORM app.apply_chart_template(NEW.id, coalesce(v_template, 'bare'));
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.apply_chart_template(uuid, text) FROM PUBLIC;--> statement-breakpoint
-- The migration's backfill (step 5) calls it as poly_owner; the grant is revoked at the end of this file (S36).
GRANT EXECUTE ON FUNCTION app.apply_chart_template(uuid, text) TO poly_owner;--> statement-breakpoint

-- P1 (Addendum 2): a journal line posts to an account that takes postings. Reversals are exempt: journal_entry_30_mirror holds them to the
-- original's accounts (S24). An entry the trigger cannot find is not exempt.
CREATE FUNCTION app.journal_line_postable() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_key text;
    v_rev boolean;
  BEGIN
    SELECT a.system_key INTO v_key FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
    IF NOT FOUND OR v_key IS NULL OR v_key IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain') THEN
      RETURN NEW;
    END IF;
    SELECT e.reverses_entry_id IS NOT NULL INTO v_rev FROM public.journal_entry e WHERE e.id = NEW.entry_id AND e.entity_id = NEW.entity_id;
    IF FOUND AND v_rev THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal line posts to account %, which takes no postings', NEW.account_id USING ERRCODE = '23514';
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.journal_line_postable() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.journal_line_postable() TO poly_owner;--> statement-breakpoint

-- P1: an imported entry's non-custodial lines are on accounts of the ruling's §6 predicate. 0040's body, with one block added.
CREATE OR REPLACE FUNCTION app.check_import_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entry uuid;
    v_date date;
    v_source text;
    v_linked boolean;
    v_raw uuid;
    v_line uuid;
    v_acct uuid;
  BEGIN
    IF TG_TABLE_NAME = 'raw_transaction' THEN
      IF EXISTS (SELECT 1 FROM public.raw_transaction r WHERE r.id = NEW.id AND r.status = 'posted')
         AND NOT EXISTS (SELECT 1 FROM public.draft d WHERE d.raw_transaction_id = NEW.id AND d.entry_id IS NOT NULL) THEN
        RAISE EXCEPTION 'raw transaction % is posted without an entry', NEW.id USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;

    IF TG_TABLE_NAME = 'journal_entry' THEN
      v_entry := NEW.id;
    ELSE
      v_entry := NEW.entry_id;
    END IF;
    IF v_entry IS NULL THEN RETURN NULL; END IF;
    SELECT e.posting_date, e.source_ref INTO v_date, v_source FROM public.journal_entry e WHERE e.id = v_entry;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_linked := EXISTS (SELECT 1 FROM public.draft d WHERE d.entry_id = v_entry);
    IF NOT v_linked THEN
      IF v_source = 'import' THEN
        RAISE EXCEPTION 'journal entry % is linked to no draft', v_entry USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;
    IF v_source IS DISTINCT FROM 'import' THEN
      RAISE EXCEPTION 'journal entry % links drafts but is not marked imported', v_entry USING ERRCODE = '23514';
    END IF;

    SELECT r.id INTO v_raw
      FROM public.draft d
      JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
     WHERE d.entry_id = v_entry AND p.custodial_account_id IS NULL
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'raw transaction % has no custodial account', v_raw USING ERRCODE = '23514';
    END IF;
    -- A card's bank line is its liability account only when there is exactly one; with none, or two or more, none is chosen.
    SELECT r.id INTO v_raw
      FROM public.draft d
      JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN public.custodial_account c ON c.entity_id = p.entity_id AND c.id = p.custodial_account_id
     WHERE d.entry_id = v_entry AND c.account_type = 'credit_card'
       AND (SELECT count(*) FROM public.ledger_account a
             WHERE a.entity_id = p.entity_id AND a.custodial_account_id = p.custodial_account_id AND a.class = 'liability') <> 1
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'raw transaction % has no card account', v_raw USING ERRCODE = '23514';
    END IF;

    IF EXISTS (SELECT 1 FROM public.draft d
                 JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
                WHERE d.entry_id = v_entry AND r.posted_date IS DISTINCT FROM v_date) THEN
      RAISE EXCEPTION 'journal entry % date differs from its raw transactions', v_entry USING ERRCODE = '23514';
    END IF;

    -- One bank line per raw row (L4): per custodial, the lines on its locked account and the rows' amounts are the same multiset, currency
    -- and sign included. The locked account is a card's one liability account (checked above), or the cash account of a checking, savings or
    -- brokerage account; no other type has one, so its rows match nothing.
    IF EXISTS (
      WITH consumed AS (
        SELECT p.custodial_account_id AS custodial, r.currency, r.amount
          FROM public.draft d
          JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
          JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
         WHERE d.entry_id = v_entry
      ), locked AS (
        SELECT a.custodial_account_id AS custodial, a.id AS account
          FROM public.ledger_account a
          JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
         WHERE a.custodial_account_id IN (SELECT x.custodial FROM consumed x)
           AND ((c.account_type = 'credit_card' AND a.class = 'liability')
             OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
      ), booked AS (
        SELECT k.custodial, l.currency, l.native_amount AS amount
          FROM public.journal_line l JOIN locked k ON k.account = l.account_id
         WHERE l.entry_id = v_entry
      )
      (SELECT * FROM consumed EXCEPT ALL SELECT * FROM booked)
      UNION ALL
      (SELECT * FROM booked EXCEPT ALL SELECT * FROM consumed)
    ) THEN
      RAISE EXCEPTION 'journal entry % custodial leg does not match its raw transactions', v_entry USING ERRCODE = '23514';
    END IF;

    -- Ruling §3: a line on any custodial-linked account is the locked account of a custodial these rows touch. Anything else is a transfer
    -- that skips matching.
    IF EXISTS (
      SELECT 1 FROM public.journal_line l
        JOIN public.ledger_account a ON a.id = l.account_id
       WHERE l.entry_id = v_entry AND a.custodial_account_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.draft d
             JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
             JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
             JOIN public.custodial_account c ON c.entity_id = p.entity_id AND c.id = p.custodial_account_id
            WHERE d.entry_id = v_entry AND c.id = a.custodial_account_id
              AND ((c.account_type = 'credit_card' AND a.class = 'liability')
                OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash')))
    ) THEN
      RAISE EXCEPTION 'journal entry % posts to a custodial account its raw transactions do not touch', v_entry USING ERRCODE = '23514';
    END IF;

    -- POLY-65 P1 (ruling §6): every other line is on a category, or on Suspense or another plain asset.
    SELECT l.id, l.account_id INTO v_line, v_acct
      FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
     WHERE l.entry_id = v_entry AND a.custodial_account_id IS NULL
       AND NOT ((a.class IN ('income', 'expense') AND a.parent_id IS NOT NULL AND a.system_key IS NULL AND a.tax_tag IS NOT NULL)
             OR (a.class = 'asset' AND a.nature_class IS NULL AND a.parent_id IS NOT NULL AND (a.system_key IS NULL OR a.system_key = 'suspense')))
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'journal line posts to account %, which takes no postings', v_acct USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

CREATE TRIGGER journal_line_12_postable BEFORE INSERT ON public.journal_line
  FOR EACH ROW EXECUTE FUNCTION app.journal_line_postable();--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_12_postable;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.journal_line_postable() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (5) The renumbering of live rows (ruling §3). One DO block between FORCE off and FORCE on, nothing else in the window (S2). The owner has
-- no policy on either table, so FORCE comes off for this block only. No trigger is disabled: the shape guard, the lock and the write sequence
-- all still fire.
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_type NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.entity_write_seq NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  c_old constant text[] := ARRAY['1','11','12','13','14','15','19','2','21','3','31','4','41','42','5'];
  c_new constant text[] := ARRAY['1000','1100','1200','1300','1400','1500','1900','2000','2100','3000','3100','4000','4100','4200','7990'];
  v_bad bigint;
  v_e uuid;
  v_before jsonb;
  v_seq jsonb;
  v_n bigint;
BEGIN
  -- S3: every row, a purged entity's included. A number outside the map, or a suffix the new form refuses, stops the migration.
  SELECT count(*) INTO v_bad FROM public.ledger_account a
   WHERE a.number !~ '^[0-9]+(-[0-9]{3})*$' OR NOT (split_part(a.number, '-', 1) = ANY (c_old));
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'chart renumbering: % accounts hold a number outside the old chart (1, 11, 12, 13, 14, 15, 19, 2, 21, 3, 31, 4, 41, 42, 5, with 3-digit suffixes); fix them and migrate again', v_bad USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(jsonb_object_agg(q.id::text, q.n), '{}'::jsonb) INTO v_before FROM (
    SELECT e.id, count(a.id) AS n FROM public.entity e LEFT JOIN public.ledger_account a ON a.entity_id = e.id
     WHERE e.purged_at IS NULL GROUP BY e.id) q;
  SELECT coalesce(jsonb_object_agg(e.id::text, coalesce(s.seq, 0)), '{}'::jsonb) INTO v_seq
    FROM public.entity e LEFT JOIN app.entity_write_seq s ON s.entity_id = e.id WHERE e.purged_at IS NULL;

  -- One UPDATE: no new number equals an old one, so the unique check never sees a clash. The seeded rows get their system_key here.
  UPDATE public.ledger_account a SET
    number = c_new[array_position(c_old, split_part(a.number, '-', 1))] || substr(a.number, length(split_part(a.number, '-', 1)) + 1),
    system_key = CASE a.number WHEN '1' THEN 'assets' WHEN '11' THEN 'cash' WHEN '12' THEN 'fixed_income' WHEN '13' THEN 'marketable'
      WHEN '14' THEN 'alternative' WHEN '15' THEN 'cash_in_transit' WHEN '19' THEN 'suspense' WHEN '2' THEN 'liabilities'
      WHEN '21' THEN 'credit_cards' WHEN '3' THEN 'equity' WHEN '31' THEN 'opening_balance_equity' WHEN '4' THEN 'income'
      WHEN '41' THEN 'st_gain' WHEN '42' THEN 'lt_gain' WHEN '5' THEN 'legacy_expenses' ELSE NULL END;

  -- Q1-B: the 5000, 6000 and 7000 roots, for every live entity (apply skips what the entity already holds), then the person template.
  FOR v_e IN SELECT e.id FROM public.entity e WHERE e.purged_at IS NULL ORDER BY e.id LOOP
    PERFORM app.apply_chart_template(v_e, 'base');
    PERFORM app.apply_chart_template(v_e, coalesce(
      (SELECT m.template_key FROM public.entity e2 JOIN public.entity_type t ON t.id = e2.type_id
         JOIN public.chart_template_for_type m ON m.system_key = t.system_key WHERE e2.id = v_e), 'bare'));
  END LOOP;
  -- The old Expenses root becomes the legacy group under 7000, not postable (it holds a system_key). Its name is the design's.
  UPDATE public.ledger_account a SET name = 'Uncategorized expenses',
    parent_id = (SELECT r.id FROM public.ledger_account r WHERE r.entity_id = a.entity_id AND r.system_key = 'living_expense')
   WHERE a.system_key = 'legacy_expenses' AND a.parent_id IS NULL;

  ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_number_form_check
    CHECK (number ~ '^[1-7][0-9]{3}(-[0-9]{3})*$') NOT VALID;

  -- S4: the postcondition, over every live entity. Each check raises with its own message.
  SELECT count(*) INTO v_n FROM public.entity e
   WHERE e.purged_at IS NULL AND (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = e.id AND a.system_key IN
        ('assets','cash','fixed_income','marketable','alternative','cash_in_transit','suspense','liabilities','credit_cards','equity',
         'opening_balance_equity','income','st_gain','lt_gain','investment_expense','deductible_expense','living_expense')) <> 17;
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % live entities do not hold each base account exactly once', v_n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_n FROM public.entity e WHERE e.purged_at IS NULL
     AND (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = e.id AND a.system_key = 'legacy_expenses') > 1;
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % live entities hold more than one legacy expenses account', v_n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE a.system_key IS NOT NULL AND a.system_key NOT IN
        ('assets','cash','fixed_income','marketable','alternative','cash_in_transit','suspense','liabilities','credit_cards','equity',
         'opening_balance_equity','income','st_gain','lt_gain','investment_expense','deductible_expense','living_expense','legacy_expenses');
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % accounts hold a system_key outside the ruled set', v_n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE a.number !~ '^[1-7][0-9]{3}(-[0-9]{3})*$';
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % accounts fail the number form', v_n USING ERRCODE = 'P0001'; END IF;
  -- Every tagged account reaches a group root whose system_key is its tag's group, over the whole table.
  SELECT count(*) INTO v_n FROM public.ledger_account a JOIN public.tax_tag t ON t.code = a.tax_tag
   WHERE (WITH RECURSIVE up AS (SELECT p.id, p.parent_id, p.system_key FROM public.ledger_account p WHERE p.id = a.parent_id
                                UNION ALL SELECT p.id, p.parent_id, p.system_key FROM public.ledger_account p JOIN up ON p.id = up.parent_id)
          SELECT up.system_key FROM up WHERE up.parent_id IS NULL) IS DISTINCT FROM t.chart_group;
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % tagged accounts are outside their tag''s group', v_n USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_n FROM (SELECT a.custodial_account_id FROM public.ledger_account a
     WHERE a.class = 'liability' AND a.custodial_account_id IS NOT NULL GROUP BY a.custodial_account_id HAVING count(*) > 1) x;
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % custodials hold two liability accounts', v_n USING ERRCODE = 'P0001'; END IF;
  -- The count per entity: before, plus the three roots (Q1-B, the old 5 is kept), plus the type's template rows.
  SELECT count(*) INTO v_n FROM jsonb_each_text(v_before) AS b (entity_id, n)
   WHERE (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = b.entity_id::uuid) <>
         b.n::bigint + 3 + (SELECT count(*) FROM public.chart_template_account x
                      WHERE x.template_key = coalesce((SELECT m.template_key FROM public.entity e2 JOIN public.entity_type t ON t.id = e2.type_id
                              JOIN public.chart_template_for_type m ON m.system_key = t.system_key WHERE e2.id = b.entity_id::uuid), 'bare'));
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: % live entities hold an account count other than before plus the seeded rows', v_n USING ERRCODE = 'P0001'; END IF;
  -- entity_write_seq moved for every live entity (S35): greater than it was before the block, not merely above zero.
  SELECT count(*) INTO v_n FROM jsonb_each_text(v_seq) AS b (entity_id, seq)
   WHERE NOT EXISTS (SELECT 1 FROM app.entity_write_seq s WHERE s.entity_id = b.entity_id::uuid AND s.seq > b.seq::bigint);
  IF v_n > 0 THEN RAISE EXCEPTION 'chart renumbering: the write sequence did not move for % live entities', v_n USING ERRCODE = 'P0001'; END IF;
  ALTER TABLE public.ledger_account VALIDATE CONSTRAINT ledger_account_number_form_check;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.entity_write_seq FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (6) provider_category_map (ruling §1, Addendum 2, S19, S21). Born forced (step 8). Viewers read; managers write; the creator is stamped;
-- an entity holds at most 500 rows; a change moves the version.
GRANT SELECT, DELETE ON public.provider_category_map TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, provider, provider_category, account_id) ON public.provider_category_map TO poly_app;--> statement-breakpoint
GRANT UPDATE (account_id) ON public.provider_category_map TO poly_app;--> statement-breakpoint
CREATE POLICY provider_category_map_select ON public.provider_category_map FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY provider_category_map_insert ON public.provider_category_map FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY provider_category_map_update ON public.provider_category_map FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY provider_category_map_delete ON public.provider_category_map FOR DELETE TO poly_app USING (app.has_role(entity_id, 'manager'));--> statement-breakpoint
GRANT SELECT, DELETE ON public.provider_category_map TO poly_purge;--> statement-breakpoint
CREATE POLICY provider_category_map_purge_select ON public.provider_category_map FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY provider_category_map_purge_delete ON public.provider_category_map FOR DELETE TO poly_purge USING (true);--> statement-breakpoint

CREATE FUNCTION app.provider_category_map_stamp() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
    v_user uuid;
  BEGIN
    SELECT t.kind, t.user_id INTO v_kind, v_user
      FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'bank category mappings need a signed-in user' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('provider_category_map:' || NEW.entity_id::pg_catalog.text, 0));
    IF (SELECT pg_catalog.count(*) FROM public.provider_category_map m WHERE m.entity_id = NEW.entity_id) >= 500 THEN
      RAISE EXCEPTION 'bank category mapping limit reached' USING ERRCODE = '23514';
    END IF;
    NEW.created_by := v_user;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
CREATE FUNCTION app.provider_category_map_version() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    NEW.version := OLD.version + 1;
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.provider_category_map_stamp(), app.provider_category_map_version() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER provider_category_map_10_stamp BEFORE INSERT ON public.provider_category_map FOR EACH ROW EXECUTE FUNCTION app.provider_category_map_stamp();--> statement-breakpoint
CREATE TRIGGER provider_category_map_20_version BEFORE UPDATE ON public.provider_category_map FOR EACH ROW EXECUTE FUNCTION app.provider_category_map_version();--> statement-breakpoint
CREATE TRIGGER provider_category_map_91_no_truncate BEFORE TRUNCATE ON public.provider_category_map FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint

-- (7) The audit (S21): ids and the provider, never the bank's text. poly_govern writes it in the changing transaction.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_provider_category_map() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'provider_category.mapped',
              pg_catalog.jsonb_build_object('map_id', NEW.id, 'provider', NEW.provider, 'old_account_id', NULL, 'new_account_id', NEW.account_id));
    ELSIF TG_OP = 'UPDATE' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'provider_category.mapped',
              pg_catalog.jsonb_build_object('map_id', NEW.id, 'provider', NEW.provider, 'old_account_id', OLD.account_id, 'new_account_id', NEW.account_id));
    ELSE
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (OLD.entity_id, app.current_user_id(), v_actor, 'provider_category.cleared',
              pg_catalog.jsonb_build_object('map_id', OLD.id, 'provider', OLD.provider, 'old_account_id', OLD.account_id));
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
-- A category's creation and rename: only a signed-in user's own statement (trigger depth 1), so the seed and the migration write none.
CREATE FUNCTION app.audit_category_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    IF pg_catalog.pg_trigger_depth() <> 1 OR app.current_user_id() IS NULL THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'category.created',
              pg_catalog.jsonb_build_object('account_id', NEW.id, 'parent_id', NEW.parent_id, 'tax_tag', NEW.tax_tag));
    ELSE
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'category.renamed', pg_catalog.jsonb_build_object('account_id', NEW.id));
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_provider_category_map(), app.audit_category_change() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_provider_category_map(), app.audit_category_change() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER provider_category_map_50_audit AFTER INSERT OR UPDATE OR DELETE ON public.provider_category_map
  FOR EACH ROW EXECUTE FUNCTION app.audit_provider_category_map();--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_category_ins AFTER INSERT ON public.ledger_account
  FOR EACH ROW WHEN (NEW.tax_tag IS NOT NULL AND NEW.system_key IS NULL AND NEW.custodial_account_id IS NULL)
  EXECUTE FUNCTION app.audit_category_change();--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_category_upd AFTER UPDATE OF name ON public.ledger_account
  FOR EACH ROW WHEN (OLD.tax_tag IS NOT NULL AND OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL AND NEW.name IS DISTINCT FROM OLD.name)
  EXECUTE FUNCTION app.audit_category_change();--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_provider_category_map(), app.audit_category_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- The write sequence (0044): provider_category_map is an exported table.
SET ROLE poly_journal;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.bump_write_seq() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER provider_category_map_95_write_seq_ins AFTER INSERT ON public.provider_category_map REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_category_map_95_write_seq_upd AFTER UPDATE ON public.provider_category_map REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_category_map_95_write_seq_del AFTER DELETE ON public.provider_category_map REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.bump_write_seq() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
ALTER TABLE public.provider_category_map ENABLE ALWAYS TRIGGER provider_category_map_10_stamp, ENABLE ALWAYS TRIGGER provider_category_map_20_version,
  ENABLE ALWAYS TRIGGER provider_category_map_50_audit, ENABLE ALWAYS TRIGGER provider_category_map_91_no_truncate,
  ENABLE ALWAYS TRIGGER provider_category_map_95_write_seq_ins, ENABLE ALWAYS TRIGGER provider_category_map_95_write_seq_upd,
  ENABLE ALWAYS TRIGGER provider_category_map_95_write_seq_del;--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_50_audit_category_ins, ENABLE ALWAYS TRIGGER ledger_account_50_audit_category_upd;--> statement-breakpoint

-- (8) The new tables are forced, now that the owner has written the system data.
ALTER TABLE public.tax_tag FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.provider_category_map FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- The system tables refuse TRUNCATE like the rest of the chain (the RLS catalog probe asks for it).
CREATE TRIGGER tax_tag_91_no_truncate BEFORE TRUNCATE ON public.tax_tag FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER chart_template_91_no_truncate BEFORE TRUNCATE ON public.chart_template FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER chart_template_account_91_no_truncate BEFORE TRUNCATE ON public.chart_template_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER chart_template_for_type_91_no_truncate BEFORE TRUNCATE ON public.chart_template_for_type FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint

ALTER TABLE public.tax_tag ENABLE ALWAYS TRIGGER tax_tag_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.chart_template ENABLE ALWAYS TRIGGER chart_template_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.chart_template_account ENABLE ALWAYS TRIGGER chart_template_account_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type ENABLE ALWAYS TRIGGER chart_template_for_type_91_no_truncate;--> statement-breakpoint

-- S34: the proof that every table the window or the file touched is forced again.
DO $chk$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c
   WHERE c.oid IN ('public.ledger_account'::regclass, 'public.entity'::regclass, 'public.entity_type'::regclass, 'app.entity_write_seq'::regclass,
                   'public.tax_tag'::regclass, 'public.chart_template'::regclass, 'public.chart_template_account'::regclass,
                   'public.chart_template_for_type'::regclass, 'public.provider_category_map'::regclass)
     AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'chart rules: % tables are not forced', v_n USING ERRCODE = 'P0001';
  END IF;
END
$chk$;--> statement-breakpoint

-- S36: the backfill is done; the function is reachable through entity_91_seed_chart alone (the 0036 pattern for seed_chart).
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.apply_chart_template(uuid, text) FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern;
