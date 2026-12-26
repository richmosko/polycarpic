-- POLY-149 (ruling R1; seceng F2): what poly_app holds after the revocation (0017), pinned exactly in both directions and read twice: what is
-- granted to the role, and what it EFFECTIVELY holds (has_*_privilege, PUBLIC included). A missing or an extra privilege fails. poly_app holds
-- nothing on BetterAuth's six tables, app.session_handle, app.sign_in_record, app.second_step_streak or app.email_challenge, and its EXECUTE set
-- on `app` is the eleven functions the web tier needs. The planted-grant tests (tests/db/sign-in-controls-pins.test.ts) show each check bites.
-- One transaction, rolled back.
BEGIN;
SELECT no_plan();

SELECT is((SELECT count(*)::int FROM pg_auth_members m WHERE m.member = 'poly_app'::regrole), 0, 'poly_app is a member of no role');

-- Table-level privileges (0003, 0007, 0009 tenant grants and SELECT on app.tx_identity): the list after 0017.
CREATE TEMP TABLE want_tbl (rel text, priv text);
INSERT INTO want_tbl VALUES ('app.tx_identity','SELECT'), ('drizzle.__drizzle_migrations','SELECT'),
  ('public.audit_event','SELECT'), ('public.entity','SELECT'), ('public.membership','DELETE'), ('public.membership','SELECT'), ('public.notification','SELECT'),
  -- POLY-107 (seceng P1): the ledger reads. journal_entry has no table-level row: its SELECT is column-exact (created_txid is not readable).
  ('public.entity_journal_counter','SELECT'), ('public.journal_line','SELECT'), ('public.ledger_account','SELECT'),
  ('public.journal_chain','SELECT'), -- POLY-109: head()
  ('public.journal_entry_original','SELECT'), ('public.journal_entry_original','INSERT'), -- POLY-223 §2.1: the link rows (INSERT policy has_role manager; app.check_entry_original checks each)
  -- POLY-108 (seceng S0.5): custodial_account is readable by poly_app.
  ('public.custodial_account','SELECT'),
  -- POLY-205 (ruling 5.2, KP11): the published credential keys, which web reads before sealing. SELECT only; the worker's definer writes it.
  ('app.credential_public_key','SELECT'),
  -- POLY-64 (seceng second batch row 4; 0038:60,69,76,83): table-level SELECT on four import tables. No UPDATE or DELETE on raw_transaction or the payload table, and none on provider_connection.
  ('public.provider_account','SELECT'), ('public.import_batch','SELECT'), ('public.raw_transaction','SELECT'), ('public.raw_transaction_payload','SELECT'),
  -- POLY-191 (D13, D17, D19 amended, addendum 5): drafts, their lines and rules are readable; a line and a rule are deletable by a manager (policy), a draft never.
  ('public.draft','SELECT'), ('public.draft_line','SELECT'), ('public.draft_line','DELETE'), ('public.rule','SELECT'), ('public.rule','DELETE'),
  -- POLY-65 (S5, S19): the tag list is read by every session; the bank-category map is read and deleted by a manager (policy)
  ('public.tax_tag','SELECT'), ('public.provider_category_map','SELECT'), ('public.provider_category_map','DELETE'),
  -- POLY-220 (ruling §3.9): the feed ranges are read by poly_app under RLS and written by no login role
  ('public.custodial_feed_range','SELECT'), ('public.custodial_feed_current','SELECT'), -- the view poly_app reads the current versions through (ruling §3.2)
  -- POLY-209 ruling §1.5 and W1 (seceng-209-read § Allowlists @ 0fb4c685): system template data, SELECT only; safe while the W3 catalog test stays in the battery
  ('public.chart_template','SELECT'), ('public.chart_template_account','SELECT'), ('public.chart_template_for_type','SELECT'),
  -- POLY-204 (ruling G3, D11): any member reads the entity's import schedule (policy has_role viewer)
  ('public.entity_import_settings','SELECT');
CREATE TEMP TABLE want_col (rel text, col text, priv text);
INSERT INTO want_col VALUES
  -- POLY-204 SC3: a manager writes the schedule (policies has_role manager, a session marker); G5: the five sync-request columns, read under has_role viewer
  ('public.entity_import_settings','entity_id','INSERT'), ('public.entity_import_settings','schedule','INSERT'), ('public.entity_import_settings','schedule','UPDATE'),
  ('app.connection_request','entity_id','SELECT'), ('app.connection_request','connection_id','SELECT'), ('app.connection_request','kind','SELECT'),
  ('app.connection_request','requested_at','SELECT'), ('app.connection_request','done_at','SELECT'),
  ('public.entity','name','INSERT'), ('public.entity','name','UPDATE'), ('public.entity','self_user_id','INSERT'), ('public.entity','tax_classification','INSERT'),
  ('public.entity','tax_classification','UPDATE'), ('public.entity','type_id','INSERT'),
  ('public.entity_type','created_at','SELECT'), ('public.entity_type','id','SELECT'), ('public.entity_type','kind','INSERT'), ('public.entity_type','kind','SELECT'),
  ('public.entity_type','name','INSERT'), ('public.entity_type','name','SELECT'), ('public.entity_type','owner_user_id','INSERT'), ('public.entity_type','system_key','SELECT'),
  -- POLY-174 (ruling R1, SC C2.4, C2.8): every INSERT and UPDATE on invitation and the SELECT of the two claim columns are gone.
  ('public.invitation','accepted_at','SELECT'), ('public.invitation','created_at','SELECT'),
  ('public.invitation','email','SELECT'), ('public.invitation','entity_id','SELECT'),
  ('public.invitation','expires_at','SELECT'), ('public.invitation','id','SELECT'),
  ('public.invitation','inviter_user_id','SELECT'), ('public.invitation','issued_via','SELECT'), ('public.invitation','revoked_at','SELECT'),
  ('public.invitation','role','SELECT'),
  ('public.membership','role','UPDATE'), ('public.notification','read_at','UPDATE'),
  -- POLY-107 (seceng P1): the ledger's column grants, exactly: 11 SELECT and 6 INSERT on journal_entry, 9 INSERT on journal_line, 7 INSERT and 2 UPDATE on ledger_account.
  ('public.journal_entry','id','SELECT'), ('public.journal_entry','entity_id','SELECT'), ('public.journal_entry','journal_number','SELECT'),
  ('public.journal_entry','posting_date','SELECT'), ('public.journal_entry','description','SELECT'), ('public.journal_entry','actor_kind','SELECT'),
  ('public.journal_entry','actor_id','SELECT'), ('public.journal_entry','reverses_entry_id','SELECT'), ('public.journal_entry','replaces_entry_id','SELECT'),
  ('public.journal_entry','source_ref','SELECT'), ('public.journal_entry','created_at','SELECT'),
  ('public.journal_entry','description_search','SELECT'), -- POLY-225 ruling §2 step 5: the only grant 0062 adds; raw_transaction and journal_line carry table-level SELECT
  ('public.journal_entry','entity_id','INSERT'),
  ('public.journal_entry','posting_date','INSERT'), ('public.journal_entry','description','INSERT'), ('public.journal_entry','reverses_entry_id','INSERT'),
  ('public.journal_entry','replaces_entry_id','INSERT'), ('public.journal_entry','source_ref','INSERT'), ('public.journal_line','entry_id','INSERT'),
  ('public.journal_line','entity_id','INSERT'), ('public.journal_line','line_no','INSERT'), ('public.journal_line','account_id','INSERT'),
  ('public.journal_line','currency','INSERT'), ('public.journal_line','native_amount','INSERT'), ('public.journal_line','base_amount','INSERT'),
  ('public.journal_line','fx_rate','INSERT'), ('public.journal_line','memo','INSERT'), ('public.ledger_account','entity_id','INSERT'),
  ('public.ledger_account','number','INSERT'), ('public.ledger_account','name','INSERT'), ('public.ledger_account','parent_id','INSERT'),
  ('public.ledger_account','class','INSERT'), ('public.ledger_account','normal_side','INSERT'), ('public.ledger_account','currency','INSERT'),
  ('public.ledger_account','name','UPDATE'), ('public.ledger_account','inactive_at','UPDATE'),
  -- POLY-108 (seceng S0.5, S3): ledger_account INSERT gains exactly three columns (7 -> 10), UPDATE stays name and parent_id; custodial_account takes 5 INSERT and name UPDATE.
  ('public.ledger_account','nature_class','INSERT'), ('public.ledger_account','custodial_account_id','INSERT'), ('public.ledger_account','tax_tag','INSERT'),
  -- POLY-209 ruling §1.5 and W1: the chosen template is written once, at creation; no role holds UPDATE of it
  ('public.entity','chart_template','INSERT'),
  -- POLY-215 (ruling §2.3, §9): INSERT 10 -> 11 and UPDATE 2 -> 3, both by contra.
  ('public.ledger_account','contra','INSERT'), ('public.ledger_account','contra','UPDATE'),
  ('public.custodial_account','entity_id','INSERT'), ('public.custodial_account','name','INSERT'), ('public.custodial_account','institution','INSERT'),
  ('public.custodial_account','account_type','INSERT'), ('public.custodial_account','number_mask','INSERT'), ('public.custodial_account','name','UPDATE'),
  -- POLY-64 (seceng second batch row 1 and 4): 0038's poly_app column grants, exactly. provider_connection has no table-level SELECT, so its seven readable columns are listed
  -- (the four sealed ones are not); no linked_by_user_id on INSERT (RC1), no UPDATE on provider_connection (RC2); neither role gets status on raw_transaction.
  -- POLY-223 §2.1: the link table's table-level SELECT and INSERT, read as its three columns
  ('public.journal_entry_original','entity_id','SELECT'), ('public.journal_entry_original','entry_id','SELECT'), ('public.journal_entry_original','original_id','SELECT'),
  ('public.journal_entry_original','entity_id','INSERT'), ('public.journal_entry_original','entry_id','INSERT'), ('public.journal_entry_original','original_id','INSERT'),
  ('public.provider_connection','id','SELECT'),
  ('public.provider_connection','entity_id','SELECT'),
  ('public.provider_connection','created_at','SELECT'),
  ('public.provider_connection','provider','SELECT'),
  ('public.provider_connection','source_type','SELECT'),
  ('public.provider_connection','linked_by_user_id','SELECT'),
  ('public.provider_connection','link_health','SELECT'),
  -- POLY-194 (ruling 1.2): state and unlinked_at are readable; created_xid and the sealed four are not.
  ('public.provider_connection','state','SELECT'),
  ('public.provider_connection','unlinked_at','SELECT'),
  ('public.provider_connection','entity_id','INSERT'),
  ('public.provider_connection','provider','INSERT'),
  ('public.provider_connection','source_type','INSERT'),
  ('public.provider_connection','enc','INSERT'),
  ('public.provider_connection','ciphertext','INSERT'),
  ('public.provider_connection','key_id','INSERT'),
  ('public.provider_connection','alg_version','INSERT'),
  ('public.provider_account','entity_id','INSERT'),
  ('public.provider_account','connection_id','INSERT'),
  ('public.provider_account','provider_account_ref','INSERT'),
  ('public.provider_account','name','INSERT'),
  ('public.provider_account','number_mask','INSERT'),
  ('public.provider_account','account_type','INSERT'), ('public.provider_account','institution_name','INSERT'), -- POLY-253 0064
  ('public.provider_account','tracked','UPDATE'),
  -- POLY-216 (SC3, ruling §2): no INSERT column on import_batch, raw_transaction or raw_transaction_payload; 0054 revokes the 20 rows that stood here (only the worker writes bank rows).
  -- POLY-191 (ruling §3, addendum 5; D18): no actor, version or timestamp column is writable.
  ('public.draft','entity_id','INSERT'), ('public.draft','raw_transaction_id','INSERT'), ('public.draft','memo','INSERT'), ('public.draft','memo','UPDATE'), ('public.draft','entry_id','UPDATE'),
  ('public.draft_line','entity_id','INSERT'), ('public.draft_line','draft_id','INSERT'), ('public.draft_line','line_no','INSERT'), ('public.draft_line','account_id','INSERT'), ('public.draft_line','side','INSERT'), ('public.draft_line','amount','INSERT'), ('public.draft_line','memo','INSERT'),
  ('public.rule','entity_id','INSERT'), ('public.rule','match_kind','INSERT'), ('public.rule','pattern','INSERT'), ('public.rule','offset_account_id','INSERT'), ('public.rule','source_raw_transaction_id','INSERT'),
  -- POLY-65 (S19): the map's write columns; version, created_by and the timestamps are set by trigger
  ('public.provider_category_map','entity_id','INSERT'), ('public.provider_category_map','provider','INSERT'), ('public.provider_category_map','provider_category','INSERT'),
  ('public.provider_category_map','account_id','INSERT'), ('public.provider_category_map','account_id','UPDATE');

CREATE FUNCTION pg_temp.tbl_extra() RETURNS text[] LANGUAGE sql AS $f$
  SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (
    SELECT n.nspname||'.'||c.relname||' '||p AS x FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    WHERE n.nspname IN ('public','app','drizzle') AND c.relkind IN ('r','p','v','m','f') AND has_table_privilege('poly_app', c.oid, p) AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    EXCEPT SELECT rel||' '||priv FROM want_tbl) q $f$;
CREATE FUNCTION pg_temp.tbl_missing() RETURNS text[] LANGUAGE sql AS $f$
  SELECT coalesce(array_agg(rel||' '||priv ORDER BY rel, priv), '{}') FROM want_tbl WHERE NOT has_table_privilege('poly_app', rel, priv) $f$;
SELECT is(pg_temp.tbl_extra(), '{}'::text[], 'effective: poly_app holds no table privilege outside the list (the six BetterAuth tables, session_handle, sign_in_record, second_step_streak included)');
SELECT is(pg_temp.tbl_missing(), '{}'::text[], 'effective: every listed table privilege is held');

CREATE FUNCTION pg_temp.col_extra() RETURNS text[] LANGUAGE sql AS $f$
  SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (
    SELECT n.nspname||'.'||c.relname||'.'||a.attname||' '||p AS x FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
    WHERE n.nspname IN ('public','app','drizzle') AND c.relkind IN ('r','p','v','m','f') AND has_column_privilege('poly_app', c.oid, a.attnum, p) AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    EXCEPT SELECT rel||'.'||col||' '||priv FROM want_col
    EXCEPT SELECT n.nspname||'.'||c.relname||'.'||a.attname||' '||t.priv FROM want_tbl t
      JOIN pg_class c ON c.oid = t.rel::regclass JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) q $f$;
CREATE FUNCTION pg_temp.col_missing() RETURNS text[] LANGUAGE sql AS $f$
  SELECT coalesce(array_agg(rel||'.'||col||' '||priv ORDER BY rel, col, priv), '{}') FROM want_col WHERE NOT has_column_privilege('poly_app', rel, col, priv) $f$;
SELECT is(pg_temp.col_extra(), '{}'::text[], 'effective: poly_app holds no column privilege outside the list (app.email_challenge included)');
SELECT is(pg_temp.col_missing(), '{}'::text[], 'effective: every listed column privilege is held');
-- POLY-225 SC3: poly_app reads the three derived columns and writes none of them
SELECT ok(has_column_privilege('poly_app', t, c, 'SELECT'), 'POLY-225 SC3: poly_app reads ' || t || '.' || c)
  FROM (VALUES ('public.raw_transaction', 'payee_search'), ('public.journal_entry', 'description_search'), ('public.journal_line', 'memo_search')) v(t, c);
SELECT ok(NOT has_column_privilege('poly_app', t, c, p), 'POLY-225 SC3: poly_app holds no ' || p || ' on ' || t || '.' || c)
  FROM (VALUES ('public.raw_transaction', 'payee_search'), ('public.journal_entry', 'description_search'), ('public.journal_line', 'memo_search')) v(t, c),
  unnest(ARRAY['INSERT', 'UPDATE']) p;

-- The six BetterAuth tables and the three new ones, named: no privilege of any kind, table or column.
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['public."user"','public.session','public.account','public.verification','public.two_factor','public.passkey','app.session_handle','app.sign_in_record','app.second_step_streak','app.email_challenge']) t
  CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE to_regclass(t) IS NOT NULL AND has_table_privilege('poly_app', to_regclass(t), p)), 0,
  'effective: no table privilege on the six BetterAuth tables, session_handle, sign_in_record, second_step_streak, email_challenge');
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['public."user"','public.session','public.account','public.verification','public.two_factor','public.passkey','app.session_handle','app.sign_in_record','app.second_step_streak','app.email_challenge']) t
  JOIN pg_attribute a ON a.attrelid = to_regclass(t) AND a.attnum > 0 AND NOT a.attisdropped
  CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p WHERE has_column_privilege('poly_app', to_regclass(t), a.attnum, p)), 0,
  'effective: no column privilege on any of those either');

SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname IN ('public','app','drizzle')
  AND (has_sequence_privilege('poly_app', c.oid, 'USAGE') OR has_sequence_privilege('poly_app', c.oid, 'SELECT') OR has_sequence_privilege('poly_app', c.oid, 'UPDATE'))), 0,
  'effective: poly_app holds no sequence privilege in public, app, drizzle');

-- EFFECTIVE EXECUTE over every function in public, app, drizzle (PUBLIC included): exactly the thirteen (POLY-64 adds app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer); seceng F2; RC1 adds app.my_second_step, POLY-129 R1 app.my_entity_members).
CREATE TEMP TABLE want_fn (sig text);
INSERT INTO want_fn VALUES ('app.current_user_id()'), ('app.current_session_id()'), ('app.has_role(uuid,text)'), ('app.visible_entities()'), ('app.owner_count(uuid)'),
  ('app.second_step_required()'), ('app.enter_session(text)'), ('app.my_sessions()'), ('app.recent_auth_ok()'), ('app.revoke_my_session(uuid)'), ('app.my_second_step()'), ('app.my_entity_members()'),
  -- POLY-174 R1 and A1: the offer definers
  ('app.issue_invitation(uuid,text,text)'), ('app.issue_offer(uuid,uuid,text)'), ('app.withdraw_invitation(uuid)'), ('app.accept_offer(uuid)'), ('app.decline_offer(uuid)'),
  ('app.my_offers()'), ('app.my_offer_by_token(bytea)'), ('app.entity_invitations()'), ('app.my_notices()'),
  -- POLY-64 K33: the one new function the web may execute (seceng second batch row 4)
  ('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)'),
  -- POLY-166 R11 and Addendum 1: the three caller-bound reads of the per-entity lock; no two-argument form (AD3)
  ('app.my_locked_count()'), ('app.own_person_present()'), ('app.seat_locked_self(uuid)'), ('app.role_entities(text)'), -- the last by Addendum 6
  -- POLY-110 J4: the three export definers
  ('app.begin_export(uuid)'), ('app.complete_export(uuid,text,bigint)'), ('app.recheck_export(uuid,bigint,text)'),
  -- POLY-194 (ruling 1.3): the user's unlink
  ('app.unlink_connection(uuid,uuid)'),
  -- POLY-210 (ruling §5): the one definer that removes an unused hand-added account
  ('app.remove_ledger_account(uuid,uuid)'),
  -- POLY-220 (ruling §3.9, Addendum 2): the map, the move and the one reader of a feed's coverage
  ('app.map_provider_account(uuid,uuid,uuid,date)'), ('app.move_feed_start(uuid,uuid,date,text)'), ('app.feed_start_at(uuid,uuid,date)'),
  -- POLY-222 (ruling §2.3): the mover of an ungroup's and a correction's drafts
  ('app.route_import_drafts(uuid,uuid[])'),
  -- POLY-212 (ruling §2, §4): the move writer (a definer, the role check inside) and its plan (an invoker under row-level security)
  ('app.move_ledger_account(uuid,uuid,uuid,text[])'), ('app.ledger_account_move_plan(uuid,uuid,uuid)'),
  -- POLY-204 (ruling, SC2): Sync now's one writer
  ('app.request_sync(uuid,uuid)'),
  -- POLY-259: a chart template's treatment codes (a definer over system data; no caller check, its answer is the same for every caller)
  ('app.template_treatments(uuid,text)');
CREATE FUNCTION pg_temp.fn_extra() RETURNS text[] LANGUAGE sql AS $f$
  SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (
    SELECT p.oid::regprocedure::text AS x FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','app','drizzle') AND has_function_privilege('poly_app', p.oid, 'EXECUTE') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
    EXCEPT SELECT to_regprocedure(sig)::text FROM want_fn WHERE to_regprocedure(sig) IS NOT NULL) q $f$;
SELECT is(pg_temp.fn_extra(), '{}'::text[], 'effective: poly_app executes no function outside the thirteen (PUBLIC included; enter_asserted_user and every enter_* but enter_session are out)');
SELECT is((SELECT array_agg(sig ORDER BY sig) FROM want_fn WHERE to_regprocedure(sig) IS NULL OR NOT has_function_privilege('poly_app', to_regprocedure(sig), 'EXECUTE')), NULL::text[],
  'effective: poly_app executes every one of the thirteen (a missing or ungranted function is listed)');
SELECT is(to_regprocedure('app.enter_asserted_user(uuid, uuid)')::text, NULL, 'app.enter_asserted_user does not exist (dropped, so a grant can never bring it back)');

-- Granted to the role itself (the second reading).
SELECT is((SELECT array_agg(DISTINCT table_schema||'.'||table_name ORDER BY table_schema||'.'||table_name) FROM information_schema.role_table_grants WHERE grantee='poly_app'),
  ARRAY['app.credential_public_key','app.tx_identity','drizzle.__drizzle_migrations','public.audit_event','public.chart_template','public.chart_template_account','public.chart_template_for_type','public.custodial_account','public.custodial_feed_current','public.custodial_feed_range','public.draft','public.draft_line','public.entity','public.entity_import_settings','public.entity_journal_counter','public.import_batch','public.journal_chain','public.journal_entry_original','public.journal_line','public.ledger_account','public.membership','public.notification','public.provider_account','public.provider_category_map','public.raw_transaction','public.raw_transaction_payload','public.rule','public.tax_tag'],
  'granted: table grants name only the tenant tables, the ledger reads, tx_identity and __drizzle_migrations');
SELECT is((SELECT array_agg(DISTINCT table_schema||'.'||table_name ORDER BY table_schema||'.'||table_name) FROM information_schema.role_column_grants WHERE grantee='poly_app' AND table_schema||'.'||table_name NOT IN ('app.credential_public_key','public.audit_event','public.custodial_account','public.custodial_feed_current','public.custodial_feed_range','public.entity','public.entity_journal_counter','public.journal_line','public.ledger_account','public.membership','public.notification','app.tx_identity','drizzle.__drizzle_migrations','public.import_batch','public.provider_account','public.raw_transaction','public.raw_transaction_payload','public.tax_tag','public.chart_template','public.chart_template_account','public.chart_template_for_type')), -- POLY-209 §1.5, W1: the template tables' column grants are their table-level SELECT
  ARRAY['app.connection_request','public.draft','public.draft_line','public.entity_import_settings','public.entity_type','public.invitation','public.journal_chain','public.journal_entry','public.journal_entry_original','public.provider_category_map','public.provider_connection','public.rule'], 'granted: column grants beyond the table-level ones are on entity_type, invitation, journal_entry and provider_connection (POLY-64) only (no BetterAuth table, no email_challenge)');
SELECT is((SELECT array_agg(DISTINCT routine_schema||'.'||routine_name ORDER BY routine_schema||'.'||routine_name) FROM information_schema.routine_privileges WHERE grantee='poly_app'),
  ARRAY['app.accept_offer','app.begin_export','app.complete_export','app.current_session_id','app.current_user_id','app.decline_offer','app.enter_session','app.entity_invitations','app.feed_start_at','app.has_role','app.issue_invitation','app.issue_offer','app.ledger_account_move_plan','app.map_provider_account','app.mint_job_grant','app.move_feed_start','app.move_ledger_account','app.my_entity_members','app.my_locked_count','app.my_notices','app.my_offer_by_token','app.my_offers','app.my_second_step','app.my_sessions','app.own_person_present','app.owner_count','app.recent_auth_ok','app.recheck_export','app.remove_ledger_account','app.request_sync','app.revoke_my_session','app.role_entities','app.route_import_drafts','app.seat_locked_self','app.second_step_required','app.template_treatments','app.unlink_connection','app.visible_entities','app.withdraw_invitation'],
  'granted: routine_privileges lists exactly these functions (POLY-174 adds nine; POLY-222 route_import_drafts; POLY-212 the move and its plan; POLY-204 request_sync; POLY-259 template_treatments)');
SELECT is((SELECT array_agg(schemaname||'.'||tablename||' '||policyname ORDER BY 1) FROM pg_policies WHERE 'poly_app' = ANY (roles) AND tablename IN ('email_challenge','session','user','account','verification','two_factor','passkey','session_handle','sign_in_record','second_step_streak')), NULL::text[],
  'no policy naming poly_app on email_challenge or any BetterAuth table (email_challenge_own is dropped)');
SELECT is((SELECT count(*)::int FROM pg_default_acl d WHERE d.defaclacl::text LIKE '%poly_app=%'), 0, 'no default privilege grants anything to poly_app');

-- Canaries: a grant through PUBLIC and a direct one are each caught, so the checks above can fail.
CREATE TABLE public.qa_canary_149 (id int);
GRANT SELECT ON public.qa_canary_149 TO PUBLIC;
SELECT is(pg_temp.tbl_extra(), ARRAY['public.qa_canary_149 SELECT'], 'canary: a SELECT granted through PUBLIC is caught by the effective check');
REVOKE SELECT ON public.qa_canary_149 FROM PUBLIC;
GRANT SELECT ON public.qa_canary_149 TO poly_app;
SELECT is(pg_temp.tbl_extra(), ARRAY['public.qa_canary_149 SELECT'], 'canary: a direct SELECT is caught');
ROLLBACK;
