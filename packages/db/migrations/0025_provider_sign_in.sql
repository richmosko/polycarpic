-- Custom migration (the CHECK statements are generated; the rest is hand-written). Runs as session_user poly_migrator with SET ROLE
-- poly_owner active (src/migrate.ts). POLY-88 (ruling R1, A2): the sign-up definers refuse a null token (seceng S1), app.invitation_live,
-- the provider link and unlink notice (O7), app.fresh_sign_in() and my_second_step's email column. It writes no data. Ends on poly_owner.
ALTER TABLE "app"."mail_outbox" DROP CONSTRAINT "mail_outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."mail_outbox" ADD CONSTRAINT "mail_outbox_kind_check" CHECK ("app"."mail_outbox"."kind" IN ('method_added','method_removed','backup_codes_replaced','backup_code_used','password_changed','provider_linked','provider_unlinked'));--> statement-breakpoint

GRANT CREATE ON SCHEMA app TO poly_govern;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint

-- R1: 0023's two definers with the token required. The signatures, the owner and the grants are kept (CREATE OR REPLACE).
CREATE OR REPLACE FUNCTION app.claim_invitations(bytea, text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
  AS $$
  DECLARE
    v_locked uuid[];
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
        WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now()
          AND pg_catalog.lower(i.email) = pg_catalog.lower($2)
          AND i.token_hash = $1
          AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u)))
      ORDER BY e.id FOR KEY SHARE) l;
    PERFORM 1 FROM public.invitation i
    WHERE i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now()
      AND pg_catalog.lower(i.email) = pg_catalog.lower($2)
      AND i.token_hash = $1
      AND (i.issued_via <> 'bootstrap' OR NOT EXISTS (SELECT u.id FROM public."user" u))
      AND (i.entity_id IS NULL OR i.entity_id = ANY (v_locked))
    ORDER BY i.id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'invitation_required' USING ERRCODE = '42501';
    END IF;
  END
  $$;--> statement-breakpoint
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
      IF r.entity_id IS NOT NULL AND r.role = 'viewer' THEN
        INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, 'viewer')
        ON CONFLICT DO NOTHING;
      END IF;
      UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = pg_catalog.now(),
        accepted_at = CASE WHEN r.entity_id IS NULL OR r.role = 'viewer' THEN pg_catalog.now() END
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

-- R1, A2.1 (seceng's limit B): whether a token names a live invitation. A boolean only: no email in, no entity, role, inviter, address or
-- expiry out. False for NULL; it never raises. Only the sign-in service's callback mapping asks, after a failed provider callback.
CREATE FUNCTION app.invitation_live(bytea) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (SELECT 1 FROM public.invitation i
      WHERE i.token_hash = $1 AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now())
  $$;--> statement-breakpoint

-- The step-up of a user with no second step, for linking and unlinking a provider alone (seceng @ 4f304ad6): the marker session is under
-- 300 seconds old by the database's clock, and not from the future. False for a user with a second step, for no marker and for no
-- session; it never raises. app.step_up_fresh() is unchanged.
CREATE FUNCTION app.fresh_sign_in() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (SELECT 1 FROM public.session s JOIN public."user" u ON u.id = s.user_id
                   WHERE s.id = app.current_session_id() AND s.user_id = app.current_user_id() AND u.second_step_at IS NULL
                     AND s.created_at <= pg_catalog.now() AND s.created_at > pg_catalog.now() - interval '300 seconds')
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.fresh_sign_in() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.fresh_sign_in() TO poly_auth;--> statement-breakpoint

-- 0018's definer with one more column: the caller's own email, for Settings' provider rows. The return type changes, so it is dropped and
-- made again; a new function is executable by PUBLIC, so the revoke and the grant are made again with it.
DROP FUNCTION app.my_second_step();--> statement-breakpoint
CREATE FUNCTION app.my_second_step()
  RETURNS TABLE (second_step_at timestamptz, totp_added_at timestamptz, passkeys jsonb, challenge_expires_at timestamptz,
                 resend_available_at timestamptz, grant_expires_at timestamptz, needs_a_method boolean, codes_paused boolean, email text)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_uid uuid;
    v_sid uuid;
    v_third timestamptz;
    v_wrong bigint;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT * FROM app.my_second_step()' THEN
      RAISE EXCEPTION 'a second-step definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned() AND t.kind = 'session') THEN
      RAISE EXCEPTION 'a web session is required' USING ERRCODE = '42501';
    END IF;
    v_uid := app.current_user_id();
    v_sid := app.current_session_id();
    IF v_uid IS NULL OR v_sid IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    -- The 3-in-15-minutes rule (issue_email_challenge): the third-newest challenge in the window, when there are three.
    SELECT c.created_at INTO v_third FROM app.email_challenge c
      WHERE c.user_id = v_uid AND c.created_at > pg_catalog.now() - interval '15 minutes'
      ORDER BY c.created_at DESC OFFSET 2 LIMIT 1;
    SELECT coalesce(pg_catalog.sum(c.attempts), 0) INTO v_wrong FROM app.email_challenge c
      WHERE c.user_id = v_uid AND c.created_at > pg_catalog.now() - interval '24 hours';
    RETURN QUERY SELECT
      u.second_step_at,
      (SELECT t.created_at FROM public.two_factor t WHERE t.user_id = v_uid AND t.verified ORDER BY t.created_at LIMIT 1),
      coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', k.id, 'name', k.name, 'created_at', k.created_at) ORDER BY k.created_at, k.id)
                  FROM public.passkey k WHERE k.user_id = v_uid), '[]'::jsonb),
      (SELECT c.expires_at FROM app.email_challenge c
        WHERE c.user_id = v_uid AND c.session_id = v_sid AND c.purpose = 'first_enrolment' AND c.used_at IS NULL AND c.expires_at > pg_catalog.now()
        ORDER BY c.created_at DESC LIMIT 1),
      -- Set only while the 3-in-15 rule alone holds the next send back; NULL for the 10-wrong rule and when nothing does, so it never says which.
      CASE WHEN v_third IS NOT NULL AND v_wrong < 10 THEN v_third + interval '15 minutes' END,
      (SELECT g.expires_at FROM app.enrolment_grant g
        WHERE g.user_id = v_uid AND g.session_id = v_sid AND g.consumed_at IS NULL AND g.revoked_at IS NULL AND g.expires_at > pg_catalog.now()
        ORDER BY g.created_at DESC LIMIT 1),
      -- The rule refuse_last_method applies: manager or owner where the own-Person exemption does not hold.
      app.second_step_needed(),
      coalesce((SELECT true FROM public.two_factor t WHERE t.user_id = v_uid AND t.verified AND t.locked_until > pg_catalog.clock_timestamp() LIMIT 1), false),
      u.email
    FROM public."user" u WHERE u.id = v_uid;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.my_second_step() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_second_step() TO poly_app;--> statement-breakpoint

-- O7: linking and unlinking a provider are mailed to the account's address and audited, in the transaction of the write, whichever
-- path made it. The first account row of a user created by this transaction is a sign-up, not a link. A superuser session (fixtures,
-- restores) writes neither, as 0021's notices do; a user being deleted writes neither (the row is gone when its accounts cascade).
CREATE FUNCTION app.note_provider_link() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := CASE TG_OP WHEN 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    v_provider text := CASE TG_OP WHEN 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
    v_kind text := CASE TG_OP WHEN 'DELETE' THEN 'provider_unlinked' ELSE 'provider_linked' END;
    v_marker uuid := app.current_user_id();
    v_email text;
    v_signup bigint;
  BEGIN
    IF v_provider NOT IN ('google', 'github') THEN
      RETURN NULL;
    END IF;
    IF (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AND pg_catalog.current_setting('role') = 'none' THEN
      RETURN NULL;
    END IF;
    SELECT u.email, u.signup_txid INTO v_email, v_signup FROM public."user" u WHERE u.id = v_user;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' AND v_signup = pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8
       AND (SELECT pg_catalog.count(a.user_id) FROM public.account a WHERE a.user_id = v_user) = 1 THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
    VALUES (NULL, v_marker,
            CASE WHEN v_marker IS NOT NULL THEN 'user' WHEN session_user = 'poly_operator' THEN 'operator' ELSE 'system' END,
            'sign_in.' || v_kind, v_user,
            pg_catalog.jsonb_build_object('provider', v_provider, 'session_id', app.current_session_id()));
    INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
    VALUES (v_user, v_kind, v_email, pg_catalog.jsonb_build_object('providers', pg_catalog.jsonb_build_array(v_provider), 'at', pg_catalog.now()))
    ON CONFLICT (user_id, kind, tx) DO UPDATE
      SET payload = pg_catalog.jsonb_set(app.mail_outbox.payload, '{providers}', (app.mail_outbox.payload -> 'providers') || (EXCLUDED.payload -> 'providers'));
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.invitation_live(bytea), app.note_provider_link() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_live(bytea) TO poly_auth;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.note_provider_link() TO poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_govern;--> statement-breakpoint
CREATE TRIGGER account_81_provider_link AFTER INSERT OR DELETE ON public.account
  FOR EACH ROW EXECUTE FUNCTION app.note_provider_link();--> statement-breakpoint

-- seceng V1: an account row never moves. Changing whose it is, which provider it is or which subject it names would attach an identity
-- with no insert and so no notice. It is refused for every role and every row, not noticed: BetterAuth never changes these three (its
-- updates write provider_id back unchanged). Invoker: it reads only the two row versions.
CREATE FUNCTION app.refuse_account_move() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.provider_id IS DISTINCT FROM OLD.provider_id
       OR NEW.account_id IS DISTINCT FROM OLD.account_id THEN
      RAISE EXCEPTION 'an account''s user, provider and subject never change' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_account_move() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER account_11_identity_fixed BEFORE UPDATE ON public.account
  FOR EACH ROW EXECUTE FUNCTION app.refuse_account_move();--> statement-breakpoint

-- Revoke the file-scoped trigger-creation grant. Only the grantor can revoke it.
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.note_provider_link() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;
