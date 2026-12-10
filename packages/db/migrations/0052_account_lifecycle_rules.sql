-- POLY-210 ruling §1-§5, §8: accounts anywhere. The shape guard is rewritten (integrity rules for every inserter, a few signed-in-user rules),
-- the sibling-name index widens, and (below) the postable rule, inactive, remove and audit follow.

GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern;--> statement-breakpoint

-- (1) poly_journal reads what the guard and the lifecycle trigger read.
GRANT SELECT (inactive_at) ON public.ledger_account TO poly_journal;--> statement-breakpoint
-- Only poly_app writes the column, and only through the ledger_account_45_lifecycle trigger (K3.1).
GRANT UPDATE (inactive_at) ON public.ledger_account TO poly_app;--> statement-breakpoint

-- (2) Sibling names (Q7): every non-system, non-custodial account, whatever its class. The old index is a subset of the new one, so a clash
-- in live data fails this migration and rolls it back.
DROP INDEX public.ledger_account_category_name_key;--> statement-breakpoint
CREATE UNIQUE INDEX ledger_account_sibling_name_key ON public.ledger_account (entity_id, parent_id, lower(name))
  WHERE system_key IS NULL AND custodial_account_id IS NULL;--> statement-breakpoint

-- (3) The shape guard. SECURITY INVOKER on purpose (a catalog test pins prosecdef = false): the poly_app branch is told by current_user.
-- R1-R6 hold for every inserter, each 23514; P1-P7 are the signed-in user's own and refuse with the row policy's text, 42501.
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
      IF v_pcust IS NOT NULL OR v_pkey IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain') THEN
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

-- (4) The postable rule (ruling §3): one predicate, written in postableAccounts, in P1 of check_import_entry and in journal_line_12_postable.
SET ROLE poly_journal;--> statement-breakpoint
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

    -- POLY-210 §3: every other line is on the one postable predicate (reads.ts postableAccounts, journal_line_12_postable).
    SELECT l.id, l.account_id INTO v_line, v_acct
      FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
     WHERE l.entry_id = v_entry AND a.custodial_account_id IS NULL
       AND NOT (a.parent_id IS NOT NULL AND a.inactive_at IS NULL
             AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL)
               OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))))
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'journal line posts to account %, which takes no postings', v_acct USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint--> statement-breakpoint

-- journal_line_12_postable, widened (K2.1): a non-reversal line is also refused on an inactive account and on an untagged account of the chart's own
-- making under a category group or the legacy group. One message, today's. Reversals stay exempt for every refusal.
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
    v_bad := (v_key IS NOT NULL AND v_key NOT IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain'))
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
SET ROLE poly_owner;--> statement-breakpoint

-- Postcondition (K2.4): no untagged account of the chart's own making under a category group or the legacy group. The owner has no policy on the
-- table, so FORCE comes off for this block alone and goes back on in the next statement.
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_bad bigint;
BEGIN
  WITH RECURSIVE down AS (
    SELECT a.id, a.entity_id FROM public.ledger_account a
     WHERE a.parent_id IS NULL AND a.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense', 'legacy_expenses')
    UNION ALL
    SELECT c.id, c.entity_id FROM public.ledger_account c JOIN down d ON c.entity_id = d.entity_id AND c.parent_id = d.id
  )
  SELECT count(*) INTO v_bad FROM public.ledger_account a JOIN down d ON d.entity_id = a.entity_id AND d.id = a.id
   WHERE a.system_key IS NULL AND a.custodial_account_id IS NULL AND a.tax_tag IS NULL AND a.class IN ('income', 'expense');
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'POLY-210: % untagged accounts sit under a category group', v_bad;
  END IF;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (5) Inactive (ruling §4): one trigger holds every rule. A definer owned by poly_journal, which reads every account and line.
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.ledger_account_lifecycle() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_sum numeric;
  BEGIN
    IF NEW.inactive_at IS NOT DISTINCT FROM OLD.inactive_at THEN
      RETURN NEW;
    END IF;
    -- L4: a set value stays as it was; a reactivation clears it with no condition.
    IF OLD.inactive_at IS NOT NULL AND NEW.inactive_at IS NOT NULL THEN
      NEW.inactive_at := OLD.inactive_at;
      RETURN NEW;
    END IF;
    IF NEW.inactive_at IS NULL THEN
      RETURN NEW;
    END IF;
    -- L1: the books and the custodial own those accounts' lives.
    IF OLD.system_key IS NOT NULL OR OLD.custodial_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'ledger account % is a system or custodial account; it cannot be made inactive', OLD.id USING ERRCODE = '23514';
    END IF;
    -- L2: children go inactive first.
    IF EXISTS (SELECT 1 FROM public.ledger_account c WHERE c.entity_id = OLD.entity_id AND c.parent_id = OLD.id AND c.inactive_at IS NULL) THEN
      RAISE EXCEPTION 'ledger account % has active sub-accounts; it cannot be made inactive', OLD.id USING ERRCODE = '23514';
    END IF;
    -- L3: a balance-sheet account holds nothing. The counter lock serialises this with a posting; the sum is a separate statement, so it sees
    -- whatever committed while the lock was awaited.
    IF OLD.class IN ('asset', 'liability', 'equity') THEN
      PERFORM 1 FROM public.entity_journal_counter c WHERE c.entity_id = OLD.entity_id FOR UPDATE;
      WITH RECURSIVE down AS (
        SELECT a.id FROM public.ledger_account a WHERE a.entity_id = OLD.entity_id AND a.id = OLD.id
        UNION ALL
        SELECT c.id FROM public.ledger_account c JOIN down d ON c.entity_id = OLD.entity_id AND c.parent_id = d.id
      )
      SELECT coalesce(sum(l.base_amount), 0) INTO v_sum FROM public.journal_line l
       WHERE l.entity_id = OLD.entity_id AND l.account_id IN (SELECT d.id FROM down d);
      IF v_sum <> 0 THEN
        RAISE EXCEPTION 'ledger account % holds a balance; it cannot be made inactive', OLD.id USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW.inactive_at := statement_timestamp();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_lifecycle() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.ledger_account_lifecycle() TO poly_owner;--> statement-breakpoint

-- (6) Remove (ruling §5): the one DELETE path on ledger_account. poly_app holds no DELETE; this definer deletes an account that is neither a system
-- nor a custodial account, and any reference makes the DELETE fail 23503 through the existing foreign keys.
SET ROLE poly_owner;--> statement-breakpoint
GRANT DELETE ON public.ledger_account TO poly_journal;--> statement-breakpoint
CREATE POLICY ledger_account_journal_delete ON public.ledger_account FOR DELETE TO poly_journal
  USING (system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.remove_ledger_account(p_entity uuid, p_account uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_n bigint;
    v_kept boolean;
  BEGIN
    IF NOT app.has_role(p_entity, 'manager') THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "ledger_account"' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.ledger_account a
     WHERE a.entity_id = p_entity AND a.id = p_account AND a.system_key IS NULL AND a.custodial_account_id IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      SELECT a.system_key IS NOT NULL OR a.custodial_account_id IS NOT NULL INTO v_kept
        FROM public.ledger_account a WHERE a.entity_id = p_entity AND a.id = p_account;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'new row violates row-level security policy for table "ledger_account"' USING ERRCODE = '42501';
      END IF;
      RAISE EXCEPTION 'ledger account % is a system or custodial account; it cannot be removed', p_account USING ERRCODE = '23514';
    END IF;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.remove_ledger_account(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.remove_ledger_account(uuid, uuid) TO poly_app;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- The append-only guards let poly_journal's DELETE of an account through, and only that (K6.1): no system_key, no custodial, and a manager.
CREATE OR REPLACE FUNCTION app.refuse_journal_statement() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'DELETE' AND current_user = 'poly_purge' THEN RETURN NULL; END IF;
    IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'ledger_account' AND current_user = 'poly_journal' THEN RETURN NULL; END IF;
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'entity_journal_counter' AND current_user = 'poly_journal' THEN RETURN NULL; END IF;
    RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.refuse_journal_row() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      -- Nested on purpose: poly_journal holds no SELECT on entity, so the purge test must not be evaluated for it.
      IF current_user = 'poly_purge' THEN
        IF EXISTS (SELECT 1 FROM public.entity e WHERE e.id = OLD.entity_id AND e.purged_at IS NOT NULL) THEN
          RETURN OLD;
        END IF;
      END IF;
      -- Nested on purpose: OLD has no system_key on any other table, and has_role is for poly_journal alone.
      IF TG_TABLE_NAME = 'ledger_account' THEN
        IF current_user = 'poly_journal' THEN
          IF OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL AND app.has_role(OLD.entity_id, 'manager') THEN
            RETURN OLD;
          END IF;
        END IF;
      END IF;
      RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
    END IF;
    IF TG_TABLE_NAME = 'entity_journal_counter' AND current_user = 'poly_journal' THEN
      -- 0042's body, unchanged: the seed of a counter that predates the chain, then last_number and the head moving by one together.
      IF OLD.head_hash IS NULL THEN
        IF NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.last_number IS DISTINCT FROM OLD.last_number
           OR NEW.head_number IS DISTINCT FROM OLD.head_number
           OR NEW.head_hash IS DISTINCT FROM pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send(OLD.entity_id)) THEN
          RAISE EXCEPTION 'journal chain seed is fixed' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.entity_id IS DISTINCT FROM OLD.entity_id
         OR (NEW.last_number IS DISTINCT FROM OLD.last_number AND NEW.last_number IS DISTINCT FROM OLD.last_number + 1) THEN
        RAISE EXCEPTION 'journal counter moves by one' USING ERRCODE = '42501';
      END IF;
      IF NEW.head_number IS DISTINCT FROM OLD.head_number AND NEW.head_number IS DISTINCT FROM OLD.head_number + 1 THEN
        RAISE EXCEPTION 'journal chain head moves by one' USING ERRCODE = '42501';
      END IF;
      IF (NEW.head_hash IS DISTINCT FROM OLD.head_hash) <> (NEW.head_number IS DISTINCT FROM OLD.head_number) THEN
        RAISE EXCEPTION 'journal chain head hash moves with its number' USING ERRCODE = '42501';
      END IF;
      IF NEW.head_number > NEW.last_number THEN
        RAISE EXCEPTION 'journal chain head is past the last number' USING ERRCODE = '42501';
      END IF;
      IF (NEW.last_number IS DISTINCT FROM OLD.last_number) = (NEW.head_number IS DISTINCT FROM OLD.head_number) THEN
        RAISE EXCEPTION 'journal counter moves by one' USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint

CREATE TRIGGER ledger_account_45_lifecycle BEFORE UPDATE OF inactive_at ON public.ledger_account
  FOR EACH ROW EXECUTE FUNCTION app.ledger_account_lifecycle();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_45_lifecycle;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_lifecycle() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (7) The audit (K8): one family for every account of the chart's own making. Written by poly_govern in the changing transaction, at trigger
-- depth 1 and for a signed-in user only, so the seed, the migration and the purge write none. Ids, parent, number, class and tag; no name.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_account_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
    v_kind text;
    v_row public.ledger_account;
  BEGIN
    IF pg_catalog.pg_trigger_depth() <> 1 OR app.current_user_id() IS NULL THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' THEN
      v_kind := 'account.created'; v_row := NEW;
    ELSIF TG_OP = 'DELETE' THEN
      v_kind := 'account.removed'; v_row := OLD;
    ELSIF NEW.inactive_at IS DISTINCT FROM OLD.inactive_at THEN
      v_kind := CASE WHEN NEW.inactive_at IS NULL THEN 'account.reactivated' ELSE 'account.inactivated' END; v_row := NEW;
    ELSE
      v_kind := 'account.renamed'; v_row := NEW;
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (v_row.entity_id, app.current_user_id(), v_actor, v_kind,
            CASE WHEN v_kind IN ('account.created', 'account.removed')
                 THEN pg_catalog.jsonb_build_object('account_id', v_row.id, 'parent_id', v_row.parent_id, 'number', v_row.number,
                                                    'class', v_row.class, 'tax_tag', v_row.tax_tag)
                 ELSE pg_catalog.jsonb_build_object('account_id', v_row.id) END);
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_account_change() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_account_change() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP TRIGGER ledger_account_50_audit_category_ins ON public.ledger_account;--> statement-breakpoint
DROP TRIGGER ledger_account_50_audit_category_upd ON public.ledger_account;--> statement-breakpoint
DROP FUNCTION app.audit_category_change();--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_account_ins AFTER INSERT ON public.ledger_account
  FOR EACH ROW WHEN (NEW.system_key IS NULL AND NEW.custodial_account_id IS NULL)
  EXECUTE FUNCTION app.audit_account_change();--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_account_upd AFTER UPDATE OF name, inactive_at ON public.ledger_account
  FOR EACH ROW WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL
    AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at))
  EXECUTE FUNCTION app.audit_account_change();--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_account_del AFTER DELETE ON public.ledger_account
  FOR EACH ROW WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL)
  EXECUTE FUNCTION app.audit_account_change();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_50_audit_account_ins, ENABLE ALWAYS TRIGGER ledger_account_50_audit_account_upd,
  ENABLE ALWAYS TRIGGER ledger_account_50_audit_account_del;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_account_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern;
