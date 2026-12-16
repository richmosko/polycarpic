\set ON_ERROR_STOP on
CREATE SCHEMA app;
CREATE ROLE poly_owner NOLOGIN; CREATE ROLE poly_authz NOLOGIN; CREATE ROLE poly_app LOGIN PASSWORD 'x';
GRANT USAGE ON SCHEMA app TO poly_app, poly_authz;
CREATE TABLE membership (entity_id uuid, user_id uuid);
CREATE TABLE raw_transaction (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, posted_date date NOT NULL, amount numeric(20,4) NOT NULL, payee text NOT NULL, memo text, status text NOT NULL, UNIQUE (entity_id,id));
CREATE TABLE journal_entry (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, journal_number bigint NOT NULL, posting_date date NOT NULL, description text NOT NULL, UNIQUE(entity_id, journal_number), UNIQUE(entity_id,id));
CREATE TABLE journal_line (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_id uuid NOT NULL, entity_id uuid NOT NULL, account_id uuid NOT NULL, memo text);
CREATE INDEX journal_line_account_idx ON journal_line (entity_id, account_id);
CREATE FUNCTION app.visible_entities() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT coalesce(array_agg(entity_id), '{}') FROM public.membership WHERE user_id = current_setting('app.uid')::uuid $$;
ALTER FUNCTION app.visible_entities() OWNER TO poly_authz; GRANT SELECT ON membership TO poly_authz; GRANT EXECUTE ON FUNCTION app.visible_entities() TO poly_app;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['raw_transaction','journal_entry','journal_line'] LOOP
  EXECUTE format('ALTER TABLE %I OWNER TO poly_owner', t); EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY sel ON %I FOR SELECT TO poly_app USING (entity_id = any (((select app.visible_entities()))::uuid[]))', t); EXECUTE format('GRANT SELECT ON %I TO poly_app', t); END LOOP; END $$;
-- vocabulary: 3000 payees from a 4000-word list
CREATE TEMP TABLE words AS SELECT i, (SELECT string_agg(chr(97 + floor(random()*26)::int), '') FROM generate_series(1, 3 + (i % 7))) || CASE WHEN i % 50 = 0 THEN 'co' ELSE '' END AS w FROM generate_series(1,4000) i;
INSERT INTO words VALUES (4001,'costco'),(4002,'comcast'),(4003,'coffee'),(4004,'bank'),(4005,'grocery'),(4006,'amazon'),(4007,'mktp'),(4008,'payroll');
CREATE TEMP TABLE payees AS SELECT p, (SELECT string_agg(w, ' ') FROM (SELECT w FROM words ORDER BY random() + p*0 LIMIT 1 + (p % 3)) x) || CASE WHEN p % 10 = 0 THEN ' #' || p ELSE '' END AS name FROM generate_series(1,3000) p;
-- 10 entities of 60k rows each (10 years at 6,000 a year); the caller holds 3
CREATE TEMP TABLE ents AS SELECT i, gen_random_uuid() AS id FROM generate_series(1,10) i;
INSERT INTO membership SELECT id, '11111111-1111-1111-1111-111111111111' FROM ents WHERE i <= 3;
INSERT INTO raw_transaction (entity_id, posted_date, amount, payee, memo, status)
  SELECT e.id, DATE '2016-12-17' + (g % 3652), round((random()*400 - 300)::numeric, 2), (SELECT name FROM payees WHERE p = 1 + ((g * 7919 + e.i) % 3000)), CASE WHEN g % 15 = 0 THEN 'ref ' || g ELSE NULL END, CASE WHEN g % 300 = 0 THEN 'unposted' ELSE 'posted' END
  FROM ents e, generate_series(1,60000) g;
INSERT INTO journal_entry (id, entity_id, journal_number, posting_date, description)
  SELECT r.id, r.entity_id, row_number() OVER (PARTITION BY r.entity_id ORDER BY r.posted_date, r.id), r.posted_date, CASE WHEN random() < 0.1 THEN 'reimbursed coffee for team' ELSE r.payee END FROM raw_transaction r WHERE r.status = 'posted';
INSERT INTO journal_line (entry_id, entity_id, account_id, memo) SELECT id, entity_id, gen_random_uuid(), CASE WHEN random() < 0.08 THEN 'paid from the bank card by mistake' ELSE NULL END FROM journal_entry;
INSERT INTO journal_line (entry_id, entity_id, account_id, memo) SELECT id, entity_id, gen_random_uuid(), description FROM journal_entry;
ANALYZE;
SELECT (SELECT count(*) FROM raw_transaction) raws, (SELECT count(*) FROM journal_entry) entries, (SELECT count(*) FROM journal_line) lines, pg_size_pretty(pg_total_relation_size('raw_transaction')) raw_size;
SELECT proname, proleakproof FROM pg_proc WHERE proname IN ('ts_match_vq','texticlike','textlike','uuid_eq','tsvector_eq');
