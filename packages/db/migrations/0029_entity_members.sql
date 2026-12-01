-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-129 Part 1 (ruling R1; seceng S3-S6): the members list. poly_app holds no read on "user" (0017), so a member's display name
-- comes from one definer. poly_authz already reads every column used here (membership 0003, entity 0007/0013/0023, "user" 0015):
-- no grant on a table changes. Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz;--> statement-breakpoint
SET ROLE poly_authz;--> statement-breakpoint

-- The seated members of the unpurged entities the marker user holds. Which rows: the predicate of membership_select, through
-- app.has_role itself (S3), so a tightening of has_role carries here. app.visible_entities() only narrows the scan to the caller's
-- own entities: every row the predicate admits is on one of them. With no marker user it returns nothing. The columns are the
-- whole of what a member learns of another (S4): no address, sign-in method or second-step state. The name loses control and
-- bidirectional control characters (S5), so it cannot reorder the text after it, and is capped at 80.
CREATE FUNCTION app.my_entity_members()
  RETURNS TABLE (entity_id uuid, user_id uuid, name text, role text, founder boolean)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT m.entity_id, m.user_id,
           pg_catalog.left(pg_catalog.regexp_replace(u.name, '[[:cntrl:]\u202A-\u202E\u2066-\u2069]', '', 'g'), 80),
           m.role,
           coalesce(m.user_id = e.founding_owner_user_id, false)
    FROM public.membership m
    JOIN public.entity e ON e.id = m.entity_id AND e.purged_at IS NULL
    JOIN public."user" u ON u.id = m.user_id
    WHERE m.entity_id = ANY ((SELECT app.visible_entities())::uuid[])
      AND (m.user_id = app.current_user_id() OR app.has_role(m.entity_id, 'manager'))
    ORDER BY m.entity_id, pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], m.role) DESC, 3, m.user_id
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.my_entity_members() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.my_entity_members() TO poly_app;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz;
