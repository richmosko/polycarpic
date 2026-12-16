-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-212 ruling (reviews/POLY-212/ruling.md, frozen at 58b9e544 with Addenda 1 and 2 and the F-A fix; seceng-212-read.md SC1-SC14): Move
-- account. No column, no table, no new trigger. (1) grants and the update policy, (2) the shape guard's UPDATE branch, (3) the parent lock,
-- (4) the guard's events, (5) the plan, (6) the writer, (7) the audit. Ends on poly_owner, with CREATE on app revoked.
GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern;--> statement-breakpoint

-- (1) poly_journal moves an account through app.move_ledger_account alone. USING has no system filter, so a lock or an UPDATE never skips a system
-- row silently (MF1); WITH CHECK refuses a write to one with 42501. poly_app gains nothing: its UPDATE stays {name, inactive_at, contra}.
GRANT SELECT (number), UPDATE (parent_id, number, nature_class) ON public.ledger_account TO poly_journal;--> statement-breakpoint
CREATE POLICY ledger_account_journal_update ON public.ledger_account FOR UPDATE TO poly_journal
  USING (app.has_role(entity_id, 'manager'))
  WITH CHECK (system_key IS NULL AND custodial_account_id IS NULL AND app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- (2) app.ledger_account_shape(), 0059's body with the UPDATE branch of §5: a no-op returns at once (G3); otherwise only poly_journal, SC13 (the
-- move's own id, walking up from the row), never a system or custodial row, no cycle, R1-R8 as on an insert, P2 and P4 with M4's text, P7 as a backstop. Its INSERT path is unchanged.
-- SECURITY INVOKER, owned by poly_owner.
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
      -- contra change of the parent (ledger_account_46_contra), so R7 sees the flag that committed.
      IF v_app THEN
        SELECT a.number, a.contra INTO v_pnum, v_pcontra FROM public.ledger_account a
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

-- (3) The parent lock (F2, MF2): 0054's body without the nature-class test and the tax-tag branch. Every role is still refused a reparent of a
-- custodial row, a system row or a root, each with its text unchanged. Invoker, owned by poly_owner; trigger ledger_account_40_parent_lock unchanged.
CREATE OR REPLACE FUNCTION app.refuse_custodial_reparent() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
      IF OLD.custodial_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'ledger account % is a custodian sub-account; its parent cannot change', OLD.id USING ERRCODE = '23514';
      END IF;
      IF OLD.system_key IS NOT NULL OR OLD.parent_id IS NULL THEN
        RAISE EXCEPTION 'ledger account % is a system account; its parent cannot change', OLD.id USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- (4) The shape guard fires on the three columns a move writes, as well as on insert. Same name, so the drill's trigger list does not change.
DROP TRIGGER ledger_account_30_shape ON public.ledger_account;--> statement-breakpoint
CREATE TRIGGER ledger_account_30_shape BEFORE INSERT OR UPDATE OF parent_id, number, nature_class ON public.ledger_account
  FOR EACH ROW EXECUTE FUNCTION app.ledger_account_shape();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape;--> statement-breakpoint

-- (5) The plan (§4): the one implementation of a move's numbers. Invoker, STABLE, owned by poly_owner; the preview runs it as poly_app under RLS,
-- the writer as poly_journal. It takes no lock and reads no name. Every read names entity_id = p_entity. Order: the manager, the account, the
-- target, the count (too_many before any numbering), §3's checks, then the numbers.
CREATE FUNCTION app.ledger_account_move_plan(p_entity uuid, p_account uuid, p_parent uuid)
  RETURNS TABLE (id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)
  LANGUAGE plpgsql STABLE
  SET search_path = ''
  AS $fn$
  DECLARE
    v_msg constant text := 'new row violates row-level security policy for table "ledger_account"';
    v_groups constant text[] := ARRAY['income', 'investment_expense', 'deductible_expense', 'living_expense'];
    v_closed constant text[] := ARRAY['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments'];
    v_natures constant text[] := ARRAY['cash', 'fixed_income', 'marketable', 'alternative'];
    a record;
    t record;
    v_count integer;
    v_ids uuid[];
    v_depths integer[];
    v_parents uuid[];
    v_old text[];
    v_nat text[];
    v_kept boolean;
    v_new text[] := ARRAY[]::text[];
    v_all text[];
    v_up uuid;
    v_key text;
    v_root text;
    v_steps integer := 0;
    v_legacy boolean;
    v_group text;
    v_n text;
    v_i integer;
    v_j integer;
    v_pnum text;
    v_pid uuid;
    v_l1 boolean;
    v_l2 boolean;
    v_cands integer[];
    v_high integer;
    v_pick integer;
    v_top bigint;
  BEGIN
    IF NOT coalesce(app.has_role(p_entity, 'manager'), false) THEN
      RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
    END IF;
    SELECT x.id, x.number, x.parent_id, x.system_key, x.custodial_account_id, x.class, x.nature_class, x.inactive_at, x.contra, x.tax_tag INTO a
      FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = p_account;
    IF NOT FOUND THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    SELECT x.id, x.number, x.parent_id, x.system_key, x.custodial_account_id, x.class, x.nature_class, x.inactive_at, x.contra INTO t
      FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = p_parent;
    IF NOT FOUND THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;

    -- The count, the moved account included; the walk stops at the 501st row.
    WITH RECURSIVE s AS (
      SELECT x.id, 0 AS depth FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = p_account
      UNION ALL
      SELECT c.id, s.depth + 1 FROM public.ledger_account c JOIN s ON c.parent_id = s.id WHERE c.entity_id = p_entity AND s.depth < 13)
    SELECT count(*)::integer INTO v_count FROM (SELECT 1 FROM s LIMIT 501) q;
    IF v_count > 500 THEN
      RAISE EXCEPTION 'ledger account % moves more than 500 accounts', p_account USING ERRCODE = '23514';
    END IF;
    WITH RECURSIVE s AS (
      SELECT x.id, x.parent_id, x.number, x.nature_class, x.system_key, x.custodial_account_id, 0 AS depth
        FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = p_account
      UNION ALL
      SELECT c.id, c.parent_id, c.number, c.nature_class, c.system_key, c.custodial_account_id, s.depth + 1
        FROM public.ledger_account c JOIN s ON c.parent_id = s.id WHERE c.entity_id = p_entity AND s.depth < 13)
    SELECT array_agg(s.id ORDER BY s.depth, s.number COLLATE "C"), array_agg(s.depth ORDER BY s.depth, s.number COLLATE "C"),
           array_agg(s.parent_id ORDER BY s.depth, s.number COLLATE "C"), array_agg(s.number ORDER BY s.depth, s.number COLLATE "C"),
           array_agg(s.nature_class ORDER BY s.depth, s.number COLLATE "C"),
           coalesce(bool_or(s.system_key IS NOT NULL OR s.custodial_account_id IS NOT NULL), false)
      INTO v_ids, v_depths, v_parents, v_old, v_nat, v_kept
      FROM s;

    -- Where the target sits: its root, its depth below it, the key above it, and whether it is legacy_expenses or under it.
    v_legacy := t.system_key = 'legacy_expenses';
    v_root := t.system_key;
    v_up := t.parent_id;
    WHILE v_up IS NOT NULL LOOP
      v_steps := v_steps + 1;
      IF v_steps > 12 THEN RAISE EXCEPTION 'ledger account % would be nested too deep', p_account USING ERRCODE = '23514'; END IF;
      SELECT x.system_key, x.parent_id INTO v_key, v_up FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = v_up;
      IF NOT FOUND THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
      IF v_key = 'legacy_expenses' THEN v_legacy := true; END IF;
      v_root := v_key;
    END LOOP;

    -- §3, the first refusal wins.
    IF v_kept THEN   -- M1
      RAISE EXCEPTION 'ledger account % is a system or custodial account; it cannot be moved', p_account USING ERRCODE = '23514';
    END IF;
    IF a.parent_id IS NOT DISTINCT FROM p_parent THEN   -- M2
      RAISE EXCEPTION 'ledger account % is already under account %', p_account, p_parent USING ERRCODE = '23514';
    END IF;
    IF p_parent = ANY (v_ids) THEN   -- M3
      RAISE EXCEPTION 'ledger account % cannot move under itself or an account beneath it', p_account USING ERRCODE = '23514';
    END IF;
    IF t.custodial_account_id IS NOT NULL OR t.system_key = ANY (v_closed) OR v_legacy
       OR (a.inactive_at IS NULL AND t.inactive_at IS NOT NULL) THEN   -- M4
      RAISE EXCEPTION 'ledger account % cannot move under account %', p_account, p_parent USING ERRCODE = '23514';
    END IF;
    IF a.class <> t.class THEN   -- M5
      RAISE EXCEPTION 'ledger account % class % differs from its parent''s class %', p_account, a.class, t.class USING ERRCODE = '23514';
    END IF;
    IF a.tax_tag IS NOT NULL THEN   -- M6
      SELECT g.chart_group INTO v_group FROM public.tax_tag g WHERE g.code = a.tax_tag;
      IF v_root IS DISTINCT FROM v_group THEN
        RAISE EXCEPTION 'ledger account % tax tag % does not belong to its group', p_account, a.tax_tag USING ERRCODE = '23514';
      END IF;
    ELSIF v_root = ANY (v_groups) THEN
      RAISE EXCEPTION 'ledger account % under a category group needs a tax tag', p_account USING ERRCODE = '23514';
    END IF;
    IF t.contra AND NOT a.contra THEN   -- M7
      RAISE EXCEPTION 'ledger account % is under a contra account and must be contra too', p_account USING ERRCODE = '23514';
    END IF;

    -- The numbers (§4): the add's rules, each row under its new parent's new number; nothing in use and nothing given out is reused.
    v_n := CASE WHEN t.system_key = ANY (v_natures) THEN t.system_key ELSE t.nature_class END;
    v_all := ARRAY(SELECT x.number FROM public.ledger_account x WHERE x.entity_id = p_entity);
    FOR v_i IN 1 .. cardinality(v_ids) LOOP
      IF v_i = 1 THEN
        v_pnum := t.number;
        v_pid := p_parent;
        v_l1 := v_steps = 0 AND t.system_key = ANY (v_groups);
        v_l2 := v_steps = 1 AND t.system_key IS NULL AND v_root = ANY (v_groups);
      ELSE
        v_j := array_position(v_ids, v_parents[v_i]);
        v_pnum := v_new[v_j];
        v_pid := v_ids[v_j];
        v_l1 := false;
        v_l2 := v_j = 1 AND v_steps = 0 AND t.system_key = ANY (v_groups);
      END IF;
      v_pick := NULL;
      IF (v_l1 OR v_l2) AND v_pnum ~ '^[1-7][0-9]{3}$' THEN
        v_cands := CASE WHEN v_l1 THEN ARRAY(SELECT g FROM generate_series(v_pnum::integer + 50, v_pnum::integer + 950, 50) g)
                        ELSE ARRAY(SELECT g FROM generate_series(v_pnum::integer + 1, v_pnum::integer + 49) g) END;
        IF v_i = 1 THEN
          SELECT max(x.number::integer) INTO v_high FROM public.ledger_account x
           WHERE x.entity_id = p_entity AND x.parent_id = p_parent AND x.number ~ '^[1-7][0-9]{3}$'
             AND x.number::integer BETWEEN v_cands[1] AND v_cands[cardinality(v_cands)];
        ELSE
          SELECT max(v_new[k]::integer) INTO v_high FROM generate_subscripts(v_new, 1) k
           WHERE v_parents[k] = v_pid AND v_new[k] ~ '^[1-7][0-9]{3}$' AND v_new[k]::integer BETWEEN v_cands[1] AND v_cands[cardinality(v_cands)];
        END IF;
        SELECT min(c) INTO v_pick FROM unnest(v_cands) c WHERE c > coalesce(v_high, -1) AND NOT (c::text = ANY (v_all) OR c::text = ANY (v_new));
        IF v_pick IS NULL THEN
          SELECT min(c) INTO v_pick FROM unnest(v_cands) c WHERE NOT (c::text = ANY (v_all) OR c::text = ANY (v_new));
        END IF;
      END IF;
      IF v_pick IS NOT NULL THEN
        v_new := v_new || v_pick::text;
      ELSE
        IF length(v_pnum) > 16 THEN
          RAISE EXCEPTION 'ledger account % would be nested too deep', p_account USING ERRCODE = '23514';
        END IF;
        SELECT max(substring(n FROM length(v_pnum) + 2)::bigint) INTO v_top
          FROM unnest(v_all || v_new) n WHERE n ~ ('^' || v_pnum || '-[0-9]+$');
        IF coalesce(v_top, 0) + 1 > 999 THEN
          RAISE EXCEPTION 'ledger account % has no numbers left under account %', p_account, v_pid USING ERRCODE = '23514';
        END IF;
        v_new := v_new || (v_pnum || '-' || lpad((coalesce(v_top, 0) + 1)::text, 3, '0'));
      END IF;
    END LOOP;

    RETURN QUERY
      SELECT v_ids[k], v_depths[k], v_old[k], v_new[k], v_nat[k], v_n FROM generate_subscripts(v_ids, 1) k ORDER BY k;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_move_plan(uuid, uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.ledger_account_move_plan(uuid, uuid, uuid) TO poly_app, poly_journal;--> statement-breakpoint

-- (6) The writer (§2): the one path that moves an account. A definer owned by poly_journal; EXECUTE for poly_app alone. Every read and lock names
-- entity_id = p_entity, and each lock and UPDATE checks its count, so nothing is skipped silently (SC1, SC14).
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.move_ledger_account(p_entity uuid, p_account uuid, p_parent uuid, p_expect text[])
  RETURNS TABLE (id uuid, depth integer, from_number text, to_number text)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_msg constant text := 'new row violates row-level security policy for table "ledger_account"';
    v_n bigint;
    v_seen bigint;
    v_total integer := 1;
    v_level uuid[] := ARRAY[p_account];
    v_next uuid[];
    v_steps integer := 0;
    v_plan_ids uuid[];
    v_plan_depths integer[];
    v_plan_from text[];
    v_plan_to text[];
    v_plan_fnat text[];
    v_plan_tnat text[];
    v_k integer;
  BEGIN
    -- 1. The manager.
    IF NOT coalesce(app.has_role(p_entity, 'manager'), false) THEN
      RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501';
    END IF;
    -- 2. Read committed only: under a snapshot step 6 could miss a child committed after it (MF3).
    IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'ledger account move needs read committed' USING ERRCODE = '40001';
    END IF;
    -- 3. The counter, the entity's chart lock, first (MF4).
    PERFORM 1 FROM public.entity_journal_counter c WHERE c.entity_id = p_entity FOR UPDATE;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    -- 4. The account.
    PERFORM 1 FROM public.ledger_account a WHERE a.entity_id = p_entity AND a.id = p_account FOR UPDATE;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    -- 5. The target.
    PERFORM 1 FROM public.ledger_account a WHERE a.entity_id = p_entity AND a.id = p_parent FOR NO KEY UPDATE;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    -- 6. The subtree, one level at a time: read unlocked, then locked, and the counts must agree (SC14). Past 500 the walk stops (SC10).
    LOOP
      SELECT count(*) INTO v_seen FROM public.ledger_account a WHERE a.entity_id = p_entity AND a.parent_id = ANY (v_level);
      EXIT WHEN v_seen = 0;
      v_steps := v_steps + 1;
      IF v_steps > 12 THEN RAISE EXCEPTION 'ledger account % would be nested too deep', p_account USING ERRCODE = '23514'; END IF;
      IF v_total + v_seen > 500 THEN
        RAISE EXCEPTION 'ledger account % moves more than 500 accounts', p_account USING ERRCODE = '23514';
      END IF;
      v_next := ARRAY(SELECT a.id FROM public.ledger_account a WHERE a.entity_id = p_entity AND a.parent_id = ANY (v_level) FOR UPDATE);
      IF cardinality(v_next) <> v_seen THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
      v_total := v_total + cardinality(v_next);
      v_level := v_next;
    END LOOP;
    -- 7, 8. The checks and the numbers: the plan runs §3 in its order with the move's texts, then numbers every row.
    SELECT array_agg(p.id ORDER BY o), array_agg(p.depth ORDER BY o), array_agg(p.from_number ORDER BY o), array_agg(p.to_number ORDER BY o),
           array_agg(p.from_nature ORDER BY o), array_agg(p.to_nature ORDER BY o)
      INTO v_plan_ids, v_plan_depths, v_plan_from, v_plan_to, v_plan_fnat, v_plan_tnat
      FROM app.ledger_account_move_plan(p_entity, p_account, p_parent) WITH ORDINALITY AS p(id, depth, from_number, to_number, from_nature, to_nature, o);
    IF coalesce(cardinality(v_plan_ids), 0) <> v_total THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    IF p_expect IS NULL OR cardinality(p_expect) = 0 OR v_plan_to IS DISTINCT FROM p_expect THEN
      RAISE EXCEPTION 'ledger account % move preview is out of date', p_account USING ERRCODE = '23514';
    END IF;
    -- 9. Write from the top down; the renumbered rows name this move (SC13).
    PERFORM pg_catalog.set_config('app.moved_account', p_account::text, true);
    FOR v_k IN 1 .. cardinality(v_plan_ids) LOOP
      IF v_k = 1 THEN
        UPDATE public.ledger_account a SET parent_id = p_parent, number = v_plan_to[1], nature_class = v_plan_tnat[1]
         WHERE a.entity_id = p_entity AND a.id = p_account;
      ELSIF v_plan_to[v_k] IS DISTINCT FROM v_plan_from[v_k] OR v_plan_tnat[v_k] IS DISTINCT FROM v_plan_fnat[v_k] THEN
        UPDATE public.ledger_account a SET number = v_plan_to[v_k], nature_class = v_plan_tnat[v_k]
         WHERE a.entity_id = p_entity AND a.id = v_plan_ids[v_k];
      ELSE
        CONTINUE;
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n <> 1 THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
    END LOOP;
    PERFORM pg_catalog.set_config('app.moved_account', '', true);
    -- 10. The plan, as written.
    RETURN QUERY SELECT v_plan_ids[k], v_plan_depths[k], v_plan_from[k], v_plan_to[k] FROM generate_subscripts(v_plan_ids, 1) k ORDER BY k;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.move_ledger_account(uuid, uuid, uuid, text[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.move_ledger_account(uuid, uuid, uuid, text[]) TO poly_app;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (7) The audit (§8): 0059's body with account.moved and account.renumbered after its three branches. The trigger fires on the three columns too.
SET ROLE poly_govern;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.audit_account_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
    v_user uuid;
    v_moved text;
  BEGIN
    IF pg_catalog.pg_trigger_depth() <> 1 OR app.current_user_id() IS NULL THEN
      RETURN NULL;
    END IF;
    v_user := app.current_user_id();
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor, 'account.created',
              pg_catalog.jsonb_build_object('account_id', NEW.id, 'parent_id', NEW.parent_id, 'number', NEW.number,
                                            'class', NEW.class, 'tax_tag', NEW.tax_tag, 'contra', NEW.contra));
      RETURN NULL;
    END IF;
    IF TG_OP = 'DELETE' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (OLD.entity_id, v_user, v_actor, 'account.removed',
              pg_catalog.jsonb_build_object('account_id', OLD.id, 'parent_id', OLD.parent_id, 'number', OLD.number,
                                            'class', OLD.class, 'tax_tag', OLD.tax_tag));
      RETURN NULL;
    END IF;
    IF NEW.inactive_at IS DISTINCT FROM OLD.inactive_at THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor,
              CASE WHEN NEW.inactive_at IS NULL THEN 'account.reactivated' ELSE 'account.inactivated' END,
              pg_catalog.jsonb_build_object('account_id', NEW.id));
    END IF;
    IF NEW.contra IS DISTINCT FROM OLD.contra THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor, 'account.contra_changed',
              pg_catalog.jsonb_build_object('account_id', NEW.id, 'contra', NEW.contra));
    END IF;
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor, 'account.renamed', pg_catalog.jsonb_build_object('account_id', NEW.id));
    END IF;
    -- POLY-212 §8: a move writes account.moved for the moved account and account.renumbered for each row under it. No payload carries a name.
    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor, 'account.moved',
              pg_catalog.jsonb_build_object('account_id', NEW.id, 'from_parent_id', OLD.parent_id, 'to_parent_id', NEW.parent_id,
                                            'from_number', OLD.number, 'to_number', NEW.number,
                                            'from_nature', OLD.nature_class, 'to_nature', NEW.nature_class));
    ELSIF NEW.number IS DISTINCT FROM OLD.number OR NEW.nature_class IS DISTINCT FROM OLD.nature_class THEN
      v_moved := pg_catalog.current_setting('app.moved_account', true);
      IF v_moved IS NULL OR v_moved !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'ledger account % renumbered outside a move', NEW.id USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, v_user, v_actor, 'account.renumbered',
              pg_catalog.jsonb_build_object('account_id', NEW.id, 'moved_account_id', v_moved, 'from_number', OLD.number, 'to_number', NEW.number,
                                            'from_nature', OLD.nature_class, 'to_nature', NEW.nature_class));
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_account_change() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP TRIGGER ledger_account_50_audit_account_upd ON public.ledger_account;--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_account_upd AFTER UPDATE OF name, inactive_at, contra, parent_id, number, nature_class ON public.ledger_account
  FOR EACH ROW WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL
    AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at OR NEW.contra IS DISTINCT FROM OLD.contra
         OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.number IS DISTINCT FROM OLD.number OR NEW.nature_class IS DISTINCT FROM OLD.nature_class))
  EXECUTE FUNCTION app.audit_account_change();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_50_audit_account_upd;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_account_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern;
