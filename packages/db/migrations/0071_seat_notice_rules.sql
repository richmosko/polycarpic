-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-305: the seat notices of 0070, tightened. The stored rows carry the entity in the column the table's own policies test; the
-- reader asks the audit trail whether a removed member ever held the seat; unread invitation lines keep their place among the twenty;
-- the writer takes the entity's seat-notice lock; a member is told of their own role change, with the old role.
-- Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_govern;--> statement-breakpoint

-- (1) The writer names the entity in the column, and the reader compares it. Column-exact.
GRANT SELECT (entity_id), INSERT (entity_id) ON public.notification TO poly_govern;--> statement-breakpoint
-- The proof that a removal's subject held a seat: the audit row the same write left. poly_govern reads removals only.
GRANT SELECT (entity_id) ON public.audit_event TO poly_govern;--> statement-breakpoint
CREATE POLICY audit_event_removal_govern ON public.audit_event FOR SELECT TO poly_govern
  USING (kind = 'membership.removed');--> statement-breakpoint

-- (2) The rows 0070 wrote get the column. Both tables are FORCE ROW LEVEL SECURITY and the owner has no policy on either, so the
-- backfill runs with the force lifted, inside this migration's transaction. A payload that names no entity is left as it is.
-- backfill:begin
ALTER TABLE public.notification NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.entity NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE public.notification n SET entity_id = e.id FROM public.entity e
  WHERE n.kind LIKE 'member.%' AND n.entity_id IS NULL AND e.id::text = n.payload ->> 'entity_id';--> statement-breakpoint
ALTER TABLE public.entity FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.notification FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- backfill:end

-- (3) What poly_app reads and marks in the table itself. 0043's two conditions are kept; a seat row (kind member.*) is added to:
-- it needs its entity in the column and the same entity in its payload, a seat on that entity for the three lines about another member, and thirty days for a
-- removal and for the removed member's own line, as the reader has them. A member.* kind not named here is read by no one.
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
                                ELSE false END)));--> statement-breakpoint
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
                                ELSE false END)))
  WITH CHECK (recipient_user_id = app.current_user_id());--> statement-breakpoint

-- (4) The writer. As 0070, and: the entity's seat-notice lock is taken before the seats are read, so of two seat changes on one
-- entity the second waits for the first to commit and then tells its member; the entity goes in the column; a role change carries
-- the old role, and the member it is about gets a row too, unless they made the change themselves.
SET ROLE poly_govern;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.note_seat_change() RETURNS trigger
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
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('membership.seat_notice:' || v_entity::pg_catalog.text, 0));
    IF NOT EXISTS (SELECT 1 FROM public.entity e WHERE e.id = v_entity AND e.purged_at IS NULL) THEN
      RETURN NULL;
    END IF;
    v_payload := pg_catalog.jsonb_build_object('entity_id', v_entity, 'user_id', v_user, 'role', v_role);
    -- OLD does not exist on an INSERT, so the old role is its own statement.
    IF TG_OP = 'UPDATE' THEN
      v_payload := v_payload || pg_catalog.jsonb_build_object('from_role', OLD.role);
    END IF;
    INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload)
    SELECT v_entity, s, v_kind, v_payload FROM app.seated_user_ids(v_entity) s
    WHERE (s <> v_user OR TG_OP = 'UPDATE') AND s IS DISTINCT FROM app.current_user_id();
    IF TG_OP = 'DELETE' THEN
      INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES (v_entity, v_user, 'member.access_ended', v_payload);
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- (5) The reader gains a column (the old role), so it is dropped and created again: same owner, same grant. Its first branch is
-- 0043's body, whole. Twenty lines: the caller's unread invitation lines first, then the newest of the rest; shown newest first.
DROP FUNCTION app.my_notices();--> statement-breakpoint
CREATE FUNCTION app.my_notices()
  RETURNS TABLE (id uuid, kind text, entity_id uuid, entity_name text, subject text, role text, created_at timestamptz, read_at timestamptz, from_role text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT y.id, y.kind, y.entity_id, y.entity_name, y.subject, y.role, y.created_at, y.read_at, y.from_role FROM (
    SELECT x.id, x.kind, x.entity_id, x.entity_name, x.subject, x.role, x.created_at, x.read_at, x.from_role FROM (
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
           i.role, n.created_at, n.read_at, NULL::text, n.read_at IS NULL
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
           false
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
    ) x (id, kind, entity_id, entity_name, subject, role, created_at, read_at, from_role, kept)
    ORDER BY x.kept DESC, x.created_at DESC, x.id DESC
    LIMIT 20
    ) y
    ORDER BY y.created_at DESC, y.id DESC
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.my_notices() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_notices() TO poly_app;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_govern;
