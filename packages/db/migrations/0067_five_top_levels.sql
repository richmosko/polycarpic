-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-243 (reviews/POLY-243/ruling.md K1-K12, §2 steps 0-6, Addendum 1; security-ruling.md SC1-SC16): five top levels. A new Expenses root
-- (5000, system_key 'expenses') takes the three expense groups under it; the investment group moves 5000 -> 5010. One transaction: a failure
-- anywhere leaves the database as it was. (0) read access, (1) preconditions and the snapshot, (2) system data, (3) the three bodies, (4) the
-- data, (5) postconditions, (6) FORCE back on and proven. Every check raises `0067 <check>: <what> (<count>)`. Ends on poly_owner.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint

-- (0) Step 0: the owner has no policy on these tables, so FORCE comes off until step 6. ACCESS EXCLUSIVE on each is held to commit.
ALTER TABLE public.ledger_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_type NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.tax_tag NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_line NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_journal_counter NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.audit_event NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- (1) Step 1: the snapshot tables and the preconditions. The working tables live in app and are dropped before the migration ends (a session's
-- temp schema belongs to the first role that uses it, so poly_journal's probe could not share it with the owner's snapshot).
CREATE TABLE app.p0067_ent (entity_id uuid PRIMARY KEY);--> statement-breakpoint
CREATE TABLE app.p0067_acct (
  id uuid PRIMARY KEY, entity_id uuid NOT NULL, number text NOT NULL, parent_id uuid, name text NOT NULL, tax_tag text, class text NOT NULL,
  system_key text, normal_side text NOT NULL, contra boolean NOT NULL, currency text NOT NULL, nature_class text, custodial_account_id uuid,
  inactive boolean NOT NULL, amount numeric NOT NULL, lines bigint NOT NULL);--> statement-breakpoint
CREATE TABLE app.p0067_head (entity_id uuid PRIMARY KEY, head_number bigint, head_hash bytea);--> statement-breakpoint
CREATE TABLE app.p0067_trig (n integer NOT NULL);--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  IF current_user <> 'poly_owner' THEN
    RAISE EXCEPTION '0067 P0: the migration runs as poly_owner, not % (1)', current_user;
  END IF;
  -- Step 0's proof: a count read through a policy could read 0 by filtering. Each table is the current role's own, with FORCE off.
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c
   WHERE c.oid IN ('public.ledger_account'::regclass, 'public.entity'::regclass, 'public.entity_type'::regclass, 'public.tax_tag'::regclass,
                   'public.chart_template'::regclass, 'public.chart_template_account'::regclass, 'public.chart_template_for_type'::regclass,
                   'public.journal_line'::regclass, 'public.entity_journal_counter'::regclass, 'public.audit_event'::regclass)
     AND c.relowner = (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) AND NOT c.relforcerowsecurity;
  IF v_n <> 10 THEN
    RAISE EXCEPTION '0067 P0: the checks need the owner with FORCE off on all ten tables (% of 10)', v_n;
  END IF;

  INSERT INTO app.p0067_ent (entity_id) SELECT e.id FROM public.entity e WHERE e.purged_at IS NULL;

  -- SC16: no account of a purged (or missing) entity, so P1 and P5 over live entities reach every row.
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE NOT EXISTS (SELECT 1 FROM app.p0067_ent x WHERE x.entity_id = a.entity_id);
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC16: accounts of an entity that is not live; its purge is incomplete (%)', v_n;
  END IF;
  -- P1: each live entity holds each expense group exactly once, as a root, and no Expenses row.
  SELECT count(*) INTO v_n FROM app.p0067_ent x
   WHERE (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'investment_expense' AND a.parent_id IS NULL) <> 1
      OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'deductible_expense' AND a.parent_id IS NULL) <> 1
      OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'living_expense' AND a.parent_id IS NULL) <> 1
      OR (SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')) <> 3
      OR EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'expenses');
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P1: live entities without exactly one root of each expense group, or with an Expenses row (%)', v_n;
  END IF;
  -- P2: no number the new shape reads differently: 5001-5049 (5010 among them), 5010-..., 5000-... (R6: a hard refusal).
  SELECT count(*) INTO v_n FROM public.ledger_account a
   WHERE a.number ~ '^50(0[1-9]|[1-4][0-9])$' OR a.number LIKE '5010-%' OR a.number LIKE '5000-%';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P2: accounts numbered 5001-5049, 5010-... or 5000-... (%)', v_n;
  END IF;
  -- P3: the deepest chain under an expense group (the group at 0) is at most 11, so at most 12 after.
  WITH RECURSIVE d AS (
    SELECT a.id, a.entity_id, 0 AS depth FROM public.ledger_account a
     WHERE a.parent_id IS NULL AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')
    UNION ALL
    SELECT c.id, c.entity_id, d.depth + 1 FROM public.ledger_account c JOIN d ON c.entity_id = d.entity_id AND c.parent_id = d.id WHERE d.depth < 13)
  SELECT count(*) INTO v_n FROM d WHERE d.depth > 11;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P3: accounts deeper than 11 under an expense group (%)', v_n;
  END IF;

  -- P4: the snapshot, every account with its sum and line count, and each entity's chain head.
  INSERT INTO app.p0067_acct (id, entity_id, number, parent_id, name, tax_tag, class, system_key, normal_side, contra, currency, nature_class,
                          custodial_account_id, inactive, amount, lines)
  SELECT a.id, a.entity_id, a.number, a.parent_id, a.name, a.tax_tag, a.class, a.system_key, a.normal_side, a.contra, a.currency, a.nature_class,
         a.custodial_account_id, a.inactive_at IS NOT NULL, coalesce(s.amount, 0), coalesce(s.lines, 0)
    FROM public.ledger_account a
    LEFT JOIN (SELECT l.entity_id, l.account_id, sum(l.base_amount) AS amount, count(*) AS lines FROM public.journal_line l GROUP BY l.entity_id, l.account_id) s
      ON s.entity_id = a.entity_id AND s.account_id = a.id;
  INSERT INTO app.p0067_head (entity_id, head_number, head_hash) SELECT c.entity_id, c.head_number, c.head_hash FROM public.entity_journal_counter c;
  INSERT INTO app.p0067_trig (n) SELECT count(*) FROM pg_catalog.pg_trigger t WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal;
END
$mig$;--> statement-breakpoint

-- P4, the postable answer under the OLD body, read from the live function itself: a probe table owned by the function's owner carries the
-- trigger, and each account's probe row is accepted or refused "takes no postings". It is recorded before step 3 replaces the body, and P6
-- reads the same probe under the new body, so the two readings share nothing but the function they exercise.
SET ROLE poly_journal;--> statement-breakpoint
CREATE TABLE app.p0067_post (id uuid PRIMARY KEY, before boolean NOT NULL, after boolean);--> statement-breakpoint
CREATE TABLE app.p0067_probe (entity_id uuid, account_id uuid, entry_id uuid);--> statement-breakpoint
CREATE TRIGGER p0067_probe BEFORE INSERT ON app.p0067_probe FOR EACH ROW EXECUTE FUNCTION app.journal_line_postable();--> statement-breakpoint
DO $mig$
DECLARE
  r record;
  v_ok boolean;
BEGIN
  FOR r IN SELECT a.id, a.entity_id FROM public.ledger_account a LOOP
    BEGIN
      INSERT INTO app.p0067_probe (entity_id, account_id, entry_id) VALUES (r.entity_id, r.id, NULL);
      v_ok := true;
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%which takes no postings' THEN RAISE; END IF;
      v_ok := false;
    END;
    INSERT INTO app.p0067_post (id, before) VALUES (r.id, v_ok);
  END LOOP;
END
$mig$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (2) Step 2: system data. Base gains Expenses (19 rows: 0050's 17, 0054's 3200, and 5000); its investment row moves to 5010; the three groups take parent 5000; template rows
-- under 5000 move to 5010 (person 4, trust 6, corporation 19); the corporation label row moves to 5010; the base groups take the short names (K7, K8).
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  UPDATE public.chart_template_account SET parent_number = '5010' WHERE template_key <> 'base' AND parent_number = '5000';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 29 THEN
    RAISE EXCEPTION '0067 P2b: % template rows moved from parent 5000 to 5010, 29 expected (%)', v_n, v_n;
  END IF;
  SELECT abs(count(*) FILTER (WHERE template_key = 'person') - 4) + abs(count(*) FILTER (WHERE template_key = 'trust') - 6)
         + abs(count(*) FILTER (WHERE template_key = 'corporation') - 19) + count(*) FILTER (WHERE template_key NOT IN ('person', 'trust', 'corporation'))
    INTO v_n FROM public.chart_template_account WHERE parent_number = '5010';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P2b: template rows under 5010 are not person 4, trust 6, corporation 19 (%)', v_n;
  END IF;
  UPDATE public.chart_template_account SET number = '5010' WHERE template_key IN ('base', 'corporation') AND system_key = 'investment_expense' AND number = '5000';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 2 THEN
    RAISE EXCEPTION '0067 P2b: the base and corporation investment rows renumbered (% of 2)', v_n;
  END IF;
  INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, nature_class, tax_tag, system_key, contra)
  VALUES ('base', '5000', 'Expenses', NULL, 'expense', 'debit', NULL, NULL, 'expenses', false);
  UPDATE public.chart_template_account SET parent_number = '5000'
   WHERE template_key = 'base' AND system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND parent_number IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 3 THEN
    RAISE EXCEPTION '0067 P2b: base groups put under Expenses (% of 3)', v_n;
  END IF;
  UPDATE public.chart_template_account SET name = CASE system_key
           WHEN 'investment_expense' THEN 'Investment expenses' WHEN 'deductible_expense' THEN 'Deductible expenses' ELSE 'Non-deductible expenses' END
   WHERE template_key = 'base' AND system_key IN ('investment_expense', 'deductible_expense', 'living_expense');
  SELECT count(*) INTO v_n FROM public.chart_template_account WHERE template_key = 'base';
  IF v_n <> 19 THEN
    RAISE EXCEPTION '0067 P2b: % base template rows, 19 expected (%)', v_n, v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.chart_template_account WHERE template_key IN ('trust', 'corporation') AND system_key IS NULL;
  IF v_n <> 125 THEN
    RAISE EXCEPTION '0067 P2b: % trust and corporation template rows, 125 expected (%)', v_n, v_n;
  END IF;
  -- K8's fail-closed note: no template row is left on parent 5000 but the base groups.
  SELECT count(*) INTO v_n FROM public.chart_template_account WHERE parent_number = '5000' AND NOT (template_key = 'base' AND system_key IS NOT NULL);
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P2b: template rows still under 5000 (%)', v_n;
  END IF;
END
$mig$;--> statement-breakpoint

-- (3) Step 3: the bodies (K2-K5). Each starts from its latest body; owners, grants and triggers unchanged.
-- @plant:shape-begin
-- ledger_account_shape, 0063's body. Changed: the group is the one ancestor (parent included) whose key is a group, not the root (R3, R4); R5
-- refuses anything under Expenses but the three seeded groups (K4, Addendum 1); P7's block under a group is its first digit x 1000 (K5).
-- SECURITY INVOKER, owned by poly_owner; trigger ledger_account_30_shape unchanged.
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
    v_grp text;
    v_legacy boolean := false;
    v_i integer := 0;
    v_group text;
    v_n integer;
    v_p integer;
    v_ok boolean := false;
    v_type text;
    v_groups constant text[] := ARRAY['income', 'investment_expense', 'deductible_expense', 'living_expense'];
    v_xgroups constant text[] := ARRAY['investment_expense', 'deductible_expense', 'living_expense'];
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
      -- K2: the group is the one ancestor, parent included, whose key is a group; groups never nest.
      IF v_pkey = ANY (v_groups) THEN v_grp := v_pkey; END IF;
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
        IF v_key = ANY (v_groups) THEN v_grp := v_key; END IF;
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
      IF NEW.system_key IS NULL AND NEW.custodial_account_id IS NULL AND NEW.tax_tag IS NULL AND v_grp IS NOT NULL THEN
        RAISE EXCEPTION 'ledger account % under a category group needs a tax tag', NEW.id USING ERRCODE = '23514';
      END IF;
      -- R5: nothing sits under a custodial sub-account or under an account the system posts to by key; under Expenses, only its three groups.
      IF v_pcust IS NOT NULL OR v_pkey IN ('suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments')
         OR (v_pkey = 'expenses' AND NOT coalesce(NEW.system_key = ANY (v_xgroups), false)) THEN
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
      IF NOT FOUND OR NEW.parent_id IS NULL OR v_grp IS DISTINCT FROM v_group THEN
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
          v_p := left(v_pnum, 1)::integer * 1000;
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
        -- P7: under the four groups the number forms of POLY-65 Addendum 2, the block being the group's first digit x 1000 (K5: the investment
        -- group at 5010 hands out 5050-5950); everywhere else, and as their fallback, P-NNN with the parent's own number.
        IF v_pkey = ANY (v_groups) THEN
          IF v_pnum ~ '^[1-7][0-9]{3}$' AND NEW.number ~ '^[1-7][0-9]{3}$' THEN
            v_n := NEW.number::integer;
            v_p := left(v_pnum, 1)::integer * 1000;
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
-- @plant:shape-end

-- @plant:moveplan-begin
-- ledger_account_move_plan, 0061's body. Changed: M4 closes Expenses (v_closed); M6 reads the group on the path, not the root; the numbering
-- levels are decided from keys (the target is a group; the target's parent is a group), and a group's block is its first digit x 1000 (K5).
-- Invoker, STABLE, owned by poly_owner; grants unchanged.
CREATE OR REPLACE FUNCTION app.ledger_account_move_plan(p_entity uuid, p_account uuid, p_parent uuid)
  RETURNS TABLE (id uuid, depth integer, from_number text, to_number text, from_nature text, to_nature text)
  LANGUAGE plpgsql STABLE
  SET search_path = ''
  AS $fn$
  DECLARE
    v_msg constant text := 'new row violates row-level security policy for table "ledger_account"';
    v_groups constant text[] := ARRAY['income', 'investment_expense', 'deductible_expense', 'living_expense'];
    v_closed constant text[] := ARRAY['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments', 'expenses'];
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
    v_grp text;
    v_tpkey text;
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
    v_base integer;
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

    -- Where the target sits: its group (K2: the one key on its path, itself included, that is a group), its parent's key, its depth, and
    -- whether it is legacy_expenses or under it.
    v_legacy := t.system_key = 'legacy_expenses';
    IF t.system_key = ANY (v_groups) THEN v_grp := t.system_key; END IF;
    v_up := t.parent_id;
    WHILE v_up IS NOT NULL LOOP
      v_steps := v_steps + 1;
      IF v_steps > 12 THEN RAISE EXCEPTION 'ledger account % would be nested too deep', p_account USING ERRCODE = '23514'; END IF;
      SELECT x.system_key, x.parent_id INTO v_key, v_up FROM public.ledger_account x WHERE x.entity_id = p_entity AND x.id = v_up;
      IF NOT FOUND THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '42501'; END IF;
      IF v_steps = 1 THEN v_tpkey := v_key; END IF;
      IF v_key = 'legacy_expenses' THEN v_legacy := true; END IF;
      IF v_key = ANY (v_groups) THEN v_grp := v_key; END IF;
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
      IF v_grp IS DISTINCT FROM v_group THEN
        RAISE EXCEPTION 'ledger account % tax tag % does not belong to its group', p_account, a.tax_tag USING ERRCODE = '23514';
      END IF;
    ELSIF v_grp IS NOT NULL THEN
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
        v_l1 := coalesce(t.system_key = ANY (v_groups), false);
        v_l2 := t.system_key IS NULL AND coalesce(v_tpkey = ANY (v_groups), false);
      ELSE
        v_j := array_position(v_ids, v_parents[v_i]);
        v_pnum := v_new[v_j];
        v_pid := v_ids[v_j];
        v_l1 := false;
        v_l2 := v_j = 1 AND coalesce(t.system_key = ANY (v_groups), false);
      END IF;
      v_pick := NULL;
      IF (v_l1 OR v_l2) AND v_pnum ~ '^[1-7][0-9]{3}$' THEN
        v_base := CASE WHEN v_l1 THEN left(v_pnum, 1)::integer * 1000 ELSE v_pnum::integer END;
        v_cands := CASE WHEN v_l1 THEN ARRAY(SELECT g FROM generate_series(v_base + 50, v_base + 950, 50) g)
                        ELSE ARRAY(SELECT g FROM generate_series(v_base + 1, v_base + 49) g) END;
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
-- @plant:moveplan-end

SET ROLE poly_journal;--> statement-breakpoint
-- @plant:postable-begin
-- journal_line_postable, 0054's body. Changed (K3, SC12): an untagged, non-system, non-custodial income or expense account takes no
-- non-reversal posting when ANY account on its path, not only the root, is a group, legacy_expenses or Expenses. Definer, owned by poly_journal.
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
      SELECT EXISTS (SELECT 1 FROM up u WHERE u.system_key = ANY (
-- @plant:postable-keys
        ARRAY['income','investment_expense','deductible_expense','living_expense','legacy_expenses','expenses']
        )) INTO v_bad;
    END IF;
    IF NOT v_bad THEN RETURN NEW; END IF;
    SELECT e.reverses_entry_id IS NOT NULL INTO v_rev FROM public.journal_entry e WHERE e.id = NEW.entry_id AND e.entity_id = NEW.entity_id;
    IF FOUND AND v_rev THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal line posts to account %, which takes no postings', NEW.account_id USING ERRCODE = '23514';
  END
  $fn$;--> statement-breakpoint
-- @plant:postable-end
SET ROLE poly_owner;--> statement-breakpoint

-- (4) Step 4: the data, every live entity. 4.1 window A: the investment group's number (ledger_account_30_shape refuses a number change outside
-- a move; the parent does not change, so the parent lock stays on). SC1-SC3: one named trigger, one UPDATE, closed with ENABLE ALWAYS.
ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  UPDATE public.ledger_account a SET number = '5010'
   WHERE a.entity_id IN (SELECT x.entity_id FROM app.p0067_ent x) AND a.system_key = 'investment_expense' AND a.number = '5000' AND a.parent_id IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> (SELECT count(*) FROM app.p0067_ent) THEN
    RAISE EXCEPTION '0067 SC3: window A renumbered % rows, one per live entity expected (%)', v_n, abs(v_n - (SELECT count(*) FROM app.p0067_ent));
  END IF;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape;--> statement-breakpoint

-- 4.2: the Expenses root, inserted with every trigger on, so the shape guard vets it.
INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag, system_key, contra)
SELECT x.entity_id, '5000', 'Expenses', NULL, 'expense', 'debit', 'USD', NULL, NULL, 'expenses', false FROM app.p0067_ent x;--> statement-breakpoint

-- 4.3 window B: the three groups' parent (both _30_shape and _40_parent_lock refuse it). SC1-SC3: two named triggers, one UPDATE, both closed.
ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;--> statement-breakpoint
ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_40_parent_lock;--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  UPDATE public.ledger_account a SET parent_id = x.id
    FROM public.ledger_account x
   WHERE x.entity_id = a.entity_id AND x.system_key = 'expenses' AND x.parent_id IS NULL
     AND a.entity_id IN (SELECT e.entity_id FROM app.p0067_ent e)
     AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND a.parent_id IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 3 * (SELECT count(*) FROM app.p0067_ent) THEN
    RAISE EXCEPTION '0067 SC3: window B re-parented % rows, three per live entity expected (%)', v_n, abs(v_n - 3 * (SELECT count(*) FROM app.p0067_ent));
  END IF;
END
$mig$;--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape;--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock; -- @plant:windowB-lock
--> statement-breakpoint

-- 4.4: the guarded renames (K7): a group row is renamed only where it still carries its old base name exactly. Name changes fire no guard.
UPDATE public.ledger_account a SET name = CASE a.system_key
         WHEN 'investment_expense' THEN 'Investment expenses' WHEN 'deductible_expense' THEN 'Deductible expenses' ELSE 'Non-deductible expenses' END
 WHERE a.entity_id IN (SELECT x.entity_id FROM app.p0067_ent x)
   AND ((a.system_key = 'investment_expense' AND a.name = 'Investment and income-producing expenses')
     OR (a.system_key = 'deductible_expense' AND a.name = 'Deductible personal and itemized expenses')
     OR (a.system_key = 'living_expense' AND a.name = 'Non-deductible living expenses'));--> statement-breakpoint

-- 4.5: the record (SC8-SC9): one chart.reshaped per reshaped entity, written as the owner with FORCE off on audit_event (the 0023 route). Built
-- from the snapshot and the table; no names, old or new.
INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
SELECT x.entity_id, NULL, 'system:migration', 'chart.reshaped',
       pg_catalog.jsonb_build_object(
         'migration', '0067',
         'expenses_account_id', ex.id,
         'parented', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('account_id', g.id, 'system_key', g.system_key,
                                                                         'from_parent_id', NULL, 'to_parent_id', ex.id) ORDER BY g.number COLLATE "C")
                        FROM public.ledger_account g
                       WHERE g.entity_id = x.entity_id AND g.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')),
         'renumbered', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('account_id', s.id, 'from_number', s.number, 'to_number', g.number))
                          FROM app.p0067_acct s JOIN public.ledger_account g ON g.entity_id = s.entity_id AND g.id = s.id
                         WHERE s.entity_id = x.entity_id AND s.number IS DISTINCT FROM g.number),
         'renamed', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('account_id', s.id, 'system_key', s.system_key) ORDER BY g.number COLLATE "C")
                                FROM app.p0067_acct s JOIN public.ledger_account g ON g.entity_id = s.entity_id AND g.id = s.id
                               WHERE s.entity_id = x.entity_id AND s.name IS DISTINCT FROM g.name), '[]'::jsonb))
  FROM app.p0067_ent x
  JOIN public.ledger_account ex ON ex.entity_id = x.entity_id AND ex.system_key = 'expenses';--> statement-breakpoint

-- (5) Step 5, P6: the postable answer under the NEW body, from the same probe, equals the snapshot's for every account that existed.
SET ROLE poly_journal;--> statement-breakpoint
DO $mig$
DECLARE
  r record;
  v_ok boolean;
  v_n bigint;
BEGIN
  FOR r IN SELECT a.id, a.entity_id FROM public.ledger_account a JOIN app.p0067_post p ON p.id = a.id LOOP
    BEGIN
      INSERT INTO app.p0067_probe (entity_id, account_id, entry_id) VALUES (r.entity_id, r.id, NULL);
      v_ok := true;
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%which takes no postings' THEN RAISE; END IF;
      v_ok := false;
    END;
    UPDATE app.p0067_post SET after = v_ok WHERE id = r.id;
  END LOOP;
  SELECT count(*) INTO v_n FROM app.p0067_post p WHERE p.after IS DISTINCT FROM p.before;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P6: postable answer changed (%)', v_n;
  END IF;
END
$mig$;--> statement-breakpoint
DROP TABLE app.p0067_probe;--> statement-breakpoint
DROP TABLE app.p0067_post;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

DO $mig$
DECLARE
  v_ents bigint;
  v_n bigint;
  v_want bigint;
BEGIN
  SELECT count(*) INTO v_ents FROM app.p0067_ent;
  -- P5 (K1): five roots per live entity with the five keys; Expenses as ruled; its children exactly the three groups; investment at 5010.
  SELECT count(*) INTO v_n FROM app.p0067_ent x
   WHERE (SELECT pg_catalog.array_agg(a.system_key ORDER BY a.system_key) FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.parent_id IS NULL)
           IS DISTINCT FROM ARRAY['assets', 'equity', 'expenses', 'income', 'liabilities']
      OR NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'expenses' AND a.number = '5000'
                        AND a.name = 'Expenses' AND a.class = 'expense' AND a.normal_side = 'debit' AND NOT a.contra AND a.currency = 'USD'
                        AND a.tax_tag IS NULL AND a.nature_class IS NULL AND a.custodial_account_id IS NULL AND a.inactive_at IS NULL)
      OR (SELECT pg_catalog.array_agg(c.system_key ORDER BY c.system_key) FROM public.ledger_account c
            JOIN public.ledger_account p ON p.entity_id = c.entity_id AND p.id = c.parent_id
           WHERE c.entity_id = x.entity_id AND p.system_key = 'expenses')
           IS DISTINCT FROM ARRAY['deductible_expense', 'investment_expense', 'living_expense']
      OR NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = x.entity_id AND a.system_key = 'investment_expense' AND a.number = '5010');
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P5: live entities not in the five-root shape (%)', v_n;
  END IF;
  -- SC4: the four rows the windows wrote meet what the disabled shape guard checks: class, side, contra, nature, custodial, currency, depth 1
  -- under Expenses, and the number form.
  SELECT count(*) INTO v_n FROM public.ledger_account g
    JOIN public.ledger_account ex ON ex.entity_id = g.entity_id AND ex.id = g.parent_id
   WHERE g.entity_id IN (SELECT x.entity_id FROM app.p0067_ent x) AND g.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')
     AND (ex.system_key IS DISTINCT FROM 'expenses' OR ex.parent_id IS NOT NULL OR g.class <> ex.class OR g.normal_side <> 'debit' OR g.contra
          OR g.nature_class IS NOT NULL OR g.custodial_account_id IS NOT NULL OR g.currency <> ex.currency OR g.number !~ '^[1-7][0-9]{3}$');
  SELECT v_n + count(*) INTO v_n FROM app.p0067_ent x
   WHERE (SELECT count(*) FROM public.ledger_account g JOIN public.ledger_account ex ON ex.entity_id = g.entity_id AND ex.id = g.parent_id
           WHERE g.entity_id = x.entity_id AND ex.system_key = 'expenses' AND g.system_key IN ('investment_expense', 'deductible_expense', 'living_expense')) <> 3;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC4: rows written in the windows that the shape guard would refuse (%)', v_n;
  END IF;
  -- P7: every tagged account's group on its path equals its tag's group (the whole table).
  WITH RECURSIVE up AS (
    SELECT a.id AS acct, a.entity_id, a.tax_tag, a.id, a.parent_id, a.system_key, 0 AS steps FROM public.ledger_account a WHERE a.tax_tag IS NOT NULL
    UNION ALL
    SELECT up.acct, up.entity_id, up.tax_tag, p.id, p.parent_id, p.system_key, up.steps + 1
      FROM public.ledger_account p JOIN up ON p.entity_id = up.entity_id AND p.id = up.parent_id WHERE up.steps < 14)
  SELECT count(*) INTO v_n FROM (
    SELECT up.acct, up.tax_tag, pg_catalog.array_agg(up.system_key) FILTER (WHERE up.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')) AS grp
      FROM up GROUP BY up.acct, up.tax_tag) q
    JOIN public.tax_tag t ON t.code = q.tax_tag
   WHERE q.grp IS DISTINCT FROM ARRAY[t.chart_group];
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P7: tagged accounts whose path group is not their tag''s group (%)', v_n;
  END IF;
  -- SC16 (whole table): no group row is a root, and no account has two group ancestors.
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND a.parent_id IS NULL;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC16: expense groups that are still roots (%)', v_n;
  END IF;
  WITH RECURSIVE up AS (
    SELECT a.id AS acct, a.entity_id, a.parent_id, a.system_key, 0 AS steps FROM public.ledger_account a
    UNION ALL
    SELECT up.acct, up.entity_id, p.parent_id, p.system_key, up.steps + 1
      FROM public.ledger_account p JOIN up ON p.entity_id = up.entity_id AND p.id = up.parent_id WHERE up.steps < 14)
  SELECT count(*) INTO v_n FROM (
    SELECT up.acct FROM up WHERE up.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')
     GROUP BY up.acct HAVING count(*) > 1) q;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC16: accounts with two group ancestors (%)', v_n;
  END IF;
  -- P8 (K10): every snapshot row is unchanged but the investment group's number, the three groups' parent and the K7 renames, counted exactly;
  -- sums, line counts and chain heads identical; the only new rows are the Expenses roots.
  SELECT count(*) INTO v_n FROM app.p0067_acct s LEFT JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
   WHERE a.id IS NULL OR a.tax_tag IS DISTINCT FROM s.tax_tag OR a.class <> s.class OR a.system_key IS DISTINCT FROM s.system_key
      OR a.normal_side <> s.normal_side OR a.contra <> s.contra OR a.currency <> s.currency OR a.nature_class IS DISTINCT FROM s.nature_class
      OR a.custodial_account_id IS DISTINCT FROM s.custodial_account_id OR (a.inactive_at IS NOT NULL) <> s.inactive
      OR (a.number IS DISTINCT FROM s.number AND NOT (s.system_key = 'investment_expense' AND s.number = '5000' AND a.number = '5010'))
      OR (a.parent_id IS DISTINCT FROM s.parent_id
          AND NOT (s.system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND s.parent_id IS NULL))
      OR (a.name IS DISTINCT FROM s.name
          AND NOT ((s.system_key = 'investment_expense' AND s.name = 'Investment and income-producing expenses' AND a.name = 'Investment expenses')
                OR (s.system_key = 'deductible_expense' AND s.name = 'Deductible personal and itemized expenses' AND a.name = 'Deductible expenses')
                OR (s.system_key = 'living_expense' AND s.name = 'Non-deductible living expenses' AND a.name = 'Non-deductible expenses')));
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P8: snapshot rows changed beyond the reshape (%)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
   WHERE a.number IS DISTINCT FROM s.number;
  IF v_n <> v_ents THEN
    RAISE EXCEPTION '0067 P8: % renumbered rows, % expected (%)', v_n, v_ents, abs(v_n - v_ents);
  END IF;
  SELECT count(*) INTO v_n FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
   WHERE a.parent_id IS DISTINCT FROM s.parent_id;
  IF v_n <> 3 * v_ents THEN
    RAISE EXCEPTION '0067 P8: % re-parented rows, % expected (%)', v_n, 3 * v_ents, abs(v_n - 3 * v_ents);
  END IF;
  SELECT count(*) INTO v_want FROM app.p0067_acct s
   WHERE (s.system_key = 'investment_expense' AND s.name = 'Investment and income-producing expenses')
      OR (s.system_key = 'deductible_expense' AND s.name = 'Deductible personal and itemized expenses')
      OR (s.system_key = 'living_expense' AND s.name = 'Non-deductible living expenses');
  SELECT count(*) INTO v_n FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id WHERE a.name IS DISTINCT FROM s.name;
  IF v_n <> v_want THEN
    RAISE EXCEPTION '0067 P8: % renamed rows, % expected (%)', v_n, v_want, abs(v_n - v_want);
  END IF;
  SELECT count(*) INTO v_n FROM public.ledger_account a
   WHERE NOT EXISTS (SELECT 1 FROM app.p0067_acct s WHERE s.id = a.id) AND a.system_key IS DISTINCT FROM 'expenses';
  SELECT v_n + abs((SELECT count(*) FROM public.ledger_account a WHERE a.system_key = 'expenses') - v_ents) INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P8: rows added beyond one Expenses root per live entity (%)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM app.p0067_acct s
    LEFT JOIN (SELECT l.entity_id, l.account_id, sum(l.base_amount) AS amount, count(*) AS lines FROM public.journal_line l GROUP BY l.entity_id, l.account_id) q
      ON q.entity_id = s.entity_id AND q.account_id = s.id
   WHERE coalesce(q.amount, 0) <> s.amount OR coalesce(q.lines, 0) <> s.lines;
  SELECT v_n + count(*) INTO v_n FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
   WHERE a.system_key = 'expenses';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P8: per-account sums or line counts changed (%)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM app.p0067_head h FULL JOIN public.entity_journal_counter c ON c.entity_id = h.entity_id
   WHERE h.entity_id IS NULL OR c.entity_id IS NULL OR c.head_number IS DISTINCT FROM h.head_number OR c.head_hash IS DISTINCT FROM h.head_hash;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P8: chain heads changed (%)', v_n;
  END IF;
  -- P9 (K6): per entity, number order (COLLATE "C") is the depth-first order of the tree.
  WITH RECURSIVE w AS (
    SELECT a.id, a.entity_id, a.number::text COLLATE "C" AS path, 0 AS steps FROM public.ledger_account a WHERE a.parent_id IS NULL
    UNION ALL
    SELECT c.id, c.entity_id, (w.path || ' ' || c.number) COLLATE "C", w.steps + 1
      FROM public.ledger_account c JOIN w ON c.entity_id = w.entity_id AND c.parent_id = w.id WHERE w.steps < 14)
  SELECT count(*) INTO v_n FROM (
    SELECT w.id, row_number() OVER (PARTITION BY w.entity_id ORDER BY w.path COLLATE "C") AS by_tree,
           row_number() OVER (PARTITION BY w.entity_id ORDER BY a.number COLLATE "C") AS by_number
      FROM w JOIN public.ledger_account a ON a.entity_id = w.entity_id AND a.id = w.id) q
   WHERE q.by_tree <> q.by_number;
  SELECT v_n + abs((SELECT count(*) FROM public.ledger_account) - (SELECT count(*) FROM app.p0067_acct) - v_ents) INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P9: accounts whose number order is not tree order (%)', v_n;
  END IF;
  -- P10 (K11, SC5): every ledger_account trigger on the drill's list is ALWAYS, read from pg_trigger; none added or dropped.
  SELECT count(*) INTO v_n FROM pg_catalog.pg_trigger t
   WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal
     AND t.tgname IN ('ledger_account_05_refuse', 'ledger_account_90_append_only', 'ledger_account_91_no_truncate', 'ledger_account_40_parent_lock',
                      'ledger_account_30_shape', 'ledger_account_45_lifecycle', 'ledger_account_50_audit_account_ins', 'ledger_account_50_audit_account_upd',
                      'ledger_account_50_audit_account_del', 'ledger_account_95_write_seq_ins', 'ledger_account_95_write_seq_upd',
                      'ledger_account_95_write_seq_del', 'ledger_account_46_contra')
     AND t.tgenabled <> 'A';
  SELECT v_n + 13 - count(*) INTO v_n FROM pg_catalog.pg_trigger t
   WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal
     AND t.tgname IN ('ledger_account_05_refuse', 'ledger_account_90_append_only', 'ledger_account_91_no_truncate', 'ledger_account_40_parent_lock',
                      'ledger_account_30_shape', 'ledger_account_45_lifecycle', 'ledger_account_50_audit_account_ins', 'ledger_account_50_audit_account_upd',
                      'ledger_account_50_audit_account_del', 'ledger_account_95_write_seq_ins', 'ledger_account_95_write_seq_upd',
                      'ledger_account_95_write_seq_del', 'ledger_account_46_contra');
  SELECT v_n + abs(count(*) - (SELECT p.n FROM app.p0067_trig p)) INTO v_n FROM pg_catalog.pg_trigger t
   WHERE t.tgrelid = 'public.ledger_account'::regclass AND NOT t.tgisinternal;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P10: ledger_account trigger not ALWAYS, missing or added (%)', v_n;
  END IF;
  -- SC10: one chart.reshaped per reshaped entity, its ids equal to what the snapshot and the table say changed.
  SELECT count(*) INTO v_n FROM app.p0067_ent x
   WHERE (SELECT count(*) FROM public.audit_event e WHERE e.entity_id = x.entity_id AND e.kind = 'chart.reshaped') <> 1;
  SELECT v_n + count(*) INTO v_n FROM public.audit_event e JOIN app.p0067_ent x ON x.entity_id = e.entity_id
   WHERE e.kind = 'chart.reshaped'
     AND (e.actor_user_id IS NOT NULL OR e.actor <> 'system:migration' OR e.payload ->> 'migration' <> '0067'
       OR (e.payload ->> 'expenses_account_id')::uuid IS DISTINCT FROM
          (SELECT a.id FROM public.ledger_account a WHERE a.entity_id = e.entity_id AND a.system_key = 'expenses'
              AND NOT EXISTS (SELECT 1 FROM app.p0067_acct s WHERE s.id = a.id))
       OR (SELECT pg_catalog.array_agg((j ->> 'account_id')::uuid ORDER BY (j ->> 'account_id')) FROM pg_catalog.jsonb_array_elements(e.payload -> 'parented') j
            WHERE (j ->> 'to_parent_id')::uuid = (e.payload ->> 'expenses_account_id')::uuid AND j -> 'from_parent_id' = 'null'::jsonb)
          IS DISTINCT FROM
          (SELECT pg_catalog.array_agg(s.id ORDER BY s.id::text) FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
            WHERE s.entity_id = e.entity_id AND a.parent_id IS DISTINCT FROM s.parent_id)
       OR (SELECT pg_catalog.array_agg((j ->> 'account_id')::uuid ORDER BY (j ->> 'account_id')) FROM pg_catalog.jsonb_array_elements(e.payload -> 'renumbered') j
            WHERE j ->> 'from_number' = '5000' AND j ->> 'to_number' = '5010')
          IS DISTINCT FROM
          (SELECT pg_catalog.array_agg(s.id ORDER BY s.id::text) FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
            WHERE s.entity_id = e.entity_id AND a.number IS DISTINCT FROM s.number)
       OR (SELECT pg_catalog.array_agg((j ->> 'account_id')::uuid ORDER BY (j ->> 'account_id')) FROM pg_catalog.jsonb_array_elements(e.payload -> 'renamed') j)
          IS DISTINCT FROM
          (SELECT pg_catalog.array_agg(s.id ORDER BY s.id::text) FROM app.p0067_acct s JOIN public.ledger_account a ON a.entity_id = s.entity_id AND a.id = s.id
            WHERE s.entity_id = e.entity_id AND a.name IS DISTINCT FROM s.name)
       OR e.payload::text ~* '"name"');
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC10: chart.reshaped events missing, doubled or not matching the rows that changed (%)', v_n;
  END IF;
  -- P11: the number form constraint still holds on every row.
  SELECT count(*) INTO v_n FROM public.ledger_account a WHERE a.number !~ '^[1-7][0-9]{3}(-[0-9]{3})*$';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 P11: account numbers outside the number form (%)', v_n;
  END IF;
  ALTER TABLE public.ledger_account VALIDATE CONSTRAINT ledger_account_number_form_check;
END
$mig$;--> statement-breakpoint

-- (6) Step 6: FORCE back on for every table step 0 took it off, then proven (SC6). No deferred trigger sits on these tables, so nothing is pending.
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.tax_tag FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.chart_template_for_type FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_line FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_journal_counter FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.audit_event FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c
   WHERE c.oid IN ('public.ledger_account'::regclass, 'public.entity'::regclass, 'public.entity_type'::regclass, 'public.tax_tag'::regclass,
                   'public.chart_template'::regclass, 'public.chart_template_account'::regclass, 'public.chart_template_for_type'::regclass,
                   'public.journal_line'::regclass, 'public.entity_journal_counter'::regclass, 'public.audit_event'::regclass)
     AND c.relforcerowsecurity;
  IF v_n <> 10 THEN
    RAISE EXCEPTION '0067 SC6: FORCE is back on % of 10 tables (%)', v_n, 10 - v_n;
  END IF;
  IF current_user <> 'poly_owner' THEN
    RAISE EXCEPTION '0067 SC6: the migration ends as %, not poly_owner (1)', current_user;
  END IF;
END
$mig$;--> statement-breakpoint
DROP TABLE app.p0067_trig, app.p0067_head, app.p0067_acct, app.p0067_ent;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;--> statement-breakpoint

-- SC17: nothing of the migration's own is left behind. Read only, after the drops and the REVOKE: no app relation p0067*, no probe trigger, and
-- poly_journal holds no CREATE on app.
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(*) INTO v_n FROM pg_catalog.pg_class c WHERE c.relnamespace = 'app'::regnamespace AND c.relname LIKE 'p0067%';
  SELECT v_n + count(*) INTO v_n FROM pg_catalog.pg_trigger t WHERE t.tgname = 'p0067_probe';
  SELECT v_n + CASE WHEN pg_catalog.has_schema_privilege('poly_journal', 'app', 'CREATE') THEN 1 ELSE 0 END INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '0067 SC17: working tables, the probe trigger or poly_journal''s CREATE on app left behind (%)', v_n;
  END IF;
END
$mig$;
