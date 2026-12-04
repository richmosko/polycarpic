-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-107 (arch-ruling §2.1, security-conditions §1, §4, §5, R3, R11, R12): the rules over the four ledger tables of 0033.
-- This file grows by slice; the slice here is the tables' grants and policies, the stamp that every posting needs (actor, number,
-- open-transaction marker), the counter and its creating trigger, and the balance check at commit.
-- Order: (1) RLS and grants, (2) the has_role grant, (3) poly_journal's functions, (4) poly_owner's triggers, (5) the counter backfill.
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) FORCE row level security, nothing to PUBLIC, no TRUNCATE for any login role.
ALTER TABLE public.ledger_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity_journal_counter FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_entry FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_line FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.ledger_account, public.entity_journal_counter, public.journal_entry, public.journal_line FROM PUBLIC;--> statement-breakpoint

-- poly_app: the ruled columns only. poly_worker and every other login role hold nothing here (X6).
GRANT SELECT ON public.ledger_account, public.entity_journal_counter, public.journal_line TO poly_app;--> statement-breakpoint
GRANT SELECT (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, reverses_entry_id, replaces_entry_id, source_ref, created_at)
  ON public.journal_entry TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, number, name, parent_id, class, normal_side, currency) ON public.ledger_account TO poly_app;--> statement-breakpoint
GRANT UPDATE (name, parent_id) ON public.ledger_account TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, posting_date, description, reverses_entry_id, replaces_entry_id, source_ref) ON public.journal_entry TO poly_app;--> statement-breakpoint
GRANT INSERT (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) ON public.journal_line TO poly_app;--> statement-breakpoint

CREATE POLICY ledger_account_select ON public.ledger_account FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY ledger_account_insert ON public.ledger_account FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY ledger_account_update ON public.ledger_account FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY journal_entry_select ON public.journal_entry FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY journal_entry_insert ON public.journal_entry FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY journal_line_select ON public.journal_line FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY journal_line_insert ON public.journal_line FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY entity_journal_counter_select ON public.entity_journal_counter FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint

-- poly_journal: read both journal tables (the balance check must see every line whatever the caller sees) and own the counter.
GRANT SELECT ON public.journal_entry, public.journal_line TO poly_journal;--> statement-breakpoint
GRANT SELECT, INSERT ON public.entity_journal_counter TO poly_journal;--> statement-breakpoint
GRANT UPDATE (last_number) ON public.entity_journal_counter TO poly_journal;--> statement-breakpoint
CREATE POLICY journal_entry_journal_select ON public.journal_entry FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY journal_line_journal_select ON public.journal_line FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY counter_journal_select ON public.entity_journal_counter FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY counter_journal_insert ON public.entity_journal_counter FOR INSERT TO poly_journal WITH CHECK (last_number = 0);--> statement-breakpoint
CREATE POLICY counter_journal_update ON public.entity_journal_counter FOR UPDATE TO poly_journal USING (true) WITH CHECK (true);--> statement-breakpoint

-- poly_purge (X1, R2): SELECT and DELETE on the four tables, and a read of the tombstone flag on entity. The DELETE itself is allowed only
-- by the row trigger below, for a tombstoned entity.
GRANT SELECT, DELETE ON public.journal_entry, public.journal_line, public.entity_journal_counter, public.ledger_account TO poly_purge;--> statement-breakpoint
GRANT SELECT (id, purged_at) ON public.entity TO poly_purge;--> statement-breakpoint
CREATE POLICY entity_purge_tombstones ON public.entity FOR SELECT TO poly_purge USING (purged_at IS NOT NULL);--> statement-breakpoint
CREATE POLICY journal_entry_purge_select ON public.journal_entry FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY journal_entry_purge_delete ON public.journal_entry FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY journal_line_purge_select ON public.journal_line FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY journal_line_purge_delete ON public.journal_line FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY counter_purge_select ON public.entity_journal_counter FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY counter_purge_delete ON public.entity_journal_counter FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY ledger_account_purge_select ON public.ledger_account FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY ledger_account_purge_delete ON public.ledger_account FOR DELETE TO poly_purge USING (true);--> statement-breakpoint

-- Append-only (C-21, R1, R13). Two SECURITY INVOKER functions, so current_user is the caller. The statement trigger fires even when RLS
-- leaves no row to see, so the refusal is a SQLSTATE and never zero rows; the row trigger carries the purge test and the counter's +1 rule.
CREATE FUNCTION app.refuse_journal_statement() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'DELETE' AND current_user = 'poly_purge' THEN RETURN NULL; END IF;
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'entity_journal_counter' AND current_user = 'poly_journal' THEN RETURN NULL; END IF;
    RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint
CREATE FUNCTION app.refuse_journal_row() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      IF current_user = 'poly_purge'
         AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = OLD.entity_id AND e.purged_at IS NOT NULL) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
    END IF;
    IF TG_TABLE_NAME = 'entity_journal_counter' AND current_user = 'poly_journal' THEN
      IF NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.last_number IS DISTINCT FROM OLD.last_number + 1 THEN
        RAISE EXCEPTION 'journal counter moves by one' USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_journal_statement(), app.refuse_journal_row() FROM PUBLIC;--> statement-breakpoint

CREATE TRIGGER journal_entry_05_refuse BEFORE UPDATE OR DELETE ON public.journal_entry FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER journal_entry_90_append_only BEFORE UPDATE OR DELETE ON public.journal_entry FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER journal_entry_91_no_truncate BEFORE TRUNCATE ON public.journal_entry FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER journal_line_05_refuse BEFORE UPDATE OR DELETE ON public.journal_line FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER journal_line_90_append_only BEFORE UPDATE OR DELETE ON public.journal_line FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER journal_line_91_no_truncate BEFORE TRUNCATE ON public.journal_line FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_05_refuse BEFORE UPDATE OR DELETE ON public.entity_journal_counter FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_90_append_only BEFORE UPDATE OR DELETE ON public.entity_journal_counter FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_91_no_truncate BEFORE TRUNCATE ON public.entity_journal_counter FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
-- ledger_account: poly_app may still UPDATE name and parent_id, so only DELETE is guarded; poly_purge deletes a tombstoned entity's accounts only.
CREATE TRIGGER ledger_account_05_refuse BEFORE DELETE ON public.ledger_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER ledger_account_90_append_only BEFORE DELETE ON public.ledger_account FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER ledger_account_91_no_truncate BEFORE TRUNCATE ON public.ledger_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
-- ENABLE ALWAYS: a superuser in replica mode is refused too. The counter's and the accounts' truncate refusals are included.
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_05_refuse, ENABLE ALWAYS TRIGGER journal_entry_90_append_only, ENABLE ALWAYS TRIGGER journal_entry_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_05_refuse, ENABLE ALWAYS TRIGGER journal_line_90_append_only, ENABLE ALWAYS TRIGGER journal_line_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.entity_journal_counter ENABLE ALWAYS TRIGGER entity_journal_counter_05_refuse, ENABLE ALWAYS TRIGGER entity_journal_counter_90_append_only, ENABLE ALWAYS TRIGGER entity_journal_counter_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_05_refuse, ENABLE ALWAYS TRIGGER ledger_account_90_append_only, ENABLE ALWAYS TRIGGER ledger_account_91_no_truncate;--> statement-breakpoint

-- (2) R12: the stamp trigger calls app.has_role itself, before it touches the counter. EXECUTE for poly_journal only; the function stays poly_authz's.
SET ROLE poly_authz;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.has_role(uuid, text) TO poly_journal;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (3) poly_journal's functions.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- The period-lock seam (ARCH §3.2.4): always true in v1. Called by the stamp trigger below; nobody else holds EXECUTE.
CREATE FUNCTION app.posting_date_allowed(uuid, date) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = ''
  AS $fn$ SELECT true $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.posting_date_allowed(uuid, date) FROM PUBLIC;--> statement-breakpoint

-- The only counter INSERT besides the backfill below. A trigger function: it cannot be called, and cannot be attached by a login role.
CREATE FUNCTION app.create_journal_counter() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    INSERT INTO public.entity_journal_counter (entity_id, last_number) VALUES (NEW.id, 0);
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- The stamp. Every refusal comes before the counter is touched, so a refused insert never holds the counter lock.
-- Order: marker, kind, manager, posting date, counter. The caller's actor and number are overwritten, never honoured.
CREATE FUNCTION app.journal_entry_stamp() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
    v_user uuid;
    v_number bigint;
  BEGIN
    SELECT t.kind, t.user_id INTO v_kind, v_user
      FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'journal entries need a signed-in user' USING ERRCODE = '42501';
    END IF;
    IF NOT coalesce(app.has_role(NEW.entity_id, 'manager'), false) THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "journal_entry"' USING ERRCODE = '42501';
    END IF;
    IF NOT app.posting_date_allowed(NEW.entity_id, NEW.posting_date) THEN
      RAISE EXCEPTION 'posting date not allowed' USING ERRCODE = '23514';
    END IF;
    IF (NEW.reverses_entry_id IS NOT NULL OR NEW.replaces_entry_id IS NOT NULL) AND EXISTS (
         SELECT 1 FROM public.journal_entry o
         WHERE o.id IN (NEW.reverses_entry_id, NEW.replaces_entry_id) AND o.entity_id = NEW.entity_id
           AND o.reverses_entry_id IS NOT NULL) THEN
      RAISE EXCEPTION 'a reversal cannot be corrected' USING ERRCODE = '23514';
    END IF;
    UPDATE public.entity_journal_counter SET last_number = last_number + 1
      WHERE entity_id = NEW.entity_id RETURNING last_number INTO v_number;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no journal counter for entity %', NEW.entity_id USING ERRCODE = 'P0002';
    END IF;
    NEW.journal_number := v_number;
    NEW.actor_kind := 'user';
    NEW.actor_id := v_user;
    NEW.created_txid := pg_catalog.pg_current_xact_id();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- X2: a reversal mirrors its original, line for line, with the amounts negated (memo is not compared). Queued by the reversal's own insert and run
-- at commit, when its lines exist. EXCEPT treats two NULL rates as equal, and a rate against NULL as different.
CREATE FUNCTION app.check_reversal_mirror() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.reverses_entry_id IS NULL THEN RETURN NULL; END IF;
    IF EXISTS (
         (SELECT l.line_no, l.account_id, l.currency, l.native_amount, l.base_amount, l.fx_rate
            FROM public.journal_line l WHERE l.entry_id = NEW.id
          EXCEPT
          SELECT o.line_no, o.account_id, o.currency, -o.native_amount, -o.base_amount, o.fx_rate
            FROM public.journal_line o WHERE o.entry_id = NEW.reverses_entry_id))
       OR EXISTS (
         (SELECT o.line_no, o.account_id, o.currency, -o.native_amount, -o.base_amount, o.fx_rate
            FROM public.journal_line o WHERE o.entry_id = NEW.reverses_entry_id
          EXCEPT
          SELECT l.line_no, l.account_id, l.currency, l.native_amount, l.base_amount, l.fx_rate
            FROM public.journal_line l WHERE l.entry_id = NEW.id)) THEN
      RAISE EXCEPTION 'journal entry % does not mirror %', NEW.id, NEW.reverses_entry_id USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- A line joins an entry only in the transaction that inserted it (security-conditions §2). created_txid is the top-level transaction id,
-- so a savepoint does not matter. An entry that does not exist is left to the foreign key.
CREATE FUNCTION app.journal_line_open_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_tx pg_catalog.xid8;
  BEGIN
    -- The user comes from app.current_user_id() and nothing else. No user in context: refused before any lookup, whoever the caller is.
    IF app.current_user_id() IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    -- A signed-in caller who does not manage the line's entity gets the row policy's own text before any lookup, so the answer is the same
    -- for an entry that exists in another entity and one that does not.
    IF NOT coalesce(app.has_role(NEW.entity_id, 'manager'), false) THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "journal_line"' USING ERRCODE = '42501';
    END IF;
    SELECT e.created_txid INTO v_tx FROM public.journal_entry e WHERE e.id = NEW.entry_id AND e.entity_id = NEW.entity_id;
    IF FOUND AND v_tx <> pg_catalog.pg_current_xact_id() THEN
      RAISE EXCEPTION 'journal entry % is posted', NEW.entry_id USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
    $fn$;--> statement-breakpoint

-- The balance check, queued by an entry insert and by each line insert, run at commit. Per entry, over its own lines, and a definer
-- so that no RLS filter can hide a line from the sum.
CREATE FUNCTION app.check_entry_balanced() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entry uuid;
    v_count bigint;
    v_sum numeric;
  BEGIN
    IF TG_TABLE_NAME = 'journal_entry' THEN
      v_entry := NEW.id;
    ELSE
      v_entry := NEW.entry_id;
    END IF;
    SELECT count(*), coalesce(sum(l.base_amount), 0) INTO v_count, v_sum FROM public.journal_line l WHERE l.entry_id = v_entry;
    IF v_count < 2 THEN
      RAISE EXCEPTION 'journal entry % has fewer than two lines', v_entry USING ERRCODE = '23514';
    END IF;
    IF v_sum <> 0 THEN
      RAISE EXCEPTION 'journal entry % is not balanced', v_entry USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.create_journal_counter(), app.journal_entry_stamp(), app.check_entry_balanced(), app.journal_line_open_entry(), app.check_reversal_mirror() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.create_journal_counter(), app.journal_entry_stamp(), app.check_entry_balanced(), app.journal_line_open_entry(), app.check_reversal_mirror() TO poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint

-- (4) The triggers. The counter's creator is ENABLE ALWAYS: every entity row gets its counter however it was inserted (R3).
CREATE TRIGGER entity_90_journal_counter AFTER INSERT ON public.entity
  FOR EACH ROW EXECUTE FUNCTION app.create_journal_counter();--> statement-breakpoint
ALTER TABLE public.entity ENABLE ALWAYS TRIGGER entity_90_journal_counter;--> statement-breakpoint
CREATE TRIGGER journal_entry_10_stamp BEFORE INSERT ON public.journal_entry
  FOR EACH ROW EXECUTE FUNCTION app.journal_entry_stamp();--> statement-breakpoint
CREATE TRIGGER journal_line_10_open_entry BEFORE INSERT ON public.journal_line
  FOR EACH ROW EXECUTE FUNCTION app.journal_line_open_entry();--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_10_open_entry;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_20_lines AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_entry_balanced();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_30_mirror AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_reversal_mirror();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_line_20_balanced AFTER INSERT ON public.journal_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_entry_balanced();--> statement-breakpoint
-- Replica mode (session_replication_role) skips an origin trigger. The stamp, the balance checks and the mirror check are therefore ALWAYS too,
-- so a session that sets replica mode cannot post an unnumbered, unbalanced or unmirrored entry. pg_restore --disable-triggers still switches them off.
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_10_stamp, ENABLE ALWAYS TRIGGER journal_entry_20_lines, ENABLE ALWAYS TRIGGER journal_entry_30_mirror;--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_20_balanced;--> statement-breakpoint

-- (5) R11: one counter row at 0 for every live entity, written by poly_journal through its own INSERT policy. The temporary read of
-- entity is column-exact and limited to live rows, and is gone again in this file. A clash fails the migration loudly.
GRANT SELECT (id, purged_at) ON public.entity TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_journal_backfill ON public.entity FOR SELECT TO poly_journal USING (purged_at IS NULL);--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
INSERT INTO public.entity_journal_counter (entity_id, last_number) SELECT e.id, 0 FROM public.entity e WHERE e.purged_at IS NULL;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY entity_journal_backfill ON public.entity;--> statement-breakpoint
REVOKE SELECT (id, purged_at) ON public.entity FROM poly_journal;--> statement-breakpoint

-- poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.create_journal_counter(), app.journal_entry_stamp(), app.check_entry_balanced(), app.journal_line_open_entry(), app.check_reversal_mirror() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;
