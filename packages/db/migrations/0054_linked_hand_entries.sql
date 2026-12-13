-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-216 ruling §2, §3 and Addendum 1 (SC1 to SC3, SC6): the marked-entry CHECK, the import revokes, the opening balance on a locked account.
--
-- Does any statement here touch a row that already exists? No. The CHECK is NOT VALID (no row is read or rewritten, and none is validated);
-- the revokes and policy drops are catalog changes; the two function replacements change no row. No backfill, no UPDATE, no DELETE.
--
-- HELD for the Principal's picks (ruling §9), each marked `[HELD:...]` below at the place it slots in:
--   D1  the 3200 seed block and the two key-list edits (ledger_account_shape R5, journal_line_postable v_bad)
--   D2  the offset clause of L5 and A1 (the hand predicate as the second line)
--   --  L5 (check_manual_line) and A1 (check_manual_entry) and the 'adjustment' member of every hand marker set (L0, L2, S1, R1, D1, C1)
--   A2  app.check_import_opening() and its trigger journal_entry_47_import_opening
--   D7  one OR term in F1 (`v_feed IS NULL`): written as the ruling recommends; deleting it is the whole of the alternative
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

-- [HELD:D1] (3) the 3200 Reconciliation adjustments seed goes here, as poly_owner, in a NO FORCE ROW LEVEL SECURITY block (0052's pattern),
-- FORCE back on in the next statement. Ruling §3.3. Nothing in this file depends on it yet.

GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- [HELD:D1] (4) CREATE OR REPLACE app.ledger_account_shape() (0052:19) and (5) app.journal_line_postable() (0052:289): one key added to a list each.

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
  BEGIN
    SELECT e.source_ref, e.reverses_entry_id INTO v_src, v_rev
      FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.entry_id;
    IF NOT FOUND THEN RETURN NEW; END IF;

    -- L0: a marked entry is never a reversal. [HELD:adjustment] the set gains 'adjustment'.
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

    -- [HELD:adjustment] the set gains 'adjustment'.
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

    -- [HELD:L5] the adjustment branch (ruling §3.6) goes here, before L4.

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
    v_cust uuid;
    v_feed date;
    v_first date;
  BEGIN
    IF NEW.replaces_entry_id IS NOT NULL THEN
      SELECT o.source_ref INTO v_osrc FROM public.journal_entry o WHERE o.entity_id = NEW.entity_id AND o.id = NEW.replaces_entry_id;
      IF FOUND THEN
        -- S1: the two markers are equal when either is a hand marker. [HELD:adjustment] both sets gain 'adjustment'.
        IF (v_osrc IN ('manual', 'opening') OR NEW.source_ref IN ('manual', 'opening')) AND NEW.source_ref IS DISTINCT FROM v_osrc THEN
          RAISE EXCEPTION 'journal entry % does not keep the source of the entry it replaces', NEW.id USING ERRCODE = '23514';
        END IF;
        -- R1: a hand entry is replaced only once it is reversed. [HELD:adjustment]
        IF v_osrc IN ('manual', 'opening')
           AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = NEW.entity_id AND r.reverses_entry_id = NEW.replaces_entry_id) THEN
          RAISE EXCEPTION 'journal entry % replaces an entry that is not reversed', NEW.id USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    -- [HELD:adjustment] the set gains 'adjustment'.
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

    -- [HELD:A1] the adjustment branch (ruling §3.7) goes here, before O1.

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
      -- [HELD:D7] `v_feed IS NULL OR` is D7's recommendation (no import yet: refused). Alternative: drop that term.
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

-- [HELD:A2] (8) app.check_import_opening() and journal_entry_47_import_opening go here (owner poly_journal, ENABLE ALWAYS, no EXECUTE for a login role).

-- CREATE OR REPLACE keeps each function's ACL (EXECUTE for no login role), so no GRANT or REVOKE repeats here.
REVOKE CREATE ON SCHEMA app FROM poly_journal;
