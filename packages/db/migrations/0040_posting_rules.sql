-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-191 (architect-ruling §3, Addenda 1, 2 and 5; seceng-conditions D1 to D60): the rules over the posting tables of 0039.
-- Order: (1) poly_app's grants and policies, (2) what poly_journal gains, (3) the invoker triggers, (4) poly_journal's definers,
-- (5) poly_govern's audit trigger, (6) the TRUNCATE refusals.
-- Nothing here names poly_worker (D2). Ends on poly_owner, with CREATE on app revoked.

-- (1) The tables were born forced (0039). PUBLIC holds nothing.
REVOKE ALL ON public.draft, public.draft_line, public.rule FROM PUBLIC;--> statement-breakpoint

-- draft (D13, D17, D18): viewers read, managers write; no DELETE. Never the actor, the version or a timestamp.
GRANT SELECT ON public.draft TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, raw_transaction_id, memo) ON public.draft TO poly_app;--> statement-breakpoint
GRANT UPDATE (memo, entry_id) ON public.draft TO poly_app;--> statement-breakpoint
CREATE POLICY draft_select ON public.draft FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY draft_insert ON public.draft FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY draft_update ON public.draft FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- draft_line: a save replaces the lines, so there is no UPDATE.
GRANT SELECT, DELETE ON public.draft_line TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, draft_id, line_no, account_id, side, amount, memo) ON public.draft_line TO poly_app;--> statement-breakpoint
CREATE POLICY draft_line_select ON public.draft_line FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY draft_line_insert ON public.draft_line FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY draft_line_delete ON public.draft_line FOR DELETE TO poly_app USING (app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- rule (D19 amended): no UPDATE in this loop.
GRANT SELECT, DELETE ON public.rule TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) ON public.rule TO poly_app;--> statement-breakpoint
CREATE POLICY rule_select ON public.rule FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY rule_insert ON public.rule FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY rule_delete ON public.rule FOR DELETE TO poly_app USING (app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- (2) RR3, RR4 (as corrected by Addendum 2), D60: everything poly_journal gains, column-exact. The raw status, and deleting a posted
-- draft's lines, are the only writes.
GRANT SELECT (id, entity_id, provider_account_id, posted_date, amount, currency, status) ON public.raw_transaction TO poly_journal;--> statement-breakpoint
GRANT UPDATE (status) ON public.raw_transaction TO poly_journal;--> statement-breakpoint
CREATE POLICY raw_transaction_journal_select ON public.raw_transaction FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY raw_transaction_journal_flip ON public.raw_transaction FOR UPDATE TO poly_journal USING (status = 'unposted') WITH CHECK (status = 'posted');--> statement-breakpoint
GRANT SELECT (id, entity_id, custodial_account_id) ON public.provider_account TO poly_journal;--> statement-breakpoint
CREATE POLICY provider_account_journal_select ON public.provider_account FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (id, entity_id, account_type) ON public.custodial_account TO poly_journal;--> statement-breakpoint
CREATE POLICY custodial_account_journal_select ON public.custodial_account FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (id, entity_id, custodial_account_id, class, nature_class) ON public.ledger_account TO poly_journal;--> statement-breakpoint
CREATE POLICY ledger_account_journal_select ON public.ledger_account FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (id, entity_id, raw_transaction_id, entry_id) ON public.draft TO poly_journal;--> statement-breakpoint
CREATE POLICY draft_journal_select ON public.draft FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (id, entity_id, draft_id) ON public.draft_line TO poly_journal;--> statement-breakpoint
GRANT DELETE ON public.draft_line TO poly_journal;--> statement-breakpoint
CREATE POLICY draft_line_journal_select ON public.draft_line FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY draft_line_journal_delete ON public.draft_line FOR DELETE TO poly_journal USING (true);--> statement-breakpoint

-- (3) The invoker triggers, poly_owner's functions. Each is ENABLE ALWAYS.
-- D5: it runs before raw_transaction_90_frozen by name, so a posted row is left to that trigger and its message.
CREATE FUNCTION app.refuse_raw_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.status = 'posted' THEN RETURN NEW; END IF;
    IF (pg_catalog.to_jsonb(NEW) - 'status') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status')
       OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'unposted' AND NEW.status = 'posted')) THEN
      RAISE EXCEPTION 'a raw transaction changes only from unposted to posted' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- D16 (amended), D44: the actor and the version. The UPDATE that links the entry moves neither, so the draft keeps its last saver. A posted
-- draft is left to draft_90_frozen and its message.
CREATE FUNCTION app.draft_stamp() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
    v_user uuid;
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF OLD.entry_id IS NOT NULL THEN RETURN NEW; END IF;
    END IF;
    SELECT t.kind, t.user_id INTO v_kind, v_user
      FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'drafts need a signed-in user' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.entry_id IS DISTINCT FROM OLD.entry_id AND NEW.memo IS NOT DISTINCT FROM OLD.memo THEN
        NEW.actor_kind := OLD.actor_kind;
        NEW.actor_id := OLD.actor_id;
        NEW.version := OLD.version;
        NEW.bumped_xact := OLD.bumped_xact;
        NEW.bumped_at := OLD.bumped_at;
        RETURN NEW;
      END IF;
    END IF;
    NEW.actor_kind := 'user';
    NEW.actor_id := v_user;
    -- Addendum 11: one step per transaction. The step is skipped only when this top-level transaction (its 64-bit id AND its start time) has
    -- already taken it. Both columns are always written here, so a value sent in never survives.
    IF TG_OP = 'UPDATE' THEN
      NEW.updated_at := pg_catalog.now();
      IF OLD.bumped_xact = pg_catalog.pg_current_xact_id() AND OLD.bumped_at = pg_catalog.transaction_timestamp() THEN
        NEW.version := OLD.version;
        NEW.bumped_xact := OLD.bumped_xact;
        NEW.bumped_at := OLD.bumped_at;
        RETURN NEW;
      END IF;
      NEW.version := OLD.version + 1;
    END IF;
    NEW.bumped_xact := pg_catalog.pg_current_xact_id();
    NEW.bumped_at := pg_catalog.transaction_timestamp();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- D14.
CREATE FUNCTION app.refuse_posted_draft() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'a posted draft is frozen' USING ERRCODE = '42501';
    END IF;
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END
  $fn$;--> statement-breakpoint

-- D14 for lines. The one exemption is the DELETE of app.drop_posted_lines(), which runs as poly_journal.
CREATE FUNCTION app.refuse_posted_draft_line() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_drafts uuid[];
  BEGIN
    IF TG_OP = 'DELETE' THEN
      IF current_user = 'poly_journal'
         AND EXISTS (SELECT 1 FROM public.draft d WHERE d.id = OLD.draft_id AND d.entry_id IS NOT NULL) THEN
        RETURN OLD;
      END IF;
      v_drafts := ARRAY[OLD.draft_id];
    ELSIF TG_OP = 'INSERT' THEN
      v_drafts := ARRAY[NEW.draft_id];
    ELSE
      v_drafts := ARRAY[OLD.draft_id, NEW.draft_id];
    END IF;
    IF EXISTS (SELECT 1 FROM public.draft d WHERE d.id = ANY (v_drafts) AND d.entry_id IS NOT NULL) THEN
      RAISE EXCEPTION 'a posted draft is frozen' USING ERRCODE = '42501';
    END IF;
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END
  $fn$;--> statement-breakpoint

-- L5: every change of a draft's lines bumps the draft, through draft_10_stamp. The UPDATE is issued only when an unposted parent exists:
-- poly_journal's DELETE at post fires this too, and it holds no UPDATE on draft.
CREATE FUNCTION app.bump_draft_version() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_drafts uuid[];
  BEGIN
    IF TG_OP = 'INSERT' THEN
      SELECT pg_catalog.array_agg(d.id) INTO v_drafts FROM public.draft d
        WHERE d.entry_id IS NULL AND d.id IN (SELECT n.draft_id FROM new_lines n);
    ELSIF TG_OP = 'DELETE' THEN
      SELECT pg_catalog.array_agg(d.id) INTO v_drafts FROM public.draft d
        WHERE d.entry_id IS NULL AND d.id IN (SELECT o.draft_id FROM old_lines o);
    ELSE
      SELECT pg_catalog.array_agg(d.id) INTO v_drafts FROM public.draft d
        WHERE d.entry_id IS NULL AND d.id IN (SELECT n.draft_id FROM new_lines n UNION SELECT o.draft_id FROM old_lines o);
    END IF;
    IF v_drafts IS NOT NULL THEN
      UPDATE public.draft SET memo = memo WHERE id = ANY (v_drafts);
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- D19, D28: the creator comes from the marker, and an entity holds at most 200 rules. The count is taken under a lock on the entity's rules.
CREATE FUNCTION app.rule_stamp() RETURNS trigger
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
      RAISE EXCEPTION 'rules need a signed-in user' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('rule:' || NEW.entity_id::pg_catalog.text, 0));
    IF (SELECT pg_catalog.count(*) FROM public.rule r WHERE r.entity_id = NEW.entity_id) >= 200 THEN
      RAISE EXCEPTION 'rule limit reached' USING ERRCODE = '54000';
    END IF;
    NEW.created_by := v_user;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
-- D36: a rule's version moves with any change to it. poly_app holds no UPDATE on rule and no grant on the column.
CREATE FUNCTION app.rule_version_bump() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    NEW.version := OLD.version + 1;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.rule_version_bump() FROM PUBLIC;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_raw_change(), app.draft_stamp(), app.refuse_posted_draft(), app.refuse_posted_draft_line(), app.bump_draft_version(), app.rule_stamp() FROM PUBLIC;--> statement-breakpoint

CREATE TRIGGER raw_transaction_80_change BEFORE UPDATE ON public.raw_transaction FOR EACH ROW EXECUTE FUNCTION app.refuse_raw_change();--> statement-breakpoint
CREATE TRIGGER draft_10_stamp BEFORE INSERT OR UPDATE ON public.draft FOR EACH ROW EXECUTE FUNCTION app.draft_stamp();--> statement-breakpoint
CREATE TRIGGER draft_90_frozen BEFORE UPDATE OR DELETE ON public.draft FOR EACH ROW EXECUTE FUNCTION app.refuse_posted_draft();--> statement-breakpoint
CREATE TRIGGER draft_line_50_bump_insert AFTER INSERT ON public.draft_line
  REFERENCING NEW TABLE AS new_lines FOR EACH STATEMENT EXECUTE FUNCTION app.bump_draft_version();--> statement-breakpoint
CREATE TRIGGER draft_line_50_bump_update AFTER UPDATE ON public.draft_line
  REFERENCING OLD TABLE AS old_lines NEW TABLE AS new_lines FOR EACH STATEMENT EXECUTE FUNCTION app.bump_draft_version();--> statement-breakpoint
CREATE TRIGGER draft_line_50_bump_delete AFTER DELETE ON public.draft_line
  REFERENCING OLD TABLE AS old_lines FOR EACH STATEMENT EXECUTE FUNCTION app.bump_draft_version();--> statement-breakpoint
CREATE TRIGGER draft_line_90_frozen BEFORE INSERT OR UPDATE OR DELETE ON public.draft_line FOR EACH ROW EXECUTE FUNCTION app.refuse_posted_draft_line();--> statement-breakpoint
CREATE TRIGGER rule_10_stamp BEFORE INSERT ON public.rule FOR EACH ROW EXECUTE FUNCTION app.rule_stamp();--> statement-breakpoint
CREATE TRIGGER rule_20_version BEFORE UPDATE ON public.rule FOR EACH ROW EXECUTE FUNCTION app.rule_version_bump();--> statement-breakpoint

-- (4) poly_journal's definers.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- D4, RR3: the only way a raw row becomes posted.
CREATE FUNCTION app.flip_raw_posted() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL THEN
      UPDATE public.raw_transaction SET status = 'posted' WHERE entity_id = NEW.entity_id AND id = NEW.raw_transaction_id;
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- D60: a draft's working lines go when it is linked to its entry.
CREATE FUNCTION app.drop_posted_lines() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    DELETE FROM public.draft_line WHERE entity_id = NEW.entity_id AND draft_id = NEW.id;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- D11: a draft links only an entry this transaction made, so no draft can skip the checks that fire on an entry's insert. created_txid is
-- not poly_app's to read. An entry that does not exist is left to the foreign key.
CREATE FUNCTION app.draft_link_own_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_tx pg_catalog.xid8;
  BEGIN
    IF NEW.entry_id IS NULL OR NEW.entry_id IS NOT DISTINCT FROM OLD.entry_id THEN RETURN NEW; END IF;
    SELECT e.created_txid INTO v_tx FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.entry_id;
    IF FOUND AND v_tx <> pg_catalog.pg_current_xact_id() THEN
      RAISE EXCEPTION 'draft % can only link an entry of its own transaction', NEW.id USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- D10, D12, Q3: the import checks, at commit, over the raw rows themselves and never over a draft's proposal or a request.
CREATE FUNCTION app.check_import_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entry uuid;
    v_date date;
    v_source text;
    v_linked boolean;
    v_raw uuid;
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
      LEFT JOIN public.custodial_account c ON c.entity_id = p.entity_id AND c.id = p.custodial_account_id
     WHERE d.entry_id = v_entry
       AND (p.custodial_account_id IS NULL
         -- A card's bank line is its liability account only when there is exactly one; with none, or two or more, none is chosen.
         OR (c.account_type = 'credit_card'
           AND (SELECT count(*) FROM public.ledger_account a
                 WHERE a.entity_id = p.entity_id AND a.custodial_account_id = p.custodial_account_id AND a.class = 'liability') <> 1))
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'raw transaction % has no custodial account', v_raw USING ERRCODE = '23514';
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
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.flip_raw_posted(), app.drop_posted_lines(), app.draft_link_own_entry(), app.check_import_entry() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.flip_raw_posted(), app.drop_posted_lines(), app.draft_link_own_entry(), app.check_import_entry() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

CREATE TRIGGER draft_20_own_entry BEFORE UPDATE OF entry_id ON public.draft FOR EACH ROW EXECUTE FUNCTION app.draft_link_own_entry();--> statement-breakpoint
CREATE TRIGGER draft_60_flip AFTER UPDATE OF entry_id ON public.draft FOR EACH ROW EXECUTE FUNCTION app.flip_raw_posted();--> statement-breakpoint
CREATE TRIGGER draft_70_drop_lines AFTER UPDATE OF entry_id ON public.draft
  FOR EACH ROW WHEN (OLD.entry_id IS NULL AND NEW.entry_id IS NOT NULL) EXECUTE FUNCTION app.drop_posted_lines();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER draft_40_import AFTER UPDATE OF entry_id ON public.draft
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_entry();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_40_import AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_entry();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER raw_transaction_40_import AFTER INSERT OR UPDATE OF status ON public.raw_transaction
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_entry();--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.flip_raw_posted(), app.drop_posted_lines(), app.draft_link_own_entry(), app.check_import_entry() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;--> statement-breakpoint

-- (5) D29 (amended): a rule's creation and removal, in the changing transaction. Never the pattern text, a payee or an amount.
GRANT CREATE ON SCHEMA app TO poly_govern;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_rule_change() RETURNS trigger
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
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'rule.created',
              pg_catalog.jsonb_build_object('rule_id', NEW.id, 'source_raw_transaction_id', NEW.source_raw_transaction_id, 'offset_account_id', NEW.offset_account_id));
    ELSE
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (OLD.entity_id, app.current_user_id(), v_actor, 'rule.deleted',
              pg_catalog.jsonb_build_object('rule_id', OLD.id, 'offset_account_id', OLD.offset_account_id));
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_rule_change() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_rule_change() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER rule_50_audit AFTER INSERT OR DELETE ON public.rule FOR EACH ROW EXECUTE FUNCTION app.audit_rule_change();--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_rule_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_govern;--> statement-breakpoint

-- (6) D6: no TRUNCATE, whatever the role or replica mode.
CREATE TRIGGER draft_91_no_truncate BEFORE TRUNCATE ON public.draft FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER draft_line_91_no_truncate BEFORE TRUNCATE ON public.draft_line FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER rule_91_no_truncate BEFORE TRUNCATE ON public.rule FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint

ALTER TABLE public.raw_transaction ENABLE ALWAYS TRIGGER raw_transaction_80_change, ENABLE ALWAYS TRIGGER raw_transaction_40_import;--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_40_import;--> statement-breakpoint
ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_10_stamp, ENABLE ALWAYS TRIGGER draft_20_own_entry, ENABLE ALWAYS TRIGGER draft_40_import,
  ENABLE ALWAYS TRIGGER draft_60_flip, ENABLE ALWAYS TRIGGER draft_70_drop_lines, ENABLE ALWAYS TRIGGER draft_90_frozen, ENABLE ALWAYS TRIGGER draft_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.draft_line ENABLE ALWAYS TRIGGER draft_line_50_bump_insert, ENABLE ALWAYS TRIGGER draft_line_50_bump_update,
  ENABLE ALWAYS TRIGGER draft_line_50_bump_delete, ENABLE ALWAYS TRIGGER draft_line_90_frozen, ENABLE ALWAYS TRIGGER draft_line_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.rule ENABLE ALWAYS TRIGGER rule_10_stamp, ENABLE ALWAYS TRIGGER rule_20_version, ENABLE ALWAYS TRIGGER rule_50_audit, ENABLE ALWAYS TRIGGER rule_91_no_truncate;
