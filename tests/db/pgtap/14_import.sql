-- POLY-64c, K34 (security-conditions.md F2): every policy that applies to poly_worker, on a table in public or app, scopes by app.job_entity_id().
-- "Applies to" is roles containing poly_worker or PUBLIC. A policy with a qual needs the call in the qual; one with a with_check, in the check;
-- the one fixed exception is tx_identity_own (entity_type_select is not an exception: RC11 revokes entity_type from the worker, so the policy is TO poly_app and
-- the pin reports it if it is ever re-targeted at the worker without the job scope). One transaction, rolled back. The pin is shown red on the
-- ruled plant: a policy TO poly_worker USING (entity_id = any(app.visible_entities())).
BEGIN;
SELECT no_plan();

CREATE FUNCTION pg_temp.k34_offenders() RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', ' ORDER BY schemaname, tablename, policyname), '')
  FROM pg_policies
  WHERE schemaname IN ('public', 'app')
    AND ('poly_worker' = ANY (roles) OR 'public' = ANY (roles))
    AND policyname <> 'tx_identity_own'
    AND (qual IS NOT NULL OR with_check IS NOT NULL)
    AND (  (qual IS NOT NULL AND qual NOT LIKE '%job_entity_id()%')
        OR (with_check IS NOT NULL AND with_check NOT LIKE '%job_entity_id()%'))
$$;
CREATE FUNCTION pg_temp.k34_workers() RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM pg_policies WHERE schemaname IN ('public', 'app') AND ('poly_worker' = ANY (roles) OR 'public' = ANY (roles))
$$;

-- positive control: the pin looks at real policies. After 0038 the worker has policies on the import tables; a pin over zero rows proves nothing.
SELECT cmp_ok(pg_temp.k34_workers(), '>=', 6, 'K34 control: at least six policies apply to poly_worker (the five import tables and the marker table)');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE tablename = 'provider_connection' AND 'poly_worker' = ANY (roles)), 1, 'K34 control: provider_connection has a worker policy (K13)');
SELECT is(pg_temp.k34_offenders(), '', 'K34: every policy that applies to poly_worker calls app.job_entity_id() in its qual and its check (mutation: a worker policy by visible_entities, or one left TO poly_app, poly_worker)');

-- K14: the five policies that were TO poly_app, poly_worker no longer name poly_worker.
SELECT is((SELECT count(*)::int FROM pg_policies WHERE tablename IN ('entity', 'membership', 'invitation', 'audit_event', 'notification') AND 'poly_worker' = ANY (roles)), 0,
  'K14: no policy on entity, membership, invitation, audit_event or notification applies to poly_worker (mutation: the TO list keeps poly_worker)');

-- The planted policy: the pin must go red on it, and on a policy that calls the function only in its qual while the check is open.
CREATE POLICY k34_plant ON public.custodial_account AS PERMISSIVE FOR SELECT TO poly_worker USING (entity_id = ANY (app.visible_entities()));
SELECT matches(pg_temp.k34_offenders(), 'custodial_account:k34_plant', 'K34 shown red: the planted visible_entities() policy is reported');
DROP POLICY k34_plant ON public.custodial_account;
SELECT is(pg_temp.k34_offenders(), '', 'K34: after the plant is dropped the pin is green again');

CREATE POLICY k34_plant2 ON public.custodial_account AS PERMISSIVE FOR ALL TO poly_worker USING (entity_id = app.job_entity_id()) WITH CHECK (true);
SELECT matches(pg_temp.k34_offenders(), 'custodial_account:k34_plant2', 'K34 shown red: a policy whose WITH CHECK does not scope is reported');
DROP POLICY k34_plant2 ON public.custodial_account;

CREATE POLICY k34_plant3 ON public.custodial_account AS PERMISSIVE FOR SELECT TO PUBLIC USING (true);
SELECT matches(pg_temp.k34_offenders(), 'custodial_account:k34_plant3', 'K34 shown red: a PUBLIC policy reaches the worker and is reported');
DROP POLICY k34_plant3 ON public.custodial_account;

-- security-review.md K34 with RC11 (the architect's finding, confirmed by the lead): entity_type_select is not exempt. It is TO poly_app today, so the pin is green; re-targeted at the worker
-- without the job scope, the pin reports it.
SELECT is((SELECT roles::text FROM pg_policies WHERE tablename = 'entity_type' AND policyname = 'entity_type_select'), '{poly_app}', 'K34: entity_type_select is TO poly_app only (RC11: the worker holds nothing on entity_type)');
ALTER POLICY entity_type_select ON public.entity_type TO poly_worker;
SELECT matches(pg_temp.k34_offenders(), 'entity_type:entity_type_select', 'K34 shown red: entity_type_select re-targeted at poly_worker without the job scope is reported (not an exception)');
ALTER POLICY entity_type_select ON public.entity_type TO poly_app;
SELECT is(pg_temp.k34_offenders(), '', 'K34: with entity_type_select back on poly_app the pin is green again');

SELECT * FROM finish();
ROLLBACK;
