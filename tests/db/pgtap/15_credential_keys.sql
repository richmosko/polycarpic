-- POLY-205 (ruling @ 225a0794 §5.1, §5.2, §5.4; security-conditions.md KP9, KP11, KP13): the credential key table, its grants, the publish definer and the replace-audit trigger,
-- as the catalog says them. One transaction, rolled back. Each pin names the fault that turns it red. tests/db/credential-keys.test.ts runs the behaviour; this file pins the shape.
-- Red today: migrations 0047 and 0048 do not exist, so app.credential_public_key is missing.
BEGIN;
SELECT no_plan();

SELECT has_table('app', 'credential_public_key', 'the table exists');
SELECT is((SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum) FROM pg_attribute
    WHERE attrelid = 'app.credential_public_key'::regclass AND attnum > 0 AND NOT attisdropped),
  'key_id:text:true,public_key:bytea:true,published_at:timestamp with time zone:true,retired_at:timestamp with time zone:false',
  'the four columns of the ruling: key_id text, public_key bytea, published_at, retired_at (nullable)');
SELECT is((SELECT array_agg(a.attname ORDER BY a.attname) FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
    WHERE i.indrelid = 'app.credential_public_key'::regclass AND i.indisprimary), ARRAY['key_id'::name], 'key_id is the primary key');
SELECT is((SELECT relrowsecurity OR relforcerowsecurity FROM pg_class WHERE oid = 'app.credential_public_key'::regclass), false, 'OQ5: no RLS on the table (a FORCE RLS table would read empty to its owner in a migration)');

-- KP11: the table, grant by grant (has_table_privilege reads PUBLIC and membership too)
SELECT is((SELECT array_agg(p ORDER BY p) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('poly_app', 'app.credential_public_key', p)),
  ARRAY['SELECT'], 'KP11: poly_app holds SELECT and nothing else');
SELECT is((SELECT array_agg(p ORDER BY p) FROM unnest(ARRAY['SELECT','INSERT','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('poly_authz', 'app.credential_public_key', p)),
  ARRAY['INSERT','SELECT'], 'KP11: poly_authz holds SELECT and INSERT, no DELETE, TRUNCATE, REFERENCES or TRIGGER');
SELECT is((SELECT array_agg(c ORDER BY c) FROM unnest(ARRAY['key_id','public_key','published_at','retired_at']) c WHERE has_column_privilege('poly_authz', 'app.credential_public_key', c, 'UPDATE')),
  ARRAY['public_key','published_at','retired_at'], 'KP11: poly_authz may UPDATE three columns, not key_id (a row is never re-keyed, so a grant always resolves)');
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['poly_worker','poly_govern','poly_auth','poly_operator','poly_purge','public']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    WHERE has_table_privilege(r, 'app.credential_public_key', p)), 0, 'KP11: poly_worker, poly_govern, poly_auth, poly_operator, poly_purge and PUBLIC hold nothing (poly_backup reads everything through pg_read_all_data, by design) on the table');

-- poly_backup reads every table through pg_read_all_data (roles.sql, C-79), by design: SELECT only, and nothing that writes
SELECT is((SELECT array_agg(p ORDER BY p) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('poly_backup', 'app.credential_public_key', p)),
  ARRAY['SELECT'], 'C-79: poly_backup holds SELECT on the table (pg_read_all_data) and no INSERT, UPDATE, DELETE or TRUNCATE');
-- link_health: poly_authz writes exactly that column on provider_connection, beside what it already held
SELECT ok(has_column_privilege('poly_authz', 'public.provider_connection', 'link_health', 'UPDATE'), 'poly_authz may UPDATE provider_connection.link_health');
SELECT is((SELECT array_agg(a.attname::text ORDER BY a.attname COLLATE "C") FROM pg_attribute a WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege('poly_authz', 'public.provider_connection', a.attname, 'UPDATE')),
  ARRAY['alg_version','ciphertext','enc','key_id','link_health','state','unlinked_at'], 'poly_authz UPDATE columns on provider_connection: 0046''s six plus link_health, nothing else');
SELECT matches((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'provider_connection_link_health_check'), 'key_unavailable', 'the link_health CHECK lists key_unavailable');
SELECT matches((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'provider_connection_link_health_check'), 'token_expired', 'ratchet: the CHECK still lists the earlier values');

-- KP9: the definer
SELECT is((SELECT pg_get_userbyid(proowner)::text || ' ' || prosecdef::text || ' ' || provolatile::text || ' ' || coalesce((proconfig = ARRAY['search_path=""'])::text, '') FROM pg_proc WHERE oid = to_regprocedure('app.publish_credential_keys(text[],bytea[])')),
  'poly_authz true v true', 'KP9: the publish definer is poly_authz, SECURITY DEFINER, VOLATILE, with an empty search_path');
SELECT is((SELECT array_agg(rolname ORDER BY rolname) FROM pg_roles WHERE NOT rolsuper AND has_function_privilege(oid, to_regprocedure('app.publish_credential_keys(text[],bytea[])'), 'EXECUTE')),
  ARRAY['poly_authz','poly_worker']::name[], 'KP9: only poly_worker (and the owner) may execute it; PUBLIC, poly_app and every other role may not');
SELECT is(has_function_privilege('public', to_regprocedure('app.publish_credential_keys(text[],bytea[])'), 'EXECUTE'), false, 'KP9: PUBLIC has no EXECUTE on it');

-- KP13: the replace audit
SELECT is((SELECT pg_get_userbyid(proowner)::text || ' ' || prosecdef::text || ' ' || coalesce((proconfig = ARRAY['search_path=""'])::text, '') FROM pg_proc WHERE oid = to_regprocedure('app.audit_credential_key_replaced()')),
  'poly_govern true true', 'KP13: the audit function is poly_govern, SECURITY DEFINER, empty search_path');
SELECT is((SELECT array_agg(rolname ORDER BY rolname) FROM pg_roles WHERE NOT rolsuper AND has_function_privilege(oid, to_regprocedure('app.audit_credential_key_replaced()'), 'EXECUTE')),
  ARRAY['poly_govern']::name[], 'KP13: nobody but its owner may execute the audit function (poly_owner held it only for the migration)');
SELECT is((SELECT array_agg(tgenabled::text) FROM pg_trigger WHERE tgrelid = 'app.credential_public_key'::regclass AND NOT tgisinternal), ARRAY['A','A'],
  'KP13: the table has two triggers, the replace audit and the no-truncate guard, both ENABLE ALWAYS, so replica mode cannot skip either');
SELECT is((SELECT count(*)::int FROM pg_trigger t WHERE t.tgrelid = 'app.credential_public_key'::regclass AND NOT t.tgisinternal AND (t.tgtype & 32) = 32 AND (t.tgtype & 2) = 2), 1, 'seceng-205: one BEFORE TRUNCATE trigger, so a row is never deleted');
SELECT is((SELECT t.tgtype & 1 + 0 FROM pg_trigger t WHERE t.tgrelid = 'app.credential_public_key'::regclass AND NOT t.tgisinternal AND (t.tgtype & 32) = 0), 1, 'the audit trigger is a row trigger');

SELECT * FROM finish();
ROLLBACK;
