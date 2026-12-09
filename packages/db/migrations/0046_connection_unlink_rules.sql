-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-194 (ruling §1; seceng N12 to N25): the hand-written half of unlink. Order: created_xid, grants and policies, the request table's rules,
-- the one-way state trigger, then poly_authz's definers (mint, targets, enter, schedule, unlink, finish), then poly_govern's audit.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- D2: the transaction that inserted the row, never writable by a login role (it is in no INSERT or UPDATE grant) and not in the drizzle schema.
-- Rows that exist now take the migration's xid, which no later transaction can match.
ALTER TABLE public.provider_connection ADD COLUMN created_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id();--> statement-breakpoint

-- §1.2: poly_authz no longer reads the sealed columns; it may change the state, the tombstone time and clear the credential (finish_unlink).
REVOKE SELECT ON public.provider_connection FROM poly_authz;--> statement-breakpoint
GRANT SELECT (id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health, state, unlinked_at, created_xid) ON public.provider_connection TO poly_authz;--> statement-breakpoint
GRANT UPDATE (state, unlinked_at, enc, ciphertext, key_id, alg_version) ON public.provider_connection TO poly_authz;--> statement-breakpoint
CREATE POLICY provider_connection_authz_update ON public.provider_connection FOR UPDATE TO poly_authz USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT (state, unlinked_at) ON public.provider_connection TO poly_app;--> statement-breakpoint

-- §1.1, §1.2: the request table. Forced RLS, no PUBLIC grant, no login role holds anything; poly_authz's definers are its only readers and writers.
ALTER TABLE app.connection_request FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.connection_request FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT ON app.connection_request TO poly_authz;--> statement-breakpoint
GRANT UPDATE (requested_by_user_id, requested_at, done_at) ON app.connection_request TO poly_authz;--> statement-breakpoint
CREATE POLICY connection_request_authz_select ON app.connection_request FOR SELECT TO poly_authz USING (true);--> statement-breakpoint
CREATE POLICY connection_request_authz_insert ON app.connection_request FOR INSERT TO poly_authz WITH CHECK (true);--> statement-breakpoint
CREATE POLICY connection_request_authz_update ON app.connection_request FOR UPDATE TO poly_authz USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE TRIGGER connection_request_91_no_truncate BEFORE TRUNCATE ON app.connection_request FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE app.connection_request ENABLE ALWAYS TRIGGER connection_request_91_no_truncate;--> statement-breakpoint
ALTER TABLE app.tx_identity ADD CONSTRAINT tx_identity_connection_revoke_check CHECK (kind <> 'system:connection_revoke' OR job_connection_id IS NOT NULL);--> statement-breakpoint

-- The grant is narrowed at unlink and deleted at finish, both by poly_authz's definers.
GRANT UPDATE (jobs), DELETE ON app.job_grant TO poly_authz;--> statement-breakpoint
CREATE POLICY job_grant_authz_update ON app.job_grant FOR UPDATE TO poly_authz USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY job_grant_authz_delete ON app.job_grant FOR DELETE TO poly_authz USING (true);--> statement-breakpoint

-- N25: the state moves one way, even for poly_owner. Invoker, ENABLE ALWAYS.
CREATE FUNCTION app.refuse_connection_state_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.state IS DISTINCT FROM OLD.state
       AND NOT ((OLD.state = 'linked' AND NEW.state = 'unlinking') OR (OLD.state = 'unlinking' AND NEW.state = 'unlinked')) THEN
      RAISE EXCEPTION 'connection state change refused' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_connection_state_change() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER provider_connection_40_state BEFORE UPDATE OF state ON public.provider_connection FOR EACH ROW EXECUTE FUNCTION app.refuse_connection_state_change();--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_40_state;--> statement-breakpoint

-- N20: the re-stamp audit reads the connection's provider through poly_govern's own narrow grant.
GRANT SELECT (id, entity_id, provider) ON public.provider_connection TO poly_govern;--> statement-breakpoint
CREATE POLICY provider_connection_govern_read ON public.provider_connection FOR SELECT TO poly_govern USING (true);--> statement-breakpoint

SET ROLE poly_authz;--> statement-breakpoint

-- 0038's body with one change: the connection must have been inserted by THIS transaction by created_xid, not by xmin (an UPDATE rewrites xmin).
CREATE OR REPLACE FUNCTION app.mint_job_grant(p_connection uuid, p_hash bytea, p_enc bytea, p_ciphertext bytea, p_key_id text, p_alg_version integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entity uuid;
    v_linker uuid;
    v_kind text;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.mint_job_grant($1, $2, $3, $4, $5, $6)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    SELECT c.entity_id, c.linked_by_user_id INTO v_entity, v_linker FROM public.provider_connection c
      WHERE c.id = p_connection AND c.created_xid = pg_catalog.pg_current_xact_id()
        AND c.created_at = pg_catalog.now() AND c.state = 'linked';
    IF v_kind IS DISTINCT FROM 'session' OR v_entity IS NULL
       OR v_linker IS DISTINCT FROM app.current_user_id()
       OR NOT app.has_role(v_entity, 'manager')
       OR p_hash IS NULL OR pg_catalog.octet_length(p_hash) <> 32
       OR p_enc IS NULL OR pg_catalog.octet_length(p_enc) = 0
       OR p_ciphertext IS NULL OR pg_catalog.octet_length(p_ciphertext) = 0
       OR p_key_id IS NULL OR p_key_id !~ '^[a-z0-9][a-z0-9-]{0,31}$'
       OR p_alg_version IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'job grant mint refused' USING ERRCODE = '42501';
    END IF;
    IF NOT app.step_up_fresh() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version)
      VALUES (p_connection, v_entity, ARRAY['import_poll'], p_hash, p_enc, p_ciphertext, p_key_id, p_alg_version);
  END
  $fn$;--> statement-breakpoint

-- §1.3: the worker's targets. import_poll is 0043's body plus the state; connection_revoke resolves the user who asked for the unlink.
CREATE OR REPLACE FUNCTION app.job_targets(text)
  RETURNS TABLE (entity_id uuid, principal_user_id uuid, connection_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT c.entity_id, c.linked_by_user_id, c.id FROM public.provider_connection c
    WHERE $1 = 'import_poll' AND c.state = 'linked' AND c.link_health = 'ok'
      AND EXISTS (SELECT 1 FROM public."user" u WHERE u.id = c.linked_by_user_id)
      AND EXISTS (SELECT 1 FROM public.membership m
                  WHERE m.entity_id = c.entity_id AND m.user_id = c.linked_by_user_id AND m.role IN ('manager', 'owner'))
      AND NOT app.seat_locked(c.entity_id, c.linked_by_user_id)
    UNION ALL
    SELECT c.entity_id, r.requested_by_user_id, c.id
      FROM public.provider_connection c
      JOIN app.connection_request r ON r.connection_id = c.id AND r.entity_id = c.entity_id AND r.kind = 'revoke' AND r.done_at IS NULL
    WHERE $1 = 'connection_revoke' AND c.state = 'unlinking'
      AND EXISTS (SELECT 1 FROM public."user" u WHERE u.id = r.requested_by_user_id)
      AND EXISTS (SELECT 1 FROM public.membership m
                  WHERE m.entity_id = c.entity_id AND m.user_id = r.requested_by_user_id AND m.role IN ('manager', 'owner'))
      AND NOT app.seat_locked(c.entity_id, r.requested_by_user_id)
  $$;--> statement-breakpoint

-- 0038's body with one change: K2's list gains connection_revoke.
CREATE OR REPLACE FUNCTION app.enter_job(p_job text, p_entity uuid, p_connection uuid, p_grant bytea) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_n bigint;
    v_principal uuid;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.enter_job($1, $2, $3, $4)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF p_job IS NULL OR p_job !~ '^[a-z][a-z0-9_]{0,62}$' THEN
      RAISE EXCEPTION 'invalid job name' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()) THEN
      RAISE EXCEPTION 'this transaction already has an identity' USING ERRCODE = '42501';
    END IF;
    IF pg_catalog.pg_current_xact_id_if_assigned() IS NOT NULL THEN
      RAISE EXCEPTION 'the identity marker must be the first write of its transaction' USING ERRCODE = '42501';
    END IF;
    IF p_grant IS NULL THEN
      RAISE EXCEPTION 'a job grant is required' USING ERRCODE = '22004';
    END IF;
    IF pg_catalog.octet_length(p_grant) <> 32 THEN
      RAISE EXCEPTION 'invalid job grant' USING ERRCODE = '22023';
    END IF;
    -- K1: the list of jobs that may run with no connection is empty in this loop.
    IF p_connection IS NULL THEN
      RAISE EXCEPTION 'job % requires a connection', p_job USING ERRCODE = '42501';
    END IF;
    -- K2: the jobs that run with a connection.
    IF p_job NOT IN ('import_poll', 'connection_revoke') THEN
      RAISE EXCEPTION 'job % is not allowed', p_job USING ERRCODE = '42501';
    END IF;
    -- K10: digests are compared, inside the database, before any principal is resolved.
    IF NOT EXISTS (SELECT 1 FROM app.job_grant g
                   WHERE g.connection_id = p_connection AND g.entity_id = p_entity AND g.revoked_at IS NULL
                     AND p_job = ANY (g.jobs) AND pg_catalog.sha256(p_grant) = g.grant_hash) THEN
      RAISE EXCEPTION 'job grant refused' USING ERRCODE = '42501';
    END IF;
    SELECT pg_catalog.count(*), (pg_catalog.array_agg(j.principal_user_id))[1] INTO v_n, v_principal
      FROM app.job_targets(p_job) j
      WHERE j.entity_id = p_entity AND j.connection_id IS NOT DISTINCT FROM p_connection;
    IF v_n IS DISTINCT FROM 1 OR v_principal IS NULL THEN
      RAISE EXCEPTION 'job % resolved no single principal', p_job USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind, job_entity_id, job_connection_id)
      VALUES (pg_catalog.pg_current_xact_id(), v_principal, NULL, 'system:' || p_job, p_entity, p_connection);
    RETURN pg_catalog.pg_current_xact_id()::pg_catalog.text;
  END
  $fn$;--> statement-breakpoint

-- 0038's body with one change: the job list.
CREATE OR REPLACE FUNCTION app.job_schedule(p_job text)
  RETURNS TABLE (entity_id uuid, connection_id uuid, provider text, grant_enc bytea, grant_ciphertext bytea, grant_key_id text, grant_alg_version integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT * FROM app.job_schedule($1)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
      SELECT c.entity_id, c.id, c.provider, g.enc, g.ciphertext, g.key_id, g.alg_version
        FROM app.job_grant g
        JOIN public.provider_connection c ON c.id = g.connection_id AND c.entity_id = g.entity_id
        JOIN app.job_targets(p_job) t ON t.connection_id = g.connection_id AND t.entity_id = g.entity_id
       WHERE p_job IN ('import_poll', 'connection_revoke') AND g.revoked_at IS NULL AND p_job = ANY (g.jobs);
  END
  $fn$;--> statement-breakpoint

-- §1.3: a user's unlink. Narrows the grant, moves the state and queues the revoke, all in the request's transaction.
CREATE FUNCTION app.unlink_connection(p_entity uuid, p_connection uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_linker uuid;
    v_state text;
    v_n bigint;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF NOT app.step_up_fresh() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    SELECT c.linked_by_user_id, c.state INTO v_linker, v_state FROM public.provider_connection c
      WHERE c.id = p_connection AND c.entity_id = p_entity FOR UPDATE;
    IF NOT FOUND
       OR app.seat_locked(p_entity, v_user)
       OR NOT (app.has_role(p_entity, 'owner') OR (app.has_role(p_entity, 'manager') AND v_linker = v_user))
       OR v_state = 'unlinked' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    UPDATE app.job_grant SET jobs = ARRAY['connection_revoke'] WHERE connection_id = p_connection AND entity_id = p_entity;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'job grant missing' USING ERRCODE = 'XX000';
    END IF;
    UPDATE public.provider_connection SET state = 'unlinking' WHERE id = p_connection AND entity_id = p_entity AND state = 'linked';
    INSERT INTO app.connection_request (entity_id, connection_id, kind, requested_by_user_id)
      VALUES (p_entity, p_connection, 'revoke', v_user)
      ON CONFLICT (connection_id, kind) WHERE done_at IS NULL
      DO UPDATE SET requested_by_user_id = EXCLUDED.requested_by_user_id, requested_at = pg_catalog.now();
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.unlink_connection(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.unlink_connection(uuid, uuid) TO poly_app;--> statement-breakpoint

-- §1.3: the worker's end of an unlink. No argument: the connection is the marker's.
CREATE FUNCTION app.finish_unlink() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
    v_entity uuid := app.job_entity_id();
    v_connection uuid := app.job_connection_id();
    v_state text;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.finish_unlink()' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_kind IS DISTINCT FROM 'system:connection_revoke' THEN
      RAISE EXCEPTION 'finish_unlink needs a connection_revoke job' USING ERRCODE = '42501';
    END IF;
    SELECT c.state INTO v_state FROM public.provider_connection c WHERE c.id = v_connection AND c.entity_id = v_entity FOR UPDATE;
    IF v_state IS DISTINCT FROM 'unlinking' THEN
      RAISE EXCEPTION 'connection is not unlinking' USING ERRCODE = '42501';
    END IF;
    UPDATE public.provider_connection
       SET state = 'unlinked', unlinked_at = pg_catalog.now(), enc = NULL, ciphertext = NULL, key_id = NULL, alg_version = NULL
     WHERE id = v_connection AND entity_id = v_entity;
    DELETE FROM app.job_grant WHERE connection_id = v_connection AND entity_id = v_entity;
    UPDATE app.connection_request SET done_at = pg_catalog.now() WHERE connection_id = v_connection AND kind = 'revoke' AND done_at IS NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.finish_unlink() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.finish_unlink() TO poly_worker;--> statement-breakpoint

-- §1.4: poly_govern's audit of the state and of a re-stamp. Neither payload carries a grant, a hash or a sealed column.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_connection_state() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NEW.entity_id, app.current_user_id(), v_actor,
            CASE NEW.state WHEN 'unlinking' THEN 'connection.unlink_requested' ELSE 'connection.unlinked' END,
            jsonb_build_object('connection_id', NEW.id, 'provider', NEW.provider));
    RETURN NULL;
  END
  $$;--> statement-breakpoint
CREATE FUNCTION app.audit_connection_request() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    SELECT NEW.entity_id, app.current_user_id(), v_actor, 'connection.unlink_requested',
           jsonb_build_object('connection_id', NEW.connection_id, 'provider', c.provider, 'repeat', true)
      FROM public.provider_connection c WHERE c.id = NEW.connection_id AND c.entity_id = NEW.entity_id;
    RETURN NULL;
  END
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_connection_state(), app.audit_connection_request() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.audit_connection_state(), app.audit_connection_request() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER provider_connection_51_audit_state AFTER UPDATE OF state ON public.provider_connection
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION app.audit_connection_state();--> statement-breakpoint
CREATE TRIGGER connection_request_50_audit AFTER UPDATE OF requested_by_user_id ON app.connection_request
  FOR EACH ROW WHEN (NEW.kind = 'revoke') EXECUTE FUNCTION app.audit_connection_request();--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_51_audit_state;--> statement-breakpoint
ALTER TABLE app.connection_request ENABLE ALWAYS TRIGGER connection_request_50_audit;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_connection_state(), app.audit_connection_request() FROM poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
