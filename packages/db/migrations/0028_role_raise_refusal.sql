-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-91 (ruling R1, R3, R4, R5; seceng D2, N1-N3, P1-P3, AD1-AD3): a raise into manager or owner needs a second step, a claimed invitation
-- applies as a raise, and every seat a poly_govern definer writes is admitted by what it is for. Nothing is held or parked. Ends on
-- poly_owner, with CREATE on app revoked.
--
-- Earlier files' comments on the objects replaced here are out of date (applied migrations are not edited). The current rule:
--   app.require_second_step_for_role(): every INSERT, and every UPDATE that raises the role (manager to owner included).
--   seats and raises by poly_govern: the founder's owner seat on an entity with no members (membership_seat), or a row matching an
--     invitation accepted in this transaction, for any role (membership_seat_invited, membership_raise_invited). The viewer-only and
--     manager-or-owner policies of 0007 and 0013 are gone.
--   poly_govern on public.membership: INSERT, UPDATE of role alone, SELECT of entity_id, user_id and role on the marker user's own rows.

-- (1) R3, R4, R5: what the definers and the policies read and write. The read is column-exact, on the marker user's own rows only (all
-- that R3's conflict arbiter and raise need), and the policy is poly_govern's alone, a NOLOGIN definer owner.
GRANT SELECT (entity_id, user_id, role) ON public.membership TO poly_govern;--> statement-breakpoint
GRANT UPDATE (role) ON public.membership TO poly_govern;--> statement-breakpoint
CREATE POLICY membership_govern_own_read ON public.membership FOR SELECT TO poly_govern USING (user_id = app.current_user_id());--> statement-breakpoint

-- R4 (seceng P1): "accepted in this transaction". Both definers set accepted_at before the membership write, and
-- app.invitation_set_once() stops an earlier acceptance being rewritten to now().
DROP POLICY membership_seat_claimed ON public.membership;--> statement-breakpoint
DROP POLICY membership_accept_viewer ON public.membership;--> statement-breakpoint
CREATE POLICY membership_seat_invited ON public.membership FOR INSERT TO poly_govern
  WITH CHECK (user_id = app.current_user_id() AND EXISTS (
    SELECT 1 FROM public.invitation i
    WHERE i.entity_id = membership.entity_id AND i.claimed_user_id = membership.user_id AND i.role = membership.role
      AND i.accepted_at = pg_catalog.now() AND i.revoked_at IS NULL));--> statement-breakpoint
CREATE POLICY membership_raise_invited ON public.membership FOR UPDATE TO poly_govern
  USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id() AND EXISTS (
    SELECT 1 FROM public.invitation i
    WHERE i.entity_id = membership.entity_id AND i.claimed_user_id = membership.user_id AND i.role = membership.role
      AND i.accepted_at = pg_catalog.now() AND i.revoked_at IS NULL));--> statement-breakpoint

-- (2) R5 (seceng P2, AD2, AD3): whether the marker user founded this entity and nobody holds a seat on it yet. A poly_authz definer because
-- poly_govern reads only the marker user's membership rows: an inline "no member exists" would be true of a stranger's entity.
-- poly_authz already reads every membership row (0003) and the two entity columns (0023), so it gains no grant, nor does poly_govern.
-- It answers false with no marker user and for a purged entity, and takes no lock.
-- STABLE: it reads the snapshot of the statement whose policy asks, which does not hold the row being inserted.
-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint
SET ROLE poly_authz;--> statement-breakpoint
CREATE FUNCTION app.founder_seat_open(p_entity uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT app.current_user_id() IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = p_entity AND e.purged_at IS NULL
                     AND e.founding_owner_user_id = app.current_user_id())
       AND NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.entity_id = p_entity)
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.founder_seat_open(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.founder_seat_open(uuid) TO poly_govern;--> statement-breakpoint

-- The creator's seat, which app.seat_creator() writes: the founder's, on an entity with no members.
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY membership_seat ON public.membership;--> statement-breakpoint
CREATE POLICY membership_seat ON public.membership FOR INSERT TO poly_govern
  WITH CHECK (user_id = app.current_user_id() AND role = 'owner' AND app.founder_seat_open(membership.entity_id));--> statement-breakpoint

-- (3) The poly_govern definers, each CREATE OR REPLACEd: the signature, the owner and the grants are kept.
SET ROLE poly_govern;--> statement-breakpoint

-- R1 (seceng D2): 0027's body with one change to the UPDATE early return. Only a change that does not raise the role passes without a
-- second step; a manager made owner is a raise. Viewer ranks lowest, so a change to viewer never raises.
CREATE OR REPLACE FUNCTION app.require_second_step_for_role() RETURNS trigger
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_set boolean;
  BEGIN
    -- A superuser session (fixtures, restores) passes, but not one that has switched role (R1.3).
    IF (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AND pg_catalog.current_setting('role') = 'none' THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.role = 'viewer'
         OR pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], NEW.role)
            <= pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], OLD.role) THEN
        RETURN NEW;
      END IF;
    END IF;
    PERFORM 1 FROM public."user" u WHERE u.id = NEW.user_id FOR SHARE;
    SELECT u.second_step_at IS NOT NULL INTO v_set FROM public."user" u WHERE u.id = NEW.user_id;
    IF coalesce(v_set, false) THEN
      RETURN NEW;
    END IF;
    IF NEW.user_id = app.current_user_id() AND app.own_person_exempt(NEW.entity_id) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'second_step_required' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint

-- R3 (POLY-89 N4; seceng N1, N2, N5): 0027's body. A claimed invitation for a member who already holds a lower role raises it; one for
-- the same or a lower role changes nothing, never lowers, and is recorded. No invitation is left accepted without its effect.
CREATE OR REPLACE FUNCTION app.seat_claimed_invitations() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_actor text;
    r record;
  BEGIN
    IF v_uid IS NULL THEN
      RETURN;
    END IF;
    PERFORM 1 FROM public.entity e
    WHERE e.id IN (SELECT i.entity_id FROM public.invitation i
                   WHERE i.claimed_user_id = v_uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL
                     AND i.entity_id IS NOT NULL AND i.role IN ('viewer', 'manager', 'owner'))
    ORDER BY e.id FOR UPDATE;
    FOR r IN
      SELECT i.id, i.entity_id, i.role FROM public.invitation i
      WHERE i.claimed_user_id = v_uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL
        AND i.entity_id IS NOT NULL AND i.role IN ('viewer', 'manager', 'owner')
      ORDER BY i.id FOR UPDATE
    LOOP
      -- The loop's rows are fetched ahead: a seat earlier in this loop can revoke a later one (the same user's second
      -- invitation to the same entity), so the write asks again and a revoked row seats nothing.
      UPDATE public.invitation SET accepted_at = pg_catalog.now() WHERE id = r.id AND revoked_at IS NULL;
      CONTINUE WHEN NOT FOUND;
      INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, r.role)
      ON CONFLICT (entity_id, user_id) DO NOTHING;
      CONTINUE WHEN FOUND;
      UPDATE public.membership m SET role = r.role
      WHERE m.entity_id = r.entity_id AND m.user_id = v_uid
        AND pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], m.role)
            < pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], r.role);
      CONTINUE WHEN FOUND;
      -- The actor, as app.audit_membership() computes it (its current body, 0017).
      v_actor := coalesce(
        (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
           FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
        nullif(pg_catalog.current_setting('app.actor', true), ''),
        'none');
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
      VALUES (r.entity_id, v_uid, v_actor, 'invitation.accepted', v_uid,
              pg_catalog.jsonb_build_object('invitation_id', r.id, 'role', r.role, 'no_change', true));
    END LOOP;
  END
  $fn$;--> statement-breakpoint

-- R3, R4: 0027's body with two changes. The invitation is marked claimed (and, for an enrolled viewer, accepted) before the seat, which
-- membership_seat_invited requires; and the seat has no ON CONFLICT: a user created in this transaction holds no seat it could meet, so
-- a conflict fails the sign-up.
CREATE OR REPLACE FUNCTION app.accept_invitations(bytea) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
  AS $$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text;
    v_enrolled boolean;
    r record;
    v_n int := 0;
    v_locked uuid[];
  BEGIN
    IF $1 IS NULL THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    SELECT u.email, u.second_step_at IS NOT NULL INTO v_email, v_enrolled FROM public."user" u
    WHERE u.id = v_uid AND u.signup_txid = pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not a user created by this transaction' USING ERRCODE = '42501';
    END IF;
    SELECT pg_catalog.array_agg(l.id) INTO v_locked FROM (
      SELECT e.id FROM public.entity e
      WHERE e.id IN (SELECT i.entity_id FROM public.invitation i
        WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now()
          AND pg_catalog.lower(i.email) = pg_catalog.lower(v_email)
          AND i.token_hash = $1
          AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u WHERE u.id <> v_uid)))
      ORDER BY e.id FOR KEY SHARE) l;
    FOR r IN
      SELECT i.id, i.entity_id, i.role FROM public.invitation i
      WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now()
        AND pg_catalog.lower(i.email) = pg_catalog.lower(v_email)
        AND i.token_hash = $1
        AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u WHERE u.id <> v_uid))
        AND (i.entity_id IS NULL OR i.entity_id = ANY (v_locked))
      ORDER BY i.id FOR UPDATE
    LOOP
      v_n := v_n + 1;
      UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = pg_catalog.now(),
        accepted_at = CASE WHEN r.entity_id IS NULL OR (r.role = 'viewer' AND v_enrolled) THEN pg_catalog.now() END
      WHERE id = r.id;
      IF r.entity_id IS NOT NULL AND r.role = 'viewer' AND v_enrolled THEN
        INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, 'viewer');
      END IF;
    END LOOP;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
    UPDATE public."user" SET signup_txid = NULL WHERE id = v_uid;
    RETURN (SELECT i.entity_id FROM public.invitation i
            WHERE i.claimed_user_id = v_uid AND i.accepted_at IS NOT NULL AND i.entity_id IS NOT NULL
            ORDER BY i.created_at DESC, i.id DESC LIMIT 1);
  END
  $$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
