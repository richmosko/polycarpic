-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-220 ruling §3 (reviews/POLY-220/ruling.md @ 130e9662; seceng SC1 to SC16): feed ranges for custodial accounts.
-- Order: the table, view, grants, policies and FORCE as poly_owner; the guard (invoker, poly_owner); the helper and definers as poly_journal (the audit
-- as poly_govern); the triggers; the replaced functions; the backfill and its postcondition as poly_journal; CREATE on app revoked at the end.
--
-- Does any statement here touch a row that already exists? Yes, one: the backfill (3.7) INSERTs one `backfilled` version per custodial account that holds
-- a raw row, an import line or an adjustment line. It reads, never updates or deletes. Its postcondition (five counts) raises and rolls the file back.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern;--> statement-breakpoint

-- (1) 3.1 The table: one row per version of one feed. Insert-only; the guard below is the only way a row gets in.
CREATE TABLE public.custodial_feed_range (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  custodial_account_id uuid NOT NULL,
  feed_id uuid NOT NULL,
  supersedes_id uuid,
  kind text NOT NULL,
  starts_on date NOT NULL,
  ends_on date,
  moved_from date,
  connection_id uuid,
  provider_account_id uuid,
  reason text,
  actor_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custodial_feed_range_entity_id_id_key UNIQUE (entity_id, id),
  CONSTRAINT custodial_feed_range_supersedes_key UNIQUE (supersedes_id),
  CONSTRAINT custodial_feed_range_custodial_fk FOREIGN KEY (entity_id, custodial_account_id) REFERENCES public.custodial_account (entity_id, id),
  CONSTRAINT custodial_feed_range_supersedes_fk FOREIGN KEY (entity_id, supersedes_id) REFERENCES public.custodial_feed_range (entity_id, id),
  CONSTRAINT custodial_feed_range_provider_fk FOREIGN KEY (entity_id, connection_id, provider_account_id) REFERENCES public.provider_account (entity_id, connection_id, id),
  CONSTRAINT custodial_feed_range_kind_check CHECK (kind IN ('backfilled', 'started', 'moved', 'ended')),
  CONSTRAINT custodial_feed_range_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT custodial_feed_range_provider_pair_check CHECK ((connection_id IS NULL) = (provider_account_id IS NULL)),
  CONSTRAINT custodial_feed_range_reason_check CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500),
  CONSTRAINT custodial_feed_range_moved_reason_check CHECK (kind <> 'moved' OR reason IS NOT NULL),
  CONSTRAINT custodial_feed_range_actor_check CHECK ((kind = 'backfilled') = (actor_user_id IS NULL)),
  CONSTRAINT custodial_feed_range_moved_from_check CHECK ((kind = 'moved') = (moved_from IS NOT NULL))
);--> statement-breakpoint
CREATE INDEX custodial_feed_range_account_idx ON public.custodial_feed_range (entity_id, custodial_account_id);--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.custodial_feed_range FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.custodial_feed_range FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.custodial_feed_range TO poly_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.custodial_feed_range TO poly_journal;--> statement-breakpoint
GRANT SELECT (entity_id), DELETE ON public.custodial_feed_range TO poly_purge;--> statement-breakpoint
CREATE POLICY custodial_feed_range_select ON public.custodial_feed_range FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY custodial_feed_range_journal_select ON public.custodial_feed_range FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY custodial_feed_range_journal_insert ON public.custodial_feed_range FOR INSERT TO poly_journal WITH CHECK (true);--> statement-breakpoint
CREATE POLICY custodial_feed_purge_select ON public.custodial_feed_range FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY custodial_feed_purge_delete ON public.custodial_feed_range FOR DELETE TO poly_purge USING (true);--> statement-breakpoint

-- (2) 3.2 The view of current versions: those no later version supersedes.
CREATE VIEW public.custodial_feed_current WITH (security_invoker = true) AS
  SELECT r.* FROM public.custodial_feed_range r
   WHERE NOT EXISTS (SELECT 1 FROM public.custodial_feed_range s WHERE s.entity_id = r.entity_id AND s.supersedes_id = r.id);--> statement-breakpoint
REVOKE ALL ON public.custodial_feed_current FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.custodial_feed_current TO poly_app, poly_journal;--> statement-breakpoint

-- (3) 3.4 The guard. Invoker, so current_user names the writer. Owner poly_owner; not in definers.json.
CREATE FUNCTION app.guard_feed_range() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_sup public.custodial_feed_range%ROWTYPE;
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'feed ranges are append-only' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' THEN
      IF current_user = 'poly_purge'
         AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = OLD.entity_id AND e.purged_at IS NOT NULL) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'feed ranges are append-only' USING ERRCODE = '42501';
    END IF;
    IF current_user IS DISTINCT FROM 'poly_journal' THEN
      RAISE EXCEPTION 'feed ranges are written by their definers' USING ERRCODE = '42501';
    END IF;
    -- Locks first (seceng 7.1), and a lock that matches no row gives no order at all.
    PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id = NEW.entity_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entity % has no write sequence', NEW.entity_id USING ERRCODE = 'XX000';
    END IF;
    -- The version rules (B4).
    IF (NEW.supersedes_id IS NULL) IS DISTINCT FROM (NEW.kind IN ('backfilled', 'started')) THEN
      RAISE EXCEPTION 'custodial account % feed version is not valid', NEW.custodial_account_id USING ERRCODE = '23514';
    END IF;
    IF NEW.supersedes_id IS NOT NULL THEN
      SELECT * INTO v_sup FROM public.custodial_feed_range s WHERE s.entity_id = NEW.entity_id AND s.id = NEW.supersedes_id;
      IF NOT FOUND
         OR v_sup.ends_on IS NOT NULL
         OR v_sup.custodial_account_id IS DISTINCT FROM NEW.custodial_account_id
         OR v_sup.feed_id IS DISTINCT FROM NEW.feed_id
         OR EXISTS (SELECT 1 FROM public.custodial_feed_range x WHERE x.entity_id = NEW.entity_id AND x.supersedes_id = NEW.supersedes_id)
         OR (NEW.kind = 'moved' AND (NEW.ends_on IS NOT NULL OR NEW.moved_from IS DISTINCT FROM v_sup.starts_on))
         OR (NEW.kind = 'ended' AND NEW.starts_on IS DISTINCT FROM v_sup.starts_on) THEN
        RAISE EXCEPTION 'custodial account % feed version is not valid', NEW.custodial_account_id USING ERRCODE = '23514';
      END IF;
    END IF;
    -- No overlap with another current range of the account, and never two open ranges. An empty range covers no day and overlaps nothing.
    IF NEW.ends_on IS DISTINCT FROM NEW.starts_on AND EXISTS (
         SELECT 1 FROM public.custodial_feed_current c
          WHERE c.entity_id = NEW.entity_id AND c.custodial_account_id = NEW.custodial_account_id
            AND c.id IS DISTINCT FROM NEW.supersedes_id
            AND c.ends_on IS DISTINCT FROM c.starts_on
            AND c.starts_on < coalesce(NEW.ends_on, 'infinity'::date)
            AND NEW.starts_on < coalesce(c.ends_on, 'infinity'::date)) THEN
      RAISE EXCEPTION 'custodial account % feed ranges overlap', NEW.custodial_account_id USING ERRCODE = '23514';
    END IF;
    IF NEW.ends_on IS NULL AND EXISTS (
         SELECT 1 FROM public.custodial_feed_current c
          WHERE c.entity_id = NEW.entity_id AND c.custodial_account_id = NEW.custodial_account_id
            AND c.id IS DISTINCT FROM NEW.supersedes_id AND c.ends_on IS NULL) THEN
      RAISE EXCEPTION 'custodial account % feed ranges overlap', NEW.custodial_account_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.guard_feed_range() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_10_guard BEFORE INSERT OR UPDATE OR DELETE ON public.custodial_feed_range
  FOR EACH ROW EXECUTE FUNCTION app.guard_feed_range();--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_10_guard;--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_91_no_truncate BEFORE TRUNCATE ON public.custodial_feed_range FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_91_no_truncate;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.bump_write_seq() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_95_write_seq_ins AFTER INSERT ON public.custodial_feed_range REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_95_write_seq_upd AFTER UPDATE ON public.custodial_feed_range REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_95_write_seq_del AFTER DELETE ON public.custodial_feed_range REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_95_write_seq_ins;--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_95_write_seq_upd;--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_95_write_seq_del;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.bump_write_seq() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (4) New grants and the policies they need (3.5), and the revoke from poly_app (D1): the map is poly_journal's alone now.
SET ROLE poly_govern;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.step_up_fresh() TO poly_journal;--> statement-breakpoint
SET ROLE poly_authz;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.seat_locked(uuid, uuid) TO poly_journal;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
GRANT SELECT (id, entity_id, state, created_at) ON public.provider_connection TO poly_journal;--> statement-breakpoint
CREATE POLICY provider_connection_journal_select ON public.provider_connection FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
GRANT SELECT (connection_id, tracked) ON public.provider_account TO poly_journal;--> statement-breakpoint
GRANT UPDATE (custodial_account_id, tracked) ON public.provider_account TO poly_journal;--> statement-breakpoint
CREATE POLICY provider_account_journal_update ON public.provider_account FOR UPDATE TO poly_journal USING (true) WITH CHECK (true);--> statement-breakpoint
REVOKE UPDATE (custodial_account_id) ON public.provider_account FROM poly_app;--> statement-breakpoint
-- The backfill below reads live entities; the grant and policy are dropped again after it (0036's form).
GRANT SELECT (id, purged_at) ON public.entity TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_feeds_backfill ON public.entity FOR SELECT TO poly_journal USING (purged_at IS NULL);--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint

-- (5) 3.3 The one reader of coverage: the start of the current range that covers the day, or NULL.
CREATE FUNCTION app.feed_start_at(p_entity uuid, p_custodial uuid, p_day date) RETURNS date
  LANGUAGE sql STABLE
  SET search_path = ''
  AS $fn$
    SELECT c.starts_on FROM public.custodial_feed_current c
     WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial AND c.starts_on <= p_day AND (c.ends_on IS NULL OR p_day < c.ends_on)
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.feed_start_at(uuid, uuid, date) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.feed_start_at(uuid, uuid, date) TO poly_app, poly_journal;--> statement-breakpoint

-- (6) 3.5 app.map_provider_account: the one writer of provider_account.custodial_account_id. The order is ruling 2's (B3).
CREATE FUNCTION app.map_provider_account(p_entity uuid, p_pa uuid, p_custodial uuid, p_start date) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_old uuid;
    v_conn uuid;
    v_state text;
    v_tracked boolean;
    v_open public.custodial_feed_current%ROWTYPE;
    v_oldopen public.custodial_feed_current%ROWTYPE;
    v_opens boolean := false;
    v_ends boolean := false;
    v_end date;
    v_prev date;
  BEGIN
    -- 1, 2: a session user (seceng N2: the caller is a session, unlink_connection's form), a manager on an unlocked seat, the provider account and the target in p_entity. One refusal for every miss.
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF NOT app.has_role(p_entity, 'manager') OR app.seat_locked(p_entity, v_user)
       OR NOT EXISTS (SELECT 1 FROM public.provider_account p WHERE p.entity_id = p_entity AND p.id = p_pa)
       OR (p_custodial IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = p_entity AND c.id = p_custodial)) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    -- 3: the entity lock, then the provider account row.
    PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id = p_entity FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entity % has no write sequence', p_entity USING ERRCODE = 'XX000';
    END IF;
    SELECT p.custodial_account_id, p.connection_id, p.tracked INTO v_old, v_conn, v_tracked
      FROM public.provider_account p WHERE p.entity_id = p_entity AND p.id = p_pa FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF p_custodial IS NOT DISTINCT FROM v_old THEN
      -- Addendum 5 (6): the no-op compares both columns. The same custodial account with a different `tracked` writes `tracked` alone: no range, no step-up.
      IF v_tracked IS DISTINCT FROM (p_custodial IS NOT NULL) THEN
        UPDATE public.provider_account SET tracked = (p_custodial IS NOT NULL) WHERE entity_id = p_entity AND id = p_pa;
      END IF;
      RETURN;
    END IF;
    SELECT k.state INTO v_state FROM public.provider_connection k WHERE k.entity_id = p_entity AND k.id = v_conn;

    -- 4: does the call open or end a range?
    IF p_custodial IS NOT NULL THEN
      SELECT * INTO v_open FROM public.custodial_feed_current c
       WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial AND c.ends_on IS NULL;
      IF FOUND THEN
        RAISE EXCEPTION 'custodial account % already has an open feed', p_custodial USING ERRCODE = '23514';
      END IF;
      v_opens := true;
    END IF;
    IF v_old IS NOT NULL THEN
      SELECT * INTO v_oldopen FROM public.custodial_feed_current c
       WHERE c.entity_id = p_entity AND c.custodial_account_id = v_old AND c.ends_on IS NULL;
      v_ends := FOUND AND NOT EXISTS (SELECT 1 FROM public.provider_account q JOIN public.provider_connection k ON k.entity_id = q.entity_id AND k.id = q.connection_id
                                       WHERE q.entity_id = p_entity AND q.custodial_account_id = v_old AND q.id <> p_pa AND k.state = 'linked');
    END IF;
    IF (v_opens OR v_ends) AND NOT app.step_up_fresh() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;

    -- 5: the dates. First the range this provider account leaves ends (E1, computed before its row changes: its own rows count), then the new one opens.
    IF v_ends THEN
      SELECT greatest(max(t.d) + 1, v_oldopen.starts_on) INTO v_end FROM (
        SELECT max(rt.posted_date) AS d FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
         WHERE p.entity_id = p_entity AND p.custodial_account_id = v_old
        UNION ALL
        SELECT max(e.posting_date) FROM public.journal_line l
          JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
          JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
          JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
         WHERE l.entity_id = p_entity AND a.custodial_account_id = v_old AND e.source_ref IN ('import', 'adjustment')
           AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
           AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
      ) t;
      INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, supersedes_id, kind, starts_on, ends_on, connection_id, provider_account_id, actor_user_id)
        VALUES (p_entity, v_old, v_oldopen.feed_id, v_oldopen.id, 'ended', v_oldopen.starts_on, coalesce(v_end, v_oldopen.starts_on),
                v_oldopen.connection_id, v_oldopen.provider_account_id, v_user);
    END IF;
    IF v_opens THEN
      IF v_state IS DISTINCT FROM 'linked' THEN
        RAISE EXCEPTION 'provider account % is not on a linked connection', p_pa USING ERRCODE = '23514';
      END IF;
      IF p_start IS NULL THEN
        RAISE EXCEPTION 'feed start is required' USING ERRCODE = '22023';
      END IF;
      IF p_start > (pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date + 1 THEN
        RAISE EXCEPTION 'feed start % is after today', p_start USING ERRCODE = '23514';
      END IF;
      SELECT max(c.ends_on) INTO v_prev FROM public.custodial_feed_current c WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial;
      IF v_prev IS NOT NULL AND p_start < v_prev THEN
        RAISE EXCEPTION 'custodial account % feed start reaches into an earlier feed', p_custodial USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM public.journal_line l
                  JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                  JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                  JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                 WHERE l.entity_id = p_entity AND a.custodial_account_id = p_custodial AND e.source_ref IN ('manual', 'opening') AND e.posting_date >= p_start
                   AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                   AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) THEN
        RAISE EXCEPTION 'custodial account % has an entry by hand dated on or after %', p_custodial, p_start USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, connection_id, provider_account_id, actor_user_id)
        SELECT g.id, p_entity, p_custodial, g.id, 'started', p_start, v_conn, p_pa, v_user FROM (SELECT gen_random_uuid() AS id) g;
    END IF;
    UPDATE public.provider_account SET custodial_account_id = p_custodial, tracked = (p_custodial IS NOT NULL)
     WHERE entity_id = p_entity AND id = p_pa;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.map_provider_account(uuid, uuid, uuid, date) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.map_provider_account(uuid, uuid, uuid, date) TO poly_app;--> statement-breakpoint

-- (7) 3.5 app.move_feed_start: step-up first (it is unconditional), then ruling 2's order.
CREATE FUNCTION app.move_feed_start(p_entity uuid, p_custodial uuid, p_start date, p_reason text) RETURNS date
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_open public.custodial_feed_current%ROWTYPE;
    v_prev date;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF NOT app.step_up_fresh() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    IF NOT app.has_role(p_entity, 'manager') OR app.seat_locked(p_entity, v_user)
       OR NOT EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = p_entity AND c.id = p_custodial) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id = p_entity FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entity % has no write sequence', p_entity USING ERRCODE = 'XX000';
    END IF;
    SELECT * INTO v_open FROM public.custodial_feed_current c
     WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial AND c.ends_on IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    -- B5: the reason, in the database. NFC, 1 to 500 code points, no control character (C0, DEL, C1) and no bidirectional control.
    IF p_reason IS NULL OR NOT (p_reason IS NFC NORMALIZED) OR char_length(p_reason) NOT BETWEEN 1 AND 500
       OR p_reason ~ ('[\x01-\x1F\x7F-\x9F' || chr(1564) || chr(8206) || chr(8207) || chr(8234) || '-' || chr(8238) || chr(8294) || '-' || chr(8297) || ']') THEN
      RAISE EXCEPTION 'feed move reason is not valid' USING ERRCODE = '22023';
    END IF;
    IF p_start IS NULL THEN
      RAISE EXCEPTION 'feed start is required' USING ERRCODE = '22023';
    END IF;
    IF p_start = v_open.starts_on THEN RETURN p_start; END IF;
    IF p_start < v_open.starts_on THEN
      IF EXISTS (SELECT 1 FROM public.journal_line l
                  JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                  JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                  JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                 WHERE l.entity_id = p_entity AND a.custodial_account_id = p_custodial AND e.source_ref IN ('manual', 'opening') AND e.posting_date >= p_start
                   AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                   AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) THEN
        RAISE EXCEPTION 'custodial account % has an entry by hand dated on or after %', p_custodial, p_start USING ERRCODE = '23514';
      END IF;
      SELECT max(c.ends_on) INTO v_prev FROM public.custodial_feed_current c
       WHERE c.entity_id = p_entity AND c.custodial_account_id = p_custodial AND c.id <> v_open.id;
      IF v_prev IS NOT NULL AND p_start < v_prev THEN
        RAISE EXCEPTION 'custodial account % feed start reaches into an earlier feed', p_custodial USING ERRCODE = '23514';
      END IF;
    ELSE
      IF p_start > (pg_catalog.statement_timestamp() AT TIME ZONE 'UTC')::date + 1 THEN
        RAISE EXCEPTION 'feed start % is after today', p_start USING ERRCODE = '23514';
      END IF;
      -- B6: only lines on or after the current start count; those of earlier, ended ranges do not.
      IF EXISTS (SELECT 1 FROM public.journal_line l
                  JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                  JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                  JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                 WHERE l.entity_id = p_entity AND a.custodial_account_id = p_custodial AND e.source_ref IN ('import', 'adjustment')
                   AND e.posting_date >= v_open.starts_on AND e.posting_date < p_start
                   AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                   AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) THEN
        RAISE EXCEPTION 'custodial account % has an import or adjustment dated before %', p_custodial, p_start USING ERRCODE = '23514';
      END IF;
    END IF;
    INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, supersedes_id, kind, starts_on, moved_from, connection_id, provider_account_id, reason, actor_user_id)
      VALUES (p_entity, p_custodial, v_open.feed_id, v_open.id, 'moved', p_start, v_open.starts_on, v_open.connection_id, v_open.provider_account_id, p_reason, v_user);
    RETURN p_start;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.move_feed_start(uuid, uuid, date, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.move_feed_start(uuid, uuid, date, text) TO poly_app;--> statement-breakpoint

-- (8) 3.5 app.end_connection_feeds: on linked to unlinking, each open range of an account this connection fed, left with no provider account on a linked
-- connection, ends by E1. The AFTER row trigger runs before the statement's bump, so it takes the lock first.
CREATE FUNCTION app.end_connection_feeds() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    r record;
    v_end date;
  BEGIN
    PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id = NEW.entity_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entity % has no write sequence', NEW.entity_id USING ERRCODE = 'XX000';
    END IF;
    FOR r IN
      SELECT DISTINCT c.id, c.feed_id, c.custodial_account_id, c.starts_on, c.connection_id, c.provider_account_id
        FROM public.custodial_feed_current c
        JOIN public.provider_account p ON p.entity_id = c.entity_id AND p.custodial_account_id = c.custodial_account_id AND p.connection_id = NEW.id
       WHERE c.entity_id = NEW.entity_id AND c.ends_on IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.provider_account q JOIN public.provider_connection k ON k.entity_id = q.entity_id AND k.id = q.connection_id
                          WHERE q.entity_id = c.entity_id AND q.custodial_account_id = c.custodial_account_id AND k.state = 'linked')
    LOOP
      SELECT greatest(max(t.d) + 1, r.starts_on) INTO v_end FROM (
        SELECT max(rt.posted_date) AS d FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
         WHERE p.entity_id = NEW.entity_id AND p.custodial_account_id = r.custodial_account_id
        UNION ALL
        SELECT max(e.posting_date) FROM public.journal_line l
          JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
          JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
          JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
         WHERE l.entity_id = NEW.entity_id AND a.custodial_account_id = r.custodial_account_id AND e.source_ref IN ('import', 'adjustment')
           AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
           AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = e.entity_id AND x.reverses_entry_id = e.id)
      ) t;
      INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, supersedes_id, kind, starts_on, ends_on, connection_id, provider_account_id, actor_user_id)
        VALUES (NEW.entity_id, r.custodial_account_id, r.feed_id, r.id, 'ended', r.starts_on, coalesce(v_end, r.starts_on), r.connection_id, r.provider_account_id, app.current_user_id());
    END LOOP;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.end_connection_feeds() FROM PUBLIC;--> statement-breakpoint

-- (9) 3.5 app.check_import_feed (H4): an import entry consuming a raw row on a day its mapped custodial account keeps by hand. Deferred; one function, two triggers.
CREATE FUNCTION app.check_import_feed() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entry uuid;
    v_draft uuid;
    v_raw uuid;
  BEGIN
    IF TG_TABLE_NAME = 'draft' THEN
      v_entry := NEW.entry_id;
      v_draft := NEW.id;
    ELSE
      v_entry := NEW.id;
    END IF;
    IF v_entry IS NULL THEN RETURN NULL; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = v_entry AND e.source_ref = 'import') THEN RETURN NULL; END IF;
    SELECT r.id INTO v_raw
      FROM public.draft d
      JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
      JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id
     WHERE d.entity_id = NEW.entity_id AND d.entry_id = v_entry AND (v_draft IS NULL OR d.id = v_draft)
       AND p.custodial_account_id IS NOT NULL
       AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NULL
     ORDER BY r.posted_date, r.id
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'raw transaction % is dated on a day its account keeps by hand', v_raw USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_import_feed() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.end_connection_feeds(), app.check_import_feed() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER provider_connection_46_feed_end AFTER UPDATE OF state ON public.provider_connection
  FOR EACH ROW WHEN (OLD.state = 'linked' AND NEW.state = 'unlinking') EXECUTE FUNCTION app.end_connection_feeds();--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_46_feed_end;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_48_import_feed AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_feed();--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_48_import_feed;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER draft_48_import_feed AFTER UPDATE OF entry_id ON public.draft
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_import_feed();--> statement-breakpoint
ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_48_import_feed;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.end_connection_feeds(), app.check_import_feed() FROM poly_owner;--> statement-breakpoint

-- (10) The replaced check_manual_line and check_manual_entry, 0054's bodies with L3, M1, F1 and F2 changed (ruling 3.6); the rest is unchanged.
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
      -- M1 (NOT EXISTS: an account the definer cannot read refuses). A line may name the hand predicate, or an active locked account on a day no feed covers.
      SELECT l.account_id INTO v_acct FROM public.journal_line l
       WHERE l.entry_id = NEW.id
         AND NOT EXISTS (SELECT 1 FROM public.ledger_account a WHERE a.entity_id = l.entity_id AND a.id = l.account_id AND (a.custodial_account_id IS NULL AND a.parent_id IS NOT NULL AND a.inactive_at IS NULL AND ((a.class IN ('income', 'expense') AND a.system_key IS NULL AND a.tax_tag IS NOT NULL) OR (a.class IN ('asset', 'liability', 'equity') AND (a.system_key IS NULL OR a.system_key = 'suspense'))) AND (a.nature_class IS NULL OR a.nature_class NOT IN ('fixed_income', 'marketable'))))
         AND NOT EXISTS (SELECT 1 FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                          WHERE a.entity_id = l.entity_id AND a.id = l.account_id AND a.inactive_at IS NULL
                            AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                            AND app.feed_start_at(a.entity_id, a.custodial_account_id, NEW.posting_date) IS NULL)
       LIMIT 1;
      IF FOUND THEN
        IF EXISTS (SELECT 1 FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
                    WHERE a.entity_id = NEW.entity_id AND a.id = v_acct AND a.inactive_at IS NULL
                      AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))) THEN
          RAISE EXCEPTION 'journal line posts to account % on a day its feed covers', v_acct USING ERRCODE = '23514';
        END IF;
        RAISE EXCEPTION 'journal line posts to account %, which takes no postings', v_acct USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;

    -- A1 (adjustment): exactly two lines, one on a locked account and one on Reconciliation adjustments or the hand predicate (D2), on opposite sides.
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
      -- F2: dated on a day a current range of the account covers (an ended range counts); no range, or a day outside every range, refuses.
      SELECT a.custodial_account_id INTO v_cust
        FROM public.journal_line l JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
       WHERE l.entry_id = NEW.id AND EXISTS (SELECT 1 FROM public.custodial_account c WHERE c.entity_id = a.entity_id AND c.id = a.custodial_account_id AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))) LIMIT 1;
      IF app.feed_start_at(NEW.entity_id, v_cust, NEW.posting_date) IS NULL THEN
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
    -- F1 (opening on a locked account): with a current range, dated strictly before the earliest current start and before any live line already on the account.
    -- With no range it is a hand-kept account's opening (H2).
    SELECT a.custodial_account_id INTO v_cust FROM public.ledger_account a WHERE a.entity_id = NEW.entity_id AND a.id = v_other;
    IF v_cust IS NOT NULL THEN
      SELECT min(c.starts_on) INTO v_feed FROM public.custodial_feed_current c WHERE c.entity_id = NEW.entity_id AND c.custodial_account_id = v_cust;
      IF v_feed IS NOT NULL THEN
        SELECT min(e.posting_date) INTO v_first
          FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
         WHERE l.entity_id = NEW.entity_id AND l.account_id = v_other AND e.id <> NEW.id
           AND e.reverses_entry_id IS NULL AND e.source_ref IS DISTINCT FROM 'opening'
           AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id);
        IF NEW.posting_date >= v_feed OR (v_first IS NOT NULL AND NEW.posting_date >= v_first) THEN
          RAISE EXCEPTION 'ledger account % opening balance is not before its feed', v_other USING ERRCODE = '23514';
        END IF;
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

SET ROLE poly_govern;--> statement-breakpoint

-- (11) 3.5 app.audit_feed_range (A1): one audit_event per version, none for a backfilled one; no reason, no amount.
CREATE FUNCTION app.audit_feed_range() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
    v_from date;
    v_to date;
  BEGIN
    IF NEW.kind = 'backfilled' THEN RETURN NULL; END IF;
    -- Addendum 1: reads NEW only. started: null to the start; moved: the replaced start to the new one; ended: null to the end.
    IF NEW.kind = 'started' THEN
      v_to := NEW.starts_on;
    ELSIF NEW.kind = 'moved' THEN
      v_from := NEW.moved_from;
      v_to := NEW.starts_on;
    ELSE
      v_to := NEW.ends_on;
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'custodial_feed.' || (CASE NEW.kind WHEN 'started' THEN 'started' WHEN 'moved' THEN 'moved' ELSE 'ended' END),
            jsonb_build_object('custodial_account_id', NEW.custodial_account_id, 'range_id', NEW.feed_id, 'from', v_from, 'to', v_to));
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_feed_range() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_feed_range() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER custodial_feed_range_50_audit AFTER INSERT ON public.custodial_feed_range
  FOR EACH ROW EXECUTE FUNCTION app.audit_feed_range();--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_50_audit;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_feed_range() FROM poly_owner;--> statement-breakpoint

-- (12) 3.7 The backfill, as poly_journal, and its postcondition.
SET ROLE poly_journal;--> statement-breakpoint
INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, ends_on, connection_id, provider_account_id)
  SELECT g.id, s.entity_id, s.custodial_id, g.id, 'backfilled', s.start_on,
         CASE WHEN s.linked THEN NULL ELSE greatest(s.last_on + 1, s.start_on) END,
         s.connection_id, s.provider_account_id
    FROM (
      SELECT x.entity_id, x.custodial_id, x.connection_id, x.provider_account_id,
             coalesce(least(x.raw_min, x.imp_min, x.adj_min), x.conn_min) AS start_on,
             greatest(x.raw_max, x.imp_max, x.adj_max) AS last_on,
             EXISTS (SELECT 1 FROM public.provider_account q JOIN public.provider_connection k ON k.entity_id = q.entity_id AND k.id = q.connection_id
                      WHERE q.entity_id = x.entity_id AND q.custodial_account_id = x.custodial_id AND k.state = 'linked') AS linked
        FROM (
          SELECT c.entity_id, c.id AS custodial_id,
                 (SELECT p.connection_id FROM public.provider_account p
                   WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.id
                   ORDER BY (SELECT min(rt.posted_date) FROM public.raw_transaction rt WHERE rt.entity_id = p.entity_id AND rt.provider_account_id = p.id) NULLS LAST, p.id LIMIT 1) AS connection_id,
                 (SELECT p.id FROM public.provider_account p
                   WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.id
                   ORDER BY (SELECT min(rt.posted_date) FROM public.raw_transaction rt WHERE rt.entity_id = p.entity_id AND rt.provider_account_id = p.id) NULLS LAST, p.id LIMIT 1) AS provider_account_id,
                 -- Addendum 2 §7 (d): mapped on a linked connection, so an account with no row at all starts at the connection's UTC creation date (earliest of several)
                 (SELECT min((k.created_at AT TIME ZONE 'UTC')::date) FROM public.provider_account p JOIN public.provider_connection k ON k.entity_id = p.entity_id AND k.id = p.connection_id
                   WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.id AND k.state = 'linked') AS conn_min,
                 (SELECT min(rt.posted_date) FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
                   WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.id) AS raw_min,
                 (SELECT max(rt.posted_date) FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
                   WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.id) AS raw_max,
                 (SELECT min(e.posting_date) FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                   WHERE a.entity_id = c.entity_id AND a.custodial_account_id = c.id AND e.source_ref = 'import'
                     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                     AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) AS imp_min,
                 (SELECT max(e.posting_date) FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                   WHERE a.entity_id = c.entity_id AND a.custodial_account_id = c.id AND e.source_ref = 'import'
                     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                     AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) AS imp_max,
                 (SELECT min(e.posting_date) FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                   WHERE a.entity_id = c.entity_id AND a.custodial_account_id = c.id AND e.source_ref = 'adjustment'
                     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                     AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) AS adj_min,
                 (SELECT max(e.posting_date) FROM public.journal_line l JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
                    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
                   WHERE a.entity_id = c.entity_id AND a.custodial_account_id = c.id AND e.source_ref = 'adjustment'
                     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
                     AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)) AS adj_max
            FROM public.custodial_account c JOIN public.entity en ON en.id = c.entity_id AND en.purged_at IS NULL
        ) x
       WHERE coalesce(least(x.raw_min, x.imp_min, x.adj_min), x.conn_min) IS NOT NULL
    ) s, LATERAL (SELECT gen_random_uuid() AS id) g;--> statement-breakpoint

DO $mig$
DECLARE
  v_n bigint;
BEGIN
  -- 1: live adjustment lines on a locked account whose date is not covered.
  SELECT count(*) INTO v_n FROM public.journal_line l
    JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
    JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
   WHERE e.source_ref = 'adjustment' AND e.reverses_entry_id IS NULL
     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
     AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
     AND app.feed_start_at(a.entity_id, a.custodial_account_id, e.posting_date) IS NULL;
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 1 USING ERRCODE = '23514'; END IF;
  -- 2: live import entries consuming a raw row whose date is not covered for its mapped custodial account.
  SELECT count(*) INTO v_n FROM public.draft d
    JOIN public.journal_entry e ON e.entity_id = d.entity_id AND e.id = d.entry_id AND e.source_ref = 'import' AND e.reverses_entry_id IS NULL
    JOIN public.raw_transaction r ON r.entity_id = d.entity_id AND r.id = d.raw_transaction_id
    JOIN public.provider_account p ON p.entity_id = r.entity_id AND p.id = r.provider_account_id AND p.custodial_account_id IS NOT NULL
   WHERE NOT EXISTS (SELECT 1 FROM public.journal_entry x WHERE x.entity_id = e.entity_id AND x.reverses_entry_id = e.id)
     AND app.feed_start_at(r.entity_id, p.custodial_account_id, r.posted_date) IS NULL;
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 2 USING ERRCODE = '23514'; END IF;
  -- 3: live manual or opening lines on a locked account whose date is covered.
  SELECT count(*) INTO v_n FROM public.journal_line l
    JOIN public.journal_entry e ON e.entity_id = l.entity_id AND e.id = l.entry_id
    JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
    JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id
   WHERE e.source_ref IN ('manual', 'opening') AND e.reverses_entry_id IS NULL
     AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))
     AND NOT EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = e.entity_id AND r.reverses_entry_id = e.id)
     AND (app.feed_start_at(a.entity_id, a.custodial_account_id, e.posting_date) IS NOT NULL
          -- Addendum 2 §7: any live hand line, whatever its date, on the locked account of a case-(d) account (a range opened from the connection's creation date)
          OR EXISTS (SELECT 1 FROM public.custodial_feed_range f WHERE f.entity_id = a.entity_id AND f.custodial_account_id = a.custodial_account_id AND f.kind = 'backfilled'
                      AND NOT EXISTS (SELECT 1 FROM public.raw_transaction rt JOIN public.provider_account p ON p.entity_id = rt.entity_id AND p.id = rt.provider_account_id
                                       WHERE p.entity_id = a.entity_id AND p.custodial_account_id = a.custodial_account_id)
                      AND NOT EXISTS (SELECT 1 FROM public.journal_line l2 JOIN public.journal_entry e2 ON e2.entity_id = l2.entity_id AND e2.id = l2.entry_id
                                       WHERE l2.entity_id = a.entity_id AND l2.account_id = a.id AND e2.source_ref IN ('import', 'adjustment'))));
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 3 USING ERRCODE = '23514'; END IF;
  -- 4: custodial accounts with two current open ranges, or overlapping current ranges.
  SELECT count(DISTINCT a.custodial_account_id) INTO v_n FROM public.custodial_feed_current a
    JOIN public.custodial_feed_current b ON b.entity_id = a.entity_id AND b.custodial_account_id = a.custodial_account_id AND b.id <> a.id
   WHERE (a.ends_on IS NULL AND b.ends_on IS NULL)
      OR (a.ends_on IS DISTINCT FROM a.starts_on AND b.ends_on IS DISTINCT FROM b.starts_on
          AND a.starts_on < coalesce(b.ends_on, 'infinity'::date) AND b.starts_on < coalesce(a.ends_on, 'infinity'::date));
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 4 USING ERRCODE = '23514'; END IF;
  -- 5: custodial accounts with a raw row on a mapped provider account and no range.
  SELECT count(DISTINCT p.custodial_account_id) INTO v_n FROM public.provider_account p
    JOIN public.raw_transaction r ON r.entity_id = p.entity_id AND r.provider_account_id = p.id
   WHERE p.custodial_account_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.custodial_feed_current c WHERE c.entity_id = p.entity_id AND c.custodial_account_id = p.custodial_account_id);
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 5 USING ERRCODE = '23514'; END IF;
  -- 6 (Addendum 2): open current ranges with no provider account mapped on a linked connection (an unmap could never end them).
  SELECT count(*) INTO v_n FROM public.custodial_feed_current c
   WHERE c.ends_on IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.provider_account p JOIN public.provider_connection k ON k.entity_id = p.entity_id AND k.id = p.connection_id
                      WHERE p.entity_id = c.entity_id AND p.custodial_account_id = c.custodial_account_id AND k.state = 'linked');
  IF v_n <> 0 THEN RAISE EXCEPTION 'POLY-220: backfill check % failed', 6 USING ERRCODE = '23514'; END IF;
END
$mig$;--> statement-breakpoint

-- The backfill's entity read goes away again.
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY entity_feeds_backfill ON public.entity;--> statement-breakpoint
REVOKE SELECT (id, purged_at) ON public.entity FROM poly_journal;--> statement-breakpoint

-- CREATE OR REPLACE kept each replaced function's ACL (EXECUTE for no login role), so no GRANT or REVOKE repeats for them.
REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern;
