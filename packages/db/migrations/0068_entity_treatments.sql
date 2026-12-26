-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-259: the tax treatments a chart template carries, for the chart page's lists. The page (SECURITY C-97) names no table it cannot filter by
-- its entity, and entity_type's policy for poly_app reads the caller's visible entities, so the lookups (the type's template, the template's
-- rows) are made here by key. No grant and no policy changes: poly_journal already reads entity_type (id, system_key) and the template tables
-- (0050), all system data. Ends on poly_owner.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- The treatment codes of one template: p_template, else the template of the type p_type. No template, or a template with no treatment, gives an
-- empty array. The answer depends on system data alone: a user's own type has no system_key, so it answers as an unknown id does, and nothing
-- of any entity is read. That is why there is no member check; the caller reads its entity's type and template under its own policy.
-- STABLE, definer, owned by poly_journal, EXECUTE for poly_app alone.
CREATE FUNCTION app.template_treatments(p_type uuid, p_template text) RETURNS text[]
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
    SELECT coalesce(pg_catalog.array_agg(DISTINCT x.tax_tag), '{}'::text[])
      FROM public.chart_template_account x
     WHERE x.tax_tag IS NOT NULL
       AND x.template_key = coalesce(p_template, (SELECT m.template_key FROM public.entity_type t
                                                    JOIN public.chart_template_for_type m ON m.system_key = t.system_key
                                                   WHERE t.id = p_type))
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.template_treatments(uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.template_treatments(uuid, text) TO poly_app;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
