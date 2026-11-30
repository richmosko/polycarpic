-- Custom migration (the first four statements are generated; the rest is hand-written). Runs as session_user poly_migrator with SET ROLE
-- poly_owner active (src/migrate.ts). POLY-169 (ruling R1.4, R1.6; seceng K5, I1-I5, R1-R10): the unique credential id, the one-day idle
-- clock and its clamp, and the read-out code an operator reset draws. The one data write is the clamp of existing sessions. K5 fails the
-- migration over duplicate credential ids; no row is removed. Ends on poly_owner, with CREATE on app revoked.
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

-- (1) R1, R9: the table is poly_govern's alone: forced RLS, one policy, no TRUNCATE, no grant to a login role.
ALTER TABLE app.reset_code ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.reset_code FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.reset_code FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app.reset_code TO poly_govern;--> statement-breakpoint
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
    -- R2: the row means the reset is pending. A later reset replaces it whole.
    INSERT INTO app.reset_code (user_id, id, code_hash, expires_at)
    VALUES (v_user, v_id, pg_catalog.sha256(pg_catalog.convert_to(v_code || ':' || v_id::text, 'UTF8')), pg_catalog.now() + interval '30 minutes')
    ON CONFLICT (user_id) DO UPDATE
      SET id = EXCLUDED.id, code_hash = EXCLUDED.code_hash, created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at,
          attempts = 0, confirmed_session_id = NULL, voided_at = NULL;
    RETURN v_code;
  END
  $fn$;--> statement-breakpoint

-- R4: the read-out code's check. False for every refusal, so that a wrong entry's count commits; while the code lives, every entry that
-- is not it counts (a malformed one too), and the 5th voids it. A right entry records the session and can be repeated in a later one.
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
    SELECT x.id, x.code_hash, x.attempts INTO r FROM app.reset_code x
      WHERE x.user_id = v_uid AND x.voided_at IS NULL AND x.expires_at > pg_catalog.now() FOR UPDATE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    IF p_code ~ '^[0-9]{8}$' AND r.code_hash = pg_catalog.sha256(pg_catalog.convert_to(p_code || ':' || r.id::text, 'UTF8')) THEN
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

REVOKE EXECUTE ON FUNCTION app.reset_second_step(text), app.confirm_reset_code(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.reset_second_step(text) TO poly_operator;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.confirm_reset_code(text) TO poly_auth;--> statement-breakpoint

-- (3) I2: 0016's body with the one-day clock. With 23 hours or less left the expiry moves to 24 hours from now, never past 30 days
-- after created_at. The signature, the owner and the grants are kept (CREATE OR REPLACE).
SET ROLE poly_authz;--> statement-breakpoint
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
