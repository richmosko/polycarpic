-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-303: every seated member of an entity is told when a member joins it, changes role on it or is removed from it, and the
-- removed member is told that their access ended. One trigger writes the rows; app.my_notices() reads them. No table changes.
-- Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz, poly_govern;--> statement-breakpoint

-- (1) The seated users of one entity, for the trigger below and nothing else: poly_govern reads its own membership rows only.
SET ROLE poly_authz;--> statement-breakpoint
CREATE FUNCTION app.seated_user_ids(p_entity uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$ SELECT m.user_id FROM public.membership m WHERE m.entity_id = p_entity ORDER BY m.user_id $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.seated_user_ids(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.seated_user_ids(uuid) TO poly_govern;--> statement-breakpoint

-- (2) The writer. One row per recipient: every seated member but the member the change is about and the user who made it.
-- The payload is the entity id, the member's user id and the role, never a name. A purged entity is told nothing.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.note_seat_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entity uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.entity_id ELSE NEW.entity_id END;
    v_user uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    v_role text := CASE WHEN TG_OP = 'DELETE' THEN OLD.role ELSE NEW.role END;
    v_kind text := CASE TG_OP WHEN 'INSERT' THEN 'member.joined' WHEN 'UPDATE' THEN 'member.role_changed' ELSE 'member.removed' END;
    v_payload jsonb;
  BEGIN
    IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.entity e WHERE e.id = v_entity AND e.purged_at IS NULL) THEN
      RETURN NULL;
    END IF;
    v_payload := pg_catalog.jsonb_build_object('entity_id', v_entity, 'user_id', v_user, 'role', v_role);
    INSERT INTO public.notification (recipient_user_id, kind, payload)
    SELECT s, v_kind, v_payload FROM app.seated_user_ids(v_entity) s
    WHERE s <> v_user AND s IS DISTINCT FROM app.current_user_id();
    IF TG_OP = 'DELETE' THEN
      INSERT INTO public.notification (recipient_user_id, kind, payload) VALUES (v_user, 'member.access_ended', v_payload);
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.note_seat_change() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.note_seat_change() TO poly_owner;--> statement-breakpoint

-- (3) The reader: 0043's body kept whole as the first branch, and the seat changes beside it; the twenty newest of both.
CREATE OR REPLACE FUNCTION app.my_notices()
  RETURNS TABLE (id uuid, kind text, entity_id uuid, entity_name text, subject text, role text, created_at timestamptz, read_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT x.id, x.kind, x.entity_id, x.entity_name, x.subject, x.role, x.created_at, x.read_at FROM (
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
    UNION ALL
    -- POLY-303: a seat change, told to the entity's seated members. The row holds ids and a role; the names are read here, for a
    -- recipient who still holds an unlocked seat. The removed member's own row needs no seat, names no one and is read for thirty days.
    SELECT n.id,
           CASE n.kind WHEN 'member.joined' THEN 'member_joined' WHEN 'member.role_changed' THEN 'member_role_changed'
                       WHEN 'member.removed' THEN 'member_removed' ELSE 'access_ended' END,
           e.id,
           pg_catalog.left(pg_catalog.regexp_replace(e.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           CASE WHEN n.kind = 'member.access_ended' THEN NULL
                ELSE pg_catalog.left(pg_catalog.regexp_replace(u.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80) END,
           n.payload ->> 'role', n.created_at, n.read_at
    FROM public.notification n
    -- Compared as text: a payload that is not a uuid matches nothing and never raises.
    JOIN public.entity e ON e.id::text = n.payload ->> 'entity_id' AND e.purged_at IS NULL
    JOIN public."user" u ON u.id::text = n.payload ->> 'user_id'
    WHERE n.recipient_user_id = app.current_user_id()
      AND n.kind IN ('member.joined', 'member.role_changed', 'member.removed', 'member.access_ended')
      AND n.payload ->> 'role' IN ('viewer', 'manager', 'owner')
      AND NOT app.seat_locked(e.id, app.current_user_id())
      AND CASE WHEN n.kind = 'member.access_ended'
               THEN u.id = n.recipient_user_id AND app.member_role(e.id, n.recipient_user_id) IS NULL
               ELSE u.id <> n.recipient_user_id AND app.member_role(e.id, n.recipient_user_id) IS NOT NULL END
      -- A name is read for as long as the reader would see it in the members list, and no longer: a member who joined or changed
      -- role is named while they hold a seat; a removed member, and the entity to the one removed, for thirty days.
      AND CASE WHEN n.kind IN ('member.removed', 'member.access_ended')
               THEN n.created_at > pg_catalog.now() - interval '30 days'
               ELSE app.member_role(e.id, u.id) IS NOT NULL END
      -- The owner who invited or offered already reads that line (above) for the same write: one line, not two.
      AND NOT (n.kind IN ('member.joined', 'member.role_changed')
               AND app.member_role(e.id, n.recipient_user_id) = 'owner'
               AND EXISTS (SELECT 1 FROM public.invitation i
                           WHERE i.entity_id = e.id AND i.inviter_user_id = n.recipient_user_id AND i.accepted_at = n.created_at
                             AND coalesce(i.offer_user_id, i.claimed_user_id) = u.id))
    ) x (id, kind, entity_id, entity_name, subject, role, created_at, read_at)
    ORDER BY x.created_at DESC, x.id DESC
    LIMIT 20
  $$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
-- _95_: after the audit row (_90_).
CREATE TRIGGER membership_95_note_seat_change AFTER INSERT OR UPDATE OF role OR DELETE ON public.membership
  FOR EACH ROW EXECUTE FUNCTION app.note_seat_change();--> statement-breakpoint
-- EXECUTE was the table owner's for CREATE TRIGGER only.
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.note_seat_change() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_authz, poly_govern;
