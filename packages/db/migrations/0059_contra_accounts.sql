-- Custom SQL after the generated DDL. Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-215 ruling §2 (reviews/POLY-215/ruling.md @ 4292edf9; seceng-conditions.md @ f48c8a16 S1-S3): contra accounts. A stored flag; the
-- normal side is the class's side, flipped when the flag is set. (1) columns and the side CHECKs (generated), (2) grants, (3) the shape guard,
-- (4) the contra trigger, (5) the audit, (6) the template writer.
GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern;--> statement-breakpoint

-- (1) Columns and CHECKs. A CHECK binds INSERT and UPDATE for every role (POLY-216 §13); a live row off its class's side aborts the migration.
ALTER TABLE "chart_template_account" ADD COLUMN "contra" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "contra" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "chart_template_account" ADD CONSTRAINT "chart_template_account_side_check" CHECK ("chart_template_account"."normal_side" = CASE WHEN ("chart_template_account"."class" IN ('asset','expense')) <> "chart_template_account"."contra" THEN 'debit' ELSE 'credit' END);--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_side_check" CHECK ("ledger_account"."normal_side" = CASE WHEN ("ledger_account"."class" IN ('asset','expense')) <> "ledger_account"."contra" THEN 'debit' ELSE 'credit' END);--> statement-breakpoint

-- (2) Grants. The template writer inserts the flag; the shape guard (run as poly_journal on apply) and the contra trigger read the parent's.
-- No role is granted UPDATE (normal_side): the contra trigger sets it, and column privilege is checked on the statement's SET list.
GRANT INSERT (contra), UPDATE (contra) ON public.ledger_account TO poly_app;--> statement-breakpoint
GRANT INSERT (contra), SELECT (contra) ON public.ledger_account TO poly_journal;--> statement-breakpoint

-- (3) app.ledger_account_shape(), 0054's body with R2 reading the flag, R7 (under a contra account, contra) and R8 (a custodial account is never
-- contra, every inserter). SECURITY INVOKER, owned by poly_owner, so it is replaced before the role switch below.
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
  BEGIN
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

-- (4) The contra change (ruling §2.5): only while the account is unused, has no sub-account and sits under no contra account. A definer owned by
-- poly_journal; every query names OLD.entity_id. It sets normal_side itself, so poly_app holds no UPDATE on that column.
SET ROLE poly_journal;--> statement-breakpoint
CREATE FUNCTION app.ledger_account_contra() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_pcontra boolean;
  BEGIN
    -- C0
    IF NEW.contra IS NOT DISTINCT FROM OLD.contra THEN
      RETURN NEW;
    END IF;
    -- C1
    IF OLD.system_key IS NOT NULL OR OLD.custodial_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'ledger account % is a system or custodial account; it cannot change to or from contra', OLD.id USING ERRCODE = '23514';
    END IF;
    -- C2
    IF OLD.parent_id IS NOT NULL THEN
      SELECT a.contra INTO v_pcontra FROM public.ledger_account a WHERE a.entity_id = OLD.entity_id AND a.id = OLD.parent_id;
      IF v_pcontra THEN
        RAISE EXCEPTION 'ledger account % is under a contra account; it cannot change to or from contra', OLD.id USING ERRCODE = '23514';
      END IF;
    END IF;
    -- C3: inactive sub-accounts count.
    IF EXISTS (SELECT 1 FROM public.ledger_account c WHERE c.entity_id = OLD.entity_id AND c.parent_id = OLD.id) THEN
      RAISE EXCEPTION 'ledger account % has sub-accounts; it cannot change to or from contra', OLD.id USING ERRCODE = '23514';
    END IF;
    -- C4: as ledger_account_lifecycle L3, the counter lock serialises this with a posting; the line read is a separate statement, so it sees
    -- whatever committed while the lock was awaited. Reversals and reversed lines count.
    PERFORM 1 FROM public.entity_journal_counter c WHERE c.entity_id = OLD.entity_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.journal_line l WHERE l.entity_id = OLD.entity_id AND l.account_id = OLD.id) THEN
      RAISE EXCEPTION 'ledger account % has entries; it cannot change to or from contra', OLD.id USING ERRCODE = '23514';
    END IF;
    -- C5
    NEW.normal_side := CASE WHEN (OLD.class IN ('asset', 'expense')) <> NEW.contra THEN 'debit' ELSE 'credit' END;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_contra() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.ledger_account_contra() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER ledger_account_46_contra BEFORE UPDATE OF contra ON public.ledger_account
  FOR EACH ROW EXECUTE FUNCTION app.ledger_account_contra();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_46_contra;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.ledger_account_contra() FROM poly_owner;--> statement-breakpoint

-- (5) The audit (ruling §2.6, seceng S1): one audit_event row for each attribute that changed, in the order inactive, contra, name.
-- account.created carries the flag.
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
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_account_change() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP TRIGGER ledger_account_50_audit_account_upd ON public.ledger_account;--> statement-breakpoint
CREATE TRIGGER ledger_account_50_audit_account_upd AFTER UPDATE OF name, inactive_at, contra ON public.ledger_account
  FOR EACH ROW WHEN (OLD.system_key IS NULL AND OLD.custodial_account_id IS NULL
    AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.inactive_at IS DISTINCT FROM OLD.inactive_at OR NEW.contra IS DISTINCT FROM OLD.contra))
  EXECUTE FUNCTION app.audit_account_change();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_50_audit_account_upd;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_account_change() FROM poly_owner;--> statement-breakpoint

-- (6) The template writer (ruling §2.7): 0050's body with the flag copied from the template row. Owner poly_journal, grants unchanged.
SET ROLE poly_journal;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.apply_chart_template(p_entity uuid, p_template text) RETURNS void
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
      INSERT INTO public.ledger_account (id, entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag, system_key, contra)
      SELECT m.id, p_entity, x.number, x.name,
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
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern;
