-- POLY-88 (ruling @ f353842c R1, addendum A2 item 1; seceng S1, S7, O7): the definers refuse a null token, app.invitation_live, and the
-- link/unlink notice trigger. One transaction, rolled back. Same harness as 05, except a refusal here returns 'ERR:<sqlstate> <message>', so a
-- refusal for another reason (a missing grant, a missing row) does not count. Each message names the mutation that turns it red.
BEGIN;
SELECT no_plan();

CREATE FUNCTION pg_temp.set_id(uid text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id();
  IF uid <> '' THEN INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), uid::uuid, NULL, 'session'); END IF;
END $$;
CREATE FUNCTION pg_temp.sx(q text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE q; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN 'ERR:' || SQLSTATE || ' ' || SQLERRM; END $$;
CREATE FUNCTION pg_temp.run_as(role text, uid text, q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM pg_temp.set_id(uid);
  EXECUTE format('SET LOCAL ROLE %I', role);
  EXECUTE q INTO r;
  RESET ROLE;
  PERFORM pg_temp.set_id('');
  RETURN coalesce(r, '');
EXCEPTION WHEN OTHERS THEN RETURN 'ERR:' || SQLSTATE || ' ' || SQLERRM;
END $$;
CREATE FUNCTION pg_temp.claim(tok text, email text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as('poly_auth', '', format('SELECT app.claim_invitations(%s, %L)::text', CASE WHEN tok IS NULL THEN 'NULL::bytea' ELSE format('sha256(%L::bytea)', tok) END, email))$$;
CREATE FUNCTION pg_temp.accept(uid text, tok text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as('poly_auth', uid, format('SELECT app.accept_invitations(%s)::text', CASE WHEN tok IS NULL THEN 'NULL::bytea' ELSE format('sha256(%L::bytea)', tok) END))$$;
CREATE FUNCTION pg_temp.claimed(tok text) RETURNS int LANGUAGE sql AS $$SELECT count(*)::int FROM public.invitation WHERE token_hash = sha256(tok::bytea) AND claimed_at IS NOT NULL$$;
-- a new user as the sign-up makes one: verified, stamped with this transaction
CREATE FUNCTION pg_temp.new_user(uid text, email text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.sx(format($q$INSERT INTO public."user" (id, name, email, email_verified) VALUES (%L, 'N', %L, true);
    UPDATE public."user" SET signup_txid = pg_current_xact_id()::text::bigint WHERE id = %L$q$, uid, email, uid))$$;

-- ---------------------------------------------------------------- S7: the bootstrap row, on an empty instance (first: no other user exists)
SELECT is((SELECT count(*)::int FROM public."user"), 0, 'precondition: the instance has no user');
SELECT is(pg_temp.sx($f$INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via)
  VALUES ('boot@qa.test', 'viewer', sha256('boot'::bytea), now() + interval '1 day', 'bootstrap')$f$), 'ok', 'fixture: a bootstrap invitation');
SELECT is(pg_temp.claim(NULL, 'boot@qa.test'), 'ERR:42501 invitation_required', 'S1/S7: a null token does not claim the bootstrap row (mutation: the $1 IS NULL branch restored in claim_invitations)');
SELECT is(pg_temp.claim('boot', 'boot@qa.test'), '', 'S7 control: the same row is claimed with its token (mutation: every claim refused)');
SELECT is(pg_temp.new_user('00000000-0000-4000-8000-00000000c001', 'boot@qa.test'), 'ok', 'fixture: the first user');
SELECT is(pg_temp.accept('00000000-0000-4000-8000-00000000c001', NULL), 'ERR:42501 invitation_required', 'S1/S7: accept refuses a null token for the verified first user (mutation: the $1 IS NULL branch restored in accept_invitations)');
SELECT is(pg_temp.claimed('boot'), 0, 'S1/S7: and leaves the bootstrap row unclaimed');
SELECT is(pg_temp.accept('00000000-0000-4000-8000-00000000c001', 'boot'), '', 'S7 control: the first user is seated with the token');
SELECT is(pg_temp.claimed('boot'), 1, 'S7 control: the bootstrap row is claimed');

-- ---------------------------------------------------------------- S1: viewer, manager, owner and operator rows
SELECT is(pg_temp.sx($f$
  INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0f0', 'Owner', 'owner12@qa.test', true);
  INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '00000000-0000-4000-8000-00000000c0f0', true);
  UPDATE public."user" SET two_factor_enabled = true WHERE id = '00000000-0000-4000-8000-00000000c0f0';
  SELECT pg_temp.set_id('00000000-0000-4000-8000-00000000c0f0');
  INSERT INTO public.entity (id, type_id, name, tax_classification) VALUES ('00000000-0000-4000-8000-00000000c0e1',
    (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'qa-E12', 'business_pass_through');
  SELECT pg_temp.set_id('');
  INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at)
    SELECT '00000000-0000-4000-8000-00000000c0e1', r || '@qa.test', r, '00000000-0000-4000-8000-00000000c0f0', sha256(r::bytea), now() + interval '1 day'
      FROM unnest(ARRAY['viewer', 'manager', 'owner']) r;
  INSERT INTO public.invitation (email, role, token_hash, expires_at, issued_via) VALUES ('operator@qa.test', 'viewer', sha256('operator'::bytea), now() + interval '1 day', 'operator');
$f$), 'ok', 'fixtures: an owner, an entity, viewer/manager/owner invitations and an operator invitation');

CREATE TEMP TABLE kinds (k text, uid text) ON COMMIT DROP;
INSERT INTO kinds VALUES ('viewer', '00000000-0000-4000-8000-00000000c002'), ('manager', '00000000-0000-4000-8000-00000000c003'),
  ('owner', '00000000-0000-4000-8000-00000000c004'), ('operator', '00000000-0000-4000-8000-00000000c005');
SELECT is(pg_temp.claim(NULL, k || '@qa.test'), 'ERR:42501 invitation_required', 'S1: a null token claims no ' || k || ' row (mutation: the $1 IS NULL branch restored in claim_invitations)') FROM kinds ORDER BY k;
SELECT is(pg_temp.claim(k, k || '@qa.test'), '', 'S1 control: the ' || k || ' row is claimed with its token') FROM kinds ORDER BY k;
SELECT is(pg_temp.claim(k, 'other-' || k || '@qa.test'), 'ERR:42501 invitation_required', 'S2: the ' || k || ' token with another address claims nothing (mutation: the email match dropped)') FROM kinds ORDER BY k;
SELECT is(pg_temp.new_user(uid, k || '@qa.test'), 'ok', 'fixture: the new ' || k || ' invitee') FROM kinds ORDER BY k;
SELECT is(pg_temp.accept(uid, NULL), 'ERR:42501 invitation_required', 'S1: accept refuses a null token for the verified ' || k || ' invitee (mutation: the $1 IS NULL branch restored in accept_invitations)') FROM kinds ORDER BY k;
SELECT is(pg_temp.claimed(k), 0, 'S1: no claimed ' || k || ' row after the refusals') FROM kinds ORDER BY k;
SELECT ok(pg_temp.accept(uid, k) !~ '^ERR', 'S1 control: accept with the token succeeds for the ' || k || ' invitee') FROM kinds ORDER BY k;
SELECT is(pg_temp.claimed(k), 1, 'S1 control: the ' || k || ' row is claimed') FROM kinds ORDER BY k;

-- ---------------------------------------------------------------- A2.1: app.invitation_live
SELECT is(pg_temp.sx($f$
  INSERT INTO public.invitation (email, role, token_hash, expires_at) VALUES
    ('live@qa.test', 'viewer', sha256('live'::bytea), now() + interval '1 day'),
    ('expired@qa.test', 'viewer', sha256('expired'::bytea), now() - interval '1 minute'),
    ('revoked@qa.test', 'viewer', sha256('revoked'::bytea), now() + interval '1 day');
  UPDATE public.invitation SET revoked_at = now(), revoked_reason = 'withdrawn' WHERE token_hash = sha256('revoked'::bytea);
$f$), 'ok', 'fixtures: a live, an expired and a revoked invitation');
CREATE FUNCTION pg_temp.live(role text, arg text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as(role, '', 'SELECT app.invitation_live(' || arg || ')::text')$$;
SELECT is(pg_temp.live('poly_auth', $a$sha256('live'::bytea)$a$), 'true', 'live: true for an unclaimed, unrevoked, unexpired row (mutation: the body returns false)');
SELECT is(pg_temp.live('poly_auth', $a$sha256('viewer'::bytea)$a$), 'false', 'live: false for a claimed row (mutation: the body returns true, or claimed_at is not read)');
SELECT is(pg_temp.live('poly_auth', $a$sha256('revoked'::bytea)$a$), 'false', 'live: false for a revoked row (mutation: the body returns true, or revoked_at is not read)');
SELECT is(pg_temp.live('poly_auth', $a$sha256('expired'::bytea)$a$), 'false', 'live: false for an expired row (mutation: the body returns true, or expires_at is not read)');
SELECT is(pg_temp.live('poly_auth', $a$sha256('nothing'::bytea)$a$), 'false', 'live: false for an unknown hash (mutation: the body returns true)');
SELECT is(pg_temp.live('poly_auth', 'NULL::bytea'), 'false', 'live: false, not an error, for null (mutation: the body returns true or raises)');
SELECT matches(pg_temp.live(r, $a$sha256('live'::bytea)$a$), '^ERR:42501 ', 'live: ' || r || ' is refused EXECUTE (mutation: GRANT to ' || r || ' or PUBLIC)')
  FROM unnest(ARRAY['poly_app', 'poly_operator', 'poly_worker']) r;
SELECT is((SELECT array_agg(CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END ORDER BY 1) FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'invitation_live' AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner),
  ARRAY['poly_auth'], 'live: EXECUTE goes to poly_auth alone, PUBLIC revoked (mutation: the REVOKE is missing)');
SELECT is((SELECT pg_get_userbyid(proowner) || ' ' || provolatile::text || ' ' || prosecdef::text || ' ' || array_to_string(proconfig, ',') || ' ' || pg_get_function_result(oid) || ' (' || pg_get_function_identity_arguments(oid) || ')'
    FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'invitation_live'),
  'poly_govern s true search_path="" boolean (bytea)', 'live: owner poly_govern, STABLE, SECURITY DEFINER, empty search_path, returns a boolean, takes only the hash (mutation: any of these differs)');

-- ---------------------------------------------------------------- O7: a link and an unlink are each noticed by the database
SELECT is(pg_temp.sx($f$INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0a1', 'L', 'linker@qa.test', true)$f$), 'ok', 'fixture: an existing user (no sign-up stamp)');
CREATE FUNCTION pg_temp.notices(uid text) RETURNS text LANGUAGE sql AS
  $$SELECT coalesce(string_agg(kind || ' ' || to_address, ',' ORDER BY kind), '') || ' audit=' || (SELECT count(*) FROM public.audit_event WHERE subject_user_id = uid::uuid) FROM app.mail_outbox WHERE user_id = uid::uuid$$;
CREATE FUNCTION pg_temp.add_account(uid text, provider text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as('poly_auth', '', format($q$WITH i AS (INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('provider-subject-77', %L, %L, now()) RETURNING 1) SELECT count(*)::text FROM i$q$, provider, uid))$$;
CREATE FUNCTION pg_temp.drop_account(uid text, provider text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as('poly_auth', '', format($q$WITH i AS (DELETE FROM public.account WHERE user_id = %L AND provider_id = %L RETURNING 1) SELECT count(*)::text FROM i$q$, uid, provider))$$;

SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a1'), ' audit=0', 'O7 precondition: no notice and no audit row');
SELECT is(pg_temp.add_account('00000000-0000-4000-8000-00000000c0a1', 'google'), '1', 'O7: a direct poly_auth insert of a google account');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a1'), 'provider_linked linker@qa.test audit=1',
  'O7: it writes one provider_linked outbox row to the account''s address and one audit row, in the same transaction (mutation: the trigger is absent; the service sends the notice instead)');
SELECT matches((SELECT payload::text FROM app.mail_outbox WHERE user_id = '00000000-0000-4000-8000-00000000c0a1' AND kind = 'provider_linked'), '[Gg]oogle', 'O7: the notice names the provider (mutation: no provider in the payload)');
SELECT doesnt_match((SELECT payload::text FROM app.mail_outbox WHERE user_id = '00000000-0000-4000-8000-00000000c0a1' AND kind = 'provider_linked')
  || (SELECT coalesce(string_agg(payload::text, ''), '') FROM public.audit_event WHERE subject_user_id = '00000000-0000-4000-8000-00000000c0a1'), '@|provider-subject-77', 'O7: neither row carries a provider address or subject (mutation: the account row is copied into the payload)');
SELECT is(pg_temp.drop_account('00000000-0000-4000-8000-00000000c0a1', 'google'), '1', 'O7: a direct poly_auth delete');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a1'), 'provider_linked linker@qa.test,provider_unlinked linker@qa.test audit=2',
  'O7: it writes one provider_unlinked row and one more audit row (mutation: the trigger fires on INSERT only)');

SELECT is(pg_temp.sx($f$INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0a2', 'C', 'cred@qa.test', true)$f$), 'ok', 'fixture: another existing user');
SELECT is(pg_temp.add_account('00000000-0000-4000-8000-00000000c0a2', 'credential'), '1', 'O7: a credential account');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a2'), ' audit=0', 'O7: a credential account is no link: no notice, no audit row (mutation: the provider filter is missing)');
SELECT is(pg_temp.add_account('00000000-0000-4000-8000-00000000c0a2', 'github'), '1', 'O7 control: a github link on the same user');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a2'), 'provider_linked cred@qa.test audit=1', 'O7 control: is noticed (mutation: google only)');

SELECT is(pg_temp.new_user('00000000-0000-4000-8000-00000000c0a3', 'fresh@qa.test'), 'ok', 'fixture: a user created by this transaction');
SELECT is(pg_temp.add_account('00000000-0000-4000-8000-00000000c0a3', 'google'), '1', 'O7: the sign-up''s first account row');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a3'), ' audit=0', 'O7: a sign-up is not a link: no notice, no audit row (mutation: signup_txid is not read)');

-- ---------------------------------------------------------------- seceng V1: an account row never moves (no attach without an insert, so without a notice)
SELECT is(pg_temp.sx($f$
  INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0e8', 'A', 'moving@qa.test', true), ('00000000-0000-4000-8000-00000000c0e9', 'V', 'victim@qa.test', true);
  INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('subject-move-1', 'google', '00000000-0000-4000-8000-00000000c0e8', now());
$f$), 'ok', 'fixture: an account and another user to move it to');
CREATE FUNCTION pg_temp.upd(set_clause text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.run_as('poly_auth', '', format($q$WITH u AS (UPDATE public.account SET %s WHERE user_id = '00000000-0000-4000-8000-00000000c0e8' RETURNING 1) SELECT count(*)::text FROM u$q$, set_clause))$$;
CREATE FUNCTION pg_temp.moved_row() RETURNS text LANGUAGE sql AS
  $$SELECT string_agg(user_id::text || ' ' || provider_id || ' ' || account_id, ',') FROM public.account WHERE account_id LIKE 'subject-move-%'$$;
SELECT is(pg_temp.upd(c), 'ERR:42501 an account''s user, provider and subject never change', 'V1: poly_auth cannot change ' || split_part(c, ' ', 1) || ' (mutation: the account_11_identity_fixed trigger is absent, or skips this column)')
  FROM unnest(ARRAY[$a$user_id = '00000000-0000-4000-8000-00000000c0e9'$a$, $a$provider_id = 'github'$a$, $a$account_id = 'subject-move-2'$a$]) c;
SELECT is(pg_temp.moved_row(), '00000000-0000-4000-8000-00000000c0e8 google subject-move-1', 'V1: and the row is unchanged');
SELECT is(pg_temp.upd($a$user_id = user_id, provider_id = provider_id, account_id = account_id, scope = 'openid', access_token = NULL, updated_at = now()$a$), '1',
  'V1 control: writing the same three values back, with another column, passes, as BetterAuth''s updates do (mutation: the trigger refuses every update of these columns)');
SELECT matches(pg_temp.sx($f$UPDATE public.account SET user_id = '00000000-0000-4000-8000-00000000c0e9' WHERE account_id = 'subject-move-1'$f$), '^ERR:42501 an account''s user, provider and subject never change$',
  'V1: no superuser exemption: a direct superuser move is refused too (mutation: the notice triggers'' superuser skip is copied here)');

-- seceng, "Three standing pins" item 1: the one skip is a superuser session with no SET ROLE (a fixture, a restore). The pg_temp.run_as above and
-- the SET ROLE here run in a superuser session, and both are noticed.
SELECT is(pg_temp.sx($f$INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0a4', 'R', 'restore@qa.test', true)$f$), 'ok', 'fixture: a user for the maintenance skip');
SELECT is(pg_temp.sx($f$INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('restore-1', 'google', '00000000-0000-4000-8000-00000000c0a4', now())$f$), 'ok', 'O7: a direct superuser insert');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a4'), ' audit=0', 'O7: writes no notice and no audit row, so a restore mails nobody (mutation: the superuser skip is removed)');
SELECT is(pg_temp.sx($f$SET LOCAL ROLE poly_auth; INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('restore-2', 'github', '00000000-0000-4000-8000-00000000c0a4', now()); RESET ROLE;$f$), 'ok', 'O7: the same insert after SET ROLE poly_auth');
SELECT is(pg_temp.notices('00000000-0000-4000-8000-00000000c0a4'), 'provider_linked restore@qa.test audit=1', 'O7: writes one of each (mutation: the skip tests the session user alone)');

-- ---------------------------------------------------------------- seceng @ 4f304ad6: app.fresh_sign_in(), a recent sign-in for a user with no second step
SELECT is(pg_temp.sx($f$
  INSERT INTO public."user" (id, name, email, email_verified) VALUES ('00000000-0000-4000-8000-00000000c0b1', 'F', 'fresh12@qa.test', true), ('00000000-0000-4000-8000-00000000c0b2', 'S', 'stepped12@qa.test', true);
  UPDATE public."user" SET second_step_at = now() WHERE id = '00000000-0000-4000-8000-00000000c0b2';
  WITH ins AS (INSERT INTO public.session (id, user_id, token, expires_at, created_at) VALUES
    ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000c0b1', 'tk12-young', now() + interval '1 day', now() - interval '1 minute'),
    ('00000000-0000-4000-8000-00000000d002', '00000000-0000-4000-8000-00000000c0b1', 'tk12-old', now() + interval '1 day', now() - interval '301 seconds'),
    ('00000000-0000-4000-8000-00000000d003', '00000000-0000-4000-8000-00000000c0b1', 'tk12-future', now() + interval '1 day', now() + interval '1 minute'),
    ('00000000-0000-4000-8000-00000000d004', '00000000-0000-4000-8000-00000000c0b2', 'tk12-stepped', now() + interval '1 day', now() - interval '1 minute') RETURNING id)
  INSERT INTO app.session_handle (session_id, handle_hash) SELECT id, sha256(convert_to(id::text, 'UTF8')) FROM ins;
$f$), 'ok', 'fixtures: sessions 1 minute old, 301 seconds old, from the future, and one of a user with a second step');
CREATE FUNCTION pg_temp.signed_in(uid text, sid text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id();
  IF uid <> '' THEN INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), uid::uuid, nullif(sid, '')::uuid, 'session'); END IF;
  SET LOCAL ROLE poly_auth;
  EXECUTE 'SELECT app.fresh_sign_in()::text' INTO r;
  RESET ROLE;
  DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id();
  RETURN r;
EXCEPTION WHEN OTHERS THEN RETURN 'ERR:' || SQLSTATE || ' ' || SQLERRM;
END $$;
SELECT is(pg_temp.signed_in('00000000-0000-4000-8000-00000000c0b1', '00000000-0000-4000-8000-00000000d001'), 'true', 'fresh: true for a user with no second step whose marker session is a minute old (mutation: the body returns false)');
SELECT is(pg_temp.signed_in('00000000-0000-4000-8000-00000000c0b1', '00000000-0000-4000-8000-00000000d002'), 'false', 'fresh: false after 300 seconds (mutation: the window is dropped or widened)');
SELECT is(pg_temp.signed_in('00000000-0000-4000-8000-00000000c0b1', '00000000-0000-4000-8000-00000000d003'), 'false', 'fresh: false for a created_at in the future (mutation: only the lower bound is checked)');
SELECT is(pg_temp.signed_in('00000000-0000-4000-8000-00000000c0b2', '00000000-0000-4000-8000-00000000d004'), 'false', 'fresh: false for a user with a second step, however new the session (mutation: second_step_at is not read)');
SELECT is(pg_temp.signed_in('00000000-0000-4000-8000-00000000c0b1', ''), 'false', 'fresh: false for a marker with no session, and no error (mutation: any session of the user counts)');
SELECT is(pg_temp.signed_in('', ''), 'false', 'fresh: false with no marker, and no error');
SELECT matches(pg_temp.run_as(r, '', 'SELECT app.fresh_sign_in()::text'), '^ERR:42501 ', 'fresh: ' || r || ' is refused EXECUTE (mutation: GRANT to ' || r || ' or PUBLIC)') FROM unnest(ARRAY['poly_app', 'poly_operator', 'poly_worker']) r;
SELECT is((SELECT pg_get_userbyid(proowner) || ' ' || provolatile::text || ' ' || prosecdef::text || ' ' || array_to_string(proconfig, ',') || ' ' || pg_get_function_result(oid)
    || ' ' || (SELECT string_agg(CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END, ',') FROM aclexplode(coalesce(proacl, acldefault('f', proowner))) a WHERE a.privilege_type = 'EXECUTE' AND a.grantee <> proowner)
    FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname = 'fresh_sign_in'),
  'poly_govern s true search_path="" boolean poly_auth', 'fresh: owner, STABLE, SECURITY DEFINER, empty search_path, boolean, EXECUTE poly_auth alone');

SELECT * FROM finish();
ROLLBACK;
