-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-166 (ruling R1-R9, Addendum 1; seceng L1-L10, D1-D4): the per-entity MFA lock. A user with no MFA method holds no role and sees
-- nothing on a shared entity; while an operator reset is pending, on any entity. It writes no row: functions, grants and policies only.
-- Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- (1) R1b: a pending reset of a named user, for app.seat_locked. The caller-bound form (0027) becomes a wrapper: owner, grant and
-- volatility are kept.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.reset_pending(p_user uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$ SELECT EXISTS (SELECT 1 FROM app.reset_code r WHERE r.user_id = p_user) $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.reset_pending(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.reset_pending(uuid) TO poly_authz;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.reset_pending() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$ SELECT app.reset_pending(app.current_user_id()) $fn$;--> statement-breakpoint

-- (2) R1, R1a, R2: the one predicate, and has_role over it.
SET ROLE poly_authz;--> statement-breakpoint

-- 0013's body with p_user for the marker user. No EXECUTE grant: only poly_authz's own definers call it.
CREATE FUNCTION app.own_person_exempt(p_entity uuid, p_user uuid) RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT p_user IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = p_entity AND e.self_user_id = p_user)
      AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.entity_id = p_entity AND m.user_id <> p_user)
      AND NOT EXISTS (SELECT 1 FROM public.invitation i
                      WHERE i.entity_id = p_entity AND i.revoked_at IS NULL AND i.accepted_at IS NULL
                        AND (i.claimed_at IS NOT NULL OR i.expires_at > pg_catalog.now()))
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.own_person_exempt(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.own_person_exempt(p_entity uuid) RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $$ SELECT app.own_person_exempt(p_entity, app.current_user_id()) $$;--> statement-breakpoint

-- plpgsql, so the order holds: an enrolled user costs one primary-key read. A missing user row reads as not enrolled (fails closed).
-- True for a locked user on every entity they are not seated on too, so "locked" answers as "never held" does. STABLE over the
-- VOLATILE exemption: it reads the calling statement's snapshot and takes no lock (POLY-91 §4).
CREATE FUNCTION app.seat_locked(p_entity uuid, p_user uuid) RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_at timestamptz;
  BEGIN
    IF p_user IS NULL THEN
      RETURN false;
    END IF;
    SELECT u.second_step_at INTO v_at FROM public."user" u WHERE u.id = p_user;
    IF v_at IS NOT NULL THEN
      RETURN false;
    END IF;
    IF app.reset_pending(p_user) THEN
      RETURN true;
    END IF;
    RETURN NOT app.own_person_exempt(p_entity, p_user);
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.seat_locked(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.seat_locked(uuid, uuid) TO poly_govern;--> statement-breakpoint

-- 0038's body with the lock. CASE fixes the order: a non-member pays nothing more.
CREATE OR REPLACE FUNCTION app.has_role(uuid, text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM public.membership m
      WHERE m.entity_id = $1
        AND m.user_id = app.current_user_id()
        AND (CASE m.role WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
            >= (CASE $2 WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
        AND (app.job_entity_id() IS NULL OR $1 = app.job_entity_id())
    ) THEN NOT app.seat_locked($1, app.current_user_id()) ELSE false END
  $$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
