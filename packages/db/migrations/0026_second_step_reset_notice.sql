-- Custom migration (the CHECK statements are generated; the rest is hand-written). Runs as session_user poly_migrator with SET ROLE
-- poly_owner active (src/migrate.ts). POLY-171 (ruling R2): the outbox kind second_step_reset, and the operator's reset queues exactly
-- one such notice. It writes no data and changes no grant. Ends on poly_owner.
ALTER TABLE "app"."mail_outbox" DROP CONSTRAINT "mail_outbox_kind_check";--> statement-breakpoint
ALTER TABLE "app"."mail_outbox" ADD CONSTRAINT "mail_outbox_kind_check" CHECK ("app"."mail_outbox"."kind" IN ('method_added','method_removed','backup_codes_replaced','backup_code_used','password_changed','provider_linked','provider_unlinked','second_step_reset'));--> statement-breakpoint

-- CREATE OR REPLACE needs CREATE on the schema, for this file only.
GRANT CREATE ON SCHEMA app TO poly_govern;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint

-- 0016's body plus the notice. The signature, the owner and the grants are kept (CREATE OR REPLACE). The address is the stored one,
-- read with the lock. The notice is written in the reset's transaction: a reset that cannot queue it does not happen.
CREATE OR REPLACE FUNCTION app.reset_second_step(p_email text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid;
    v_email text;
    v_n bigint;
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
    RETURN true;
  END
  $fn$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_govern;
