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

-- (3) R3, R6, R7, R8, R9, AD1: the rest of poly_authz's.
CREATE OR REPLACE FUNCTION app.visible_entities() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT coalesce(array_agg(m.entity_id), '{}'::uuid[]) FROM public.membership m
    WHERE m.user_id = app.current_user_id() AND NOT app.seat_locked(m.entity_id, m.user_id)
  $$;--> statement-breakpoint

-- Addendum 6: the set form of has_role, as visible_entities is of viewer, so a policy can read it once per statement. An unknown
-- role gives an empty array.
CREATE FUNCTION app.role_entities(p_role text) RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT coalesce(array_agg(m.entity_id), '{}'::uuid[]) FROM public.membership m
    WHERE m.user_id = app.current_user_id()
      AND (CASE m.role WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
          >= (CASE p_role WHEN 'viewer' THEN 1 WHEN 'manager' THEN 2 WHEN 'owner' THEN 3 END)
      AND (app.job_entity_id() IS NULL OR m.entity_id = app.job_entity_id())
      AND NOT app.seat_locked(m.entity_id, m.user_id)
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.role_entities(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.role_entities(text) TO poly_app;--> statement-breakpoint

-- AD1: the caller-bound form, for the policies on a user's own rows.
CREATE FUNCTION app.seat_locked_self(p_entity uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$ SELECT app.seat_locked(p_entity, app.current_user_id()) $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.seat_locked_self(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.seat_locked_self(uuid) TO poly_app;--> statement-breakpoint

-- R6: how many of the marker user's entities are locked. A number and nothing else; 0 with no marker.
CREATE FUNCTION app.my_locked_count() RETURNS integer
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.my_locked_count()' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    RETURN (SELECT pg_catalog.count(*)::integer
              FROM public.membership m
              JOIN public.entity e ON e.id = m.entity_id AND e.purged_at IS NULL
             WHERE m.user_id = app.current_user_id() AND app.seat_locked(m.entity_id, m.user_id));
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.my_locked_count() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_locked_count() TO poly_app;--> statement-breakpoint

-- R7: whether the marker user has an own Person, visible or not (purged rows included, as the unique constraint is).
CREATE FUNCTION app.own_person_present() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.entity e WHERE e.self_user_id = app.current_user_id()) $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.own_person_present() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.own_person_present() TO poly_app;--> statement-breakpoint

-- R8: the sign-in gate holds a pending reset only; a user who is only locked is let in to what is not locked.
CREATE OR REPLACE FUNCTION app.second_step_required() RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF app.current_user_id() IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    RETURN app.reset_pending();
  END
  $fn$;--> statement-breakpoint

-- R9: 0038's body; a linker locked on the entity resolves nothing.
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
      AND NOT app.seat_locked(c.entity_id, c.linked_by_user_id)
  $$;--> statement-breakpoint

-- (4) R5, AD2: poly_govern's caller checks. Each body is 0031's (my_notices: 0032's) with the lock and nothing else; signatures,
-- owners and grants are kept. A locked caller gets the answer for an id they never held. The checks on a target user are unchanged.
SET ROLE poly_govern;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.issue_invitation(p_entity uuid, p_email text, p_role text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
  BEGIN
    IF app.seat_locked(p_entity, app.current_user_id()) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    -- The step-up follows the lock check, which reads only the caller's own state on this entity: nothing else of the target is read before it.
    IF NOT app.recent_auth_ok() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = p_entity FOR UPDATE;
    IF app.member_role(p_entity, v_uid) IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    -- O1: gate_owner_changes returns at once for poly_govern, so the multi-owner refusal is made here, with its message.
    IF app.effective_owner_count(p_entity) IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'owners and invitations change through the governance path while an entity has several owners' USING ERRCODE = '42501';
    END IF;
    IF v_email IS NULL OR pg_catalog.length(v_email) > 254 OR v_email ~ '[\x01-\x20\x7f]' OR v_email !~ '^[^@]+@[^@]+$'
       OR p_role IS NULL OR p_role NOT IN ('viewer', 'manager', 'owner') THEN
      RAISE EXCEPTION 'not an invitation' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public."user" u WHERE pg_catalog.lower(u.email) = v_email AND app.member_role(p_entity, u.id) IS NOT NULL) THEN
      RAISE EXCEPTION 'already_member' USING ERRCODE = 'P0001';
    END IF;
    RETURN app.issue_row(p_entity, v_email, p_role, NULL, NULL);
  END
  $fn$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.issue_offer(p_entity uuid, p_user uuid, p_role text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_role text;
    v_email text;
  BEGIN
    IF app.seat_locked(p_entity, app.current_user_id()) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF NOT app.recent_auth_ok() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = p_entity FOR UPDATE;
    IF app.member_role(p_entity, v_uid) IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF app.effective_owner_count(p_entity) IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'owners and invitations change through the governance path while an entity has several owners' USING ERRCODE = '42501';
    END IF;
    v_role := app.member_role(p_entity, p_user);
    IF p_user IS NOT DISTINCT FROM v_uid OR v_role IS NULL THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('viewer', 'manager', 'owner') THEN
      RAISE EXCEPTION 'not an invitation' USING ERRCODE = '22023';
    END IF;
    IF pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], p_role)
       <= pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], v_role) THEN
      RAISE EXCEPTION 'not_higher' USING ERRCODE = 'P0001';
    END IF;
    -- The address is the member's own; the owner never sends or sees it.
    SELECT pg_catalog.lower(u.email) INTO v_email FROM public."user" u WHERE u.id = p_user;
    RETURN app.issue_row(p_entity, v_email, p_role, p_user, v_role);
  END
  $fn$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.withdraw_invitation(p_invitation uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_entity uuid;
  BEGIN
    SELECT i.entity_id INTO v_entity FROM public.invitation i WHERE i.id = p_invitation;
    -- The entity is locked only once the caller is an owner of it: anyone else's id takes no lock. Asked again under the lock.
    IF v_uid IS NULL OR v_entity IS NULL OR app.member_role(v_entity, v_uid) IS DISTINCT FROM 'owner' OR app.seat_locked(v_entity, v_uid) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    IF app.member_role(v_entity, v_uid) IS DISTINCT FROM 'owner' OR app.seat_locked(v_entity, v_uid) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.invitation SET revoked_at = pg_catalog.now(), revoked_reason = 'withdrawn'
    WHERE id = p_invitation AND issued_via = 'owner' AND accepted_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (v_entity, v_uid, 'user', 'invitation.revoked', pg_catalog.jsonb_build_object('invitation_id', p_invitation, 'reason', 'withdrawn'));
  END
  $fn$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.entity_invitations()
  RETURNS TABLE (id uuid, entity_id uuid, email text, role text, offer_user_id uuid, sent_at timestamptz, expires_at timestamptz,
                 status text, status_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    WITH newest AS (
      SELECT DISTINCT ON (i.entity_id, pg_catalog.lower(i.email)) i.*
      FROM public.invitation i
      WHERE i.issued_via = 'owner' AND i.entity_id IS NOT NULL AND app.member_role(i.entity_id, app.current_user_id()) = 'owner'
        AND NOT app.seat_locked(i.entity_id, app.current_user_id())
      ORDER BY i.entity_id, pg_catalog.lower(i.email), i.created_at DESC, i.id DESC
    ), stated AS (
      SELECT n.id, n.entity_id, n.email, n.role, n.offer_user_id, n.created_at AS sent_at, n.expires_at,
        CASE
          WHEN n.revoked_reason = 'owner_transition' THEN 'cancelled'
          WHEN n.declined_at IS NOT NULL THEN 'declined'
          WHEN n.consented_at IS NOT NULL THEN 'waiting_mfa'
          WHEN n.expires_at <= pg_catalog.now() THEN 'expired'
          WHEN n.cap_refused_at IS NOT NULL THEN 'cap_reached'
          ELSE 'sent'
        END AS status,
        CASE
          WHEN n.revoked_reason = 'owner_transition' THEN n.revoked_at
          WHEN n.declined_at IS NOT NULL THEN n.declined_at
          WHEN n.consented_at IS NOT NULL THEN n.consented_at
          WHEN n.expires_at <= pg_catalog.now() THEN n.expires_at
          WHEN n.cap_refused_at IS NOT NULL THEN n.cap_refused_at
          ELSE n.created_at
        END AS status_at
      FROM newest n
      WHERE n.accepted_at IS NULL AND (n.revoked_reason IS NULL OR n.revoked_reason = 'owner_transition')
    )
    SELECT s.id, s.entity_id, s.email, s.role, s.offer_user_id, s.sent_at, s.expires_at, s.status, s.status_at
    FROM stated s
    WHERE s.status NOT IN ('declined', 'expired', 'cancelled') OR s.status_at > pg_catalog.now() - interval '30 days'
    ORDER BY s.entity_id, s.sent_at DESC, s.id
  $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.my_notices()
  RETURNS TABLE (id uuid, kind text, entity_id uuid, entity_name text, subject text, role text, created_at timestamptz, read_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT n.id,
           CASE WHEN i.offer_user_id IS NOT NULL AND n.kind = 'invitation.joined' THEN 'offer_accepted'
                WHEN i.offer_user_id IS NOT NULL AND n.kind = 'invitation.declined' THEN 'offer_declined'
                WHEN i.offer_user_id IS NOT NULL AND n.kind = 'invitation.revoked' THEN 'offer_cancelled'
                WHEN n.kind = 'invitation.joined' THEN 'joined'
                WHEN n.kind = 'invitation.declined' THEN 'declined'
                WHEN n.kind = 'invitation.cap_reached' THEN 'cap_reached'
                ELSE 'cancelled' END,
           e.id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           pg_catalog.left(pg_catalog.regexp_replace(
             CASE WHEN i.offer_user_id IS NOT NULL AND n.kind <> 'invitation.cap_reached'
                       AND app.member_role(i.entity_id, i.offer_user_id) IS NOT NULL
                    THEN coalesce(nullif(pg_catalog.regexp_replace(
                           (SELECT u.name FROM public."user" u WHERE u.id = i.offer_user_id),
                           '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), ''), i.email)
                  WHEN n.kind = 'invitation.joined' AND i.offer_user_id IS NULL THEN (SELECT u.name FROM public."user" u WHERE u.id = i.claimed_user_id)
                  ELSE i.email END,
             '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           i.role, n.created_at, n.read_at
    FROM public.notification n
    -- Compared as text: a payload that is not a uuid matches nothing and never raises.
    JOIN public.invitation i ON i.id::text = n.payload ->> 'invitation_id'
    JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL
    WHERE n.recipient_user_id = app.current_user_id()
      AND (n.kind IN ('invitation.joined', 'invitation.declined', 'invitation.cap_reached')
           OR (n.kind = 'invitation.revoked' AND n.payload ->> 'reason' = 'owner_transition'))
      AND i.inviter_user_id = n.recipient_user_id AND i.entity_id::text = n.payload ->> 'entity_id'
      AND app.member_role(i.entity_id, n.recipient_user_id) = 'owner'
      AND NOT app.seat_locked(i.entity_id, app.current_user_id())
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 20
  $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.my_offers()
  RETURNS TABLE (id uuid, entity_id uuid, entity_name text, inviter_name text, role text, "current_role" text, expires_at timestamptz,
                 waiting boolean)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT i.id, i.entity_id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           coalesce(pg_catalog.left(pg_catalog.regexp_replace(n.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80), ''),
           i.role, app.member_role(i.entity_id, u.id), i.expires_at, i.consented_at IS NOT NULL
    FROM public."user" u
    JOIN public.invitation i ON pg_catalog.lower(i.email) = pg_catalog.lower(u.email)
    JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL
    LEFT JOIN public."user" n ON n.id = i.inviter_user_id
    WHERE u.id = app.current_user_id() AND i.token_hash IS NOT NULL AND i.issued_via = 'owner'
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
      AND (i.claimed_user_id IS NULL OR i.claimed_user_id = u.id)
      AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
      AND (app.member_role(i.entity_id, u.id) IS NULL OR NOT app.seat_locked(i.entity_id, u.id))
    ORDER BY i.created_at DESC, i.id DESC
    LIMIT 10
  $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.my_offer_by_token(p_hash bytea) RETURNS TABLE (id uuid, joined_entity uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT i.id, NULL::uuid
    FROM public."user" u
    JOIN public.invitation i ON pg_catalog.lower(i.email) = pg_catalog.lower(u.email)
    JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL
    WHERE u.id = app.current_user_id() AND i.token_hash = p_hash AND i.issued_via = 'owner'
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
      AND (i.claimed_user_id IS NULL OR i.claimed_user_id = u.id)
      AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
    UNION ALL
    SELECT NULL::uuid, i.entity_id
    FROM public.invitation i
    WHERE i.token_hash = p_hash AND i.accepted_at IS NOT NULL AND i.claimed_user_id = app.current_user_id() AND i.entity_id IS NOT NULL
      AND NOT app.seat_locked(i.entity_id, app.current_user_id())
  $$;--> statement-breakpoint

-- (5) R4, AD1: the four policies over a user's own rows. A locked entity's id, role and payload do not come back to its locked member.
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY membership_select ON public.membership;--> statement-breakpoint
CREATE POLICY membership_select ON public.membership FOR SELECT TO poly_app
  USING ((user_id = app.current_user_id() AND app.has_role(entity_id, 'viewer')) OR app.has_role(entity_id, 'manager'));--> statement-breakpoint
DROP POLICY audit_event_select ON public.audit_event;--> statement-breakpoint
CREATE POLICY audit_event_select ON public.audit_event FOR SELECT TO poly_app
  USING (entity_id = ANY (((SELECT app.role_entities('owner')))::uuid[])
         OR(actor_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id))));--> statement-breakpoint
DROP POLICY notification_select ON public.notification;--> statement-breakpoint
CREATE POLICY notification_select ON public.notification FOR SELECT TO poly_app
  USING (recipient_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id)));--> statement-breakpoint
DROP POLICY notification_update ON public.notification;--> statement-breakpoint
CREATE POLICY notification_update ON public.notification FOR UPDATE TO poly_app
  USING (recipient_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id)))
  WITH CHECK (recipient_user_id = app.current_user_id());--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
