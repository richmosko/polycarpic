-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-174 (ruling R1; seceng conditions §2-§4 and ruling review O1-O6): offers. An owner invites an address or offers a member a
-- higher role, and only an accept gives the access. Every invitation write is a poly_govern definer that locks the entity row first;
-- claim is separate from consent; the worker mints the link; poly_app writes no invitation and raises no role. Ends on poly_owner.

-- ---------------------------------------------------------------------------------------------------------------------
-- (1) The backfill of revoked_reason (as 0023's: FORCE is lifted for the two statements; audit_event is read).
-- ---------------------------------------------------------------------------------------------------------------------
ALTER TABLE public.invitation NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.audit_event NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE public.invitation i SET revoked_reason = CASE
    WHEN EXISTS (SELECT 1 FROM public.audit_event a WHERE a.kind = 'invitation.revoked' AND a.payload ->> 'invitation_id' = i.id::text
                   AND a.payload ->> 'reason' = 'owner_transition') THEN 'owner_transition'
    ELSE 'withdrawn'
  END
  WHERE i.revoked_at IS NOT NULL;--> statement-breakpoint
ALTER TABLE public.invitation FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.audit_event FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.invitation ADD CONSTRAINT invitation_revoked_pair_check CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL));--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (2) The limits (R1.1), seeded before FORCE. No login role holds any privilege on the table.
-- ---------------------------------------------------------------------------------------------------------------------
INSERT INTO app.instance_setting (key, value) VALUES
  ('invite_sends_per_user_day', 10),
  ('invite_live_per_entity', 20),
  ('invite_mails_per_address_day', 3),
  ('invite_mails_per_instance_day', 50),
  ('new_accounts_per_inviter', 5);--> statement-breakpoint
ALTER TABLE app.instance_setting ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.instance_setting FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.instance_setting FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON app.instance_setting TO poly_govern;--> statement-breakpoint
CREATE POLICY instance_setting_govern_select ON app.instance_setting FOR SELECT TO poly_govern USING (true);--> statement-breakpoint
CREATE TRIGGER instance_setting_no_truncate BEFORE TRUNCATE ON app.instance_setting FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (3) Grants and policies. poly_app loses every invitation write and the two claim columns (C2.4, C2.8). One policy per new
-- poly_govern write. invitation_govern_transition_revoke (0023) also admits the revocation a lowering or removal makes.
-- ---------------------------------------------------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.invitation FROM poly_app;--> statement-breakpoint
REVOKE SELECT (claimed_user_id, claimed_at) ON public.invitation FROM poly_app;--> statement-breakpoint
-- Column-exact: INSERT policies OR, so a table-wide grant would let any of them admit a row already claimed, accepted or counted.
GRANT INSERT (entity_id, email, role, inviter_user_id, token_hash, expires_at, offer_user_id, issued_via) ON public.invitation TO poly_govern;--> statement-breakpoint
GRANT UPDATE (token_hash, consented_at, declined_at, revoked_at, revoked_reason, signup_user_id, cap_refused_at) ON public.invitation TO poly_govern;--> statement-breakpoint
GRANT SELECT (name, purged_at) ON public.entity TO poly_govern;--> statement-breakpoint
GRANT SELECT (id, created_at, recipient_user_id, kind, payload, read_at) ON public.notification TO poly_govern;--> statement-breakpoint
CREATE POLICY notification_govern_own_read ON public.notification FOR SELECT TO poly_govern USING (recipient_user_id = app.current_user_id());--> statement-breakpoint
CREATE POLICY invitation_govern_issue ON public.invitation FOR INSERT TO poly_govern
  WITH CHECK (issued_via = 'owner' AND entity_id IS NOT NULL AND inviter_user_id = app.current_user_id() AND token_hash IS NULL
              AND claimed_at IS NULL AND consented_at IS NULL AND accepted_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL);--> statement-breakpoint
CREATE POLICY invitation_govern_consent ON public.invitation FOR UPDATE TO poly_govern
  USING (issued_via = 'owner' AND revoked_at IS NULL AND accepted_at IS NULL AND declined_at IS NULL)
  WITH CHECK (issued_via = 'owner' AND claimed_user_id = app.current_user_id() AND consented_at IS NOT NULL);--> statement-breakpoint
CREATE POLICY invitation_govern_decline ON public.invitation FOR UPDATE TO poly_govern
  USING (issued_via = 'owner' AND revoked_at IS NULL AND accepted_at IS NULL AND declined_at IS NULL AND app.current_user_id() IS NOT NULL)
  WITH CHECK (issued_via = 'owner' AND declined_at IS NOT NULL);--> statement-breakpoint
CREATE POLICY invitation_govern_withdraw ON public.invitation FOR UPDATE TO poly_govern
  USING (issued_via = 'owner' AND revoked_at IS NULL AND accepted_at IS NULL AND declined_at IS NULL)
  WITH CHECK (issued_via = 'owner' AND revoked_at IS NOT NULL AND revoked_reason IN ('withdrawn', 'replaced'));--> statement-breakpoint
CREATE POLICY invitation_govern_arm ON public.invitation FOR UPDATE TO poly_govern
  USING (issued_via = 'owner' AND revoked_at IS NULL AND accepted_at IS NULL AND declined_at IS NULL)
  WITH CHECK (issued_via = 'owner' AND token_hash IS NOT NULL AND revoked_at IS NULL);--> statement-breakpoint
CREATE POLICY invitation_govern_signup ON public.invitation FOR UPDATE TO poly_govern
  USING (revoked_at IS NULL AND accepted_at IS NULL AND declined_at IS NULL)
  WITH CHECK (signup_user_id = app.current_user_id());--> statement-breakpoint
CREATE POLICY invitation_govern_cap ON public.invitation FOR UPDATE TO poly_govern
  USING (issued_via = 'owner' AND claimed_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL)
  WITH CHECK (issued_via = 'owner' AND claimed_at IS NULL AND cap_refused_at IS NOT NULL);--> statement-breakpoint

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (4) poly_authz: a user's role on an unpurged entity (poly_govern reads only the marker user's own membership rows).
-- ---------------------------------------------------------------------------------------------------------------------
SET ROLE poly_authz;--> statement-breakpoint
CREATE FUNCTION app.member_role(p_entity uuid, p_user uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT m.role FROM public.membership m
    JOIN public.entity e ON e.id = m.entity_id AND e.purged_at IS NULL
    WHERE m.entity_id = p_entity AND m.user_id = p_user
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.member_role(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.member_role(uuid, uuid), app.recent_auth_ok() TO poly_govern;--> statement-breakpoint

SET ROLE poly_govern;--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (5) Issuing (R1, O1, O2). app.issue_row is the one body of the two issuers from the caps on: SECURITY INVOKER with EXECUTE
-- for its owner alone, so only a poly_govern definer reaches it, under the entity lock that definer holds. No step of it
-- branches on whether "user" holds the address (seceng C6.4). With no mail to write, an armed live row is never replaced.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.issue_row(p_entity uuid, p_email text, p_role text, p_offer_user uuid, p_current_role text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER
  SET search_path = ''
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_uid uuid := app.current_user_id();
    v_cap bigint;
    v_id uuid;
    v_mail boolean;
    v_inviter text;
    v_name text;
    r record;
  BEGIN
    -- One sender's sends are counted one at a time, whichever entity they are for.
    PERFORM 1 FROM public."user" u WHERE u.id = v_uid FOR NO KEY UPDATE;
    SELECT coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'invite_sends_per_user_day'), 0) INTO v_cap;
    IF (SELECT pg_catalog.count(*) FROM public.invitation i
          WHERE i.inviter_user_id = v_uid AND i.created_at > pg_catalog.now() - interval '24 hours') >= v_cap THEN
      RAISE EXCEPTION 'send_limit' USING ERRCODE = 'P0001';
    END IF;
    SELECT coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'invite_live_per_entity'), 0) INTO v_cap;
    IF (SELECT pg_catalog.count(*) FROM public.invitation i
          WHERE i.entity_id = p_entity AND i.issued_via = 'owner'
            AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
            AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)) >= v_cap THEN
      RAISE EXCEPTION 'send_limit' USING ERRCODE = 'P0001';
    END IF;
    -- The two mail caps, counted one send at a time across the instance. A send over either answers as usual and mails nothing.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app.invitation_mail', 0));
    v_mail := (SELECT pg_catalog.count(*) FROM app.mail_outbox o
                 WHERE o.kind IN ('invitation', 'role_offer') AND pg_catalog.lower(o.to_address) = p_email
                   AND o.created_at > pg_catalog.now() - interval '24 hours')
              < coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'invite_mails_per_address_day'), 0)
          AND (SELECT pg_catalog.count(*) FROM app.mail_outbox o
                 WHERE o.kind IN ('invitation', 'role_offer') AND o.created_at > pg_catalog.now() - interval '24 hours')
              < coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'invite_mails_per_instance_day'), 0);
    -- O2: a working link is never swapped for one that is never sent.
    IF NOT v_mail THEN
      SELECT i.id INTO v_id FROM public.invitation i
        WHERE i.entity_id = p_entity AND i.issued_via = 'owner' AND pg_catalog.lower(i.email) = p_email AND i.token_hash IS NOT NULL
          AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
          AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
        ORDER BY i.created_at DESC, i.id DESC LIMIT 1;
      IF v_id IS NOT NULL THEN
        RETURN v_id;
      END IF;
    END IF;
    -- The address's live and waiting rows on this entity are replaced (the member's live offer among them).
    FOR r IN
      SELECT i.id FROM public.invitation i
      WHERE i.entity_id = p_entity AND i.issued_via = 'owner' AND pg_catalog.lower(i.email) = p_email
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
      ORDER BY i.id FOR UPDATE
    LOOP
      UPDATE public.invitation SET revoked_at = pg_catalog.now(), revoked_reason = 'replaced' WHERE id = r.id;
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (p_entity, v_uid, 'user', 'invitation.revoked', pg_catalog.jsonb_build_object('invitation_id', r.id, 'reason', 'replaced'));
    END LOOP;
    INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at, offer_user_id, issued_via)
    VALUES (p_entity, p_email, p_role, v_uid, NULL, pg_catalog.now() + interval '7 days', p_offer_user, 'owner')
    RETURNING id INTO v_id;
    IF v_mail THEN
      -- R1.2: never a token. The two names lose control and bidirectional control characters and stop at 80.
      SELECT pg_catalog.left(pg_catalog.regexp_replace(u.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80)
        INTO v_inviter FROM public."user" u WHERE u.id = v_uid;
      SELECT pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80)
        INTO v_name FROM public.entity e WHERE e.id = p_entity;
      INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
      VALUES (v_uid, CASE WHEN p_offer_user IS NULL THEN 'invitation' ELSE 'role_offer' END, p_email,
              pg_catalog.jsonb_build_object('invitation_id', v_id, 'inviter_name', v_inviter, 'entity_name', v_name,
                                            'role', p_role, 'current_role', p_current_role));
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
    VALUES (p_entity, v_uid, 'user', 'invitation.issued', p_offer_user,
            pg_catalog.jsonb_build_object('invitation_id', v_id, 'role', p_role));
    RETURN v_id;
  END
  $fn$;--> statement-breakpoint

CREATE FUNCTION app.issue_invitation(p_entity uuid, p_email text, p_role text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
  BEGIN
    -- The step-up is the first statement of the writing transaction: nothing of the target is read before it.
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

CREATE FUNCTION app.issue_offer(p_entity uuid, p_user uuid, p_role text) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_role text;
    v_email text;
  BEGIN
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

-- Any owner, multi-owner included (it removes and grants nothing): no step-up, no mail, no notice.
CREATE FUNCTION app.withdraw_invitation(p_invitation uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_entity uuid;
  BEGIN
    SELECT i.entity_id INTO v_entity FROM public.invitation i WHERE i.id = p_invitation;
    -- The entity is locked only once the caller is an owner of it: anyone else's id takes no lock. Asked again under the lock.
    IF v_uid IS NULL OR v_entity IS NULL OR app.member_role(v_entity, v_uid) IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    IF app.member_role(v_entity, v_uid) IS DISTINCT FROM 'owner' THEN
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

-- The worker's arming (R1.2), the cancel link's pattern: the hash is the worker's and the token is never here. False: there is
-- nothing to send (the invitation is withdrawn, replaced, declined or used). After app.mail_sent the hash is frozen.
CREATE FUNCTION app.arm_invitation(p_mail uuid, p_hash bytea) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_id uuid;
    v_sent timestamptz;
    v_entity uuid;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.arm_invitation($1, $2)' THEN
      RAISE EXCEPTION 'a mail definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF p_mail IS NULL OR p_hash IS NULL OR pg_catalog.octet_length(p_hash) <> 32 THEN
      RAISE EXCEPTION 'an invitation hash is 32 bytes' USING ERRCODE = '22023';
    END IF;
    SELECT (o.payload ->> 'invitation_id')::uuid, o.sent_at INTO v_id, v_sent
      FROM app.mail_outbox o WHERE o.id = p_mail AND o.kind IN ('invitation', 'role_offer');
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'not an invitation mail' USING ERRCODE = '22023';
    END IF;
    IF v_sent IS NOT NULL THEN
      RAISE EXCEPTION 'invitation_mail_sent' USING ERRCODE = '42501';
    END IF;
    SELECT i.entity_id INTO v_entity FROM public.invitation i WHERE i.id = v_id;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    UPDATE public.invitation SET token_hash = p_hash
    WHERE id = v_id AND issued_via = 'owner' AND accepted_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL;
    RETURN FOUND;
  END
  $fn$;--> statement-breakpoint

-- Accept (C3.2). The binding is the address, never the token. A user with a second step needs a fresh confirmation and is
-- seated or raised here; without one this records consent alone and the first enrolment seats (app.seat_claimed_invitations).
CREATE FUNCTION app.accept_offer(p_invitation uuid) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text;
    v_enrolled boolean;
    v_entity uuid;
    v_role text;
    v_inviter uuid;
    v_result text;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned() AND t.kind = 'session') THEN
      RAISE EXCEPTION 'a web session is required' USING ERRCODE = '42501';
    END IF;
    -- The user row before the entity, the order of an enrolment: an Accept beside this user's first enrolment waits for it, and
    -- so never records a consent after the seating has run.
    PERFORM 1 FROM public."user" u WHERE u.id = v_uid FOR SHARE;
    SELECT pg_catalog.lower(u.email), u.second_step_at IS NOT NULL INTO v_email, v_enrolled FROM public."user" u WHERE u.id = v_uid;
    -- D1: only a row addressed to the caller is looked up, and only then is its entity locked: another account's id takes no lock.
    SELECT i.entity_id INTO v_entity FROM public.invitation i WHERE i.id = p_invitation AND pg_catalog.lower(i.email) = v_email;
    IF v_entity IS NULL THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    SELECT i.role, i.inviter_user_id INTO v_role, v_inviter FROM public.invitation i
      JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL
      WHERE i.id = p_invitation AND pg_catalog.lower(i.email) = v_email AND i.token_hash IS NOT NULL AND i.issued_via = 'owner'
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND (i.claimed_user_id IS NULL OR i.claimed_user_id = v_uid)
        AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
      FOR UPDATE OF i;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_enrolled THEN
      UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = coalesce(claimed_at, pg_catalog.now()),
        consented_at = coalesce(consented_at, pg_catalog.now()) WHERE id = p_invitation;
      RETURN 'setup';
    END IF;
    IF NOT app.recent_auth_ok() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    -- accepted_at before the membership write: membership_seat_invited and membership_raise_invited require it, and the 1 -> 2
    -- revocation that write may fire never matches this row.
    UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = coalesce(claimed_at, pg_catalog.now()),
      consented_at = coalesce(consented_at, pg_catalog.now()), accepted_at = pg_catalog.now() WHERE id = p_invitation;
    INSERT INTO public.membership (entity_id, user_id, role) VALUES (v_entity, v_uid, v_role) ON CONFLICT (entity_id, user_id) DO NOTHING;
    IF FOUND THEN
      v_result := 'joined';
    ELSE
      UPDATE public.membership m SET role = v_role
      WHERE m.entity_id = v_entity AND m.user_id = v_uid
        AND pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], m.role)
            < pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], v_role);
      v_result := CASE WHEN FOUND THEN 'raised' ELSE 'no_change' END;
    END IF;
    IF v_result = 'no_change' THEN
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
      VALUES (v_entity, v_uid, 'user', 'invitation.accepted', v_uid,
              pg_catalog.jsonb_build_object('invitation_id', p_invitation, 'role', v_role, 'no_change', true));
    ELSIF v_inviter IS NOT NULL THEN
      INSERT INTO public.notification (recipient_user_id, kind, payload)
      VALUES (v_inviter, 'invitation.joined',
              pg_catalog.jsonb_build_object('invitation_id', p_invitation, 'entity_id', v_entity, 'user_id', v_uid));
    END IF;
    RETURN v_result;
  END
  $fn$;--> statement-breakpoint

-- Decline (C1.10): Accept's row test without the step-up. Final, and told to the inviter once.
CREATE FUNCTION app.decline_offer(p_invitation uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text;
    v_entity uuid;
    v_inviter uuid;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned() AND t.kind = 'session') THEN
      RAISE EXCEPTION 'a web session is required' USING ERRCODE = '42501';
    END IF;
    SELECT pg_catalog.lower(u.email) INTO v_email FROM public."user" u WHERE u.id = v_uid;
    -- D1: only a row addressed to the caller is looked up, and only then is its entity locked: another account's id takes no lock.
    SELECT i.entity_id INTO v_entity FROM public.invitation i WHERE i.id = p_invitation AND pg_catalog.lower(i.email) = v_email;
    IF v_entity IS NULL THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    SELECT i.inviter_user_id INTO v_inviter FROM public.invitation i
      JOIN public.entity e ON e.id = i.entity_id AND e.purged_at IS NULL
      WHERE i.id = p_invitation AND pg_catalog.lower(i.email) = v_email AND i.token_hash IS NOT NULL AND i.issued_via = 'owner'
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND (i.claimed_user_id IS NULL OR i.claimed_user_id = v_uid)
        AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL)
      FOR UPDATE OF i;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.invitation SET declined_at = pg_catalog.now() WHERE id = p_invitation;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
    VALUES (v_entity, v_uid, 'user', 'invitation.declined', v_uid, pg_catalog.jsonb_build_object('invitation_id', p_invitation));
    IF v_inviter IS NOT NULL THEN
      INSERT INTO public.notification (recipient_user_id, kind, payload)
      VALUES (v_inviter, 'invitation.declined',
              pg_catalog.jsonb_build_object('invitation_id', p_invitation, 'entity_id', v_entity, 'user_id', v_uid));
    END IF;
  END
  $fn$;--> statement-breakpoint

-- The invitee's reader (C6.5): the rows Accept would take, for the marker user's own address. Nothing of other invitees, no
-- inviter address, no token. With no marker it returns nothing.
CREATE FUNCTION app.my_offers()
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
    ORDER BY i.created_at DESC, i.id DESC
    LIMIT 10
  $$;--> statement-breakpoint

-- The link's lookup: the one offer of the marker user's this hash names, or the entity they joined through it (C19). Else no row.
CREATE FUNCTION app.my_offer_by_token(p_hash bytea) RETURNS TABLE (id uuid, joined_entity uuid)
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
  $$;--> statement-breakpoint

-- The owner's list (C2.8, R1.3): rows of the entities the marker user owns, and nothing else. The newest row per (entity, address)
-- alone; an ended one for 30 days.
CREATE FUNCTION app.entity_invitations()
  RETURNS TABLE (id uuid, entity_id uuid, email text, role text, offer_user_id uuid, sent_at timestamptz, expires_at timestamptz,
                 status text, status_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    WITH newest AS (
      SELECT DISTINCT ON (i.entity_id, pg_catalog.lower(i.email)) i.*
      FROM public.invitation i
      WHERE i.issued_via = 'owner' AND i.entity_id IS NOT NULL AND app.member_role(i.entity_id, app.current_user_id()) = 'owner'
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

-- The new-account cap's record (O4), for the sign-in service after a refused sign-up. It writes only when the token and the
-- address name a live owner row AND the cap is in fact reached, counted under the inviter's lock.
CREATE FUNCTION app.note_new_account_cap(p_hash bytea, p_email text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
  AS $fn$
  DECLARE
    v_id uuid;
    v_entity uuid;
    v_inviter uuid;
  BEGIN
    SELECT i.id, i.entity_id, i.inviter_user_id INTO v_id, v_entity, v_inviter FROM public.invitation i
      WHERE i.token_hash = p_hash AND pg_catalog.lower(i.email) = pg_catalog.lower(p_email) AND i.issued_via = 'owner'
        AND i.claimed_at IS NULL AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND i.expires_at > pg_catalog.now();
    IF v_id IS NULL OR v_inviter IS NULL THEN
      RETURN;
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = v_entity FOR UPDATE;
    PERFORM 1 FROM public."user" u WHERE u.id = v_inviter FOR UPDATE;
    IF (SELECT pg_catalog.count(*) FROM public.invitation i WHERE i.inviter_user_id = v_inviter AND i.signup_user_id IS NOT NULL)
       < coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'new_accounts_per_inviter'), 0) THEN
      RETURN;
    END IF;
    UPDATE public.invitation SET cap_refused_at = pg_catalog.now()
    WHERE id = v_id AND cap_refused_at IS NULL AND claimed_at IS NULL AND revoked_at IS NULL AND declined_at IS NULL;
    IF FOUND THEN
      INSERT INTO public.notification (recipient_user_id, kind, payload)
      VALUES (v_inviter, 'invitation.cap_reached', pg_catalog.jsonb_build_object('invitation_id', v_id, 'entity_id', v_entity));
    END IF;
  END
  $fn$;--> statement-breakpoint

-- Addendum A1 (seceng N1, N2): the owner's notices. A row is returned only for a notice whose invitation the marker user sent, on
-- the entity the notice names, while they still own it. Names come from the invitation, never from the payload.
CREATE FUNCTION app.my_notices()
  RETURNS TABLE (id uuid, kind text, entity_id uuid, entity_name text, subject text, role text, created_at timestamptz, read_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT n.id,
           CASE n.kind WHEN 'invitation.joined' THEN 'joined' WHEN 'invitation.declined' THEN 'declined'
                       WHEN 'invitation.cap_reached' THEN 'cap_reached' ELSE 'cancelled' END,
           e.id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           pg_catalog.left(pg_catalog.regexp_replace(
             CASE WHEN n.kind = 'invitation.joined' THEN (SELECT u.name FROM public."user" u WHERE u.id = i.claimed_user_id) ELSE i.email END,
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
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 20
  $$;--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (6) The replaced definers: the signatures, the owner and the grants are kept (CREATE OR REPLACE).
-- ---------------------------------------------------------------------------------------------------------------------
-- 0025's claim, with a declined row dead and the new-account cap (R1, O5): every account-creating path calls this before its
-- user insert, in the transaction that ends with accept_invitations, so the count, the inviter's lock and the signup_user_id
-- write commit together. Operator rows (no inviter) are exempt.
CREATE OR REPLACE FUNCTION app.claim_invitations(bytea, text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
  AS $$
  DECLARE
    v_locked uuid[];
    v_inviter uuid;
  BEGIN
    IF $1 IS NULL THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
    IF app.current_user_id() IS NOT NULL THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
    SELECT pg_catalog.array_agg(l.id) INTO v_locked FROM (
      SELECT e.id FROM public.entity e
      WHERE e.id IN (SELECT i.entity_id FROM public.invitation i
        WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL AND i.expires_at > pg_catalog.now()
          AND pg_catalog.lower(i.email) = pg_catalog.lower($2)
          AND i.token_hash = $1
          AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u)))
      ORDER BY e.id FOR KEY SHARE) l;
    PERFORM 1 FROM public.invitation i
    WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL AND i.expires_at > pg_catalog.now()
      AND pg_catalog.lower(i.email) = pg_catalog.lower($2)
      AND i.token_hash = $1
      AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u))
      AND (i.entity_id IS NULL OR i.entity_id = ANY (v_locked))
    ORDER BY i.id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
    SELECT i.inviter_user_id INTO v_inviter FROM public.invitation i WHERE i.token_hash = $1 AND i.issued_via = 'owner';
    IF v_inviter IS NOT NULL THEN
      PERFORM 1 FROM public."user" u WHERE u.id = v_inviter FOR UPDATE;
      -- A statement after the lock: it sees the sign-ups that held it before this one.
      IF (SELECT pg_catalog.count(*) FROM public.invitation i WHERE i.inviter_user_id = v_inviter AND i.signup_user_id IS NOT NULL)
         >= coalesce((SELECT s.value FROM app.instance_setting s WHERE s.key = 'new_accounts_per_inviter'), 0) THEN
        RAISE EXCEPTION 'new_account_cap' USING ERRCODE = '53400';
      END IF;
    END IF;
  END
  $$;--> statement-breakpoint

-- 0028's accept: an owner's row is claimed and nothing more (sign-up never consents or seats, C2.2); the account it created is
-- recorded. A row with no entity is accepted at once, as before.
CREATE OR REPLACE FUNCTION app.accept_invitations(bytea) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
  AS $$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_email text;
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
    SELECT u.email INTO v_email FROM public."user" u
    WHERE u.id = v_uid AND u.signup_txid = pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not a user created by this transaction' USING ERRCODE = '42501';
    END IF;
    SELECT pg_catalog.array_agg(l.id) INTO v_locked FROM (
      SELECT e.id FROM public.entity e
      WHERE e.id IN (SELECT i.entity_id FROM public.invitation i
        WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL AND i.expires_at > pg_catalog.now()
          AND pg_catalog.lower(i.email) = pg_catalog.lower(v_email)
          AND i.token_hash = $1
          AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u WHERE u.id <> v_uid)))
      ORDER BY e.id FOR KEY SHARE) l;
    FOR r IN
      SELECT i.id, i.entity_id, i.issued_via FROM public.invitation i
      WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL AND i.expires_at > pg_catalog.now()
        AND pg_catalog.lower(i.email) = pg_catalog.lower(v_email)
        AND i.token_hash = $1
        AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u WHERE u.id <> v_uid))
        AND (i.entity_id IS NULL OR i.entity_id = ANY (v_locked))
      ORDER BY i.id FOR UPDATE
    LOOP
      v_n := v_n + 1;
      UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = pg_catalog.now(),
        accepted_at = CASE WHEN r.entity_id IS NULL THEN pg_catalog.now() END,
        signup_user_id = CASE WHEN r.issued_via = 'owner' THEN v_uid END
      WHERE id = r.id;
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

CREATE OR REPLACE FUNCTION app.invitation_live(bytea) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (SELECT 1 FROM public.invitation i
      WHERE i.token_hash = $1 AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND (i.expires_at > pg_catalog.now() OR i.consented_at IS NOT NULL))
  $$;--> statement-breakpoint

-- 0028's seating, of consented rows only (C2.2), and the inviter is told of each seat or raise.
CREATE OR REPLACE FUNCTION app.seat_claimed_invitations() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    r record;
    v_seated boolean;
  BEGIN
    IF v_uid IS NULL THEN
      RETURN;
    END IF;
    PERFORM 1 FROM public.entity e
    WHERE e.id IN (SELECT i.entity_id FROM public.invitation i
                   WHERE i.claimed_user_id = v_uid AND i.consented_at IS NOT NULL AND i.accepted_at IS NULL
                     AND i.revoked_at IS NULL AND i.declined_at IS NULL
                     AND i.entity_id IS NOT NULL AND i.role IN ('viewer', 'manager', 'owner'))
    ORDER BY e.id FOR UPDATE;
    FOR r IN
      SELECT i.id, i.entity_id, i.role, i.inviter_user_id FROM public.invitation i
      WHERE i.claimed_user_id = v_uid AND i.consented_at IS NOT NULL AND i.accepted_at IS NULL
        AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND i.entity_id IS NOT NULL AND i.role IN ('viewer', 'manager', 'owner')
      ORDER BY i.id FOR UPDATE
    LOOP
      -- The loop's rows are fetched ahead: a seat earlier in this loop can revoke a later one (the same user's second
      -- invitation to the same entity), so the write asks again and a revoked row seats nothing.
      UPDATE public.invitation SET accepted_at = pg_catalog.now() WHERE id = r.id AND revoked_at IS NULL;
      CONTINUE WHEN NOT FOUND;
      INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, r.role)
      ON CONFLICT (entity_id, user_id) DO NOTHING;
      v_seated := FOUND;
      IF NOT v_seated THEN
        UPDATE public.membership m SET role = r.role
        WHERE m.entity_id = r.entity_id AND m.user_id = v_uid
          AND pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], m.role)
              < pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], r.role);
        v_seated := FOUND;
      END IF;
      IF NOT v_seated THEN
        -- The actor is the user: past the return above there is always a marker user, whose own claim this is.
        INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
        VALUES (r.entity_id, v_uid, 'user', 'invitation.accepted', v_uid,
                pg_catalog.jsonb_build_object('invitation_id', r.id, 'role', r.role, 'no_change', true));
      ELSIF r.inviter_user_id IS NOT NULL THEN
        INSERT INTO public.notification (recipient_user_id, kind, payload)
        VALUES (r.inviter_user_id, 'invitation.joined',
                pg_catalog.jsonb_build_object('invitation_id', r.id, 'entity_id', r.entity_id, 'user_id', v_uid));
      END IF;
    END LOOP;
  END
  $fn$;--> statement-breakpoint

-- 0023's 1 -> 2 revocation with its reason. A declined row has ended already.
CREATE OR REPLACE FUNCTION app.owner_transition() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    n int;
    v_actor text;
    r record;
  BEGIN
    IF NEW.role <> 'owner' THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF OLD.role = 'owner' THEN
        RETURN NULL;
      END IF;
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = NEW.entity_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entity not available' USING ERRCODE = '42501';
    END IF;
    n := app.effective_owner_count(NEW.entity_id);
    IF n IS NULL THEN
      RAISE EXCEPTION 'entity not available' USING ERRCODE = '42501';
    END IF;
    IF n < 2 THEN
      RETURN NULL;
    END IF;
    -- The actor, as app.audit_membership() computes it (its current body, 0017).
    v_actor := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      nullif(pg_catalog.current_setting('app.actor', true), ''),
      'none');
    FOR r IN
      UPDATE public.invitation i SET revoked_at = pg_catalog.now(), revoked_reason = 'owner_transition'
      WHERE i.entity_id = NEW.entity_id AND i.issued_via = 'owner' AND i.revoked_at IS NULL AND i.accepted_at IS NULL
        AND i.declined_at IS NULL
      RETURNING i.id, i.inviter_user_id
    LOOP
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
      VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'invitation.revoked',
              pg_catalog.jsonb_build_object('invitation_id', r.id, 'reason', 'owner_transition'));
      IF r.inviter_user_id IS NOT NULL THEN
        INSERT INTO public.notification (recipient_user_id, kind, payload)
        VALUES (r.inviter_user_id, 'invitation.revoked',
                pg_catalog.jsonb_build_object('invitation_id', r.id, 'entity_id', NEW.entity_id, 'reason', 'owner_transition'));
      END IF;
    END LOOP;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- R7a (C2.6): lowering or removing a member withdraws every open offer to them on the entity, one waiting for set-up included.
CREATE FUNCTION app.withdraw_offers_on_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text;
    v_email text;
    r record;
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], NEW.role)
         >= pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], OLD.role) THEN
        RETURN NULL;
      END IF;
    END IF;
    PERFORM 1 FROM public.entity e WHERE e.id = OLD.entity_id FOR UPDATE;
    SELECT pg_catalog.lower(u.email) INTO v_email FROM public."user" u WHERE u.id = OLD.user_id;
    v_actor := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      nullif(pg_catalog.current_setting('app.actor', true), ''),
      'none');
    FOR r IN
      SELECT i.id FROM public.invitation i
      WHERE i.entity_id = OLD.entity_id AND i.issued_via = 'owner'
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.declined_at IS NULL
        AND (pg_catalog.lower(i.email) = v_email OR i.claimed_user_id = OLD.user_id OR i.offer_user_id = OLD.user_id)
      ORDER BY i.id FOR UPDATE
    LOOP
      UPDATE public.invitation SET revoked_at = pg_catalog.now(), revoked_reason = 'withdrawn' WHERE id = r.id;
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
      VALUES (OLD.entity_id, app.current_user_id(), v_actor, 'invitation.revoked', OLD.user_id,
              pg_catalog.jsonb_build_object('invitation_id', r.id, 'reason', 'withdrawn'));
    END LOOP;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION app.issue_row(uuid, text, text, uuid, text), app.issue_invitation(uuid, text, text),
  app.issue_offer(uuid, uuid, text), app.withdraw_invitation(uuid), app.arm_invitation(uuid, bytea), app.accept_offer(uuid),
  app.decline_offer(uuid), app.my_offers(), app.my_offer_by_token(bytea), app.entity_invitations(), app.my_notices(),
  app.note_new_account_cap(bytea, text), app.withdraw_offers_on_change() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.issue_invitation(uuid, text, text), app.issue_offer(uuid, uuid, text), app.withdraw_invitation(uuid),
  app.accept_offer(uuid), app.decline_offer(uuid), app.my_offers(), app.my_offer_by_token(bytea), app.entity_invitations(),
  app.my_notices() TO poly_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.note_new_account_cap(bytea, text) TO poly_auth;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.arm_invitation(uuid, bytea) TO poly_worker;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.withdraw_offers_on_change() TO poly_owner;--> statement-breakpoint

-- 0009's operator issuer with the reason on the one revocation it makes (invitation_revoked_pair_check). 0009 took EXECUTE from
-- the owner, and the language validator asks for it: it is granted for the replacement and taken back (C12).
GRANT EXECUTE ON FUNCTION app.issue_operator_invitation(text, bytea, boolean) TO poly_govern;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.issue_operator_invitation(p_email text, p_hash bytea, p_bootstrap boolean)
  RETURNS TABLE (o_invitation_id uuid, o_expires_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '2s'
  AS $$
  DECLARE
    v_id uuid;
    v_exp timestamptz;
    v_via text := CASE WHEN p_bootstrap THEN 'bootstrap' ELSE 'operator' END;
    r record;
  BEGIN
    IF app.current_user_id() IS NOT NULL THEN
      RAISE EXCEPTION 'operator invitations are issued without a user in context' USING ERRCODE = '42501';
    END IF;
    IF p_email IS NULL OR pg_catalog.length(p_email) > 254 OR p_email ~ '[\x01-\x20\x7f]' OR p_email !~ '^[^@]+@[^@]+$' THEN
      RAISE EXCEPTION 'not an email address' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app.issue_operator_invitation', 0));
    IF p_bootstrap THEN
      FOR r IN
        UPDATE public.invitation i SET revoked_at = pg_catalog.now(), revoked_reason = 'replaced'
        WHERE i.issued_via = 'bootstrap' AND i.claimed_at IS NULL AND i.revoked_at IS NULL
        RETURNING i.id
      LOOP
        INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
        VALUES (NULL, NULL, 'operator:cli', 'invitation.revoked', NULL, pg_catalog.jsonb_build_object('invitation_id', r.id));
      END LOOP;
      IF EXISTS (SELECT u.id FROM public."user" u) THEN
        RAISE EXCEPTION 'instance_not_empty' USING ERRCODE = '55000';
      END IF;
    ELSIF NOT EXISTS (SELECT u.id FROM public."user" u) THEN
      RAISE EXCEPTION 'instance_empty' USING ERRCODE = '55000';
    END IF;
    INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via)
    VALUES (pg_catalog.lower(p_email), 'viewer', p_hash, pg_catalog.now() + interval '7 days', v_via)
    RETURNING id, expires_at INTO v_id, v_exp;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
    VALUES (NULL, NULL, 'operator:cli', 'invitation.issued', NULL,
            pg_catalog.jsonb_build_object('invitation_id', v_id, 'issued_via', v_via));
    RETURN QUERY SELECT v_id, v_exp;
  END
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.issue_operator_invitation(text, bytea, boolean) FROM poly_govern;--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------------------------------
-- (7) The invoker functions and the triggers, on the tables' owner.
-- ---------------------------------------------------------------------------------------------------------------------
SET ROLE poly_owner;--> statement-breakpoint

-- 0023's set-once rule with the new columns. offer_user_id never changes. token_hash changes only while the invitation has an
-- outbox row and none of its rows is sent (only poly_govern and a superuser reach the column, and both read the outbox).
CREATE OR REPLACE FUNCTION app.invitation_set_once() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
  BEGIN
    IF NEW.issued_via IS DISTINCT FROM OLD.issued_via THEN
      RAISE EXCEPTION 'an invitation''s issued_via never changes' USING ERRCODE = '42501';
    END IF;
    IF NEW.offer_user_id IS DISTINCT FROM OLD.offer_user_id THEN
      RAISE EXCEPTION 'an invitation''s offered member never changes' USING ERRCODE = '42501';
    END IF;
    IF (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
       OR (OLD.revoked_reason IS NOT NULL AND NEW.revoked_reason IS DISTINCT FROM OLD.revoked_reason)
       OR (OLD.claimed_user_id IS NOT NULL AND NEW.claimed_user_id IS DISTINCT FROM OLD.claimed_user_id)
       OR (OLD.claimed_at IS NOT NULL AND NEW.claimed_at IS DISTINCT FROM OLD.claimed_at)
       OR (OLD.accepted_at IS NOT NULL AND NEW.accepted_at IS DISTINCT FROM OLD.accepted_at)
       OR (OLD.consented_at IS NOT NULL AND NEW.consented_at IS DISTINCT FROM OLD.consented_at)
       OR (OLD.declined_at IS NOT NULL AND NEW.declined_at IS DISTINCT FROM OLD.declined_at)
       OR (OLD.signup_user_id IS NOT NULL AND NEW.signup_user_id IS DISTINCT FROM OLD.signup_user_id)
       OR (OLD.cap_refused_at IS NOT NULL AND NEW.cap_refused_at IS DISTINCT FROM OLD.cap_refused_at) THEN
      RAISE EXCEPTION 'an invitation''s revocation, claim and acceptance are set once' USING ERRCODE = '42501';
    END IF;
    IF NEW.token_hash IS DISTINCT FROM OLD.token_hash THEN
      IF NOT EXISTS (SELECT 1 FROM app.mail_outbox o WHERE o.kind IN ('invitation', 'role_offer') AND o.payload ->> 'invitation_id' = OLD.id::text)
         OR EXISTS (SELECT 1 FROM app.mail_outbox o WHERE o.kind IN ('invitation', 'role_offer') AND o.payload ->> 'invitation_id' = OLD.id::text
                      AND o.sent_at IS NOT NULL) THEN
        RAISE EXCEPTION 'an invitation''s token is fixed once its mail is sent' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END
  $$;--> statement-breakpoint

-- S2 (seceng C2.1): a role goes up only by an offer the member accepts. The one UPDATE that raises is poly_govern's, which
-- membership_raise_invited limits to an invitation accepted in the same transaction. A superuser session that has not switched
-- role passes, as at the other guards. A lowering is untouched.
CREATE FUNCTION app.raise_needs_offer() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], NEW.role)
       <= pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], OLD.role) THEN
      RETURN NEW;
    END IF;
    IF current_user = 'poly_govern'
       OR ((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AND pg_catalog.current_setting('role') = 'none') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'raise_needs_offer' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint
CREATE TRIGGER membership_03_raise_needs_offer BEFORE UPDATE OF role ON public.membership
  FOR EACH ROW EXECUTE FUNCTION app.raise_needs_offer();--> statement-breakpoint
-- _85_: after the 1 -> 2 revocation (_80_) and before the audit row (_90_).
CREATE TRIGGER membership_85_withdraw_offers AFTER UPDATE OF role OR DELETE ON public.membership
  FOR EACH ROW EXECUTE FUNCTION app.withdraw_offers_on_change();--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;--> statement-breakpoint
-- The file-scoped trigger-creation grant goes back; only the grantor can revoke it.
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.withdraw_offers_on_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;
