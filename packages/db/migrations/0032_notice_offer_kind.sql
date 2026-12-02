-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-177 (ruling R1, Addenda 1 and 2): app.my_notices() tells an offer's accepted, declined and cancelled notices from an
-- invitation's, and names the offered member, not an address. It writes no row and changes no grant. Ends on poly_owner.

-- CREATE OR REPLACE needs CREATE on the schema, for this file only.
GRANT CREATE ON SCHEMA app TO poly_govern;--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint

-- 0031's body with two changes: a row whose invitation is an offer (offer_user_id set) maps joined, declined and the owner-transition
-- revoke to offer_accepted, offer_declined and offer_cancelled, and its subject is the offered member's name while that member still holds a seat on the entity, else the address (seceng S1.3). The signature, the
-- owner, the joins, N1, N2 and the grants are kept (CREATE OR REPLACE).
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
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 20
  $$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_govern;
