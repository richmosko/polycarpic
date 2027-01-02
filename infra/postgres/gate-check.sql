-- The deploy gate behind INFRA §7.1 step 16. Read-only: one SELECT. It prints one `FAIL ...` line per broken
-- control and nothing else; when none is broken it prints the single line `gate: pass`. Run through gate-check.sh,
-- which turns any FAIL (or any error, or a missing `gate: pass`) into a non-zero exit.
-- "Login role" = every role that can log in and is not a superuser; the effective privilege (membership and PUBLIC
-- included) is read with has_*_privilege. poly_backup's read of the sign-in record, through pg_read_all_data, is the
-- one allowed exception (it reads every table); poly_backup's writes are not.
WITH logins AS (
  SELECT rolname::text AS r FROM pg_roles WHERE rolcanlogin AND NOT rolsuper
), runtime AS (
  SELECT r FROM logins WHERE r <> 'poly_backup'
), tbls(t) AS (
  VALUES ('app.second_step_streak'), ('app.sign_in_record'), ('app.method_hold'), ('app.mail_outbox'), ('app.reset_code')
), forced(t) AS (
  -- POLY-65 S34: tables a migration lifts FORCE from, or adds; the runtime roles write some of them, so they are not in `tbls`
  VALUES ('public.ledger_account'), ('public.entity'), ('public.entity_type'), ('app.entity_write_seq'), ('public.tax_tag'),
         ('public.chart_template'), ('public.chart_template_account'), ('public.chart_template_for_type'), ('public.provider_category_map'),
         -- POLY-220: the feed range versions
         ('public.custodial_feed_range'),
         -- POLY-204: the entity's import schedule
         ('public.entity_import_settings')
), tbls_read(t) AS (
  -- POLY-137, POLY-169 R9: these tables are read by no runtime login role (poly_backup reads them through pg_read_all_data)
  VALUES ('app.method_hold'), ('app.mail_outbox'), ('app.reset_code')
), betterauth(t) AS (
  VALUES ('public."user"'), ('public.session'), ('public.account'), ('public.verification'),
         ('public.two_factor'), ('public.passkey')
), trig(tbl, name) AS (
  VALUES ('public.two_factor', 'two_factor_15_lock'), ('public.two_factor', 'two_factor_16_lock_delete'),
         ('public.two_factor', 'two_factor_80_sync'), ('public.passkey', 'passkey_80_sync'),
         ('public.two_factor', 'two_factor_85_step_up_spent'), ('app.step_up_totp', 'step_up_totp_10_forward'),
         ('app.step_up_pending', 'step_up_pending_resolved'),
         ('public.two_factor', 'two_factor_no_truncate'), ('public.passkey', 'passkey_no_truncate'),
         -- POLY-137 R3.8 lines 16 and 20: the hold's guards and the three notice triggers
         ('public.two_factor', 'two_factor_12_method_hold'), ('public.passkey', 'passkey_12_method_hold'),
         ('public."user"', 'user_21_email_fixed'), ('public.two_factor', 'two_factor_84_codes_replaced'),
         ('public.account', 'account_80_password_changed'),
         -- POLY-169 (seceng, the architect's F3): the bound on a session's life, and the reset code's no-truncate guard
         ('public.session', 'session_20_expiry_clamp'), ('app.reset_code', 'reset_code_no_truncate')
), trig_fn(tbl, name, fn) AS (
  VALUES ('public.two_factor', 'two_factor_12_method_hold', 'app.guard_method_hold()'),
         ('public.passkey', 'passkey_12_method_hold', 'app.guard_method_hold()'),
         ('public."user"', 'user_21_email_fixed', 'app.refuse_email_change()'),
         ('public.two_factor', 'two_factor_84_codes_replaced', 'app.note_codes_replaced()'),
         ('public.account', 'account_80_password_changed', 'app.note_password_changed()'),
         ('public.session', 'session_20_expiry_clamp', 'app.clamp_session_expiry()')
), trig_def(tbl, name, frag) AS (
  VALUES ('public.two_factor', 'two_factor_12_method_hold', 'BEFORE UPDATE OF failed_verification_count, backup_codes'),
         ('public.passkey', 'passkey_12_method_hold', 'BEFORE UPDATE OF counter'),
         ('public.session', 'session_20_expiry_clamp', 'BEFORE INSERT OR UPDATE OF expires_at')
), body_chk(sig, needle) AS (
  -- Line 17 is a TRIPWIRE, not a proof: a comment in the body would satisfy it. The proof is behavioural (tests/db/auth-method-hold.test.ts,
  -- R3.10 tests 3, 7 and 8); this gate is read-only and cannot run them.
  VALUES ('app.sync_second_step()', 'app.method_hold'), ('app.sync_second_step()', 'app.mail_outbox'),
         ('app.complete_step_up(text,uuid,bigint)', 'method_hold'), ('app.check_factor_removal(uuid,text,uuid)', 'method_hold'),
         ('app.reset_second_step(text)', 'mail_outbox'),
         -- POLY-169 R9: the reset draws the read-out code (proof: tests/db/second-step-reset.test.ts R1)
         ('app.reset_second_step(text)', 'app.reset_code')
), def137(sig, owner, exec) AS (
  VALUES ('app.enter_job(text,uuid,uuid,bytea)', 'poly_authz', 'poly_worker'), ('app.job_schedule(text)', 'poly_authz', 'poly_worker'),
         ('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)', 'poly_authz', 'poly_app'), -- POLY-64 (seceng add1dc63)
         -- POLY-194: a user's unlink, and the worker's finish
         ('app.unlink_connection(uuid,uuid)', 'poly_authz', 'poly_app'), ('app.finish_unlink()', 'poly_authz', 'poly_worker'),
         ('app.flag_lost_links()', 'poly_authz', 'poly_worker'), -- POLY-193: the worker flags a link whose linker lost the seat
         -- POLY-204: Sync now
         ('app.request_sync(uuid,uuid)', 'poly_authz', 'poly_app'),
         -- POLY-205: the worker's publish of its public keys
         ('app.publish_credential_keys(text[],bytea[])', 'poly_authz', 'poly_worker'),
         ('app.method_held(text,uuid)', 'poly_govern', 'poly_auth'), ('app.cancel_method_hold(text)', 'poly_govern', 'poly_auth'),
         ('app.claim_mail()', 'poly_govern', 'poly_worker'), ('app.arm_hold_cancel(uuid,bytea)', 'poly_govern', 'poly_worker'),
         ('app.mail_sent(uuid)', 'poly_govern', 'poly_worker'), ('app.mail_failed(uuid,integer)', 'poly_govern', 'poly_worker'),
         ('app.purge_mail_outbox()', 'poly_purge', 'poly_worker'),
         ('app.note_codes_replaced()', 'poly_govern', NULL), ('app.note_password_changed()', 'poly_govern', NULL),
         ('app.reset_second_step(text)', 'poly_govern', 'poly_operator'),
         ('app.confirm_reset_code(text)', 'poly_govern', 'poly_auth'),
         -- POLY-169 seceng A1.1: no login role calls it; line 25 pins its one caller
         ('app.reset_pending()', 'poly_govern', NULL),
         -- POLY-174: the sign-in service's cap record and the worker's arming
         ('app.note_new_account_cap(bytea,text)', 'poly_govern', 'poly_auth'), ('app.arm_invitation(uuid,bytea)', 'poly_govern', 'poly_worker'),
         -- POLY-109: the ledger check's two definers, the worker's alone
         ('app.verify_targets()', 'poly_verify', 'poly_worker'), ('app.verify_chain(uuid)', 'poly_verify', 'poly_worker'),
         -- POLY-110: the export's three poly_app definers and the worker's mail-name read
         ('app.begin_export(uuid)', 'poly_govern', 'poly_app'), ('app.complete_export(uuid,text,bigint)', 'poly_govern', 'poly_app'),
         ('app.recheck_export(uuid,bigint,text)', 'poly_verify', 'poly_app'), ('app.export_mail_actor(uuid)', 'poly_govern', 'poly_worker'),
         -- POLY-210: the one account-removal path, a poly_journal definer that poly_app alone executes
         ('app.remove_ledger_account(uuid,uuid)', 'poly_journal', 'poly_app'),
         -- POLY-220: the map and the move of a feed start, poly_journal definers that poly_app alone executes
         ('app.map_provider_account(uuid,uuid,uuid,date)', 'poly_journal', 'poly_app'), ('app.move_feed_start(uuid,uuid,date,text)', 'poly_journal', 'poly_app'),
         -- POLY-222: the draft mover, a poly_journal definer that poly_app alone executes
         ('app.route_import_drafts(uuid,uuid[])', 'poly_journal', 'poly_app'),
         -- POLY-212: the one account-move path, a poly_journal definer that poly_app alone executes
         ('app.move_ledger_account(uuid,uuid,uuid,text[])', 'poly_journal', 'poly_app'),
         -- POLY-259: a chart template's treatment codes, a poly_journal definer over system data that poly_app alone executes
         ('app.template_treatments(uuid,text)', 'poly_journal', 'poly_app')
), cnt(k, n) AS (
  -- Lines 19, 22, 23, 24: what a missed run leaves behind. A count over a table that is missing is 0 here; line 1 names the missing table.
  -- The text of each count is run through query_to_xml (the gate runs as a superuser) so a missing table is a FAIL line, not a failed script.
  SELECT 'mail_unsent', CASE WHEN to_regclass('app.mail_outbox') IS NULL THEN 0 ELSE
    (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM app.mail_outbox WHERE sent_at IS NULL AND created_at < now() - interval ''1 hour''', false, true, '')))[1]::text::bigint END
  UNION ALL
  SELECT 'tx_identity', CASE WHEN to_regclass('app.tx_identity') IS NULL THEN 0 ELSE
    (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM app.tx_identity WHERE created_at < now() - interval ''6 hours'' AND pg_xact_status(xid) IS DISTINCT FROM ''in progress''', false, true, '')))[1]::text::bigint END
  UNION ALL
  SELECT 'sign_in_record', CASE WHEN to_regclass('app.sign_in_record') IS NULL THEN 0 ELSE
    (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM app.sign_in_record WHERE created_at < now() - interval ''401 days''', false, true, '')))[1]::text::bigint END
  UNION ALL
  SELECT 'mail_sent_old', CASE WHEN to_regclass('app.mail_outbox') IS NULL THEN 0 ELSE
    (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM app.mail_outbox WHERE sent_at IS NOT NULL AND created_at < now() - interval ''31 days''', false, true, '')))[1]::text::bigint END
  UNION ALL
  -- POLY-220 (seceng 7.3): custodial accounts with two current open ranges, or two current ranges that overlap. An empty range covers no day.
  SELECT 'feed_overlap', CASE WHEN to_regclass('public.custodial_feed_range') IS NULL OR to_regclass('public.custodial_feed_current') IS NULL THEN 0 ELSE
    (xpath('/row/c/text()', query_to_xml('SELECT count(DISTINCT a.custodial_account_id) AS c FROM public.custodial_feed_current a JOIN public.custodial_feed_current b ON b.entity_id = a.entity_id AND b.custodial_account_id = a.custodial_account_id AND b.id <> a.id WHERE (a.ends_on IS NULL AND b.ends_on IS NULL) OR (a.ends_on IS DISTINCT FROM a.starts_on AND b.ends_on IS DISTINCT FROM b.starts_on AND a.starts_on < coalesce(b.ends_on, ''infinity''::date) AND b.starts_on < coalesce(a.ends_on, ''infinity''::date))', false, true, '')))[1]::text::bigint END
), sync_trig(tbl, name) AS (
  -- the two method-change triggers must run app.sync_second_step(), the function that writes the audit event
  VALUES ('public.two_factor', 'two_factor_80_sync'), ('public.passkey', 'passkey_80_sync')
), definers(sig, owner) AS (
  VALUES ('app.guard_second_step_lock()', 'poly_govern'), ('app.record_session_sign_in()', 'poly_govern'),
         ('app.sync_second_step()', 'poly_govern'),
         -- POLY-191: the raw flip, the posted draft's line removal, the link and import checks, the rule audit
         ('app.flip_raw_posted()', 'poly_journal'), ('app.drop_posted_lines()', 'poly_journal'),
         ('app.draft_link_own_entry()', 'poly_journal'), ('app.check_import_entry()', 'poly_journal'),
         ('app.audit_rule_change()', 'poly_govern'),
         -- POLY-109: the chain writer and the late-line guard
         ('app.chain_entry()', 'poly_journal'), ('app.journal_line_chain_guard()', 'poly_journal'),
         -- POLY-110: the write sequence's creator and its one bump
         ('app.create_write_seq()', 'poly_journal'), ('app.bump_write_seq()', 'poly_journal'),
         ('app.refuse_open_export()', 'poly_govern'),
         -- POLY-194: the connection's state audit and the re-stamp audit
         ('app.audit_connection_state()', 'poly_govern'), ('app.audit_connection_request()', 'poly_govern'),
         -- POLY-204: the import schedule's audit
         ('app.audit_import_schedule()', 'poly_govern'),
         -- POLY-205: the key replacement's audit
         ('app.audit_credential_key_replaced()', 'poly_govern'),
         -- POLY-65: the chart template writer, the journal line's postability check, and the category and bank-category audits
         ('app.apply_chart_template(uuid,text,text)', 'poly_journal'), ('app.seed_chart()', 'poly_journal'), ('app.journal_line_postable()', 'poly_journal'),
         ('app.audit_provider_category_map()', 'poly_govern'), ('app.audit_account_change()', 'poly_govern'),
         -- POLY-210: the lifecycle trigger and the one remove path
         ('app.ledger_account_lifecycle()', 'poly_journal'),
         -- POLY-211: the hand-entry line guard and the entry check
         ('app.check_manual_line()', 'poly_journal'), ('app.check_manual_entry()', 'poly_journal'),
         -- POLY-216: no import on or before a live opening balance
         ('app.check_import_opening()', 'poly_journal'),
         -- POLY-220: the connection's feed end, the import's feed check, the feed range audit
         ('app.end_connection_feeds()', 'poly_journal'), ('app.check_import_feed()', 'poly_journal'), ('app.audit_feed_range()', 'poly_govern'),
         -- POLY-223: the combine link row's check
         ('app.check_entry_original()', 'poly_journal'),
         -- POLY-215: the contra change
         ('app.ledger_account_contra()', 'poly_journal')
), app_execute(sig) AS (
  VALUES ('app.current_user_id()'), ('app.current_session_id()'), ('app.has_role(uuid,text)'), ('app.remove_ledger_account(uuid,uuid)'),
         ('app.visible_entities()'), ('app.owner_count(uuid)'), ('app.second_step_required()'),
         ('app.enter_session(text)'), ('app.my_sessions()'), ('app.recent_auth_ok()'),
         ('app.revoke_my_session(uuid)'), ('app.my_second_step()'), ('app.my_entity_members()'),
         -- POLY-174: the offers' definers (an invitation is written through these alone)
         ('app.issue_invitation(uuid,text,text)'), ('app.issue_offer(uuid,uuid,text)'), ('app.withdraw_invitation(uuid)'),
         ('app.accept_offer(uuid)'), ('app.decline_offer(uuid)'), ('app.my_offers()'), ('app.my_offer_by_token(bytea)'),
         ('app.entity_invitations()'), ('app.my_notices()'),
         -- POLY-64 K33: the one definer poly_app calls to mint a job grant (RC13: a fresh step-up, kind session)
         ('app.mint_job_grant(uuid,bytea,bytea,bytea,text,integer)'),
         -- POLY-194: the user's unlink
         ('app.unlink_connection(uuid,uuid)'),
         -- POLY-204: Sync now
         ('app.request_sync(uuid,uuid)'),
         -- POLY-166: the lock's four caller-bound definers
         ('app.my_locked_count()'), ('app.own_person_present()'), ('app.seat_locked_self(uuid)'), ('app.role_entities(text)'),
         -- POLY-110: the export's begin and complete, and the re-check
         ('app.begin_export(uuid)'), ('app.complete_export(uuid,text,bigint)'), ('app.recheck_export(uuid,bigint,text)'),
         -- POLY-220: the feed map and move, and the one reader of coverage (an invoker function: poly_app reads under row-level security)
         ('app.map_provider_account(uuid,uuid,uuid,date)'), ('app.move_feed_start(uuid,uuid,date,text)'), ('app.feed_start_at(uuid,uuid,date)'),
         ('app.route_import_drafts(uuid,uuid[])'),
         -- POLY-212: the move, and its plan (an invoker function: the preview reads it under row-level security)
         ('app.move_ledger_account(uuid,uuid,uuid,text[])'), ('app.ledger_account_move_plan(uuid,uuid,uuid)'),
         -- POLY-259: a chart template's treatment codes
         ('app.template_treatments(uuid,text)')
), member_want(m, r, inh, st, adm) AS (
  -- pg_auth_members, both ways (roles.sql is the source): poly_migrator holds the owner and the eight definer-owner roles
  -- (inherit false, set true, admin false); poly_backup holds pg_read_all_data (its inherit and set are not compared).
  SELECT 'poly_migrator', r, false, true, false
  FROM unnest(ARRAY['poly_owner', 'poly_authz', 'poly_purge', 'poly_rollup', 'poly_graph', 'poly_stake', 'poly_govern', 'poly_journal', 'poly_verify']) r
  UNION ALL SELECT 'poly_backup', 'pg_read_all_data', NULL, NULL, false
), member_have AS (
  SELECT um.rolname::text AS m, ro.rolname::text AS r,
         CASE WHEN um.rolname = 'poly_backup' THEN NULL ELSE a.inherit_option END AS inh,
         CASE WHEN um.rolname = 'poly_backup' THEN NULL ELSE a.set_option END AS st, a.admin_option AS adm
  FROM pg_auth_members a JOIN pg_roles um ON um.oid = a.member JOIN pg_roles ro ON ro.oid = a.roleid
  WHERE um.rolname LIKE 'poly\_%' OR ro.rolname LIKE 'poly\_%' OR um.rolcanlogin
), f(line) AS (
  -- 1. the two tables exist, RLS enabled and forced
  SELECT 'FAIL table ' || t || ': missing' FROM tbls WHERE to_regclass(t) IS NULL
  UNION ALL
  SELECT 'FAIL table ' || t || ': row-level security is not enabled and forced'
  FROM tbls JOIN pg_class c ON c.oid = to_regclass(t) WHERE NOT (c.relrowsecurity AND c.relforcerowsecurity)
  UNION ALL
  SELECT 'FAIL table ' || t || ': missing' FROM forced WHERE to_regclass(t) IS NULL
  UNION ALL
  SELECT 'FAIL table ' || t || ': row-level security is not enabled and forced'
  FROM forced JOIN pg_class c ON c.oid = to_regclass(t) WHERE NOT (c.relrowsecurity AND c.relforcerowsecurity)
  -- 2. the triggers exist and are enabled
  UNION ALL
  SELECT 'FAIL trigger ' || name || ' on ' || tbl || ': ' ||
         CASE WHEN g.oid IS NULL THEN 'missing' ELSE 'tgenabled = ' || g.tgenabled::text || ', not O' END
  FROM trig LEFT JOIN pg_trigger g ON g.tgrelid = to_regclass(tbl) AND g.tgname = name AND NOT g.tgisinternal
  WHERE g.oid IS NULL OR g.tgenabled <> 'O'
  -- 3. the trigger definers: owner, SECURITY DEFINER, executable by no login role
  UNION ALL
  SELECT 'FAIL function ' || sig || ': missing' FROM definers WHERE to_regprocedure(sig) IS NULL
  UNION ALL
  SELECT 'FAIL function ' || sig || ': owner is ' || pg_get_userbyid(p.proowner) || ', not ' || owner
  FROM definers JOIN pg_proc p ON p.oid = to_regprocedure(sig) WHERE pg_get_userbyid(p.proowner) <> owner
  UNION ALL
  SELECT 'FAIL function ' || sig || ': not SECURITY DEFINER'
  FROM definers JOIN pg_proc p ON p.oid = to_regprocedure(sig) WHERE NOT p.prosecdef
  UNION ALL
  SELECT 'FAIL function ' || sig || ': ' || r || ' can execute it'
  FROM definers CROSS JOIN logins WHERE to_regprocedure(sig) IS NOT NULL AND has_function_privilege(r, to_regprocedure(sig), 'EXECUTE')
  -- 4. the purge: owner poly_purge, SECURITY DEFINER, executable by poly_worker only
  UNION ALL
  SELECT 'FAIL function app.purge_sign_in_record(): missing' WHERE to_regprocedure('app.purge_sign_in_record()') IS NULL
  UNION ALL
  SELECT 'FAIL function app.purge_sign_in_record(): owner is ' || pg_get_userbyid(p.proowner) || ', not poly_purge'
  FROM pg_proc p WHERE p.oid = to_regprocedure('app.purge_sign_in_record()') AND pg_get_userbyid(p.proowner) <> 'poly_purge'
  UNION ALL
  SELECT 'FAIL function app.purge_sign_in_record(): not SECURITY DEFINER'
  FROM pg_proc p WHERE p.oid = to_regprocedure('app.purge_sign_in_record()') AND NOT p.prosecdef
  UNION ALL
  SELECT 'FAIL function app.purge_sign_in_record(): ' || r || ' can execute it'
  FROM logins WHERE to_regprocedure('app.purge_sign_in_record()') IS NOT NULL AND r <> 'poly_worker'
    AND has_function_privilege(r, to_regprocedure('app.purge_sign_in_record()'), 'EXECUTE')
  UNION ALL
  SELECT 'FAIL function app.purge_sign_in_record(): poly_worker cannot execute it'
  WHERE to_regprocedure('app.purge_sign_in_record()') IS NOT NULL
    AND NOT has_function_privilege('poly_worker', to_regprocedure('app.purge_sign_in_record()'), 'EXECUTE')
  -- 5. no login role writes any of the tables (INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER; table or column level)
  UNION ALL
  SELECT 'FAIL ' || t || ': ' || r || ' holds ' || p
  FROM tbls CROSS JOIN logins CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'REFERENCES', 'DELETE', 'TRUNCATE', 'TRIGGER']) p
  WHERE to_regclass(t) IS NOT NULL
    AND CASE WHEN p IN ('INSERT', 'UPDATE', 'REFERENCES') THEN has_any_column_privilege(r, to_regclass(t), p)
             ELSE has_table_privilege(r, to_regclass(t), p) END
  -- 6. no runtime role reads the sign-in record (poly_backup is the one reader)
  UNION ALL
  SELECT 'FAIL app.sign_in_record: ' || r || ' can read it'
  FROM runtime WHERE to_regclass('app.sign_in_record') IS NOT NULL
    AND has_any_column_privilege(r, to_regclass('app.sign_in_record'), 'SELECT')
  -- 7. the asserted-user entry is gone
  UNION ALL
  SELECT 'FAIL function ' || p.oid::regprocedure::text || ': exists'
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'enter_asserted_user'
  -- 8. poly_app holds nothing on the six BetterAuth tables, the handle table, the record or the streak
  UNION ALL
  SELECT 'FAIL ' || t || ': poly_app holds ' || p
  FROM (SELECT t FROM betterauth UNION ALL SELECT 'app.session_handle' UNION ALL SELECT 'app.sign_in_record'
        UNION ALL SELECT 'app.second_step_streak') x(t)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES', 'DELETE', 'TRUNCATE', 'TRIGGER']) p
  WHERE to_regclass(t) IS NOT NULL
    AND CASE WHEN p IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') THEN has_any_column_privilege('poly_app', to_regclass(t), p)
             ELSE has_table_privilege('poly_app', to_regclass(t), p) END
  UNION ALL
  SELECT 'FAIL ' || t || ': missing' FROM (SELECT t FROM betterauth UNION ALL SELECT 'app.session_handle') x(t) WHERE to_regclass(t) IS NULL
  -- 9. poly_app's EXECUTE set on app is exactly app_execute
  UNION ALL
  SELECT 'FAIL function ' || p.oid::regprocedure::text || ': poly_app can execute it'
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app' AND has_function_privilege('poly_app', p.oid, 'EXECUTE')
    AND p.oid::regprocedure::text NOT IN (SELECT sig FROM app_execute)
  UNION ALL
  SELECT 'FAIL function ' || sig || ': poly_app cannot execute it (or it is missing)'
  FROM app_execute WHERE to_regprocedure(sig) IS NULL OR NOT has_function_privilege('poly_app', to_regprocedure(sig), 'EXECUTE')
  -- 11. role membership is the exact set: a login role that can SET ROLE to a definer owner passes every line above
  UNION ALL
  SELECT 'FAIL membership: ' || m || ' holds ' || r || ' (inherit ' || coalesce(inh::text, '-') || ', set ' || coalesce(st::text, '-')
         || ', admin ' || adm || ') and should not, or not so'
  FROM (SELECT * FROM member_have EXCEPT SELECT * FROM member_want) x
  UNION ALL
  SELECT 'FAIL membership: ' || m || ' does not hold ' || r || ' as it should'
  FROM (SELECT * FROM member_want EXCEPT SELECT * FROM member_have) x
  -- 12. method changes are audited by the database: the sync triggers run app.sync_second_step(), whose body writes both kinds
  UNION ALL
  SELECT 'FAIL trigger ' || name || ' on ' || tbl || ': does not run app.sync_second_step()'
  FROM sync_trig JOIN pg_trigger g ON g.tgrelid = to_regclass(tbl) AND g.tgname = name AND NOT g.tgisinternal
  WHERE g.tgfoid IS DISTINCT FROM to_regprocedure('app.sync_second_step()')
  UNION ALL
  SELECT 'FAIL function app.sync_second_step(): its body does not write ' || k
  FROM unnest(ARRAY['second_step.method_added', 'second_step.method_removed']) k
  WHERE to_regprocedure('app.sync_second_step()') IS NOT NULL
    AND position(k IN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('app.sync_second_step()'))) = 0
  -- 12b. the no-truncate triggers are BEFORE TRUNCATE, statement-level (tgtype 34 = BEFORE 2 + TRUNCATE 32, no row bit) and run app.refuse_truncate()
  UNION ALL
  SELECT 'FAIL trigger ' || name || ' on ' || tbl || ': not BEFORE TRUNCATE FOR EACH STATEMENT running app.refuse_truncate()'
  FROM (VALUES ('public.two_factor', 'two_factor_no_truncate'), ('public.passkey', 'passkey_no_truncate')) t(tbl, name)
  JOIN pg_trigger g ON g.tgrelid = to_regclass(tbl) AND g.tgname = name AND NOT g.tgisinternal
  WHERE g.tgtype <> 34 OR g.tgfoid IS DISTINCT FROM to_regprocedure('app.refuse_truncate()')
  -- 13. complete_step_up: owner poly_govern, SECURITY DEFINER, EXECUTE poly_auth only; no login role writes recent_auth_at itself
  UNION ALL
  SELECT 'FAIL function app.complete_step_up(text,uuid,bigint): missing' WHERE to_regprocedure('app.complete_step_up(text,uuid,bigint)') IS NULL
  UNION ALL
  SELECT 'FAIL function app.complete_step_up(text,uuid,bigint): owner is ' || pg_get_userbyid(p.proowner) || ', not poly_govern'
  FROM pg_proc p WHERE p.oid = to_regprocedure('app.complete_step_up(text,uuid,bigint)') AND pg_get_userbyid(p.proowner) <> 'poly_govern'
  UNION ALL
  SELECT 'FAIL function app.complete_step_up(text,uuid,bigint): not SECURITY DEFINER'
  FROM pg_proc p WHERE p.oid = to_regprocedure('app.complete_step_up(text,uuid,bigint)') AND NOT p.prosecdef
  UNION ALL
  SELECT 'FAIL function app.complete_step_up(text,uuid,bigint): ' || r || ' can execute it'
  FROM logins WHERE to_regprocedure('app.complete_step_up(text,uuid,bigint)') IS NOT NULL AND r <> 'poly_auth'
    AND has_function_privilege(r, to_regprocedure('app.complete_step_up(text,uuid,bigint)'), 'EXECUTE')
  UNION ALL
  SELECT 'FAIL function app.complete_step_up(text,uuid,bigint): poly_auth cannot execute it'
  WHERE to_regprocedure('app.complete_step_up(text,uuid,bigint)') IS NOT NULL
    AND NOT has_function_privilege('poly_auth', to_regprocedure('app.complete_step_up(text,uuid,bigint)'), 'EXECUTE')
  UNION ALL
  SELECT 'FAIL public.session.recent_auth_at: ' || r || ' holds UPDATE' FROM logins
  WHERE has_column_privilege(r, 'public.session', 'recent_auth_at', 'UPDATE')
  -- 14. the step-up trigger on the pending row is a deferred constraint trigger (raises at commit, not at the statement)
  UNION ALL
  SELECT 'FAIL trigger step_up_pending_resolved on app.step_up_pending: not DEFERRABLE INITIALLY DEFERRED'
  FROM pg_trigger g WHERE g.tgrelid = to_regclass('app.step_up_pending') AND g.tgname = 'step_up_pending_resolved'
    AND NOT g.tgisinternal AND NOT (g.tgdeferrable AND g.tginitdeferred)
  -- 10. no login role can delete a user
  UNION ALL
  SELECT 'FAIL public."user": ' || r || ' holds DELETE' FROM logins WHERE has_table_privilege(r, 'public."user"', 'DELETE')
  -- 15. (POLY-137) the hold and the outbox: lines 1 and 5 cover their existence, row-level security and every write privilege; no runtime role reads either
  UNION ALL
  SELECT 'FAIL ' || t || ': ' || r || ' holds SELECT'
  FROM tbls_read CROSS JOIN runtime WHERE to_regclass(t) IS NOT NULL AND has_any_column_privilege(r, to_regclass(t), 'SELECT')
  -- 15b. (POLY-194, POLY-204 G5, SC1) the request queue: a runtime role reads at most its five columns (poly_app's, never who asked or the id),
  -- and writes nothing; only poly_authz's definers write it
  UNION ALL
  SELECT 'FAIL app.connection_request.' || a.attname || ': ' || r || ' holds SELECT'
  FROM runtime CROSS JOIN pg_attribute a
  WHERE a.attrelid = to_regclass('app.connection_request') AND a.attnum > 0 AND NOT a.attisdropped
    AND a.attname NOT IN ('entity_id', 'connection_id', 'kind', 'requested_at', 'done_at')
    AND has_column_privilege(r, a.attrelid, a.attnum, 'SELECT')
  UNION ALL
  SELECT 'FAIL app.connection_request: ' || r || ' holds ' || p
  FROM runtime CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) v(p)
  WHERE to_regclass('app.connection_request') IS NOT NULL
    AND (has_table_privilege(r, to_regclass('app.connection_request'), p)
         OR (p IN ('INSERT', 'UPDATE') AND has_any_column_privilege(r, to_regclass('app.connection_request'), p)))
  -- 16. and 20. the guards run the right function, and the two method-hold triggers are BEFORE UPDATE OF the named columns
  UNION ALL
  SELECT 'FAIL trigger ' || name || ' on ' || tbl || ': does not run ' || fn
  FROM trig_fn JOIN pg_trigger g ON g.tgrelid = to_regclass(tbl) AND g.tgname = name AND NOT g.tgisinternal
  WHERE g.tgfoid IS DISTINCT FROM to_regprocedure(fn)
  UNION ALL
  SELECT 'FAIL trigger ' || name || ' on ' || tbl || ': not ' || frag
  FROM trig_def JOIN pg_trigger g ON g.tgrelid = to_regclass(tbl) AND g.tgname = name AND NOT g.tgisinternal
  WHERE position(frag IN pg_get_triggerdef(g.oid)) = 0
  -- 17. the bodies name the hold and the outbox (a tripwire, see body_chk)
  UNION ALL
  SELECT 'FAIL function ' || sig || ': its body does not mention ' || needle
  FROM body_chk WHERE to_regprocedure(sig) IS NOT NULL
    AND position(needle IN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure(sig))) = 0
  -- 18. the listed definers: owner, SECURITY DEFINER, executable by exactly the listed login role
  UNION ALL
  SELECT 'FAIL function ' || sig || ': missing' FROM def137 WHERE to_regprocedure(sig) IS NULL
  UNION ALL
  SELECT 'FAIL function ' || sig || ': owner is ' || pg_get_userbyid(p.proowner) || ', not ' || owner
  FROM def137 JOIN pg_proc p ON p.oid = to_regprocedure(sig) WHERE pg_get_userbyid(p.proowner) <> owner
  UNION ALL
  SELECT 'FAIL function ' || sig || ': not SECURITY DEFINER'
  FROM def137 JOIN pg_proc p ON p.oid = to_regprocedure(sig) WHERE NOT p.prosecdef
  UNION ALL
  SELECT 'FAIL function ' || sig || ': ' || r || ' can execute it'
  FROM def137 CROSS JOIN logins WHERE to_regprocedure(sig) IS NOT NULL AND r IS DISTINCT FROM exec
    AND has_function_privilege(r, to_regprocedure(sig), 'EXECUTE')
  UNION ALL
  SELECT 'FAIL function ' || sig || ': ' || exec || ' cannot execute it'
  FROM def137 WHERE exec IS NOT NULL AND to_regprocedure(sig) IS NOT NULL AND NOT has_function_privilege(exec, to_regprocedure(sig), 'EXECUTE')
  -- 19. no notice has waited over an hour. The gate runs at INFRA 7.1 step 16 and when the operator reruns it: this is not a standing monitor.
  -- The standing control is the hold itself: an unsent notice keeps its method off (an undeliverable notice is a runbook case).
  UNION ALL
  SELECT 'FAIL mail: ' || n || ' notices unsent for over an hour' FROM cnt WHERE k = 'mail_unsent' AND n > 0
  -- 21. the runtime roles' transaction timeouts (roles.sql; POLY-190 C6)
  UNION ALL
  SELECT 'FAIL role ' || w.role || ': ' || w.setting || ' is not ' || w.v
  FROM (VALUES ('poly_app', 'idle_in_transaction_session_timeout', '30s'), ('poly_app', 'lock_timeout', '5s'),
               ('poly_worker', 'idle_in_transaction_session_timeout', '60s'), ('poly_worker', 'lock_timeout', '5s'),
               ('poly_operator', 'idle_in_transaction_session_timeout', '60s'), ('poly_operator', 'lock_timeout', '5s'),
               ('poly_auth', 'idle_in_transaction_session_timeout', '15s'), ('poly_auth', 'lock_timeout', '5s')) w(role, setting, v)
  WHERE NOT EXISTS (SELECT 1 FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
                    WHERE r.rolname = w.role AND s.setdatabase = 0 AND (w.setting || '=' || w.v) = ANY (s.setconfig))
  -- 22-24. a missed purge shows as rows past their purge age
  UNION ALL
  SELECT 'FAIL purge: app.tx_identity holds ' || 'rows older than 6 hours' FROM cnt WHERE k = 'tx_identity' AND n > 0
  UNION ALL
  SELECT 'FAIL purge: app.sign_in_record holds ' || 'rows older than 401 days' FROM cnt WHERE k = 'sign_in_record' AND n > 0
  UNION ALL
  SELECT 'FAIL purge: app.mail_outbox holds ' || 'sent rows older than 31 days' FROM cnt WHERE k = 'mail_sent_old' AND n > 0
  -- 27. (POLY-190 C10) every trigger of backup/always-triggers.txt exists and is ENABLE ALWAYS (tgenabled A). gate-check.sh passes the list as
  -- :always_triggers, space-joined; run without it, this script is a psql error, so the gate fails closed.
  UNION ALL
  SELECT 'FAIL trigger ' || v.name || ' on ' || v.tbl || ': ' ||
         CASE WHEN g.oid IS NULL THEN 'missing' ELSE 'tgenabled = ' || g.tgenabled::text || ', not A' END
  FROM (SELECT split_part(e, ':', 1) AS tbl, split_part(e, ':', 2) AS name FROM string_to_table(:'always_triggers', ' ') e) v
  LEFT JOIN pg_trigger g ON g.tgrelid = to_regclass(v.tbl) AND g.tgname = v.name AND NOT g.tgisinternal
  WHERE g.oid IS NULL OR g.tgenabled <> 'A'
  -- 30. (POLY-190 seceng S11b) a short list is caught too: a trigger on a ledger table that the list does not name must still be ENABLE ALWAYS
  UNION ALL
  SELECT 'FAIL trigger ' || g.tgname || ' on ' || n.nspname || '.' || c.relname || ': not on the list, tgenabled = ' || g.tgenabled::text || ', not A'
  FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT g.tgisinternal AND g.tgenabled <> 'A' AND n.nspname = 'public'
    AND c.relname IN ('journal_entry', 'journal_line', 'ledger_account', 'entity_journal_counter', 'journal_chain', 'journal_entry_original')
    AND (n.nspname || '.' || c.relname || ':' || g.tgname) <> ALL (string_to_array(:'always_triggers', ' '))
  -- 28. (POLY-220) the guard is a SECURITY INVOKER function owned by poly_owner
  UNION ALL
  SELECT 'FAIL function app.guard_feed_range(): ' || CASE WHEN p.prosecdef THEN 'is SECURITY DEFINER' ELSE 'owner is ' || pg_get_userbyid(p.proowner) || ', not poly_owner' END
  FROM pg_proc p WHERE p.oid = to_regprocedure('app.guard_feed_range()') AND (p.prosecdef OR pg_get_userbyid(p.proowner) <> 'poly_owner')
  UNION ALL
  SELECT 'FAIL function app.guard_feed_range(): missing' WHERE to_regprocedure('app.guard_feed_range()') IS NULL
  -- 29. (POLY-220) public.custodial_feed_range: poly_app holds SELECT and nothing else; no other login role holds any privilege on it
  UNION ALL
  SELECT 'FAIL public.custodial_feed_range: ' || r || ' holds ' || p
  FROM logins CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES', 'DELETE', 'TRUNCATE', 'TRIGGER']) p
  WHERE to_regclass('public.custodial_feed_range') IS NOT NULL
    AND CASE WHEN p IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') THEN has_any_column_privilege(r, to_regclass('public.custodial_feed_range'), p)
             ELSE has_table_privilege(r, to_regclass('public.custodial_feed_range'), p) END
    AND NOT (r = 'poly_app' AND p = 'SELECT') AND r <> 'poly_backup'
  -- 26. (POLY-220 seceng 7.3) no custodial account has two open feed ranges or two that overlap
  UNION ALL
  SELECT 'FAIL feeds: ' || n || ' custodial accounts have overlapping or two open feed ranges' FROM cnt WHERE k = 'feed_overlap' AND n > 0
  -- 25. (POLY-169 seceng A1.1) app.reset_pending(): EXECUTE belongs to its owner and poly_authz, which calls it, and to nothing else
  UNION ALL
  SELECT 'FAIL function app.reset_pending(): poly_authz cannot execute it'
  WHERE to_regprocedure('app.reset_pending()') IS NOT NULL
    AND NOT has_function_privilege('poly_authz', to_regprocedure('app.reset_pending()'), 'EXECUTE')
  UNION ALL
  SELECT 'FAIL function app.reset_pending(): EXECUTE is granted to ' || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END
  FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  WHERE p.oid = to_regprocedure('app.reset_pending()') AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
    AND a.grantee IS DISTINCT FROM (SELECT r.oid FROM pg_roles r WHERE r.rolname = 'poly_authz')
)
SELECT line FROM f
UNION ALL SELECT 'gate: pass' WHERE NOT EXISTS (SELECT 1 FROM f);
