-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-190 ruling §3 and §4 (reviews/POLY-190/ruling.md @ ca2ed45f0; security-conditions.md S6 to S8, S10): database rules. (1) C7, a line in
-- its account's currency for every source; (2) C9, no reactivation under an inactive account, and the insert path's parent re-read (S6); (3) C8,
-- no invisible character in an account name; (4) the postcondition counts; (5) the five sign-in and identity guards ENABLE ALWAYS. Each replaced
-- function is its latest body with only the ruled lines changed. Ends on poly_owner, with CREATE on app revoked.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint

-- (1) C7: check_manual_line, 0055's body with L2a added. Every non-reversal line is in its account's currency, whatever its source; a hand
-- source keeps L2 (base equal to native, no rate). Definer, owned by poly_journal; trigger journal_line_13_manual unchanged.
SET ROLE poly_journal;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.check_manual_line() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_src text;
    v_rev uuid;
    v_date date;
    v_cur text;
    v_n bigint;
    v_n3100 bigint;
    v_is3100 boolean;
    v_isother boolean;
    v_nlocked bigint;
    v_lock boolean;
    v_recon boolean;
    v_hand boolean;
    v_free boolean;
  BEGIN
    SELECT e.source_ref, e.reverses_entry_id, e.posting_date INTO v_src, v_rev, v_date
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

    -- L2a (POLY-190 C7): every non-reversal line, whatever its source, is in its account's currency. An import line may carry a rate later;
    -- only the currency is tied here. An account that is not this entity's is not read: the composite foreign key refuses it (23503).
    SELECT a.currency INTO v_cur FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
    IF FOUND AND v_cur <> NEW.currency THEN
      RAISE EXCEPTION $m$journal entry % has a line outside its account's currency$m$, NEW.entry_id USING ERRCODE = '23514';
    END IF;

    IF v_src IS NULL OR v_src NOT IN ('manual', 'opening', 'adjustment') THEN RETURN NEW; END IF;

    -- L2: the account's own currency, base equal to native, no rate.
    SELECT a.currency INTO v_cur FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id;
    IF FOUND AND (v_cur <> NEW.currency OR NEW.base_amount <> NEW.native_amount OR NEW.fx_rate IS NOT NULL) THEN
      RAISE EXCEPTION $m$journal entry % has a line outside its account's currency$m$, NEW.entry_id USING ERRCODE = '23514';
    END IF;

    IF v_src = 'manual' THEN
      -- L3: an account on the hand predicate, or an active locked account on a day no feed covers (NOT EXISTS, so an account that cannot be read refuses).
      IF NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable')))) THEN
        v_free := EXISTS (SELECT 1 FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                           WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id AND a.inactive_at IS NULL
                             AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash')));
        IF NOT v_free THEN
          RAISE EXCEPTION 'journal line posts to account %, which takes no postings', NEW.account_id USING ERRCODE = '23514';
        END IF;
        IF app.feed_start_at(NEW.entity_id, (SELECT a.custodial_account_id FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.account_id), v_date) IS NOT NULL THEN
          RAISE EXCEPTION 'journal line posts to account % on a day its feed covers', NEW.account_id USING ERRCODE = '23514';
        END IF;
      END IF;
      RETURN NEW;
    END IF;

    -- L5 (adjustment): two lines, one on a locked account and one on the entity's Reconciliation adjustments account or on the hand predicate (D2).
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

-- (2) C9: ledger_account_lifecycle, 0052's body with the counter lock moved to the top (it covers every transition) and the reactivation rule.
-- Definer, owned by poly_journal; trigger ledger_account_45_lifecycle unchanged.
CREATE OR REPLACE FUNCTION app.ledger_account_lifecycle() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_sum numeric;
    v_pinactive timestamptz;
  BEGIN
    IF NEW.inactive_at IS NOT DISTINCT FROM OLD.inactive_at THEN
      RETURN NEW;
    END IF;
    -- POLY-190 C9 (i): the counter lock serialises every transition with a posting and with every other transition in the entity (a parent
    -- going inactive against a child coming back, a move). Each read below is a separate statement, so it sees whatever committed while the
    -- lock was awaited.
    PERFORM 1 FROM public.entity_journal_counter c WHERE c.entity_id = OLD.entity_id FOR UPDATE;
    -- L4: a set value stays as it was.
    IF OLD.inactive_at IS NOT NULL AND NEW.inactive_at IS NOT NULL THEN
      NEW.inactive_at := OLD.inactive_at;
      RETURN NEW;
    END IF;
    -- L5 (POLY-190 C9 (ii)): a reactivation is refused while the account above it is inactive.
    IF NEW.inactive_at IS NULL THEN
      IF NEW.parent_id IS NOT NULL THEN
        SELECT p.inactive_at INTO v_pinactive FROM public.ledger_account p WHERE p.entity_id = OLD.entity_id AND p.id = NEW.parent_id;
        IF v_pinactive IS NOT NULL THEN
          RAISE EXCEPTION 'ledger account % is under an inactive account; it cannot be made active', OLD.id USING ERRCODE = '23514';
        END IF;
      END IF;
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
    -- L3: a balance-sheet account holds nothing. The counter lock (taken above) serialises this with a posting.
    IF OLD.class IN ('asset', 'liability', 'equity') THEN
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
SET ROLE poly_owner;--> statement-breakpoint

-- S6: ledger_account_shape, 0061's body with the signed-in user's share-locked re-read of the parent also reading inactive_at, so P-rule's
-- v_pinactive is the value that committed. SECURITY INVOKER, owned by poly_owner; trigger ledger_account_30_shape unchanged.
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
    v_pcontra boolean;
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
    v_upd boolean := (TG_OP = 'UPDATE');
    v_mv text;
    v_under boolean := false;
    v_w integer := 0;
    v_wc uuid;
  BEGIN
    -- POLY-212 §5: the UPDATE branch. A statement that changes none of the three columns leaves the row as it was (G3); any other change is the
    -- move writer's alone (app.move_ledger_account, owner poly_journal), and never of a system or custodial row.
    IF v_upd THEN
      IF NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id AND NEW.number IS NOT DISTINCT FROM OLD.number
         AND NEW.nature_class IS NOT DISTINCT FROM OLD.nature_class THEN
        RETURN NEW;
      END IF;
      IF current_user <> 'poly_journal' OR NEW.parent_id IS NULL THEN
        RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
      END IF;
      -- SC13: every row a move writes names that move. The moved row is the setting itself; any other row reaches it walking up from itself.
      v_mv := pg_catalog.current_setting('app.moved_account', true);
      IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
        v_under := NEW.id::text = v_mv;
      ELSE
        v_wc := NEW.id;
        WHILE v_wc IS NOT NULL AND v_w <= 13 LOOP
          IF v_wc::text = v_mv THEN v_under := true; EXIT; END IF;
          v_w := v_w + 1;
          SELECT a.parent_id INTO v_wc FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = v_wc;
          IF NOT FOUND THEN v_wc := NULL; END IF;
        END LOOP;
      END IF;
      IF v_mv IS NULL OR v_mv = '' OR NOT v_under THEN
        RAISE EXCEPTION 'ledger account % renumbered outside a move', NEW.id USING ERRCODE = '23514';
      END IF;
      IF OLD.system_key IS NOT NULL OR OLD.custodial_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'ledger account % is a system or custodial account; it cannot be moved', OLD.id USING ERRCODE = '23514';
      END IF;
      IF NEW.parent_id = NEW.id THEN
        RAISE EXCEPTION 'ledger account % cannot move under itself or an account beneath it', NEW.id USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.parent_id IS NOT NULL THEN
      SELECT a.system_key, a.parent_id, a.class, a.custodial_account_id, a.nature_class, a.inactive_at, a.contra
        INTO v_pkey, v_up, v_pcls, v_pcust, v_pnat, v_pinactive, v_pcontra
        FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      IF NOT FOUND THEN
        IF v_app THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
        RAISE EXCEPTION 'ledger account % parent is not visible', NEW.id USING ERRCODE = '23514';
      END IF;
      -- The number is read only for the signed-in user's own insert. The flag is re-read under a share lock, which waits on a concurrent
      -- contra change of the parent (ledger_account_46_contra), so R7 sees the flag that committed. POLY-190 S6: inactive_at is re-read
      -- under the same lock, so a deactivation that committed while it was awaited refuses the insert below.
      IF v_app THEN
        SELECT a.number, a.contra, a.inactive_at INTO v_pnum, v_pcontra, v_pinactive FROM public.ledger_account a
         WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id FOR SHARE;
      ELSIF v_upd THEN
        -- The move writer holds the parent locked; P7 reads its number through poly_journal's SELECT (number).
        SELECT a.number INTO v_pnum FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = NEW.parent_id;
      END IF;
      v_root := v_pkey;
      v_legacy := v_pkey = 'legacy_expenses';
      WHILE v_up IS NOT NULL LOOP
        v_i := v_i + 1;
        IF v_i > 12 THEN RAISE EXCEPTION 'ledger account % is nested too deep', NEW.id USING ERRCODE = '23514'; END IF;
        v_cur := v_up;
        IF v_upd THEN
          IF v_cur = NEW.id THEN
            RAISE EXCEPTION 'ledger account % cannot move under itself or an account beneath it', NEW.id USING ERRCODE = '23514';
          END IF;
        END IF;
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

      -- R1, R2: the class follows the parent, the normal side follows the class (flipped when contra).
      IF NEW.class <> v_pcls THEN
        RAISE EXCEPTION 'ledger account % class % differs from its parent''s class %', NEW.id, NEW.class, v_pcls USING ERRCODE = '23514';
      END IF;
      -- R7: under a contra account an account is contra too.
      IF v_pcontra AND NOT NEW.contra THEN
        RAISE EXCEPTION 'ledger account % is under a contra account and must be contra too', NEW.id USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.normal_side <> (CASE WHEN (NEW.class IN ('asset', 'expense')) <> NEW.contra THEN 'debit' ELSE 'credit' END) THEN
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

    -- R8: a custodial account is never contra, whoever inserts it.
    IF NEW.contra AND NEW.custodial_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'ledger account % is a custodial account and cannot be contra', NEW.id USING ERRCODE = '23514';
    END IF;

    -- POLY-212 §5: what the move writer may write. P2 and P4 answer with M4's text; P7 is a backstop on a plan fault, with its own text.
    IF v_upd THEN
      IF v_legacy OR (NEW.inactive_at IS NULL AND v_pinactive IS NOT NULL) THEN
        RAISE EXCEPTION 'ledger account % cannot move under account %', NEW.id, NEW.parent_id USING ERRCODE = '23514';
      END IF;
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
      IF NOT coalesce(v_ok, false) THEN
        v_ok := left(NEW.number, length(v_pnum) + 1) = v_pnum || '-' AND substr(NEW.number, length(v_pnum) + 2) ~ '^[0-9]{3}$';
      END IF;
      IF NOT coalesce(v_ok, false) THEN
        RAISE EXCEPTION 'ledger account % number % does not fit under account %', NEW.id, NEW.number, NEW.parent_id USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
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

-- (3) C8: the name class gains U+00AD, U+180E, U+200B, U+2060 and U+FEFF (written as escapes); ZWNJ and ZWJ stay allowed. Stored rows are counted in
-- (4) before the new constraint is validated. VALIDATE takes SHARE UPDATE EXCLUSIVE, which blocks no read or write.
ALTER TABLE public.ledger_account DROP CONSTRAINT ledger_account_name_text_check;--> statement-breakpoint
ALTER TABLE public.ledger_account ADD CONSTRAINT ledger_account_name_text_check
  CHECK (name !~ '[\x01-\x1f\x7f-\x9f\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]') NOT VALID;--> statement-breakpoint

-- (4) Postconditions (C7, C8, C9). The owner has no policy on these tables, so FORCE comes off for this block alone and goes back on in the
-- statements after it (S8). The block reads only, so no deferred trigger event is pending when FORCE returns. Each count raises unless it is 0.
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_entry NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_line NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  -- S8: a count read through a policy could read 0 by filtering. Each table is the current role's own, with FORCE off.
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c
   WHERE c.oid IN ('public.ledger_account'::regclass, 'public.journal_entry'::regclass, 'public.journal_line'::regclass)
     AND c.relowner = (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) AND NOT c.relforcerowsecurity;
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'POLY-190: the postcondition counts need the owner with FORCE off on all three tables (% of 3)', v_n;
  END IF;
  -- C7: no non-reversal line outside its account's currency.
  SELECT count(*) INTO v_n FROM public.journal_line l
    JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
   WHERE e.reverses_entry_id IS NULL AND a.currency <> l.currency;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'POLY-190: % journal lines are outside their account''s currency', v_n;
  END IF;
  -- C8: no stored name holds one of the five.
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE a.name ~ '[\u00ad\u180e\u200b\u2060\ufeff]';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'POLY-190: % account names hold an invisible character', v_n;
  END IF;
  ALTER TABLE public.ledger_account VALIDATE CONSTRAINT ledger_account_name_text_check;
  -- C9: no active account under an inactive one, so the chart needs no new state.
  SELECT count(*) INTO v_n FROM public.ledger_account a
    JOIN public.ledger_account p ON p.entity_id = a.entity_id AND p.id = a.parent_id
   WHERE a.inactive_at IS NULL AND p.inactive_at IS NOT NULL;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'POLY-190: % active accounts sit under an inactive account', v_n;
  END IF;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_entry FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_line FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (5) C10: the sign-in record and the identity marker refuse changes by the owner and a superuser too, in replica mode as well. ALWAYS also fires
-- on a logical subscriber's apply, where session_80 would write a second record; polycarpic replicates physically and applies nothing logically.
-- pg_restore creates triggers in post-data, so a restore does not fire them. The drill and the gate read them from infra/backup/always-triggers.txt.
ALTER TABLE app.sign_in_record ENABLE ALWAYS TRIGGER sign_in_record_05_refuse;--> statement-breakpoint
ALTER TABLE app.sign_in_record ENABLE ALWAYS TRIGGER sign_in_record_10_immutable;--> statement-breakpoint
ALTER TABLE app.sign_in_record ENABLE ALWAYS TRIGGER sign_in_record_no_truncate;--> statement-breakpoint
ALTER TABLE app.tx_identity ENABLE ALWAYS TRIGGER tx_identity_no_truncate;--> statement-breakpoint
ALTER TABLE public.session ENABLE ALWAYS TRIGGER session_80_sign_in_record;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
