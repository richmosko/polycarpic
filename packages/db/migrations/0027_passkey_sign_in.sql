-- Custom migration (the first five statements are generated; the rest is hand-written). Runs as session_user poly_migrator with SET ROLE
-- poly_owner active (src/migrate.ts). POLY-169 (ruling R1.1, R1.4, R1.6, addenda A1, A2; seceng K5, I1-I5, V1, R1-R10, A1-A3): the
-- unique credential id, the one-day idle clock and its clamp, the read-out code an operator reset draws, the second step for every role
-- on a shared entity, and a viewer invitation that waits for it. The one data write is the clamp of existing sessions (the generated
-- column also rewrites public.account). K5 fails the migration over duplicate credential ids; no row is removed. Ends on poly_owner,
-- with CREATE on app revoked.
CREATE TABLE "app"."reset_code" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"confirmed_session_id" uuid,
	"voided_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "passkey_credential_id_idx";--> statement-breakpoint
ALTER TABLE "app"."reset_code" ADD CONSTRAINT "reset_code_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_credential_id_unique" UNIQUE("credential_id");--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "has_password" boolean GENERATED ALWAYS AS (password IS NOT NULL) STORED;--> statement-breakpoint

-- (1) R1, R9, seceng A1.2: the table is poly_govern's alone: forced RLS, one policy, no TRUNCATE, no grant to a login role. A row's
-- code, id and times are never updated (a later reset deletes and inserts), so UPDATE is the three columns the check writes.
ALTER TABLE app.reset_code ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.reset_code FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.reset_code FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (attempts, confirmed_session_id, voided_at) ON app.reset_code TO poly_govern;--> statement-breakpoint
-- seceng A3.2: my_second_step() learns whether the caller has a password without its owner reading any hash.
GRANT SELECT (has_password) ON public.account TO poly_govern;--> statement-breakpoint
CREATE POLICY reset_code_govern ON app.reset_code FOR ALL TO poly_govern USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE TRIGGER reset_code_no_truncate BEFORE TRUNCATE ON app.reset_code FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint

-- (2) The poly_govern definers. A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_govern, poly_authz;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint

-- R1: 0026's body plus the read-out code, drawn in the reset's transaction and returned once; only its hash is stored. The return type
-- changes, so the definer is dropped and made again; a new function is executable by PUBLIC, so the revoke and the grant are made again.
-- Eight digits from the first five bytes of a random uuid (40 random bits; the uuid's fixed bits are in bytes 6 and 8).
DROP FUNCTION app.reset_second_step(text);--> statement-breakpoint
CREATE FUNCTION app.reset_second_step(p_email text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid;
    v_email text;
    v_n bigint;
    v_id uuid := pg_catalog.gen_random_uuid();
    v_bytes bytea;
    v_code text;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.reset_second_step($1)' THEN
      RAISE EXCEPTION 'a second-step definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF app.current_user_id() IS NOT NULL THEN
      RAISE EXCEPTION 'the reset is issued without a user in context' USING ERRCODE = '42501';
    END IF;
    -- user_email_unique is case-sensitive, so two rows can match: which one is reset would be undefined. Refuse, reset neither.
    SELECT pg_catalog.count(*) INTO v_n FROM public."user" u WHERE pg_catalog.lower(u.email) = pg_catalog.lower(p_email);
    IF v_n = 0 THEN
      RAISE EXCEPTION 'no such user' USING ERRCODE = 'P0002';
    ELSIF v_n > 1 THEN
      RAISE EXCEPTION 'more than one user matches' USING ERRCODE = '21000';
    END IF;
    SELECT u.id, u.email INTO v_user, v_email FROM public."user" u WHERE pg_catalog.lower(u.email) = pg_catalog.lower(p_email) FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no such user' USING ERRCODE = 'P0002';
    END IF;
    DELETE FROM public.two_factor WHERE user_id = v_user;
    DELETE FROM app.second_step_streak WHERE user_id = v_user;
    DELETE FROM public.passkey WHERE user_id = v_user;
    UPDATE public."user" SET two_factor_enabled = false WHERE id = v_user;
    DELETE FROM app.email_challenge WHERE user_id = v_user;
    DELETE FROM app.enrolment_grant WHERE user_id = v_user;
    DELETE FROM public.session WHERE user_id = v_user;
    DELETE FROM public.verification WHERE value = v_user::pg_catalog.text;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
    VALUES (NULL, NULL, 'operator', 'second_step.reset', v_user, '{}'::pg_catalog.jsonb);
    INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES (v_user, 'second_step.reset', '{}'::pg_catalog.jsonb);
    -- The notice replaces the method_removed one that the deletes above queued through sync_second_step; with no such row (no verified
    -- method, or a superuser session) it is inserted. Rows of earlier transactions stay.
    UPDATE app.mail_outbox o
      SET kind = 'second_step_reset', to_address = v_email, payload = pg_catalog.jsonb_build_object('at', pg_catalog.now())
      WHERE o.user_id = v_user AND o.kind = 'method_removed' AND o.tx = pg_catalog.pg_current_xact_id();
    IF NOT FOUND THEN
      INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
      VALUES (v_user, 'second_step_reset', v_email, pg_catalog.jsonb_build_object('at', pg_catalog.now()));
    END IF;
    v_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
    v_code := pg_catalog.lpad((((pg_catalog.get_byte(v_bytes, 0)::bigint * 4294967296) + (pg_catalog.get_byte(v_bytes, 1)::bigint * 16777216)
                               + (pg_catalog.get_byte(v_bytes, 2) * 65536) + (pg_catalog.get_byte(v_bytes, 3) * 256)
                               + pg_catalog.get_byte(v_bytes, 4)) % 100000000)::text, 8, '0');
    -- R2: the row means the reset is pending. A later reset replaces it whole (the user row's lock above serialises two resets).
    DELETE FROM app.reset_code WHERE user_id = v_user;
    INSERT INTO app.reset_code (user_id, id, code_hash, expires_at)
    VALUES (v_user, v_id, pg_catalog.sha256(pg_catalog.convert_to(v_code || ':' || v_id::text, 'UTF8')), pg_catalog.now() + interval '30 minutes');
    RETURN v_code;
  END
  $fn$;--> statement-breakpoint

-- seceng A1.1: R6's one read. Whether a reset is pending for the marker user; false with no marker. A read of the caller's own state,
-- so no exact-call check. Only poly_authz (app.second_step_required()) may call it.
CREATE FUNCTION app.reset_pending() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$ SELECT EXISTS (SELECT 1 FROM app.reset_code r WHERE r.user_id = app.current_user_id()) $fn$;--> statement-breakpoint

-- R4: the read-out code's check. False for every refusal, so that a wrong entry's count commits. A malformed entry can never be right
-- and is not counted (seceng A1.3); every other wrong entry counts while the code lives, and the 5th voids it. A right entry records
-- the session and can be repeated in a later one.
CREATE FUNCTION app.confirm_reset_code(p_code text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid;
    v_sid uuid;
    r record;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.confirm_reset_code($1)' THEN
      RAISE EXCEPTION 'a second-step definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    v_uid := app.current_user_id();
    v_sid := app.current_session_id();
    IF v_uid IS NULL OR v_sid IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF p_code IS NULL OR p_code !~ '^[0-9]{8}$' THEN
      RETURN false;
    END IF;
    SELECT x.id, x.code_hash, x.attempts INTO r FROM app.reset_code x
      WHERE x.user_id = v_uid AND x.voided_at IS NULL AND x.expires_at > pg_catalog.now() FOR UPDATE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    IF r.code_hash = pg_catalog.sha256(pg_catalog.convert_to(p_code || ':' || r.id::text, 'UTF8')) THEN
      UPDATE app.reset_code x SET confirmed_session_id = v_sid WHERE x.user_id = v_uid;
      RETURN true;
    END IF;
    UPDATE app.reset_code x SET attempts = r.attempts + 1, voided_at = CASE WHEN r.attempts + 1 >= 5 THEN pg_catalog.now() END
      WHERE x.user_id = v_uid;
    RETURN false;
  END
  $fn$;--> statement-breakpoint

-- R3: 0013's body with one more condition on minting a grant. While a reset is pending, the right mailed code is answered and counted as
-- a wrong one unless the read-out code is unexpired, not voided and was confirmed in this session. Every first-factor write needs the
-- grant, so this is the only check. IS NOT TRUE: a row with no confirmed session refuses.
CREATE OR REPLACE FUNCTION app.confirm_email_challenge(p_code text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid;
    v_sid uuid;
    c record;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT app.confirm_email_challenge($1)' THEN
      RAISE EXCEPTION 'a second-step definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    v_uid := app.current_user_id();
    v_sid := app.current_session_id();
    IF v_uid IS NULL OR v_sid IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF p_code IS NULL OR p_code !~ '^[0-9]{6}$' THEN
      RETURN false;
    END IF;
    SELECT * INTO c FROM app.email_challenge x
      WHERE x.user_id = v_uid AND x.session_id = v_sid AND x.purpose = 'first_enrolment'
        AND x.used_at IS NULL AND x.expires_at > pg_catalog.now()
      ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    IF c.code_hash IS NOT DISTINCT FROM pg_catalog.sha256(pg_catalog.convert_to(p_code || ':' || c.id::text, 'UTF8'))
       AND NOT EXISTS (SELECT 1 FROM app.reset_code r WHERE r.user_id = v_uid
                         AND (r.voided_at IS NULL AND r.expires_at > pg_catalog.now() AND r.confirmed_session_id = v_sid) IS NOT TRUE) THEN
      UPDATE app.email_challenge SET used_at = pg_catalog.now() WHERE id = c.id;
      UPDATE app.enrolment_grant g SET revoked_at = pg_catalog.now() WHERE g.user_id = v_uid AND g.consumed_at IS NULL AND g.revoked_at IS NULL;
      INSERT INTO app.enrolment_grant (user_id, session_id, expires_at) VALUES (v_uid, v_sid, pg_catalog.now() + interval '10 minutes');
      RETURN true;
    END IF;
    UPDATE app.email_challenge SET attempts = c.attempts + 1, used_at = CASE WHEN c.attempts + 1 >= 5 THEN pg_catalog.now() END WHERE id = c.id;
    RETURN false;
  END
  $fn$;--> statement-breakpoint

-- R2: 0021's body, with the pending reset ended on the first-method path only, in the transaction that sets second_step_at.
CREATE OR REPLACE FUNCTION app.sync_second_step() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := CASE TG_OP WHEN 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    v_has boolean;
    v_set boolean;
    v_event text;
    v_marker uuid := app.current_user_id();
    v_kind text;
    v_email text;
    v_method text := CASE TG_TABLE_NAME WHEN 'passkey' THEN 'passkey' ELSE 'totp' END;
    v_row uuid := CASE TG_OP WHEN 'DELETE' THEN OLD.id ELSE NEW.id END;
    v_held boolean;
    v_mail uuid;
  BEGIN
    IF v_marker IS NOT NULL AND v_user IS DISTINCT FROM v_marker THEN
      RAISE EXCEPTION 'a second step belongs to its own user' USING ERRCODE = '42501';
    END IF;
    -- A passkey row has no `verified`; the two tables are told apart before either record is read.
    IF TG_TABLE_NAME = 'passkey' THEN
      v_event := CASE TG_OP WHEN 'INSERT' THEN 'second_step.method_added' WHEN 'DELETE' THEN 'second_step.method_removed' END;
    ELSIF TG_OP = 'INSERT' THEN
      IF NEW.verified THEN v_event := 'second_step.method_added'; END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.verified AND NOT OLD.verified THEN v_event := 'second_step.method_added'; END IF;
    ELSIF OLD.verified THEN
      v_event := 'second_step.method_removed';
    END IF;
    IF v_event IS NOT NULL THEN
      SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
      INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, subject_user_id, payload)
      VALUES (NULL, v_marker,
              CASE WHEN v_marker IS NOT NULL THEN 'user' WHEN session_user = 'poly_operator' THEN 'operator' ELSE 'system' END,
              v_event, v_user,
              pg_catalog.jsonb_build_object(
                'method', v_method,
                'passkey_id', CASE WHEN TG_TABLE_NAME = 'passkey' THEN v_row END,
                'session_id', app.current_session_id(),
                'marker_kind', v_kind));
    END IF;
    v_has := EXISTS (SELECT 1 FROM public.two_factor t WHERE t.user_id = v_user AND t.verified)
          OR EXISTS (SELECT 1 FROM public.passkey k WHERE k.user_id = v_user);
    SELECT u.second_step_at IS NOT NULL, u.email INTO v_set, v_email FROM public."user" u WHERE u.id = v_user;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    IF v_event IS NOT NULL
       AND NOT ((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AND pg_catalog.current_setting('role') = 'none') THEN
      IF v_event = 'second_step.method_added' THEN
        -- R3.3: first set-up (not held) only when the user has no second step AND no removal of their own since the operator's last reset.
        v_held := v_set OR EXISTS (
          SELECT 1 FROM public.audit_event a
           WHERE a.subject_user_id = v_user AND a.kind = 'second_step.method_removed' AND a.actor <> 'operator'
             AND a.created_at > COALESCE((SELECT pg_catalog.max(o.created_at) FROM public.audit_event o
                                           WHERE o.subject_user_id = v_user AND o.kind = 'second_step.method_removed' AND o.actor = 'operator'),
                                          '-infinity'::timestamptz));
        INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
        VALUES (v_user, 'method_added', v_email,
                pg_catalog.jsonb_build_object('methods', pg_catalog.jsonb_build_array(v_method), 'at', pg_catalog.now())
                  || CASE WHEN v_held THEN pg_catalog.jsonb_build_object('usable_at', pg_catalog.now() + interval '24 hours') ELSE '{}'::pg_catalog.jsonb END)
        ON CONFLICT (user_id, kind, tx) DO UPDATE
          SET payload = pg_catalog.jsonb_set(app.mail_outbox.payload, '{methods}', (app.mail_outbox.payload -> 'methods') || (EXCLUDED.payload -> 'methods'))
        RETURNING id INTO v_mail;
        IF v_held THEN
          INSERT INTO app.method_hold (user_id, method, two_factor_id, passkey_id, usable_at, mail_id)
          VALUES (v_user, v_method, CASE WHEN v_method = 'totp' THEN v_row END, CASE WHEN v_method = 'passkey' THEN v_row END,
                  pg_catalog.now() + interval '24 hours', v_mail);
        END IF;
      ELSE
        INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
        VALUES (v_user, 'method_removed', v_email,
                pg_catalog.jsonb_build_object('methods', pg_catalog.jsonb_build_array(v_method), 'at', pg_catalog.now()))
        ON CONFLICT (user_id, kind, tx) DO UPDATE
          SET payload = pg_catalog.jsonb_set(app.mail_outbox.payload, '{methods}', (app.mail_outbox.payload -> 'methods') || (EXCLUDED.payload -> 'methods'));
      END IF;
    END IF;
    IF v_has AND NOT v_set THEN
      UPDATE public."user" SET second_step_at = pg_catalog.now() WHERE id = v_user;
      -- After the user row's write, so the lock order is the reset's: user, then app.reset_code.
      DELETE FROM app.reset_code r WHERE r.user_id = v_user;
      PERFORM app.seat_claimed_invitations();
    ELSIF NOT v_has AND v_set THEN
      UPDATE public."user" SET second_step_at = NULL WHERE id = v_user;
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- A2, seceng P1: 0025's body. A viewer is seated at claim only if already enrolled; for anyone else a viewer invitation is claimed and
-- left unaccepted, as a manager's or owner's is, and app.seat_claimed_invitations() seats it in the enrolling transaction. An
-- invitation that names no entity is accepted at once, as before. The signature, the owner and the grants are kept (CREATE OR REPLACE).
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
      IF r.entity_id IS NOT NULL AND r.role = 'viewer' AND v_enrolled THEN
        INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, 'viewer')
        ON CONFLICT DO NOTHING;
      END IF;
      UPDATE public.invitation SET claimed_user_id = v_uid, claimed_at = pg_catalog.now(),
        accepted_at = CASE WHEN r.entity_id IS NULL OR (r.role = 'viewer' AND v_enrolled) THEN pg_catalog.now() END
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

-- A2, seceng P2: 0023's body with the viewer's role added to both filters. A revoked row is still re-asked at the write.
CREATE OR REPLACE FUNCTION app.seat_claimed_invitations() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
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
      INSERT INTO public.membership (entity_id, user_id, role) VALUES (r.entity_id, v_uid, r.role) ON CONFLICT DO NOTHING;
    END LOOP;
  END
  $fn$;--> statement-breakpoint

-- seceng P3, the backstop: 0013's body, with the role early return applying to UPDATE only. A seat of any role, viewer included, needs a
-- second step, except the user's own exempt Person.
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
      IF NEW.role NOT IN ('manager', 'owner') OR OLD.role IN ('manager', 'owner') THEN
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

-- 0025's definer with three more columns, all the caller's own state: whether they have a password (O4), whether a reset is pending
-- (R5) and how many claimed invitations wait for a second step (A2; a count, with no entity named). The return type changes, so it is
-- dropped and made again; a new function is executable by PUBLIC, so the revoke and the grant are made again with it.
DROP FUNCTION app.my_second_step();--> statement-breakpoint
CREATE FUNCTION app.my_second_step()
  RETURNS TABLE (second_step_at timestamptz, totp_added_at timestamptz, passkeys jsonb, challenge_expires_at timestamptz,
                 resend_available_at timestamptz, grant_expires_at timestamptz, needs_a_method boolean, codes_paused boolean, email text,
                 has_password boolean, reset_code_needed boolean, invitations_waiting integer)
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
      -- The rule refuse_last_method applies: any seat where the own-Person exemption does not hold.
      app.second_step_needed(),
      coalesce((SELECT true FROM public.two_factor t WHERE t.user_id = v_uid AND t.verified AND t.locked_until > pg_catalog.clock_timestamp() LIMIT 1), false),
      u.email,
      EXISTS (SELECT 1 FROM public.account a WHERE a.user_id = v_uid AND a.provider_id = 'credential' AND a.has_password),
      EXISTS (SELECT 1 FROM app.reset_code r WHERE r.user_id = v_uid),
      (SELECT pg_catalog.count(*)::integer FROM public.invitation i
        WHERE i.claimed_user_id = v_uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.entity_id IS NOT NULL)
    FROM public."user" u WHERE u.id = v_uid;
  END
  $fn$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION app.reset_second_step(text), app.confirm_reset_code(text), app.reset_pending(), app.my_second_step() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.reset_second_step(text) TO poly_operator;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.confirm_reset_code(text) TO poly_auth;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.reset_pending() TO poly_authz;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_second_step() TO poly_app;--> statement-breakpoint

-- (3) poly_authz's three, each CREATE OR REPLACEd: the signature, the owner and the grants are kept.
SET ROLE poly_authz;--> statement-breakpoint

-- seceng V1: any seat, whatever its role, on an entity where the own-Person exemption does not hold. No role list, so a new role is
-- covered. Its readers (second_step_required, check_factor_removal, my_second_step) follow with no copy (V2).
CREATE OR REPLACE FUNCTION app.second_step_needed() RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (SELECT 1 FROM public.membership m
                   WHERE m.user_id = app.current_user_id() AND NOT app.own_person_exempt(m.entity_id))
  $$;--> statement-breakpoint

-- R6: also true while a reset is pending, whatever the exemption says: someone who holds only the mailbox of a reset account reaches
-- the set-up page and nothing else.
CREATE OR REPLACE FUNCTION app.second_step_required() RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_open boolean;
  BEGIN
    IF app.current_user_id() IS NULL THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    SELECT u.second_step_at IS NULL INTO v_open FROM public."user" u WHERE u.id = app.current_user_id();
    RETURN app.reset_pending() OR (coalesce(v_open, false) AND app.second_step_needed());
  END
  $fn$;--> statement-breakpoint

-- I2: 0016's body with the one-day clock. With 23 hours or less left the expiry moves to 24 hours from now, never past 30 days after
-- created_at.
CREATE OR REPLACE FUNCTION app.enter_session(p_handle text)
  RETURNS TABLE (xid text, user_id uuid, session_id uuid, name text, image text, expires_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_user uuid;
    v_session uuid;
    v_created timestamptz;
    v_expires timestamptz;
    v_new timestamptz;
    v_name text;
    v_image text;
  BEGIN
    IF pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.current_query()), ';\s*$', '') IS DISTINCT FROM 'SELECT * FROM app.enter_session($1)' THEN
      RAISE EXCEPTION 'an identity definer must be called on its own' USING ERRCODE = '42501';
    END IF;
    IF p_handle IS NULL THEN
      RAISE EXCEPTION 'identity is required' USING ERRCODE = '22004';
    END IF;
    IF EXISTS (SELECT 1 FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()) THEN
      RAISE EXCEPTION 'this transaction already has an identity' USING ERRCODE = '42501';
    END IF;
    IF pg_catalog.pg_current_xact_id_if_assigned() IS NOT NULL THEN
      RAISE EXCEPTION 'the identity marker must be the first write of its transaction' USING ERRCODE = '42501';
    END IF;
    IF p_handle ~ '^[A-Za-z0-9_-]{43}$' THEN
      SELECT s.user_id, s.id, s.created_at, s.expires_at, u.name, u.image INTO v_user, v_session, v_created, v_expires, v_name, v_image
        FROM app.session_handle h
        JOIN public.session s ON s.id = h.session_id
        JOIN public."user" u ON u.id = s.user_id
        WHERE h.handle_hash = pg_catalog.sha256(pg_catalog.convert_to(p_handle, 'UTF8'))
          AND s.expires_at > pg_catalog.now() AND s.created_at + interval '30 days' > pg_catalog.now();
    END IF;
    IF v_user IS NULL THEN
      RAISE EXCEPTION 'no live session' USING ERRCODE = '42501';
    END IF;
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_catalog.pg_current_xact_id(), v_user, v_session, 'session');
    -- The slide (POLY-169 I2): at most once an hour, never past the 30-day cap, and only when the expiry moves forward (POLY-149 N1).
    -- After the marker insert, so the first-write check holds.
    IF v_expires <= pg_catalog.now() + interval '23 hours' THEN
      v_new := LEAST(pg_catalog.now() + interval '24 hours', v_created + interval '30 days');
      -- Non-blocking and at most one write. The locked row's own expiry is compared (not the one read above), and a row another
      -- transaction is sliding is skipped: this entry returns the expiry it read.
      UPDATE public.session s SET expires_at = v_new, updated_at = pg_catalog.now()
        WHERE s.id = (SELECT s2.id FROM public.session s2 WHERE s2.id = v_session AND s2.expires_at < v_new FOR UPDATE SKIP LOCKED);
      IF FOUND THEN
        v_expires := v_new;
      END IF;
    END IF;
    RETURN QUERY SELECT pg_catalog.pg_current_xact_id()::pg_catalog.text, v_user, v_session, v_name, v_image, v_expires;
  END
  $fn$;--> statement-breakpoint

-- (4) I3: the clamp, on the table's owner. An invoker that reads only the new row and the clock; no role is exempt, so no writer can
-- lengthen a session. Then the one-time clamp of the rows that exist (the trigger is already in place and agrees with it).
SET ROLE poly_owner;--> statement-breakpoint
CREATE FUNCTION app.clamp_session_expiry() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    NEW.expires_at := LEAST(NEW.expires_at, pg_catalog.now() + interval '24 hours', NEW.created_at + interval '30 days');
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.clamp_session_expiry() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER session_20_expiry_clamp BEFORE INSERT OR UPDATE OF expires_at ON public.session
  FOR EACH ROW EXECUTE FUNCTION app.clamp_session_expiry();--> statement-breakpoint
UPDATE public.session SET expires_at = LEAST(expires_at, pg_catalog.now() + interval '24 hours', created_at + interval '30 days')
  WHERE expires_at > LEAST(pg_catalog.now() + interval '24 hours', created_at + interval '30 days');--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_govern, poly_authz;
