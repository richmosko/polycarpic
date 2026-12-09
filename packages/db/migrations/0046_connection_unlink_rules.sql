-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-194 (ruling §1; seceng N12, N13): the hand-written half of unlink. Thin slice: created_xid and the mint that reads it. The grants,
-- policies, definers, triggers and audit follow in this file as the loop builds them.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_authz;--> statement-breakpoint

-- D2: the transaction that inserted the row, never writable by a login role (it is in no INSERT or UPDATE grant) and not in the drizzle schema.
-- Rows that exist now take the migration's xid, which no later transaction can match.
ALTER TABLE public.provider_connection ADD COLUMN created_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id();--> statement-breakpoint

-- §1.2: poly_authz no longer reads the sealed columns; it may change the state, the tombstone time and clear the credential (finish_unlink).
REVOKE SELECT ON public.provider_connection FROM poly_authz;--> statement-breakpoint
GRANT SELECT (id, entity_id, created_at, provider, source_type, linked_by_user_id, link_health, state, unlinked_at, created_xid) ON public.provider_connection TO poly_authz;--> statement-breakpoint
GRANT UPDATE (state, unlinked_at, enc, ciphertext, key_id, alg_version) ON public.provider_connection TO poly_authz;--> statement-breakpoint
CREATE POLICY provider_connection_authz_update ON public.provider_connection FOR UPDATE TO poly_authz USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT (state, unlinked_at) ON public.provider_connection TO poly_app;--> statement-breakpoint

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

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz;
