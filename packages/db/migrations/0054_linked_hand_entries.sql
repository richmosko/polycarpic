-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-216 ruling §2, §3 and Addendum 1 (SC1 to SC3, SC6): the marked-entry CHECK, the import revokes, the opening balance on a locked account.
--
-- Does any statement here touch a row that already exists? No row is updated, deleted or validated. The CHECK is NOT VALID (no row is read or
-- rewritten); the revokes, policy drops and the five function replacements are catalog changes. The one data statement pair is the 3200 seed: it
-- INSERTs one chart_template_account row and one ledger_account row per live entity, and READS the live entities' accounts to refuse a collision
-- and to check its own postcondition. No backfill, no UPDATE, no DELETE.
--
-- Decided (POLY-216.md @ f81293c2): D1 = equity 3200, D2 = the adjustment's other line is 3200 or any account on the hand predicate. Built here:
-- the 3200 seed, the two key-list edits, L5 and A1, and 'adjustment' in every hand marker set.
-- A2 (decided, b426c70e): app.check_import_opening() and its trigger journal_entry_47_import_opening, item (8).
-- D7 (decided as drawn): with no raw row at all, an opening on a locked account is refused (F1's `v_feed IS NULL` term).
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) The CHECK (ruling §2, SC1). Never NULL: each branch is a non-NULL boolean. NOT VALID, so older unmarked rows stay and pg_restore
-- (which places a NOT VALID check after the data) loads a ledger that holds them. A CHECK fires in replica mode and DISABLE TRIGGER does not reach it.
ALTER TABLE public.journal_entry ADD CONSTRAINT journal_entry_marked
  CHECK (CASE WHEN reverses_entry_id IS NULL THEN source_ref IS NOT NULL AND source_ref IN ('import', 'manual', 'opening', 'adjustment') ELSE source_ref IS NULL END) NOT VALID;--> statement-breakpoint

-- (2) The import path (ruling §2, SC3): poly_app no longer writes bank rows. The worker's grants and policies are untouched; provider_connection
-- and provider_account stay (the link and map routes). Revoking a table INSERT revokes its column grants too.
REVOKE INSERT ON public.import_batch FROM poly_app;--> statement-breakpoint
REVOKE INSERT ON public.raw_transaction FROM poly_app;--> statement-breakpoint
REVOKE INSERT ON public.raw_transaction_payload FROM poly_app;--> statement-breakpoint
REVOKE INSERT (provider_category) ON public.raw_transaction FROM poly_app;--> statement-breakpoint
DROP POLICY import_batch_insert ON public.import_batch;--> statement-breakpoint
DROP POLICY raw_transaction_insert ON public.raw_transaction;--> statement-breakpoint
DROP POLICY raw_transaction_payload_insert ON public.raw_transaction_payload;--> statement-breakpoint

-- (3) Seed 3200 Reconciliation adjustments (ruling §3.3, SC13): one chart_template_account row in `base`, one ledger_account per live entity under its
-- `equity` account. The owner has no policy on these tables, so FORCE comes off for this block alone and goes back on in the next statements.
ALTER TABLE public.chart_template_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_taken bigint;
  v_live bigint;
  v_ok bigint;
BEGIN
  SELECT count(DISTINCT a.entity_id) INTO v_taken
    FROM public.ledger_account a JOIN public.entity e ON e.id = a.entity_id AND e.purged_at IS NULL WHERE a.number = '3200';
  IF v_taken <> 0 THEN
    RAISE EXCEPTION 'ledger account number 3200 is taken on % entities', v_taken USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, nature_class, tax_tag, system_key)
  VALUES ('base', '3200', 'Reconciliation adjustments', '3000', 'equity', 'credit', NULL, NULL, 'reconciliation_adjustments');
  INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency, system_key)
  SELECT e.id, '3200', 'Reconciliation adjustments', p.id, 'equity', 'credit', 'USD', 'reconciliation_adjustments'
    FROM public.entity e JOIN public.ledger_account p ON p.entity_id = e.id AND p.system_key = 'equity'
   WHERE e.purged_at IS NULL;
  SELECT count(*) INTO v_live FROM public.entity e WHERE e.purged_at IS NULL;
  SELECT count(*) INTO v_ok
    FROM public.entity e
    JOIN public.ledger_account r ON r.entity_id = e.id AND r.system_key = 'reconciliation_adjustments'
    JOIN public.ledger_account p ON p.entity_id = e.id AND p.id = r.parent_id AND p.system_key = 'equity'
   WHERE e.purged_at IS NULL AND r.number = '3200' AND r.class = 'equity' AND r.normal_side = 'credit'
     AND (SELECT count(*) FROM public.ledger_account x WHERE x.entity_id = e.id AND x.system_key = 'reconciliation_adjustments') = 1;
  IF v_ok <> v_live THEN
    RAISE EXCEPTION 'POLY-216: % of % live entities hold exactly one Reconciliation adjustments account', v_ok, v_live;
  END IF;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.entity FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (3b) The parent lock (ruling Addendum 2, seceng §12), 0050's body with one more refusal after the two it has: a system account and a root keep their
-- parent. Invoker, owned by poly_owner; trigger ledger_account_40_parent_lock (0036) is unchanged.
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
      IF OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL THEN
        RAISE EXCEPTION 'ledger account % is a system account; its parent cannot change', OLD.id USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- (4) app.ledger_account_shape(), 0052's body: R5's key list gains 'reconciliation_adjustments'. Nothing else changes. SECURITY INVOKER, owned by
-- poly_owner, so it is replaced before the role switch below.
CREATE OR REPLACE FUNCTION app.ledger_account_shape() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_app boolean := (current_user = 'poly_app');
    v_msg constant text := 'new row violates row-level security policy for table "ledger_account"';
    v_pnum text;
    v_pkey text;
    v_pcls text;
    v_pcust uuid;
    v_pnat text;
    v_pinactive timestamptz;
    v_gkey text;
    v_cur uuid;
    v_up uuid;
    v_key text;
    v_root text;
    v_legacy boolean := false;
    v_i integer := 0;
    v_group text;
    v_n integer;
    v_p integer;
    v_ok boolean := false;
    v_type text;
    v_groups constant text[] := ARRAY['income', 'investment_expense', 'deductible_expense', 'living_expense'];
  BEGIN
    IF NEW.parent_id IS NOT NULL THEN
      SELECT a.system_key, a.parent_id, a.class, a.custodial_account_id, a.nature_class, a.inactive_at
        INTO v_pkey, v_up, v_pcls, v_pcust, v_pnat, v_pinactive
        FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      IF NOT FOUND THEN
        IF v_app THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
        RAISE EXCEPTION 'ledger account % parent is not visible', NEW.id USING ERRCODE = '23514';
      END IF;
      -- The number is read only for the signed-in user's own insert.
      IF v_app THEN
        SELECT a.number INTO v_pnum FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      END IF;
      v_root := v_pkey;
      v_legacy := v_pkey = 'legacy_expenses';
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
        IF v_key = 'legacy_expenses' THEN v_legacy := true; END IF;
        v_root := v_key;
      END LOOP;

      -- R1, R2: the class follows the parent, the normal side follows the class.
      IF NEW.class <> v_pcls THEN
        RAISE EXCEPTION 'ledger account % class % differs from its parent''s class %', NEW.id, NEW.class, v_pcls USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.normal_side <> (CASE WHEN NEW.class IN ('asset', 'expense') THEN 'debit' ELSE 'credit' END) THEN
      RAISE EXCEPTION 'ledger account % normal side does not follow its class', NEW.id USING ERRCODE = '23514';
    END IF;

    IF NEW.parent_id IS NOT NULL THEN
      -- R3: an account of the chart's own making under a category group carries a tax tag.
      IF NEW.system_key IS NULL AND NEW.custodial_account_id IS NULL AND NEW.tax_tag IS NULL AND v_root = ANY (v_groups) THEN
        RAISE EXCEPTION 'ledger account % under a category group needs a tax tag', NEW.id USING ERRCODE = '23514';
      END IF;
      -- R5: nothing sits under a custodial sub-account or under an account the system posts to by key.
      IF v_pcust IS NOT NULL OR v_pkey IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments') THEN
        RAISE EXCEPTION 'ledger account % cannot sit under account %', NEW.id, NEW.parent_id USING ERRCODE = '23514';
      END IF;
      -- R6: the nature class follows the place in the chart; a nature parent carries its own key.
      IF NEW.system_key IS NOT NULL AND NEW.nature_class IS NOT NULL AND NEW.custodial_account_id IS NULL THEN
        IF NEW.nature_class IS DISTINCT FROM NEW.system_key THEN
          RAISE EXCEPTION 'ledger account % nature class does not match its place in the chart', NEW.id USING ERRCODE = '23514';
        END IF;
      ELSIF NEW.nature_class IS DISTINCT FROM v_pnat THEN
        RAISE EXCEPTION 'ledger account % nature class does not match its place in the chart', NEW.id USING ERRCODE = '23514';
      END IF;
    END IF;

    -- R4: a tag is valid only inside its group (and so outside the four groups none is).
    IF NEW.tax_tag IS NOT NULL THEN
      SELECT t.chart_group INTO v_group FROM public.tax_tag t WHERE t.code = NEW.tax_tag;
      IF NOT FOUND OR NEW.parent_id IS NULL OR v_root IS DISTINCT FROM v_group THEN
        RAISE EXCEPTION 'ledger account % tax tag % does not belong to its group', NEW.id, NEW.tax_tag USING ERRCODE = '23514';
      END IF;
    END IF;

    -- What a signed-in user may add (P1-P7). Everything refused here is refused with the row policy's own text.
    IF v_app THEN
      IF NEW.system_key IS NOT NULL OR NEW.parent_id IS NULL OR v_pnum IS NULL OR v_legacy OR v_pinactive IS NOT NULL
         OR NEW.currency <> 'USD' THEN
        RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
      END IF;
      IF NEW.custodial_account_id IS NOT NULL THEN
        -- P5: a custodial sub-account, shape (a) of POLY-65 Addendum 6 exactly: the nature parent, or the cards parent for a card's liability.
        IF NEW.tax_tag IS NOT NULL THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
        IF NEW.class = 'asset' THEN
          v_ok := NEW.nature_class IS NOT NULL AND NEW.nature_class = v_pkey AND NEW.normal_side = 'debit';
        ELSIF NEW.class = 'liability' THEN
          SELECT c.account_type INTO v_type FROM public.custodial_account c WHERE c.entity_id = NEW.entity_id AND c.id = NEW.custodial_account_id;
          v_ok := NEW.nature_class IS NULL AND v_pkey = 'credit_cards' AND v_type = 'credit_card' AND NEW.normal_side = 'credit';
        END IF;
        v_ok := v_ok AND left(NEW.number, length(v_pnum) + 1) = v_pnum || '-' AND substr(NEW.number, length(v_pnum) + 2) ~ '^[0-9]{3}$';
      ELSE
        -- P7: under the four groups the number forms of POLY-65 Addendum 2; everywhere else, and as their fallback, P-NNN.
        IF v_pkey = ANY (v_groups) THEN
          IF v_pnum ~ '^[1-7][0-9]{3}$' AND NEW.number ~ '^[1-7][0-9]{3}$' THEN
            v_n := NEW.number::integer;
            v_p := v_pnum::integer;
            v_ok := v_n >= v_p + 50 AND v_n <= v_p + 950 AND (v_n - v_p) % 50 = 0;
          END IF;
        ELSIF v_gkey = ANY (v_groups) AND v_pnum ~ '^[1-7][0-9]{3}$' THEN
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
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- (5) app.journal_line_postable(), 0052's body: the v_bad key list gains 'reconciliation_adjustments'. Nothing else changes.
CREATE OR REPLACE FUNCTION app.journal_line_postable() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_key text;
    v_class text;
    v_cust uuid;
    v_tag text;
    v_inactive timestamptz;
    v_root text;
    v_bad boolean;
    v_rev boolean;
  BEGIN
    SELECT a.system_key, a.class, a.custodial_account_id, a.tax_tag, a.inactive_at
      INTO v_key, v_class, v_cust, v_tag, v_inactive
      FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    v_bad := (v_key IS NOT NULL AND v_key NOT IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments'))
          OR v_inactive IS NOT NULL;
    IF NOT v_bad AND v_key IS NULL AND v_cust IS NULL AND v_tag IS NULL AND v_class IN ('income', 'expense') THEN
      WITH RECURSIVE up AS (
        SELECT a.id, a.parent_id, a.system_key FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id
        UNION ALL
        SELECT p.id, p.parent_id, p.system_key FROM public.ledger_account p JOIN up ON p.entity_id = NEW.entity_id AND p.id = up.parent_id
      )
      SELECT u.system_key INTO v_root FROM up u WHERE u.parent_id IS NULL;
      v_bad := coalesce(v_root IN ('income', 'investment_expense', 'deductible_expense', 'living_expense', 'legacy_expenses'), false);
    END IF;
    IF NOT v_bad THEN RETURN NEW; END IF;
    SELECT e.reverses_entry_id IS NOT NULL INTO v_rev FROM public.journal_entry e WHERE e.id = NEW.entry_id AND e.entity_id = NEW.entity_id;
    IF FOUND AND v_rev THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal line posts to account %, which takes no postings', NEW.account_id USING ERRCODE = '23514';
  END
  $fn$;--> statement-breakpoint

-- (6) The line guard, 0053's body. Changed: L4 also admits the locked account of a custodial account (ruling §3.6).
CREATE OR REPLACE FUNCTION app.check_manual_line() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_src text;
    v_rev uuid;
    v_cur text;
    v_n bigint;
    v_n3100 bigint;
    v_is3100 boolean;
    v_isother boolean;
    v_nlocked bigint;
    v_lock boolean;
    v_recon boolean;
    v_hand boolean;
  BEGIN
    SELECT e.source_ref, e.reverses_entry_id INTO v_src, v_rev
      FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.entry_id;
    IF NOT FOUND THEN RETURN NEW; END IF;

    -- L0: a marked entry is never a reversal.
    IF v_src IN ('manual', 'opening', 'adjustment') AND v_rev IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % is a reversal and carries a hand-entry marker', NEW.entry_id USING ERRCODE = '23514';
    END IF;

    -- L1: a reversal's line mirrors a line of its original.
    IF v_rev IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.journal_line o
                      WHERE o.entry_id = v_rev AND o.line_no = NEW.line_no AND o.account_id = NEW.account_id AND o.currency = NEW.currency
                        AND o.fx_rate IS NOT DISTINCT FROM NEW.fx_rate
                        AND o.native_amount = -NEW.native_amount AND o.base_amount = -NEW.base_amount) THEN
        RAISE EXCEPTION 'journal entry % does not mirror %', NEW.entry_id, v_rev USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;

    IF v_src IS NULL OR v_src NOT IN ('manual', 'opening', 'adjustment') THEN RETURN NEW; END IF;

    -- L2: the account's own currency, base equal to native, no rate.
    SELECT a.currency INTO v_cur FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
    IF FOUND AND (v_cur <> NEW.currency OR NEW.base_amount <> NEW.native_amount OR NEW.fx_rate IS NOT NULL) THEN
      RAISE EXCEPTION $m$journal entry % has a line outside its account's currency$m$, NEW.entry_id USING ERRCODE = '23514';
    END IF;

    IF v_src = 'manual' THEN
      -- L3: no account row on the hand predicate for this line (NOT EXISTS, so an account that cannot be read refuses).
      IF NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))) THEN
        RAISE EXCEPTION 'journal line posts to account %, which takes no postings', NEW.account_id USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;

    -- L5 (adjustment, ruling §3.6): two lines, one on a locked account and one on the entity's Reconciliation adjustments account or on the hand
    -- predicate (D2). This line is checked against the lines already on the entry (BEFORE INSERT: NEW is not among them).
    IF v_src = 'adjustment' THEN
      SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))))
        INTO v_n, v_nlocked
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entry_id = NEW.entry_id;
      SELECT EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))),
             (a.system_key = 'reconciliation_adjustments' AND a.class = 'equity'),
             (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))
        INTO v_lock, v_recon, v_hand
        FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
      -- An account that is not this entity's is not read here: the composite foreign key refuses it (23503) when the line lands.
      IF NOT FOUND THEN RETURN NEW; END IF;
      IF v_n >= 2 OR NOT (v_lock OR v_recon OR v_hand)
         OR (v_nlocked > 0 AND v_lock)
         OR (v_n > 0 AND v_nlocked = 0 AND NOT v_lock) THEN
        RAISE EXCEPTION 'journal entry % is not a reconciliation adjustment', NEW.entry_id USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;

    -- L4 (opening): two lines at most, one on Opening Balance Equity and one on an asset or liability account of the hand predicate,
    -- or on the locked account of a custodial account (the definition check_import_entry's `locked` CTE uses).
    SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ledger_account a
                                                     WHERE a.entity_id = l.entity_id AND a.id = l.account_id AND a.system_key = 'opening_balance_equity'))
      INTO v_n, v_n3100
      FROM public.journal_line l WHERE l.entry_id = NEW.entry_id;
    v_is3100 := EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id AND a.system_key = 'opening_balance_equity');
    v_isother := EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id
                            AND a.class IN ('asset', 'liability') AND ((a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))
                              OR EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                                            AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash')))));
    IF v_n >= 2 OR NOT (v_is3100 OR v_isother)
       OR (v_is3100 AND v_n3100 > 0) OR (v_isother AND v_n - v_n3100 > 0) THEN
      RAISE EXCEPTION 'journal entry % is not an opening balance', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- (7) The entry check, 0053's body. Changed: O1 also admits the locked account; F1 (new, opening) refuses an opening that is not before its feed.
CREATE OR REPLACE FUNCTION app.check_manual_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_osrc text;
    v_acct uuid;
    v_n bigint;
    v_n3100 bigint;
    v_other uuid;
    v_nlocked bigint;
    v_nother bigint;
    v_pos bigint;
    v_neg bigint;
    v_cust uuid;
    v_feed date;
    v_first date;
  BEGIN
    IF NEW.replaces_entry_id IS NOT NULL THEN
      SELECT o.source_ref INTO v_osrc FROM public.journal_entry o WHERE o.entity_id = NEW.entity_id AND o.id = NEW.replaces_entry_id;
      IF FOUND THEN
        -- S1: the two markers are equal when either is a hand marker.
        IF (v_osrc IN ('manual', 'opening', 'adjustment') OR NEW.source_ref IN ('manual', 'opening', 'adjustment')) AND NEW.source_ref IS DISTINCT FROM v_osrc THEN
          RAISE EXCEPTION 'journal entry % does not keep the source of the entry it replaces', NEW.id USING ERRCODE = '23514';
        END IF;
        -- R1: a hand entry is replaced only once it is reversed.
        IF v_osrc IN ('manual', 'opening', 'adjustment')
           AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = NEW.entity_id AND r.reverses_entry_id = NEW.replaces_entry_id) THEN
          RAISE EXCEPTION 'journal entry % replaces an entry that is not reversed', NEW.id USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    IF NEW.source_ref IS NULL OR NEW.source_ref NOT IN ('manual', 'opening', 'adjustment') THEN RETURN NULL; END IF;

    IF NEW.reverses_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % is a reversal and carries a hand-entry marker', NEW.id USING ERRCODE = '23514';
    END IF;
    -- D1
    IF NEW.posting_date > (pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date + 1 THEN
      RAISE EXCEPTION 'journal entry % is dated after today', NEW.id USING ERRCODE = '23514';
    END IF;
    -- C1
    IF EXISTS (SELECT 1 FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                WHERE l.entry_id = NEW.id AND (l.currency <> a.currency OR l.base_amount <> l.native_amount OR l.fx_rate IS NOT NULL)) THEN
      RAISE EXCEPTION $m$journal entry % has a line outside its account's currency$m$, NEW.id USING ERRCODE = '23514';
    END IF;

    IF NEW.source_ref = 'manual' THEN
      -- M1 (NOT EXISTS: an account the definer cannot read refuses).
      SELECT l.account_id INTO v_acct FROM public.journal_line l
       WHERE l.entry_id = NEW.id
         AND NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = l.entity_id AND a.id = l.account_id AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))))
       LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'journal line posts to account %, which takes no postings', v_acct USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;

    -- A1 (adjustment, ruling §3.7): exactly two lines, one on a locked account and one on Reconciliation adjustments or the hand predicate (D2),
    -- on opposite sides.
    IF NEW.source_ref = 'adjustment' THEN
      SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash')))),
             count(*) FILTER (WHERE (a.system_key = 'reconciliation_adjustments' AND a.class = 'equity') OR (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))),
             count(*) FILTER (WHERE l.native_amount > 0), count(*) FILTER (WHERE l.native_amount < 0)
        INTO v_n, v_nlocked, v_nother, v_pos, v_neg
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entry_id = NEW.id;
      IF v_n <> 2 OR v_nlocked <> 1 OR v_nother <> 1 OR v_pos <> 1 OR v_neg <> 1 THEN
        RAISE EXCEPTION 'journal entry % is not a reconciliation adjustment', NEW.id USING ERRCODE = '23514';
      END IF;
      -- F2 (architect-points §5, SC §15): not dated before the feed. The feed start is read exactly as F1 reads it below; no raw row refuses.
      SELECT a.custodial_account_id INTO v_cust
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entry_id = NEW.id AND EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))) LIMIT 1;
      SELECT min(r.posted_date) INTO v_feed
        FROM public.raw_transaction r JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
       WHERE p.entity_id = NEW.entity_id AND p.custodial_account_id = v_cust;
      IF v_feed IS NULL OR NEW.posting_date < v_feed THEN
        RAISE EXCEPTION $m$journal entry % is dated before its account's feed$m$, NEW.id USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;

    -- O1: exactly two lines, one on Opening Balance Equity, the other on an asset or liability account of the hand predicate
    -- or on a locked account.
    SELECT count(*), count(*) FILTER (WHERE a.system_key = 'opening_balance_equity'),
           max(l.account_id::text) FILTER (WHERE a.class IN ('asset', 'liability') AND ((a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))
                                              OR EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                                                            AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash')))))::uuid
      INTO v_n, v_n3100, v_other
      FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
     WHERE l.entry_id = NEW.id;
    IF v_n <> 2 OR v_n3100 <> 1 OR v_other IS NULL THEN
      RAISE EXCEPTION 'journal entry % is not an opening balance', NEW.id USING ERRCODE = '23514';
    END IF;
    -- F1 (opening on a locked account): dated strictly before its feed, and strictly before any live line already on it (SC2).
    -- Feed start: the earliest raw row, any status, of the provider accounts now linked to this account's custodial account.
    -- The second clause reads the account's own lines, so unlinking and relinking a provider account moves nothing.
    SELECT a.custodial_account_id INTO v_cust FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = v_other;
    IF v_cust IS NOT NULL THEN
      SELECT min(r.posted_date) INTO v_feed
        FROM public.raw_transaction r JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
       WHERE p.entity_id = NEW.entity_id AND p.custodial_account_id = v_cust;
      SELECT min(e.posting_date) INTO v_first
        FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
       WHERE l.entity_id = NEW.entity_id AND l.account_id = v_other AND e.id <> NEW.id
         AND e.reverses_entry_id IS NULL AND e.source_ref IS DISTINCT FROM 'opening'
         AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id);
      -- D7: no raw row yet means no feed start: refused.
      IF v_feed IS NULL OR NEW.posting_date >= v_feed OR (v_first IS NOT NULL AND NEW.posting_date >= v_first) THEN
        RAISE EXCEPTION 'ledger account % opening balance is not before its feed', v_other USING ERRCODE = '23514';
      END IF;
    END IF;
    -- O2: one live opening balance per account.
    IF EXISTS (SELECT 1 FROM public.journal_entry o JOIN public.journal_line l ON l.entry_id = o.id
                WHERE o.entity_id = NEW.entity_id AND o.id <> NEW.id AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL
                  AND l.account_id = v_other
                  AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = o.entity_id AND r.reverses_entry_id = o.id)) THEN
      RAISE EXCEPTION 'ledger account % already has an opening balance', v_other USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (8) A2 (ruling R8, §3.8): an `import` entry may not consume a raw row dated on or before the posting date of a live opening balance on that row's
-- custodial account's locked account. Deferred to commit, after the entry's drafts are linked. The entry insert holds the entity's counter lock to commit,
-- so this serialises with an opening that is being written. Reads under poly_journal's USING (true) policies (grants already held); no new grant.
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.check_import_opening() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_raw uuid;
  BEGIN
    IF NEW.source_ref IS DISTINCT FROM 'import' THEN RETURN NULL; END IF;
    SELECT r.id INTO v_raw
      FROM public.draft d
      JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
      JOIN public.custodial_account c ON c.entity_id = p.entity_id AND c.id = p.custodial_account_id
      JOIN public.ledger_account a ON a.entity_id = c.entity_id AND a.custodial_account_id = c.id
           AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
      JOIN public.journal_line l ON l.entity_id = a.entity_id AND l.account_id = a.id
      JOIN public.journal_entry o ON o.entity_id = l.entity_id AND o.id = l.entry_id AND o.source_ref = 'opening' AND o.reverses_entry_id IS NULL
     WHERE d.entity_id = NEW.entity_id AND d.entry_id = NEW.id AND r.posted_date <= o.posting_date
       AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = o.entity_id AND x.reverses_entry_id = o.id)
     ORDER BY r.posted_date, r.id
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION $m$raw transaction % is dated on or before its account's opening balance$m$, v_raw USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_import_opening() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.check_import_opening() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_47_import_opening AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_opening();--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_47_import_opening;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_import_opening() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- CREATE OR REPLACE keeps each function's ACL (EXECUTE for no login role), so no GRANT or REVOKE repeats here.
REVOKE CREATE ON SCHEMA app FROM poly_journal;
