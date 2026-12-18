CREATE TABLE "entity_import_settings" (
	"entity_id" uuid PRIMARY KEY NOT NULL,
	"schedule" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_import_settings_schedule_check" CHECK ("entity_import_settings"."schedule" IN ('6h','12h','daily','off'))
);
--> statement-breakpoint
ALTER TABLE "entity_import_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "provider_account" ALTER COLUMN "tracked" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "entity_import_settings" ADD CONSTRAINT "entity_import_settings_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batch_connection_started_idx" ON "import_batch" USING btree ("connection_id","started_at" DESC NULLS LAST);--> statement-breakpoint

-- POLY-204 (ruling §2, §3): the hand-written half. Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- Order: grants and policies (G1 to G5), entity_import_settings' rules and FORCE, poly_authz's definers (allowance, schedule read, request),
-- poly_govern's audit of a schedule change, the write sequence, the ALWAYS list. Ends on poly_owner, with CREATE on app revoked.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- G1, G2: the definer owner's reads of the due facts. No other column of either table.
GRANT SELECT (entity_id, connection_id, started_at) ON public.import_batch TO poly_authz;--> statement-breakpoint
CREATE POLICY import_batch_authz_read ON public.import_batch FOR SELECT TO poly_authz USING (true);--> statement-breakpoint
GRANT SELECT (entity_id, connection_id, tracked, first_import_from) ON public.provider_account TO poly_authz;--> statement-breakpoint
CREATE POLICY provider_account_authz_read ON public.provider_account FOR SELECT TO poly_authz USING (true);--> statement-breakpoint

-- entity_import_settings: G3 the schedule read, G4 a manager's choice, the purge pair as provider_category_map, the truncate guard.
REVOKE ALL ON public.entity_import_settings FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.entity_import_settings TO poly_authz;--> statement-breakpoint
CREATE POLICY entity_import_settings_authz_read ON public.entity_import_settings FOR SELECT TO poly_authz USING (true);--> statement-breakpoint
GRANT SELECT ON public.entity_import_settings TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, schedule) ON public.entity_import_settings TO poly_app;--> statement-breakpoint
GRANT UPDATE (schedule) ON public.entity_import_settings TO poly_app;--> statement-breakpoint
-- D11: any member reads the value (an Off entity's silence is explained); only a manager or owner writes it (SC3).
CREATE POLICY entity_import_settings_select ON public.entity_import_settings FOR SELECT TO poly_app USING (app.has_role(entity_id, 'viewer'));--> statement-breakpoint
CREATE POLICY entity_import_settings_insert ON public.entity_import_settings FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY entity_import_settings_update ON public.entity_import_settings FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
GRANT SELECT, DELETE ON public.entity_import_settings TO poly_purge;--> statement-breakpoint
CREATE POLICY entity_import_settings_purge_select ON public.entity_import_settings FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY entity_import_settings_purge_delete ON public.entity_import_settings FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
-- SC3: a write needs a signed-in session marker (the provider_category_map_stamp rule); the trigger sets updated_at. Invoker, ENABLE ALWAYS.
CREATE FUNCTION app.entity_import_settings_stamp() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'import schedules need a signed-in user' USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.entity_import_settings_stamp() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER entity_import_settings_10_stamp BEFORE INSERT OR UPDATE ON public.entity_import_settings FOR EACH ROW EXECUTE FUNCTION app.entity_import_settings_stamp();--> statement-breakpoint
CREATE TRIGGER entity_import_settings_91_no_truncate BEFORE TRUNCATE ON public.entity_import_settings FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE public.entity_import_settings FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- G5: web reads whether a request is open and when it was made; never who made it.
GRANT SELECT (entity_id, connection_id, kind, requested_at, done_at) ON app.connection_request TO poly_app;--> statement-breakpoint
CREATE POLICY connection_request_app_read ON app.connection_request FOR SELECT TO poly_app USING (app.has_role(entity_id, 'viewer'));--> statement-breakpoint

SET ROLE poly_authz;--> statement-breakpoint

-- R3: each provider's allowance, mirrored by providerSyncAllowance in packages/import (pin test). The fake family contacts no bank; any
-- other id fails safe at one run a day. Never raises: an exception would empty the whole schedule read.
CREATE FUNCTION app.provider_sync_allowance(p_provider text) RETURNS TABLE (per_day integer, min_gap_seconds integer)
  LANGUAGE sql IMMUTABLE
  SET search_path = ''
  AS $$
    SELECT CASE WHEN p_provider = 'fake' OR pg_catalog.starts_with(p_provider, 'fake-') THEN 24 ELSE 1 END,
           CASE WHEN p_provider = 'fake' OR pg_catalog.starts_with(p_provider, 'fake-') THEN 600 ELSE 86400 END
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.provider_sync_allowance(text) FROM PUBLIC;--> statement-breakpoint

-- R4: 0046's body with the due facts added (the return type changes, so DROP and CREATE). The worker decides due with its own clock.
-- `allowance_run_at` is the per_day-th latest batch's start; `reserve_run_at` the (per_day - 4)-th, NULL when per_day <= 4 (SC5: user-caused runs
-- leave the schedule its 4 a day); `sync_requested` is a sync row no batch has answered (R1); `first_import_pending` counts tracked accounts only.
DROP FUNCTION app.job_schedule(text);--> statement-breakpoint
CREATE FUNCTION app.job_schedule(p_job text)
  RETURNS TABLE (entity_id uuid, connection_id uuid, provider text, grant_enc bytea, grant_ciphertext bytea, grant_key_id text, grant_alg_version integer,
                 schedule text, last_run_at timestamptz, allowance_run_at timestamptz, reserve_run_at timestamptz, sync_requested boolean,
                 first_import_pending boolean)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT * FROM app.job_schedule($1)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
      SELECT c.entity_id, c.id, c.provider, g.enc, g.ciphertext, g.key_id, g.alg_version,
             CASE WHEN p_job = 'import_poll' THEN coalesce(s.schedule, '6h') END,
             CASE WHEN p_job = 'import_poll' THEN lr.started_at END,
             CASE WHEN p_job = 'import_poll' THEN ar.started_at END,
             CASE WHEN p_job = 'import_poll' THEN rr.started_at END,
             p_job = 'import_poll' AND sr.requested_at IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM public.import_batch b
                               WHERE b.connection_id = c.id AND b.entity_id = c.entity_id AND b.started_at >= sr.requested_at),
             p_job = 'import_poll' AND EXISTS (SELECT 1 FROM public.provider_account a
                                               WHERE a.connection_id = c.id AND a.entity_id = c.entity_id AND a.tracked AND a.first_import_from IS NOT NULL)
        FROM app.job_grant g
        JOIN public.provider_connection c ON c.id = g.connection_id AND c.entity_id = g.entity_id
        JOIN app.job_targets(p_job) t ON t.connection_id = g.connection_id AND t.entity_id = g.entity_id
        LEFT JOIN public.entity_import_settings s ON s.entity_id = c.entity_id
        LEFT JOIN app.connection_request sr ON sr.connection_id = c.id AND sr.entity_id = c.entity_id AND sr.kind = 'sync' AND sr.done_at IS NULL
        LEFT JOIN LATERAL (SELECT b.started_at FROM public.import_batch b WHERE b.connection_id = c.id AND b.entity_id = c.entity_id
                           ORDER BY b.started_at DESC LIMIT 1) lr ON true
        LEFT JOIN LATERAL (SELECT b.started_at FROM public.import_batch b WHERE b.connection_id = c.id AND b.entity_id = c.entity_id
                           ORDER BY b.started_at DESC
                           OFFSET (SELECT pa.per_day - 1 FROM app.provider_sync_allowance(c.provider) pa) LIMIT 1) ar ON true
        LEFT JOIN LATERAL (SELECT b.started_at FROM public.import_batch b WHERE b.connection_id = c.id AND b.entity_id = c.entity_id
                             AND (SELECT pa.per_day FROM app.provider_sync_allowance(c.provider) pa) > 4
                           ORDER BY b.started_at DESC
                           OFFSET (SELECT pg_catalog.greatest(pa.per_day - 5, 0) FROM app.provider_sync_allowance(c.provider) pa) LIMIT 1) rr ON true
       WHERE p_job IN ('import_poll', 'connection_revoke') AND g.revoked_at IS NULL AND p_job = ANY (g.jobs);
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.job_schedule(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.job_schedule(text) TO poly_worker;--> statement-breakpoint

-- R1 to R3, SC5, SC7: Sync now. The connection matched on id and entity; manager or owner, seat not locked, linked; then health; then an
-- unanswered request is `open`; then Sync now's share (per_day - 4: the schedule keeps its 4), retry_at NULL when there is no share; then one
-- row per connection, inserted or re-stamped. Every refusal of standing is one `not_found`.
CREATE FUNCTION app.request_sync(p_entity uuid, p_connection uuid) RETURNS TABLE (outcome text, at timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_state text;
    v_health text;
    v_provider text;
    v_req timestamptz;
    v_per integer;
    v_gap integer;
    v_last timestamptz;
    v_nth timestamptz;
    v_retry timestamptz;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    SELECT c.state, c.link_health, c.provider INTO v_state, v_health, v_provider FROM public.provider_connection c
      WHERE c.id = p_connection AND c.entity_id = p_entity FOR UPDATE;
    IF NOT FOUND OR app.seat_locked(p_entity, v_user) OR NOT app.has_role(p_entity, 'manager') OR v_state IS DISTINCT FROM 'linked' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF v_health IS DISTINCT FROM 'ok' THEN
      RAISE EXCEPTION 'link_unhealthy' USING ERRCODE = 'P0001';
    END IF;
    SELECT r.requested_at INTO v_req FROM app.connection_request r
      WHERE r.connection_id = p_connection AND r.entity_id = p_entity AND r.kind = 'sync' AND r.done_at IS NULL;
    IF v_req IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.import_batch b
                                         WHERE b.connection_id = p_connection AND b.entity_id = p_entity AND b.started_at >= v_req) THEN
      RETURN QUERY SELECT 'open'::text, v_req;
      RETURN;
    END IF;
    SELECT a.per_day, a.min_gap_seconds INTO v_per, v_gap FROM app.provider_sync_allowance(v_provider) a;
    SELECT b.started_at INTO v_last FROM public.import_batch b WHERE b.connection_id = p_connection AND b.entity_id = p_entity
      ORDER BY b.started_at DESC LIMIT 1;
    IF v_per <= 4 THEN
      RETURN QUERY SELECT 'provider_limit'::text, NULL::timestamptz;
      RETURN;
    END IF;
    SELECT b.started_at INTO v_nth FROM public.import_batch b WHERE b.connection_id = p_connection AND b.entity_id = p_entity
      ORDER BY b.started_at DESC OFFSET v_per - 5 LIMIT 1;
    v_retry := pg_catalog.greatest(v_last + pg_catalog.make_interval(secs => v_gap), v_nth + interval '24 hours');
    IF v_retry IS NOT NULL AND v_retry > pg_catalog.now() THEN
      RETURN QUERY SELECT 'provider_limit'::text, v_retry;
      RETURN;
    END IF;
    INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id)
      VALUES (p_entity, p_connection, 'sync', v_user)
      ON CONFLICT (connection_id, kind) WHERE done_at IS NULL
      DO UPDATE SET requested_by_user_id = EXCLUDED.requested_by_user_id, requested_at = pg_catalog.now();
    RETURN QUERY SELECT 'queued'::text, pg_catalog.now();
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.request_sync(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.request_sync(uuid, uuid) TO poly_app;--> statement-breakpoint

-- R5: poly_govern's audit of a schedule choice. The payload is the choice and the one it replaced (null on the first write).
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_import_schedule() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'import_schedule.changed',
            pg_catalog.jsonb_build_object('schedule', NEW.schedule, 'previous', CASE WHEN TG_OP = 'UPDATE' THEN OLD.schedule END));
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_import_schedule() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_import_schedule() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER entity_import_settings_50_audit_ins AFTER INSERT ON public.entity_import_settings
  FOR EACH ROW EXECUTE FUNCTION app.audit_import_schedule();--> statement-breakpoint
CREATE TRIGGER entity_import_settings_50_audit_upd AFTER UPDATE OF schedule ON public.entity_import_settings
  FOR EACH ROW WHEN (OLD.schedule IS DISTINCT FROM NEW.schedule) EXECUTE FUNCTION app.audit_import_schedule();--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_import_schedule() FROM poly_owner;--> statement-breakpoint

-- The write sequence (0044): entity_import_settings is an exported table.
SET ROLE poly_journal;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.bump_write_seq() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER entity_import_settings_95_write_seq_ins AFTER INSERT ON public.entity_import_settings REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER entity_import_settings_95_write_seq_upd AFTER UPDATE ON public.entity_import_settings REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER entity_import_settings_95_write_seq_del AFTER DELETE ON public.entity_import_settings REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.bump_write_seq() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
ALTER TABLE public.entity_import_settings ENABLE ALWAYS TRIGGER entity_import_settings_10_stamp, ENABLE ALWAYS TRIGGER entity_import_settings_50_audit_ins, ENABLE ALWAYS TRIGGER entity_import_settings_50_audit_upd,
  ENABLE ALWAYS TRIGGER entity_import_settings_91_no_truncate, ENABLE ALWAYS TRIGGER entity_import_settings_95_write_seq_ins,
  ENABLE ALWAYS TRIGGER entity_import_settings_95_write_seq_upd, ENABLE ALWAYS TRIGGER entity_import_settings_95_write_seq_del;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
