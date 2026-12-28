-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-198: every seated member of an entity, a viewer included, reads the names and roles of its other seated members.
-- app.my_entity_members() is replaced in place: its owner (poly_authz), its EXECUTE grants (poly_app alone), its columns, its strip
-- and cap of a name, and its order are those of 0029. One thing changes, the role the row test asks app.has_role for.
-- No table, policy or grant changes: membership_select still gives a viewer their own row alone, so the definer's five columns
-- are the whole of what a viewer learns of another member. Ends on poly_owner, with CREATE on app revoked.

-- A definer owner needs CREATE on its schema only for the duration of the file.
GRANT CREATE ON SCHEMA app TO poly_authz;--> statement-breakpoint
SET ROLE poly_authz;--> statement-breakpoint

-- Which rows: the caller's own row, or any row of an entity on which app.has_role answers true for 'viewer', which it does for
-- every seated role and for none on a locked seat or with no marker user. The test is app.has_role itself, so a tightening of it
-- carries here. app.visible_entities() only narrows the scan to the caller's own entities.
CREATE OR REPLACE FUNCTION app.my_entity_members()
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
      AND (m.user_id = app.current_user_id() OR app.has_role(m.entity_id, 'viewer'))
    ORDER BY m.entity_id, pg_catalog.array_position(ARRAY['viewer', 'manager', 'owner'], m.role) DESC, 3, m.user_id
  $$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_authz;
