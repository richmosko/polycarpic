\set ON_ERROR_STOP on
CREATE SCHEMA app;
CREATE ROLE poly_owner NOLOGIN; CREATE ROLE poly_authz NOLOGIN; CREATE ROLE poly_app LOGIN PASSWORD 'x';
GRANT USAGE ON SCHEMA app TO poly_app, poly_authz;
CREATE TABLE membership (entity_id uuid, user_id uuid);
CREATE TABLE raw_transaction (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, batch_id uuid NOT NULL DEFAULT gen_random_uuid(), posted_date date NOT NULL, amount numeric(20,4) NOT NULL, payee text NOT NULL, memo text, status text NOT NULL, UNIQUE (entity_id,id),
  payee_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, payee)) STORED);
CREATE INDEX raw_transaction_batch_idx ON raw_transaction (entity_id, batch_id);
CREATE TABLE journal_entry (id uuid PRIMARY KEY, entity_id uuid NOT NULL, journal_number bigint NOT NULL, posting_date date NOT NULL, description text NOT NULL, UNIQUE(entity_id, journal_number), UNIQUE(entity_id,id),
  description_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description)) STORED);
CREATE TABLE journal_line (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_id uuid NOT NULL, entity_id uuid NOT NULL, account_id uuid NOT NULL, memo text,
  memo_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, memo)) STORED);
CREATE INDEX journal_line_account_idx ON journal_line (entity_id, account_id);
CREATE FUNCTION app.visible_entities() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT coalesce(array_agg(entity_id), '{}') FROM public.membership WHERE user_id = current_setting('app.uid')::uuid $$;
ALTER FUNCTION app.visible_entities() OWNER TO poly_authz; GRANT SELECT ON membership TO poly_authz; GRANT EXECUTE ON FUNCTION app.visible_entities() TO poly_app;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['raw_transaction','journal_entry','journal_line'] LOOP
  EXECUTE format('ALTER TABLE %I OWNER TO poly_owner', t); EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY sel ON %I FOR SELECT TO poly_app USING (entity_id = any (((select app.visible_entities()))::uuid[]))', t); EXECUTE format('GRANT SELECT ON %I TO poly_app', t); END LOOP; END $$;
-- the raw flip trigger as built (0040), on the generated column table
CREATE FUNCTION app.refuse_raw_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $fn$ BEGIN
  IF OLD.status = 'posted' THEN RETURN NEW; END IF;
  IF (pg_catalog.to_jsonb(NEW) - 'status') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status') OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'unposted' AND NEW.status = 'posted')) THEN
    RAISE EXCEPTION 'a raw transaction changes only from unposted to posted' USING ERRCODE = '42501'; END IF; RETURN NEW; END $fn$;
CREATE TRIGGER raw_10 BEFORE UPDATE ON raw_transaction FOR EACH ROW EXECUTE FUNCTION app.refuse_raw_change();
CREATE TABLE words AS SELECT i, (SELECT string_agg(chr(97 + floor(random()*26)::int), '') FROM generate_series(1, 3 + (i % 7))) || CASE WHEN i % 50 = 0 THEN 'co' ELSE '' END AS w FROM generate_series(1,4000) i;
INSERT INTO words VALUES (4001,'costco'),(4002,'comcast'),(4003,'coffee'),(4004,'bank'),(4005,'grocery'),(4006,'amazon'),(4007,'mktp'),(4008,'payroll');
CREATE TABLE payees AS SELECT p, (SELECT string_agg(w, ' ') FROM (SELECT w FROM words ORDER BY random() + p*0 LIMIT 1 + (p % 3)) x) AS name FROM generate_series(1,3000) p;
CREATE TABLE ents (i int, id uuid, n int);
-- observer: entity 0, Persona 1 ten years (4,532 rows)
INSERT INTO ents VALUES (0, gen_random_uuid(), 4532);
INSERT INTO membership SELECT id, '11111111-1111-1111-1111-111111111111' FROM ents WHERE i = 0;
-- load(i_from, i_to): rows interleaved by date across entities, as daily feeds write them
CREATE FUNCTION load(a int, b int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO raw_transaction (entity_id, posted_date, amount, payee, status)
  SELECT e.id, DATE '2016-12-17' + (g * 3652 / e.n), 1, (SELECT name FROM payees WHERE p = 1 + ((g * 7919 + e.i) % 3000)), CASE WHEN g % 300 = 0 THEN 'unposted' ELSE 'posted' END
    FROM ents e, generate_series(1, e.n) g WHERE e.i BETWEEN a AND b ORDER BY DATE '2016-12-17' + (g * 3652 / e.n), e.i;
  INSERT INTO journal_entry (id, entity_id, journal_number, posting_date, description)
  SELECT r.id, r.entity_id, row_number() OVER (PARTITION BY r.entity_id ORDER BY r.posted_date, r.id), r.posted_date, r.payee FROM raw_transaction r JOIN ents e ON e.id = r.entity_id
   WHERE e.i BETWEEN a AND b AND r.status = 'posted' ORDER BY r.posted_date;
  INSERT INTO journal_line (entry_id, entity_id, account_id, memo) SELECT j.id, j.entity_id, gen_random_uuid(), CASE WHEN random() < 0.08 THEN 'paid by card' END
    FROM journal_entry j JOIN ents e ON e.id = j.entity_id WHERE e.i BETWEEN a AND b ORDER BY j.posting_date;
  INSERT INTO journal_line (entry_id, entity_id, account_id, memo) SELECT j.id, j.entity_id, gen_random_uuid(), NULL
    FROM journal_entry j JOIN ents e ON e.id = j.entity_id WHERE e.i BETWEEN a AND b ORDER BY j.posting_date;
$$;
