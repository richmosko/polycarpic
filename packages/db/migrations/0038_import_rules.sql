-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-64 (arch-ruling §1.2; security-conditions K1 to K36, security-review RC1 to RC9): the rules over the import tables of 0037.
-- Order: (1) the table grants, (2) the scope readers and K36's has_role, (3) web policies, (4) worker policies,
-- (5) K14 and K35 (the worker loses what a job marker would hand it), (6) poly_authz's definers (job_targets, enter_job, job_schedule,
-- mint_job_grant), (7) poly_govern's audit triggers, (8) raw_transaction's frozen-row triggers.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- (1) The tables were born forced (0037). PUBLIC holds nothing.
REVOKE ALL ON public.provider_connection, public.provider_account, public.import_batch, public.raw_transaction, public.raw_transaction_payload, app.job_grant FROM PUBLIC;--> statement-breakpoint

-- (2) K12 readers (RC5): invoker, built like current_user_id(); NULL in an unmarked transaction. EXECUTE: the worker's policies and has_role's owner.
CREATE FUNCTION app.job_entity_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT t.job_entity_id FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned() $$;--> statement-breakpoint
CREATE FUNCTION app.job_connection_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT t.job_connection_id FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned() $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.job_entity_id(), app.job_connection_id() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.job_entity_id(), app.job_connection_id() TO poly_worker, poly_authz;--> statement-breakpoint

SET ROLE poly_authz;--> statement-breakpoint

-- K36: under a system marker, has_role answers only for the job's own entity. job_entity_id() is NULL for web and signup, so they are unchanged.
CREATE OR REPLACE FUNCTION app.has_role(uuid, text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.membership m
      WHERE m.entity_id = $1
        AND m.user_id = app.current_user_id()
        AND (CASE m.role WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
            >= (CASE $2 WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
        AND (app.job_entity_id() IS NULL OR $1 = app.job_entity_id())
    )
  $$;--> statement-breakpoint

-- K35: under a job marker these would list the linker's entities and owner counts. After K14 no worker policy or code calls either.
REVOKE EXECUTE ON FUNCTION app.visible_entities(), app.owner_count(uuid) FROM poly_worker;--> statement-breakpoint

-- The definers read the connection, the grant and the user through owner-targeted policies and column-exact grants.
SET ROLE poly_owner;--> statement-breakpoint
GRANT SELECT ON public.provider_connection TO poly_authz;--> statement-breakpoint
GRANT SELECT, INSERT ON app.job_grant TO poly_authz;--> statement-breakpoint
CREATE POLICY provider_connection_authz_read ON public.provider_connection FOR SELECT TO poly_authz USING (true);--> statement-breakpoint
CREATE POLICY job_grant_authz_read ON app.job_grant FOR SELECT TO poly_authz USING (true);--> statement-breakpoint
CREATE POLICY job_grant_authz_insert ON app.job_grant FOR INSERT TO poly_authz WITH CHECK (true);--> statement-breakpoint

-- (3) poly_app (K15, RC1, RC2). Every web user is poly_app, so the roles are policies on has_role / visible_entities.
-- provider_connection: no UPDATE this loop (K16, POLY-193); linked_by_user_id is never named by the caller (DEFAULT app.current_user_id()).
GRANT SELECT (id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health) ON public.provider_connection TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, provider, source_type, enc, ciphertext, key_id, alg_version) ON public.provider_connection TO poly_app;--> statement-breakpoint
CREATE POLICY provider_connection_select ON public.provider_connection FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY provider_connection_insert ON public.provider_connection FOR INSERT TO poly_app
  WITH CHECK (app.has_role(entity_id, 'manager') AND linked_by_user_id = app.current_user_id() AND app.recent_auth_ok());--> statement-breakpoint

GRANT SELECT ON public.provider_account TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, provider_account_ref, name, number_mask) ON public.provider_account TO poly_app;--> statement-breakpoint
GRANT UPDATE (custodial_account_id, tracked) ON public.provider_account TO poly_app;--> statement-breakpoint
CREATE POLICY provider_account_select ON public.provider_account FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY provider_account_insert ON public.provider_account FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY provider_account_update ON public.provider_account FOR UPDATE TO poly_app
  USING (app.has_role(entity_id, 'manager')) WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint

GRANT SELECT ON public.import_batch TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, status, range_from, range_to) ON public.import_batch TO poly_app;--> statement-breakpoint
CREATE POLICY import_batch_select ON public.import_batch FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY import_batch_insert ON public.import_batch FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- raw_transaction: viewers read the row and its hash (revised K17/K27); the payload is a separate table, manager and up.
GRANT SELECT ON public.raw_transaction TO poly_app;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash)
  ON public.raw_transaction TO poly_app;--> statement-breakpoint
CREATE POLICY raw_transaction_select ON public.raw_transaction FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY raw_transaction_insert ON public.raw_transaction FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint

GRANT SELECT ON public.raw_transaction_payload TO poly_app;--> statement-breakpoint
GRANT INSERT (raw_transaction_id, entity_id, payload) ON public.raw_transaction_payload TO poly_app;--> statement-breakpoint
CREATE POLICY raw_transaction_payload_select ON public.raw_transaction_payload FOR SELECT TO poly_app USING (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY raw_transaction_payload_insert ON public.raw_transaction_payload FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- (4) poly_worker (K13, RC3): TO poly_worker only. Each statement re-checks the linker through has_role (C-60's mid-run check).
GRANT SELECT ON public.provider_connection TO poly_worker;--> statement-breakpoint
CREATE POLICY provider_connection_worker_select ON public.provider_connection FOR SELECT TO poly_worker
  USING (entity_id = app.job_entity_id() AND id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint

GRANT SELECT ON public.provider_account TO poly_worker;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, provider_account_ref, name, number_mask) ON public.provider_account TO poly_worker;--> statement-breakpoint
GRANT UPDATE (name) ON public.provider_account TO poly_worker;--> statement-breakpoint
CREATE POLICY provider_account_worker_select ON public.provider_account FOR SELECT TO poly_worker
  USING (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY provider_account_worker_insert ON public.provider_account FOR INSERT TO poly_worker
  WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY provider_account_worker_update ON public.provider_account FOR UPDATE TO poly_worker
  USING (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'))
  WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint

GRANT SELECT ON public.import_batch TO poly_worker;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, status, range_from, range_to) ON public.import_batch TO poly_worker;--> statement-breakpoint
GRANT UPDATE (status, finished_at, inserted, duplicate, needs_category) ON public.import_batch TO poly_worker;--> statement-breakpoint
CREATE POLICY import_batch_worker_select ON public.import_batch FOR SELECT TO poly_worker
  USING (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY import_batch_worker_insert ON public.import_batch FOR INSERT TO poly_worker
  WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY import_batch_worker_update ON public.import_batch FOR UPDATE TO poly_worker
  USING (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'))
  WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint

GRANT SELECT ON public.raw_transaction TO poly_worker;--> statement-breakpoint
GRANT INSERT (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash)
  ON public.raw_transaction TO poly_worker;--> statement-breakpoint
CREATE POLICY raw_transaction_worker_select ON public.raw_transaction FOR SELECT TO poly_worker
  USING (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY raw_transaction_worker_insert ON public.raw_transaction FOR INSERT TO poly_worker
  WITH CHECK (entity_id = app.job_entity_id() AND connection_id = app.job_connection_id() AND app.has_role(entity_id, 'manager'));--> statement-breakpoint

-- The payload has no connection column: its scope is its parent row's (read through the worker's own raw_transaction policy).
GRANT SELECT ON public.raw_transaction_payload TO poly_worker;--> statement-breakpoint
GRANT INSERT (raw_transaction_id, entity_id, payload) ON public.raw_transaction_payload TO poly_worker;--> statement-breakpoint
CREATE POLICY raw_transaction_payload_worker_select ON public.raw_transaction_payload FOR SELECT TO poly_worker
  USING (entity_id = app.job_entity_id() AND app.has_role(entity_id, 'manager')
         AND EXISTS (SELECT 1 FROM public.raw_transaction r WHERE r.entity_id = raw_transaction_payload.entity_id
                     AND r.id = raw_transaction_payload.raw_transaction_id AND r.connection_id = app.job_connection_id()));--> statement-breakpoint
CREATE POLICY raw_transaction_payload_worker_insert ON public.raw_transaction_payload FOR INSERT TO poly_worker
  WITH CHECK (entity_id = app.job_entity_id() AND app.has_role(entity_id, 'manager')
         AND EXISTS (SELECT 1 FROM public.raw_transaction r WHERE r.entity_id = raw_transaction_payload.entity_id
                     AND r.id = raw_transaction_payload.raw_transaction_id AND r.connection_id = app.job_connection_id()));--> statement-breakpoint

-- (5) K14 and RC11: nothing outside the import tables under a job marker, entity_type included (a per-user table).
REVOKE SELECT ON public.entity, public.membership, public.notification, public.audit_event FROM poly_worker;--> statement-breakpoint
REVOKE SELECT (id, created_at, entity_id, email, role, inviter_user_id, expires_at, accepted_at, revoked_at) ON public.invitation FROM poly_worker;--> statement-breakpoint
ALTER POLICY entity_select ON public.entity TO poly_app;--> statement-breakpoint
ALTER POLICY membership_select ON public.membership TO poly_app;--> statement-breakpoint
ALTER POLICY invitation_select ON public.invitation TO poly_app;--> statement-breakpoint
ALTER POLICY notification_select ON public.notification TO poly_app;--> statement-breakpoint
ALTER POLICY audit_event_select ON public.audit_event TO poly_app;--> statement-breakpoint
REVOKE SELECT (id, created_at, name, kind, system_key) ON public.entity_type FROM poly_worker;--> statement-breakpoint
ALTER POLICY entity_type_select ON public.entity_type TO poly_app;--> statement-breakpoint

-- (6) poly_authz's definers.
SET ROLE poly_authz;--> statement-breakpoint

-- mint_job_grant calls step_up_fresh (poly_govern's), so its owner needs EXECUTE on it.
SET ROLE poly_govern;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.step_up_fresh() TO poly_authz;--> statement-breakpoint
SET ROLE poly_authz;--> statement-breakpoint

-- K19 as D3 reads it: the linker holds manager or owner on the entity, the user row exists, and the link is healthy. The deletion-stamp
-- term lands with POLY-115, which adds the column. Any other job name resolves nothing.
CREATE OR REPLACE FUNCTION app.job_targets(text)
  RETURNS TABLE (entity_id uuid, principal_user_id uuid, connection_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT c.entity_id, c.linked_by_user_id, c.id FROM public.provider_connection c
    WHERE $1 = 'import_poll' AND c.link_health = 'ok'
      AND EXISTS (SELECT 1 FROM public."user" u WHERE u.id = c.linked_by_user_id)
      AND EXISTS (SELECT 1 FROM public.membership m
                  WHERE m.entity_id = c.entity_id AND m.user_id = c.linked_by_user_id AND m.role IN ('manager', 'owner'))
  $$;--> statement-breakpoint

DROP FUNCTION app.enter_job(text, uuid, uuid);--> statement-breakpoint
CREATE FUNCTION app.enter_job(p_job text, p_entity uuid, p_connection uuid, p_grant bytea) RETURNS text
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
    IF p_job NOT IN ('import_poll') THEN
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
REVOKE EXECUTE ON FUNCTION app.enter_job(text, uuid, uuid, bytea) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.enter_job(text, uuid, uuid, bytea) TO poly_worker;--> statement-breakpoint

-- K3: the worker's only read before a marker exists. Seven named columns; never the linker, the hash or a credential. Any job name
-- off K2's list returns 0 rows, and so does a grant that enter_job would refuse with P0002.
CREATE FUNCTION app.job_schedule(p_job text)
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
       WHERE p_job IN ('import_poll') AND g.revoked_at IS NULL AND p_job = ANY (g.jobs);
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.job_schedule(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.job_schedule(text) TO poly_worker;--> statement-breakpoint

-- K33: the only way a grant enters the table. The jobs list is set here, never taken from the caller.
CREATE FUNCTION app.mint_job_grant(p_connection uuid, p_hash bytea, p_enc bytea, p_ciphertext bytea, p_key_id text, p_alg_version integer) RETURNS void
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
      WHERE c.id = p_connection AND c.xmin = pg_catalog.pg_current_xact_id()::pg_catalog.xid;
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
REVOKE EXECUTE ON FUNCTION app.mint_job_grant(uuid, bytea, bytea, bytea, text, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.mint_job_grant(uuid, bytea, bytea, bytea, text, integer) TO poly_app;--> statement-breakpoint

-- (7) poly_govern: the audit trail of a link and of a mapping change, written in the changing transaction (K11, K24). Neither payload carries
-- a grant, a hash or a sealed column.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_connection_linked() RETURNS trigger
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
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'connection.linked', jsonb_build_object('connection_id', NEW.id, 'provider', NEW.provider));
    RETURN NULL;
  END
  $$;--> statement-breakpoint
CREATE FUNCTION app.audit_provider_account_mapped() RETURNS trigger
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
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'provider_account.mapped',
            jsonb_build_object('provider_account_id', NEW.id, 'from', OLD.custodial_account_id, 'to', NEW.custodial_account_id));
    RETURN NULL;
  END
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_connection_linked(), app.audit_provider_account_mapped() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.audit_connection_linked(), app.audit_provider_account_mapped() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER provider_connection_50_audit AFTER INSERT ON public.provider_connection
  FOR EACH ROW EXECUTE FUNCTION app.audit_connection_linked();--> statement-breakpoint
CREATE TRIGGER provider_account_50_audit AFTER UPDATE OF custodial_account_id ON public.provider_account
  FOR EACH ROW WHEN (OLD.custodial_account_id IS DISTINCT FROM NEW.custodial_account_id) EXECUTE FUNCTION app.audit_provider_account_mapped();--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_50_audit;--> statement-breakpoint
ALTER TABLE public.provider_account ENABLE ALWAYS TRIGGER provider_account_50_audit;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_connection_linked(), app.audit_provider_account_mapped() FROM poly_owner;--> statement-breakpoint

-- (8) raw_transaction: a posted row is frozen, and the table cannot be truncated (ARCH §3.3). Invoker, ENABLE ALWAYS.
SET ROLE poly_owner;--> statement-breakpoint
CREATE FUNCTION app.refuse_posted_raw() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION 'a posted raw transaction is frozen' USING ERRCODE = '42501';
    END IF;
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_posted_raw() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER raw_transaction_90_frozen BEFORE UPDATE OR DELETE ON public.raw_transaction FOR EACH ROW EXECUTE FUNCTION app.refuse_posted_raw();--> statement-breakpoint
CREATE TRIGGER raw_transaction_91_no_truncate BEFORE TRUNCATE ON public.raw_transaction FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE public.raw_transaction ENABLE ALWAYS TRIGGER raw_transaction_90_frozen, ENABLE ALWAYS TRIGGER raw_transaction_91_no_truncate;--> statement-breakpoint
-- Every other import table refuses TRUNCATE the same way (ARCH §3.3), whatever its role or replica mode.
CREATE TRIGGER job_grant_91_no_truncate BEFORE TRUNCATE ON app.job_grant FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER provider_connection_91_no_truncate BEFORE TRUNCATE ON public.provider_connection FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER provider_account_91_no_truncate BEFORE TRUNCATE ON public.provider_account FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER import_batch_91_no_truncate BEFORE TRUNCATE ON public.import_batch FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER raw_transaction_payload_91_no_truncate BEFORE TRUNCATE ON public.raw_transaction_payload FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE app.job_grant ENABLE ALWAYS TRIGGER job_grant_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.provider_account ENABLE ALWAYS TRIGGER provider_account_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.import_batch ENABLE ALWAYS TRIGGER import_batch_91_no_truncate;--> statement-breakpoint
ALTER TABLE public.raw_transaction_payload ENABLE ALWAYS TRIGGER raw_transaction_payload_91_no_truncate;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
