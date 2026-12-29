-- POLY-62 (ruling R2-R4, R7): catalog facts of the tenancy core. Superuser reads of pg_catalog only; behaviour as a login role
-- is in tenancy.test.ts. Each assertion names the mutation that turns it red in its message.
BEGIN;
SELECT no_plan();

-- six tables, owned by poly_owner, RLS enabled and forced
SELECT is((SELECT array_agg(relname::text ORDER BY relname COLLATE "C") FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
    AND relname IN ('entity_type', 'entity', 'membership', 'invitation', 'notification', 'audit_event')),
  ARRAY['audit_event', 'entity', 'entity_type', 'invitation', 'membership', 'notification'], 'the six tenancy tables exist');
SELECT is((SELECT array_agg(relname::text ORDER BY relname COLLATE "C") FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('entity_type', 'entity', 'membership', 'invitation', 'notification', 'audit_event')
    AND relrowsecurity AND relforcerowsecurity AND pg_get_userbyid(relowner) = 'poly_owner'),
  ARRAY['audit_event', 'entity', 'entity_type', 'invitation', 'membership', 'notification'], 'all six: ENABLE + FORCE RLS, owned by poly_owner (mutation: drop FORCE on one)');

-- the five system types and their kinds (R2)
SELECT is((SELECT array_agg(system_key || ':' || kind ORDER BY system_key COLLATE "C") FROM public.entity_type WHERE system_key IS NOT NULL),
  ARRAY['business:base', 'holding:parent', 'household:parent', 'person:base', 'trust:base'], 'five system entity types seeded with their kinds');
SELECT is((SELECT count(*)::int FROM public.entity_type WHERE owner_user_id IS NULL), 5, 'only system types have no owner');

-- primary keys are uuid with a default (criterion 3)
SELECT is((SELECT count(*)::int FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
    WHERE i.indisprimary AND i.indrelid IN ('public.entity_type'::regclass, 'public.entity'::regclass, 'public.membership'::regclass,
      'public.invitation'::regclass, 'public.notification'::regclass, 'public.audit_event'::regclass) AND a.atttypid = 'uuid'::regtype), 6, 'six uuid primary keys');
SELECT is((SELECT self_user_id_unique FROM (SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
    WHERE i.indrelid = 'public.entity'::regclass AND i.indisunique AND a.attname = 'self_user_id' AND i.indnatts = 1) AS self_user_id_unique) s), true,
  'entity.self_user_id is unique (mutation: drop the unique constraint)');
SELECT is((SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.entity'::regclass AND attname = 'self_user_id'), false, 'self_user_id is nullable');
SELECT has_column('public', 'entity', 'purged_at', 'entity.purged_at exists for the tombstone');

-- authz functions: STABLE SECURITY DEFINER, owned by poly_authz, search_path pinned (criterion 4)
SELECT is((SELECT array_agg(p.proname::text || ':' || p.provolatile::text || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner) || ':' || ('search_path=""' = ANY (p.proconfig)) ORDER BY p.proname COLLATE "C")
    FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('has_role', 'visible_entities', 'owner_count')),
  ARRAY['has_role:s:true:poly_authz:true', 'owner_count:s:true:poly_authz:true', 'visible_entities:s:true:poly_authz:true'],
  'has_role / visible_entities / owner_count: STABLE, SECURITY DEFINER, poly_authz, search_path pinned (mutation: VOLATILE)');
SELECT is((SELECT array_agg(g ORDER BY g COLLATE "C") FROM (SELECT p.proname::text || '=>' || pg_get_userbyid(a.grantee) AS g
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('has_role', 'visible_entities', 'owner_count') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) x),
  ARRAY['has_role=>poly_app', 'has_role=>poly_journal', 'has_role=>poly_worker', 'owner_count=>poly_app', 'visible_entities=>poly_app'],
  'EXECUTE: has_role to poly_app, poly_journal and poly_worker; owner_count and visible_entities to poly_app only (K35)');

-- membership is read by the definers through a role-targeted policy
SELECT is((SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = 'public.membership'::regclass AND p.polcmd = 'r'
    AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'poly_authz')]::oid[]), 1,
  'membership has a SELECT policy TO poly_authz alone (mutation: TO PUBLIC, or none)');

-- trigger functions: owners and security mode (R3)
SELECT is((SELECT array_agg(p.proname::text || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner) ORDER BY p.proname COLLATE "C") FROM pg_proc p
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('seat_creator', 'audit_membership', 'check_entity')),
  ARRAY['audit_membership:true:poly_govern', 'check_entity:true:poly_authz', 'seat_creator:true:poly_govern'],
  'seat_creator and audit_membership are poly_govern definers, check_entity a poly_authz definer');
SELECT is((SELECT array_agg(g ORDER BY g COLLATE "C") FROM (SELECT p.proname::text || '=>' || pg_get_userbyid(a.grantee) AS g
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('seat_creator', 'audit_membership', 'check_entity') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) x),
  NULL::text[], 'the three trigger definers are callable by no one else (not PUBLIC)');
SELECT is((SELECT p.provolatile::text FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'gate_owner_changes'), 'v', 'gate_owner_changes is VOLATILE: its count is read after the lock');
SELECT is((SELECT p.provolatile::text FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'keep_an_owner'), 'v', 'keep_an_owner is VOLATILE');
SELECT is((SELECT array_agg(p.proname::text ORDER BY p.proname COLLATE "C") FROM pg_proc p
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('keep_an_owner', 'gate_owner_changes', 'refuse_change', 'refuse_truncate') AND NOT p.prosecdef),
  ARRAY['gate_owner_changes', 'keep_an_owner', 'refuse_change', 'refuse_truncate'], 'the four guard triggers run as invoker');

-- triggers are attached (mutation: drop any one)
SELECT is((SELECT array_agg(c.relname::text || '.' || p.proname::text ORDER BY c.relname COLLATE "C", p.proname COLLATE "C")
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND p.proname IN ('seat_creator', 'audit_membership', 'keep_an_owner', 'gate_owner_changes', 'check_entity', 'refuse_change')),
  ARRAY['audit_event.refuse_change', 'entity.check_entity', 'entity.seat_creator', 'invitation.gate_owner_changes', 'membership.audit_membership', 'membership.gate_owner_changes', 'membership.keep_an_owner'],
  'check_entity, seat_creator, gate_owner_changes (membership and invitation), audit_membership, keep_an_owner and refuse_change are attached');
SELECT is((SELECT count(*)::int FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal AND p.proname = 'refuse_truncate' AND (t.tgtype & 32) = 32 AND (t.tgtype & 1) = 0 AND (t.tgtype & 2) = 2), 48, 'BEFORE TRUNCATE statement trigger (POLY-204: forty-eight, entity_import_settings added; POLY-223: forty-seven, journal_entry_original added; POLY-220: forty-six, custodial_feed_range added; POLY-65: forty-five, the map and the four chart system tables added; POLY-205: forty, app.credential_public_key added; POLY-194: thirty-nine, app.connection_request added; POLY-110: thirty-eight, app.entity_write_seq and app.export_begun added; POLY-109: thirty-six, journal_chain added; POLY-191: thirty-five, three added: draft, draft_line and rule (D6, D22); POLY-64: thirty-two, six added: the five import tables and app.job_grant; POLY-108: twenty-six, custodial_account added; POLY-107: twenty-five, journal_entry, journal_line, ledger_account and entity_journal_counter added, each with the message TRUNCATE on <table> is not permitted; POLY-174: twenty-one, app.instance_setting added;POLY-169: twenty, app.reset_code added; POLY-137: nineteen, the two tables of the method hold and the mail outbox added; POLY-150: seventeen, the three step-up tables of Addendum 3 A3 and the two method tables of Addendum 5 added) on the six tenancy tables, the identity marker, the two second-step tables, the session handle, the sign-in record and the streak (POLY-147, POLY-89, POLY-153 R1, POLY-149 R2 and R3)');
-- POLY-107 (seceng P4): the four ledger tables' refuse_truncate triggers are ENABLE ALWAYS, so session_replication_role = replica does not switch them off.
SELECT is((SELECT array_agg(c.relname::text || ':' || t.tgenabled::text ORDER BY c.relname COLLATE "C") FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE NOT t.tgisinternal AND p.proname = 'refuse_truncate' AND c.relname IN ('journal_entry', 'journal_line', 'ledger_account', 'entity_journal_counter')),
  ARRAY['entity_journal_counter:A', 'journal_entry:A', 'journal_line:A', 'ledger_account:A'], 'POLY-107: the four ledger tables carry a refuse_truncate trigger, ENABLE ALWAYS');

-- trigger order is set by trigger names (addendum 1): the gate fires before the last-owner guard, the audit row comes after
SELECT is((SELECT array_agg(c.relname::text || '.' || t.tgname || ':' || CASE WHEN (t.tgtype & 2) = 2 THEN 'before' ELSE 'after' END ORDER BY t.tgname COLLATE "C")
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('membership', 'invitation') AND (t.tgtype & 1) = 1),
  ARRAY['invitation.invitation_05_second_step:before', 'invitation.invitation_10_gate_owner_changes:before', 'invitation.invitation_20_set_once:before', 'membership.membership_03_raise_needs_offer:before', 'membership.membership_05_second_step:before', 'membership.membership_10_gate_owner_changes:before', 'membership.membership_15_own_person_owner:before', 'membership.membership_20_keep_an_owner:before', 'membership.membership_80_owner_transition:after', 'membership.membership_85_withdraw_offers:after', 'membership.membership_90_audit:after', 'membership.membership_91_founder_holds_owner:after', 'membership.membership_95_note_seat_change:after'],
  'row triggers on membership and invitation are named so that gate (10) fires before the own-Person guard (15, POLY-90 R4) and keep_an_owner (20), then AFTER: the owner transition (80), the audit (90) and the deferred founder check (91) (mutation: rename one)');

-- privileges: no DELETE anywhere for the app or the worker on entity, invitation, notification, audit_event; workers read only
SELECT is((SELECT array_agg(t || ':' || r ORDER BY t COLLATE "C", r COLLATE "C") FROM unnest(ARRAY['entity', 'invitation', 'notification', 'audit_event']) t
    CROSS JOIN unnest(ARRAY['poly_app', 'poly_worker']) r WHERE has_table_privilege(r, 'public.' || t, 'DELETE')), NULL::text[], 'nobody deletes entity, invitation, notification or audit_event');
SELECT is((SELECT array_agg(t ORDER BY t COLLATE "C") FROM unnest(ARRAY['entity_type', 'entity', 'membership', 'invitation', 'notification', 'audit_event']) t
    WHERE has_any_column_privilege('poly_worker', 'public.' || t, 'SELECT')), NULL::text[], 'poly_worker reads none of the six (K14, RC11)');
SELECT is(has_table_privilege('poly_app', 'public.membership', 'INSERT'), false, 'poly_app holds no INSERT on membership (O2: seats come from definers)');
SELECT is((SELECT array_agg(c ORDER BY c COLLATE "C") FROM unnest(ARRAY['entity_type.owner_user_id', 'invitation.token_hash']) c
    WHERE has_column_privilege('poly_app', 'public.' || split_part(c, '.', 1), split_part(c, '.', 2), 'SELECT')
       OR has_column_privilege('poly_worker', 'public.' || split_part(c, '.', 1), split_part(c, '.', 2), 'SELECT')), NULL::text[],
  'neither app nor worker may read entity_type.owner_user_id or invitation.token_hash (R-9, O3)');
SELECT is((SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = 'public.entity_type'::regclass AND p.polcmd = 'r'
    AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'poly_authz')]::oid[]), 1, 'entity_type has a SELECT policy TO poly_authz for check_entity');
SELECT is((SELECT array_agg(t || ':' || p ORDER BY t COLLATE "C", p COLLATE "C") FROM unnest(ARRAY['audit_event']) t CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
    WHERE has_table_privilege('poly_app', 'public.' || t, p)), NULL::text[], 'poly_app can only SELECT audit_event');

-- audit_event is inserted only by poly_govern's definer, outside the cascade
SELECT is((SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = 'public.audit_event'::regclass AND p.polcmd = 'a'
    AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'poly_govern')]::oid[]), 1, 'audit_event: one INSERT policy, TO poly_govern');
SELECT is((SELECT array_agg(p.polname::text ORDER BY p.polname::text COLLATE "C") FROM pg_policy p WHERE p.polrelid = 'public.membership'::regclass AND p.polcmd = 'a'
    AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'poly_govern')]::oid[]), ARRAY['membership_seat', 'membership_seat_invited'], 'membership: two INSERT policies TO poly_govern: the founder''s seat and the seat by invitation (POLY-91 R4, R5)');

-- POLY-166 (R1, R6, AD1): the lock predicate, its caller-bound form and the count web reads. Shape and EXECUTE grantees.
SELECT is((SELECT array_agg(p.proname::text || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_function_result(p.oid) || ':' || p.provolatile::text || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner) || ':' || ('search_path=""' = ANY (p.proconfig)) ORDER BY p.proname COLLATE "C")
    FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('seat_locked', 'seat_locked_self', 'my_locked_count', 'role_entities')),
  ARRAY['my_locked_count():integer:s:true:poly_authz:true', 'role_entities(p_role text):uuid[]:s:true:poly_authz:true', 'seat_locked(p_entity uuid, p_user uuid):boolean:s:true:poly_authz:true', 'seat_locked_self(p_entity uuid):boolean:s:true:poly_authz:true'],
  'seat_locked / seat_locked_self / my_locked_count: STABLE definers of poly_authz, search_path pinned (mutation: VOLATILE, or a second result column)');
SELECT is((SELECT array_agg(g ORDER BY g COLLATE "C") FROM (SELECT p.proname::text || '=>' || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS g
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('seat_locked', 'seat_locked_self', 'my_locked_count', 'role_entities') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) x),
  ARRAY['my_locked_count=>poly_app', 'role_entities=>poly_app', 'seat_locked=>poly_govern', 'seat_locked=>poly_journal', 'seat_locked=>poly_verify', 'seat_locked_self=>poly_app'], -- POLY-110 J4: poly_verify (recheck_export's owner) runs S1's order
  'EXECUTE: seat_locked to poly_govern only; the caller-bound forms to poly_app only (mutation: grant seat_locked to poly_app, or skip REVOKE FROM PUBLIC)');

SELECT * FROM finish();
ROLLBACK;
