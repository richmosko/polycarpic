-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-193: a provider link that stops importing, and an import that fails, are told to the entity's owners and managers and
-- written to the audit trail, by triggers, in the transaction of the event. A connection whose linking member loses the manager
-- or owner seat is flagged principal_invalid by the worker at its next poll tick. app.my_notices() reads the new rows and gains a column. No table changes.
-- Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- (1) What poly_govern reads of a batch: whether the run before a failed one failed too, and when the last one finished.
GRANT SELECT (id, entity_id, connection_id, status, started_at, finished_at) ON public.import_batch TO poly_govern;--> statement-breakpoint
CREATE POLICY import_batch_govern_read ON public.import_batch FOR SELECT TO poly_govern USING (true);--> statement-breakpoint

-- (2) What poly_app reads and marks in the table itself. 0071's two policies, whole, and one condition more: a row about a link
-- or an import (kind connection.* or import.*) needs one of the four kinds, its entity in the column and the same entity in its
-- payload, and a manager or owner seat on that entity now. A kind under either prefix that is not named here is read by no one.
DROP POLICY notification_select ON public.notification;--> statement-breakpoint
CREATE POLICY notification_select ON public.notification FOR SELECT TO poly_app
  USING (recipient_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id))
         AND (kind NOT LIKE 'member.%'
              -- A row with no entity in the column equals nothing here, and is read by no one.
              OR (entity_id::text = payload ->> 'entity_id'
                  AND CASE kind WHEN 'member.access_ended' THEN created_at > pg_catalog.now() - interval '30 days'
                                WHEN 'member.removed' THEN app.has_role(entity_id, 'viewer') AND created_at > pg_catalog.now() - interval '30 days'
                                WHEN 'member.joined' THEN app.has_role(entity_id, 'viewer')
                                WHEN 'member.role_changed' THEN app.has_role(entity_id, 'viewer')
                                ELSE false END))
         AND (NOT (kind LIKE 'connection.%' OR kind LIKE 'import.%')
              OR (entity_id::text = payload ->> 'entity_id'
                  AND kind IN ('connection.principal_invalid', 'connection.token_expired', 'connection.stale', 'import.failed')
                  AND app.has_role(entity_id, 'manager'))));--> statement-breakpoint
DROP POLICY notification_update ON public.notification;--> statement-breakpoint
CREATE POLICY notification_update ON public.notification FOR UPDATE TO poly_app
  USING (recipient_user_id = app.current_user_id() AND (entity_id IS NULL OR NOT app.seat_locked_self(entity_id))
         AND (kind NOT LIKE 'member.%'
              -- A row with no entity in the column equals nothing here, and is read by no one.
              OR (entity_id::text = payload ->> 'entity_id'
                  AND CASE kind WHEN 'member.access_ended' THEN created_at > pg_catalog.now() - interval '30 days'
                                WHEN 'member.removed' THEN app.has_role(entity_id, 'viewer') AND created_at > pg_catalog.now() - interval '30 days'
                                WHEN 'member.joined' THEN app.has_role(entity_id, 'viewer')
                                WHEN 'member.role_changed' THEN app.has_role(entity_id, 'viewer')
                                ELSE false END))
         AND (NOT (kind LIKE 'connection.%' OR kind LIKE 'import.%')
              OR (entity_id::text = payload ->> 'entity_id'
                  AND kind IN ('connection.principal_invalid', 'connection.token_expired', 'connection.stale', 'import.failed')
                  AND app.has_role(entity_id, 'manager'))))
  WITH CHECK (recipient_user_id = app.current_user_id());--> statement-breakpoint

-- (3) The owners and managers of one entity, for the writers below and nothing else: poly_govern reads no membership row.
SET ROLE poly_authz;--> statement-breakpoint
CREATE FUNCTION app.manager_user_ids(p_entity uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$ SELECT m.user_id FROM public.membership m WHERE m.entity_id = p_entity AND m.role IN ('manager', 'owner') ORDER BY m.user_id $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.manager_user_ids(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.manager_user_ids(uuid) TO poly_govern;--> statement-breakpoint

-- (4) The flip. Imports run as the member who linked the connection (app.job_targets), so a linked connection whose linker no
-- longer holds manager or owner on its entity imports nothing. The worker flags such links at the start of each poll tick. It is
-- not done in the statement that takes the seat: an UPDATE of provider_connection takes the entity's write-sequence row, which a
-- running import holds while it calls the provider, so a removal would wait on the removed member's own import. Only a link that
-- is ok is flagged; one flagged for another reason keeps its flag. A locked seat is not a lost seat. Each link is its own attempt:
-- one whose entity is busy is left for the next tick. Nothing here clears the flag: a re-link does.
CREATE FUNCTION app.flag_lost_links() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '1s'
  AS $fn$
  DECLARE
    v_id uuid;
    v_entity uuid;
    v_rows integer;
    v_n integer := 0;
  BEGIN
    FOR v_id, v_entity IN
      SELECT c.id, c.entity_id FROM public.provider_connection c
       WHERE c.state = 'linked' AND c.link_health = 'ok'
         AND NOT EXISTS (SELECT 1 FROM public.membership m
                          WHERE m.entity_id = c.entity_id AND m.user_id = c.linked_by_user_id AND m.role IN ('manager', 'owner'))
       ORDER BY c.entity_id, c.id
    LOOP
      BEGIN
        UPDATE public.provider_connection c SET link_health = 'principal_invalid'
         WHERE c.id = v_id AND c.entity_id = v_entity AND c.state = 'linked' AND c.link_health = 'ok'
           AND NOT EXISTS (SELECT 1 FROM public.membership m
                            WHERE m.entity_id = c.entity_id AND m.user_id = c.linked_by_user_id AND m.role IN ('manager', 'owner'));
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        v_n := v_n + v_rows;
      EXCEPTION WHEN lock_not_available THEN
        NULL;
      END;
    END LOOP;
    RETURN v_n;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.flag_lost_links() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.flag_lost_links() TO poly_worker;--> statement-breakpoint

-- (5) The writers. A health change is audited whatever the new value and whoever wrote it; the three values a member can act on
-- or wait out are told, one row per owner and manager of a linked connection's entity. The rows hold ids, never a name.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.note_link_health() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    IF NEW.link_health IS NOT DISTINCT FROM OLD.link_health THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'connection.health_changed',
            pg_catalog.jsonb_build_object('connection_id', NEW.id, 'provider', NEW.provider, 'from', OLD.link_health, 'to', NEW.link_health));
    IF NEW.link_health NOT IN ('principal_invalid', 'token_expired', 'stale') OR NEW.state <> 'linked'
       OR NOT EXISTS (SELECT 1 FROM public.entity e WHERE e.id = NEW.entity_id AND e.purged_at IS NULL) THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload)
    SELECT NEW.entity_id, s, 'connection.' || NEW.link_health, pg_catalog.jsonb_build_object('entity_id', NEW.entity_id, 'connection_id', NEW.id)
      FROM app.manager_user_ids(NEW.entity_id) s;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
-- A failed batch is audited every time. It is told when the run before it on that connection did not fail, so a link that fails
-- every night is told once, and again after an import has finished in between.
CREATE FUNCTION app.note_import_failed() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_actor text := coalesce(
      (SELECT CASE t.kind WHEN 'signup' THEN 'user' WHEN 'auth' THEN 'user' WHEN 'session' THEN 'user' ELSE t.kind END
         FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned()),
      'none');
  BEGIN
    IF NEW.status <> 'failed' OR (TG_OP = 'UPDATE' AND OLD.status = 'failed') THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.audit_event (entity_id, actor_user_id, actor, kind, payload)
    VALUES (NEW.entity_id, app.current_user_id(), v_actor, 'import.failed',
            pg_catalog.jsonb_build_object('connection_id', NEW.connection_id, 'batch_id', NEW.id, 'failure_code', NEW.failure_code));
    IF (SELECT b.status FROM public.import_batch b
         WHERE b.connection_id = NEW.connection_id AND b.entity_id = NEW.entity_id AND b.id <> NEW.id AND b.status IN ('done', 'failed')
         ORDER BY b.started_at DESC, b.finished_at DESC NULLS LAST, b.id DESC LIMIT 1) IS NOT DISTINCT FROM 'failed'
       OR NOT EXISTS (SELECT 1 FROM public.entity e WHERE e.id = NEW.entity_id AND e.purged_at IS NULL) THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload)
    SELECT NEW.entity_id, s, 'import.failed', pg_catalog.jsonb_build_object('entity_id', NEW.entity_id, 'connection_id', NEW.connection_id)
      FROM app.manager_user_ids(NEW.entity_id) s;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.note_link_health(), app.note_import_failed() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.note_link_health(), app.note_import_failed() TO poly_owner;--> statement-breakpoint

-- (6) The reader gains a column (since), so it is dropped and created again: same owner, same grant. Its first two branches are
-- 0071's, whole, with a NULL in the new column; the third reads the rows of (5).
DROP FUNCTION app.my_notices();--> statement-breakpoint
CREATE FUNCTION app.my_notices()
  RETURNS TABLE (id uuid, kind text, entity_id uuid, entity_name text, subject text, role text, created_at timestamptz, read_at timestamptz, from_role text, since timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT y.id, y.kind, y.entity_id, y.entity_name, y.subject, y.role, y.created_at, y.read_at, y.from_role, y.since FROM (
    SELECT x.id, x.kind, x.entity_id, x.entity_name, x.subject, x.role, x.created_at, x.read_at, x.from_role, x.since FROM (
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
           i.role, n.created_at, n.read_at, NULL::text, NULL::timestamptz, n.read_at IS NULL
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
    UNION ALL
    -- A seat change, told to the entity's seated members and, for a role change, to the member it is about. The row holds ids and
    -- roles; the names are read here, for a recipient who still holds an unlocked seat. The removed member's own row needs no seat,
    -- names no one and is read for thirty days.
    SELECT n.id,
           CASE WHEN n.kind = 'member.role_changed' AND u.id = n.recipient_user_id THEN 'own_role_changed'
                WHEN n.kind = 'member.joined' THEN 'member_joined' WHEN n.kind = 'member.role_changed' THEN 'member_role_changed'
                WHEN n.kind = 'member.removed' THEN 'member_removed' ELSE 'access_ended' END,
           e.id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           CASE WHEN n.kind = 'member.access_ended' OR u.id = n.recipient_user_id THEN NULL
                ELSE pg_catalog.left(pg_catalog.regexp_replace(u.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80) END,
           n.payload ->> 'role', n.created_at, n.read_at,
           CASE WHEN n.kind = 'member.role_changed' AND n.payload ->> 'from_role' IN ('viewer', 'manager', 'owner') THEN n.payload ->> 'from_role' END,
           NULL::timestamptz, false
    FROM public.notification n
    -- Compared as text: a payload that is not a uuid matches nothing and never raises. The column must name the same entity.
    JOIN public.entity e ON e.id::text = n.payload ->> 'entity_id' AND e.id = n.entity_id AND e.purged_at IS NULL
    JOIN public."user" u ON u.id::text = n.payload ->> 'user_id'
    WHERE n.recipient_user_id = app.current_user_id()
      AND n.kind IN ('member.joined', 'member.role_changed', 'member.removed', 'member.access_ended')
      AND n.payload ->> 'role' IN ('viewer', 'manager', 'owner')
      AND NOT app.seat_locked(e.id, app.current_user_id())
      AND CASE WHEN n.kind = 'member.access_ended'
               THEN u.id = n.recipient_user_id AND app.member_role(e.id, n.recipient_user_id) IS NULL
               -- The member's own line: a role change only, with an old role that is one of the three.
               WHEN u.id = n.recipient_user_id
               -- Their seat is the check below: the member it names is the reader.
               THEN n.kind = 'member.role_changed' AND n.payload ->> 'from_role' IN ('viewer', 'manager', 'owner')
               ELSE app.member_role(e.id, n.recipient_user_id) IS NOT NULL END
      -- A name is read for as long as the reader would see it in the members list, and no longer: a member who joined or changed
      -- role is named while they hold a seat; a removed member, and the entity to the one removed, for thirty days.
      AND CASE WHEN n.kind IN ('member.removed', 'member.access_ended')
               THEN n.created_at > pg_catalog.now() - interval '30 days'
                    -- The stored row is not the proof that the member was ever on the entity: the audit row of the removal is.
                    AND EXISTS (SELECT 1 FROM public.audit_event a
                                WHERE a.entity_id = e.id AND a.subject_user_id = u.id AND a.kind = 'membership.removed'
                                  -- That removal, not an earlier one: both rows are written in the removal's own transaction.
                                  AND a.created_at = n.created_at)
               ELSE app.member_role(e.id, u.id) IS NOT NULL END
      -- The owner who invited or offered already reads that line (above) for the same write: one line, not two.
      AND NOT (n.kind IN ('member.joined', 'member.role_changed')
               AND app.member_role(e.id, n.recipient_user_id) = 'owner'
               AND EXISTS (SELECT 1 FROM public.invitation i
                           WHERE i.entity_id = e.id AND i.inviter_user_id = n.recipient_user_id AND i.accepted_at = n.created_at
                             AND coalesce(i.offer_user_id, i.claimed_user_id) = u.id))
    UNION ALL
    -- POLY-193: a link that stopped importing, or an import that failed, told to the entity's owners and managers. The row holds
    -- ids; the entity's name and the provider are read here, for a recipient who holds an unlocked manager or owner seat now.
    -- since: the last import of that connection that finished before the notice.
    SELECT n.id,
           CASE n.kind WHEN 'connection.principal_invalid' THEN 'link_principal_invalid' WHEN 'connection.token_expired' THEN 'link_token_expired'
                       WHEN 'connection.stale' THEN 'link_stale' ELSE 'import_failed' END,
           e.id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           c.provider, NULL::text, n.created_at, n.read_at, NULL::text,
           (SELECT pg_catalog.max(b.finished_at) FROM public.import_batch b
             WHERE b.connection_id = c.id AND b.entity_id = e.id AND b.status = 'done' AND b.finished_at <= n.created_at),
           -- An unread one keeps its place among the twenty, as an unread invitation line does: newer seat lines do not push it out.
           n.read_at IS NULL
    FROM public.notification n
    -- The column and the payload must name the same entity, and the connection must be that entity's. Compared as text: a payload
    -- that is not a uuid matches nothing and never raises.
    JOIN public.entity e ON e.id = n.entity_id AND e.id::text = n.payload ->> 'entity_id' AND e.purged_at IS NULL
    JOIN public.provider_connection c ON c.id::text = n.payload ->> 'connection_id' AND c.entity_id = e.id
    WHERE n.recipient_user_id = app.current_user_id()
      AND n.kind IN ('connection.principal_invalid', 'connection.token_expired', 'connection.stale', 'import.failed')
      AND app.member_role(e.id, n.recipient_user_id) IN ('manager', 'owner')
      AND NOT app.seat_locked(e.id, app.current_user_id())
    ) x (id, kind, entity_id, entity_name, subject, role, created_at, read_at, from_role, since, kept)
    ORDER BY x.kept DESC, x.created_at DESC, x.id DESC
    LIMIT 20
    ) y
    ORDER BY y.created_at DESC, y.id DESC
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.my_notices() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_notices() TO poly_app;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
-- _96_: after the seat notice (_95_). _52_: after the state audit (_51_).
CREATE TRIGGER provider_connection_52_note_health AFTER UPDATE OF link_health ON public.provider_connection
  FOR EACH ROW WHEN (OLD.link_health IS DISTINCT FROM NEW.link_health) EXECUTE FUNCTION app.note_link_health();--> statement-breakpoint
CREATE TRIGGER import_batch_60_note_failed AFTER INSERT OR UPDATE OF status ON public.import_batch
  FOR EACH ROW EXECUTE FUNCTION app.note_import_failed();--> statement-breakpoint
-- The two that write the audit trail fire in replica mode too, as the other audit triggers do.
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_52_note_health;--> statement-breakpoint
ALTER TABLE public.import_batch ENABLE ALWAYS TRIGGER import_batch_60_note_failed;--> statement-breakpoint
-- EXECUTE was the table owner's for CREATE TRIGGER only.
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.note_link_health(), app.note_import_failed() FROM poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
