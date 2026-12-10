-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-205 (ruling §5.2, §5.3; seceng KP9 to KP15): the hand-written half of the published credential keys. Order: grants, poly_govern's audit
-- trigger function, poly_authz's definers (the worker-only publish, the mint with its key check), then the trigger. 0047 made the table and
-- added key_unavailable to link_health's check. Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- OQ5, KP11: grants only, no RLS (the table has no entity column). poly_worker and poly_govern hold nothing; a row is never deleted.
REVOKE ALL ON app.credential_public_key FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON app.credential_public_key TO poly_app;--> statement-breakpoint
GRANT SELECT, INSERT ON app.credential_public_key TO poly_authz;--> statement-breakpoint
GRANT UPDATE (public_key, published_at, retired_at) ON app.credential_public_key TO poly_authz;--> statement-breakpoint
-- The flag and the restore: one column, and 0046's UPDATE policy for poly_authz already covers the rows.
GRANT UPDATE (link_health) ON public.provider_connection TO poly_authz;--> statement-breakpoint

-- A1, KP13: the replace is audited in the replacing statement. The event carries two fingerprints (first 16 hex of sha256 over the 32 raw
-- bytes) and never a key.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.audit_credential_key_replaced() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
  BEGIN
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NULL, NULL, 'worker', 'credential_key.replaced',
            pg_catalog.jsonb_build_object('key_id', NEW.key_id,
              'old_fingerprint', pg_catalog.left(pg_catalog.encode(pg_catalog.sha256(OLD.public_key), 'hex'), 16),
              'new_fingerprint', pg_catalog.left(pg_catalog.encode(pg_catalog.sha256(NEW.public_key), 'hex'), 16)));
    RETURN NULL;
  END
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_credential_key_replaced() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.audit_credential_key_replaced() TO poly_owner;--> statement-breakpoint

SET ROLE poly_authz;--> statement-breakpoint

-- §5.2: the worker's one write. Volatile, and each step is its own statement, so that step 5 reads a fresh snapshot that includes the
-- grants of any link the retire waited on (A2, KP15 a).
CREATE FUNCTION app.publish_credential_keys(p_key_ids text[], p_public_keys bytea[])
  RETURNS TABLE (published integer, retired integer, replaced text[], flagged integer, restored integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_replaced text[];
    v_unretired text[];
    v_retired text[];
    v_flagged integer;
    v_restored integer;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT * FROM app.publish_credential_keys($1, $2)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF p_key_ids IS NULL OR p_public_keys IS NULL
       OR pg_catalog.array_ndims(p_key_ids) > 1 OR pg_catalog.array_ndims(p_public_keys) > 1
       OR pg_catalog.cardinality(p_key_ids) <> pg_catalog.cardinality(p_public_keys)
       OR pg_catalog.cardinality(p_key_ids) > 64
       OR EXISTS (SELECT 1 FROM pg_catalog.unnest(p_key_ids) AS i(id) WHERE i.id IS NULL OR i.id !~ '^[a-z0-9][a-z0-9-]{0,31}$')
       OR (SELECT pg_catalog.count(DISTINCT i.id) FROM pg_catalog.unnest(p_key_ids) AS i(id)) <> pg_catalog.cardinality(p_key_ids)
       OR EXISTS (SELECT 1 FROM pg_catalog.unnest(p_public_keys) AS k(pk)
                   WHERE k.pk IS NULL OR pg_catalog.octet_length(k.pk) <> 32 OR k.pk = pg_catalog.decode(pg_catalog.repeat('00', 32), 'hex')) THEN
      RAISE EXCEPTION 'credential key publish refused' USING ERRCODE = '22023';
    END IF;

    -- 1. Replace: the same key_id with other bytes. The audit trigger writes the event; the row comes back unretired and is never restored.
    WITH u AS (
      UPDATE app.credential_public_key k SET public_key = i.pk, published_at = pg_catalog.clock_timestamp(), retired_at = NULL
        FROM ROWS FROM (pg_catalog.unnest(p_key_ids), pg_catalog.unnest(p_public_keys)) AS i(id, pk)
       WHERE k.key_id = i.id AND k.public_key IS DISTINCT FROM i.pk
      RETURNING k.key_id)
    SELECT coalesce(pg_catalog.array_agg(u.key_id ORDER BY u.key_id), '{}'::text[]) INTO v_replaced FROM u;
    -- 2. Insert what has no row.
    INSERT INTO app.credential_public_key (key_id, public_key)
      SELECT i.id, i.pk FROM ROWS FROM (pg_catalog.unnest(p_key_ids), pg_catalog.unnest(p_public_keys)) AS i(id, pk)
       WHERE NOT EXISTS (SELECT 1 FROM app.credential_public_key k WHERE k.key_id = i.id);
    -- 3. Un-retire a key that came back with the same bytes.
    WITH u AS (
      UPDATE app.credential_public_key k SET retired_at = NULL
        FROM ROWS FROM (pg_catalog.unnest(p_key_ids), pg_catalog.unnest(p_public_keys)) AS i(id, pk)
       WHERE k.key_id = i.id AND k.public_key = i.pk AND k.retired_at IS NOT NULL
      RETURNING k.key_id)
    SELECT coalesce(pg_catalog.array_agg(u.key_id ORDER BY u.key_id), '{}'::text[]) INTO v_unretired FROM u;
    -- 4. Retire every unretired row the set no longer names.
    WITH u AS (
      UPDATE app.credential_public_key k SET retired_at = pg_catalog.now()
       WHERE k.retired_at IS NULL AND k.key_id <> ALL (p_key_ids)
      RETURNING k.key_id)
    SELECT coalesce(pg_catalog.array_agg(u.key_id ORDER BY u.key_id), '{}'::text[]) INTO v_retired FROM u;
    -- 5. Flag the linked connections whose live grant names a replaced or retired key_id.
    WITH u AS (
      UPDATE public.provider_connection c SET link_health = 'key_unavailable'
       WHERE c.state = 'linked' AND c.link_health <> 'key_unavailable'
         AND EXISTS (SELECT 1 FROM app.job_grant g
                      WHERE g.connection_id = c.id AND g.entity_id = c.entity_id AND g.revoked_at IS NULL
                        AND g.key_id = ANY (v_replaced || v_retired))
      RETURNING c.id)
    SELECT pg_catalog.count(*)::integer INTO v_flagged FROM u;
    -- 6. Restore the flagged connections whose live grant names a key that came back unchanged, and was minted after the key's bytes
    -- were last set (seceng B2): a replace stamps published_at with clock_timestamp(), an un-retire leaves it, so a grant sealed to
    -- replaced bytes stays flagged however the key returns.
    WITH u AS (
      UPDATE public.provider_connection c SET link_health = 'ok'
       WHERE c.link_health = 'key_unavailable'
         AND EXISTS (SELECT 1 FROM app.job_grant g JOIN app.credential_public_key k ON k.key_id = g.key_id
                      WHERE g.connection_id = c.id AND g.entity_id = c.entity_id AND g.revoked_at IS NULL
                        AND g.key_id = ANY (v_unretired) AND g.created_at > k.published_at)
      RETURNING c.id)
    SELECT pg_catalog.count(*)::integer INTO v_restored FROM u;
    RETURN QUERY SELECT pg_catalog.cardinality(p_key_ids), pg_catalog.cardinality(v_retired), v_replaced, v_flagged, v_restored;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.publish_credential_keys(text[], bytea[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.publish_credential_keys(text[], bytea[]) TO poly_worker;--> statement-breakpoint

-- 0046's body with one addition (§5.3, KP14): after the step-up and before the INSERT, the key_id must be published and unretired. FOR SHARE
-- makes a concurrent retire wait until this link commits. Bytes are web's to compare (§6.2).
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
    PERFORM 1 FROM app.credential_public_key k WHERE k.key_id = p_key_id AND k.retired_at IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'credential key not published' USING ERRCODE = '55000';
    END IF;
    INSERT INTO app.job_grant (connection_id, entity_id, jobs, grant_hash, enc, ciphertext, key_id, alg_version)
      VALUES (p_connection, v_entity, ARRAY['import_poll'], p_hash, p_enc, p_ciphertext, p_key_id, p_alg_version);
  END
  $fn$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
CREATE TRIGGER credential_public_key_50_audit AFTER UPDATE OF public_key ON app.credential_public_key
  FOR EACH ROW WHEN (OLD.public_key IS DISTINCT FROM NEW.public_key) EXECUTE FUNCTION app.audit_credential_key_replaced();--> statement-breakpoint
ALTER TABLE app.credential_public_key ENABLE ALWAYS TRIGGER credential_public_key_50_audit;--> statement-breakpoint
-- seceng: a TRUNCATE would remove retired rows, and publish would then never flag the grants sealed to those key_ids.
CREATE TRIGGER credential_public_key_91_no_truncate BEFORE TRUNCATE ON app.credential_public_key FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE app.credential_public_key ENABLE ALWAYS TRIGGER credential_public_key_91_no_truncate;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.audit_credential_key_replaced() FROM poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
