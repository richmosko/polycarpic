-- POLY-253 (plan items 2, 3, 9; seams.md @ 6849c5dc1 §1, §3): the provider's account type and institution on provider_account, and the feed start
-- the first import reads from. The ALTERs are drizzle's (schema/import.ts); the grants and the replaced definer are hand-written below.
-- Does any statement here touch a row that already exists? No: three nullable columns with no default, and CHECKs every NULL passes.
-- The replaced app.map_provider_account is 0055's body with only its last UPDATE changed. Ends on poly_owner, with CREATE on app revoked.
-- (1) The columns.
ALTER TABLE "provider_account" ADD COLUMN "account_type" text;--> statement-breakpoint
ALTER TABLE "provider_account" ADD COLUMN "institution_name" text;--> statement-breakpoint
ALTER TABLE "provider_account" ADD COLUMN "first_import_from" date;--> statement-breakpoint
ALTER TABLE "provider_account" ADD CONSTRAINT "provider_account_account_type_check" CHECK ("provider_account"."account_type" IN ('checking','savings','brokerage','crypto_wallet','credit_card'));--> statement-breakpoint
ALTER TABLE "provider_account" ADD CONSTRAINT "provider_account_institution_name_check" CHECK (char_length("provider_account"."institution_name") BETWEEN 1 AND 80 AND "provider_account"."institution_name" = btrim("provider_account"."institution_name") AND "provider_account"."institution_name" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]');--> statement-breakpoint

-- (2) Grants. The link inserts the two provider labels under the session (poly_app); first_import_from is written and cleared by the map definer
-- (poly_journal), and cleared by the import that finishes it (poly_worker); poly_app holds no UPDATE on it. SELECT is already table-wide for each role.
GRANT INSERT (account_type, institution_name) ON public.provider_account TO poly_app;--> statement-breakpoint
GRANT UPDATE (first_import_from) ON public.provider_account TO poly_journal;--> statement-breakpoint
GRANT UPDATE (first_import_from) ON public.provider_account TO poly_worker;--> statement-breakpoint

-- (3) app.map_provider_account, 0055's body: a map that opens a feed sets first_import_from to its start, and any other change of target clears it.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.map_provider_account(p_entity uuid, p_pa uuid, p_custodial uuid, p_start date) RETURNS void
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
    -- POLY-253: a map that opens a feed marks its first import to read from the feed start; an unmap clears the mark.
    UPDATE public.provider_account SET custodial_account_id = p_custodial, tracked = (p_custodial IS NOT NULL),
           first_import_from = CASE WHEN v_opens THEN p_start END
     WHERE entity_id = p_entity AND id = p_pa;
  END
  $fn$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;
