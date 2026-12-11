-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-211 ruling §3 and Addendum 1 (SC1 to SC5): the hand-entry rules. Two definers owned by poly_journal:
--   app.check_manual_line()  BEFORE INSERT on journal_line (journal_line_13_manual): L0 to L4, so an early SET CONSTRAINTS cannot move them.
--   app.check_manual_entry() deferred AFTER INSERT on journal_entry (journal_entry_45_manual): S1, R1, L0, D1, C1, M1, O1, O2 at commit.
-- No statement here reads or changes an existing row: no backfill, no validation, no UPDATE. Both triggers fire on INSERT only.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
-- C1 reads the account's currency (SC5): this column and nothing wider.
GRANT SELECT (currency) ON public.ledger_account TO poly_journal;--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint

-- The line guard. Every raise is 23514.
CREATE FUNCTION app.check_manual_line() RETURNS trigger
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
  BEGIN
    SELECT e.source_ref, e.reverses_entry_id INTO v_src, v_rev
      FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.entry_id;
    IF NOT FOUND THEN RETURN NEW; END IF;

    -- L0: a marked entry is never a reversal.
    IF v_src IN ('manual', 'opening') AND v_rev IS NOT NULL THEN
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

    IF v_src IS NULL OR v_src NOT IN ('manual', 'opening') THEN RETURN NEW; END IF;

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

    -- L4 (opening): two lines at most, one on Opening Balance Equity and one on an asset or liability account of the hand predicate.
    SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ledger_account a
                                                     WHERE a.entity_id = l.entity_id AND a.id = l.account_id AND a.system_key = 'opening_balance_equity'))
      INTO v_n, v_n3100
      FROM public.journal_line l WHERE l.entry_id = NEW.entry_id;
    v_is3100 := EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id AND a.system_key = 'opening_balance_equity');
    v_isother := EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id
                            AND a.class IN ('asset', 'liability') AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))));
    IF v_n >= 2 OR NOT (v_is3100 OR v_isother)
       OR (v_is3100 AND v_n3100 > 0) OR (v_isother AND v_n - v_n3100 > 0) THEN
      RAISE EXCEPTION 'journal entry % is not an opening balance', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_manual_line() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.check_manual_line() TO poly_owner;--> statement-breakpoint

-- The entry check, at commit.
CREATE FUNCTION app.check_manual_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_osrc text;
    v_acct uuid;
    v_n bigint;
    v_n3100 bigint;
    v_other uuid;
  BEGIN
    IF NEW.replaces_entry_id IS NOT NULL THEN
      SELECT o.source_ref INTO v_osrc FROM public.journal_entry o WHERE o.entity_id = NEW.entity_id AND o.id = NEW.replaces_entry_id;
      IF FOUND THEN
        -- S1: the two markers are equal when either is a hand marker.
        IF (v_osrc IN ('manual', 'opening') OR NEW.source_ref IN ('manual', 'opening')) AND NEW.source_ref IS DISTINCT FROM v_osrc THEN
          RAISE EXCEPTION 'journal entry % does not keep the source of the entry it replaces', NEW.id USING ERRCODE = '23514';
        END IF;
        -- R1: a hand entry is replaced only once it is reversed.
        IF v_osrc IN ('manual', 'opening')
           AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = NEW.entity_id AND r.reverses_entry_id = NEW.replaces_entry_id) THEN
          RAISE EXCEPTION 'journal entry % replaces an entry that is not reversed', NEW.id USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    IF NEW.source_ref IS NULL OR NEW.source_ref NOT IN ('manual', 'opening') THEN RETURN NULL; END IF;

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

    -- O1: exactly two lines, one on Opening Balance Equity, the other on an asset or liability account of the hand predicate.
    SELECT count(*), count(*) FILTER (WHERE a.system_key = 'opening_balance_equity'),
           max(l.account_id::text) FILTER (WHERE a.class IN ('asset', 'liability') AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))))::uuid
      INTO v_n, v_n3100, v_other
      FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
     WHERE l.entry_id = NEW.id;
    IF v_n <> 2 OR v_n3100 <> 1 OR v_other IS NULL THEN
      RAISE EXCEPTION 'journal entry % is not an opening balance', NEW.id USING ERRCODE = '23514';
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
REVOKE EXECUTE ON FUNCTION app.check_manual_entry() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.check_manual_entry() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- journal_line_13_manual sorts after _12_postable and before _15_chain_guard. Both are ALWAYS: replica mode does not skip them.
CREATE TRIGGER journal_line_13_manual BEFORE INSERT ON public.journal_line
  FOR EACH ROW EXECUTE FUNCTION app.check_manual_line();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_45_manual AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_manual_entry();--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_13_manual;--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_45_manual;--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_manual_line() FROM poly_owner;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_manual_entry() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
