\set ON_ERROR_STOP on
CREATE SCHEMA app;
DO $$ BEGIN CREATE ROLE poly_authz NOLOGIN; CREATE ROLE poly_owner NOLOGIN; CREATE ROLE poly_app LOGIN PASSWORD 'x'; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA app TO poly_app, poly_authz;
CREATE TABLE membership (entity_id uuid, user_id uuid);
CREATE TABLE raw_transaction (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, batch_id uuid NOT NULL DEFAULT gen_random_uuid(), posted_date date NOT NULL,
  amount numeric(20,4) NOT NULL, payee text NOT NULL, status text NOT NULL, UNIQUE (entity_id,id),
  payee_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, payee)) STORED);
CREATE INDEX raw_transaction_batch_idx ON raw_transaction (entity_id, batch_id);
CREATE INDEX raw_transaction_unposted_idx ON raw_transaction (entity_id, posted_date DESC) WHERE status = 'unposted';
CREATE TABLE journal_entry (id uuid PRIMARY KEY, entity_id uuid NOT NULL, journal_number bigint NOT NULL, posting_date date NOT NULL, description text NOT NULL,
  source_ref text, reverses_entry_id uuid UNIQUE, UNIQUE(entity_id, journal_number), UNIQUE(entity_id,id),
  description_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description)) STORED);
CREATE TABLE journal_line (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_id uuid NOT NULL, line_no int NOT NULL, entity_id uuid NOT NULL, account_id uuid NOT NULL,
  native_amount numeric(20,4) NOT NULL, base_amount numeric(20,4) NOT NULL, memo text, UNIQUE (entry_id, line_no),
  memo_search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, memo)) STORED);
CREATE INDEX journal_line_account_idx ON journal_line (entity_id, account_id);
CREATE TABLE draft (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, raw_transaction_id uuid NOT NULL UNIQUE, entry_id uuid, UNIQUE (entity_id, id));
CREATE FUNCTION app.visible_entities() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT coalesce(array_agg(entity_id), '{}') FROM public.membership WHERE user_id = current_setting('app.uid')::uuid $$;
ALTER FUNCTION app.visible_entities() OWNER TO poly_authz; GRANT SELECT ON membership TO poly_authz; GRANT EXECUTE ON FUNCTION app.visible_entities() TO poly_app;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['raw_transaction','journal_entry','journal_line','draft'] LOOP
  EXECUTE format('ALTER TABLE %I OWNER TO poly_owner', t); EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY sel ON %I FOR SELECT TO poly_app USING (entity_id = any (((select app.visible_entities()))::uuid[]))', t); EXECUTE format('GRANT SELECT ON %I TO poly_app', t); END LOOP; END $$;
CREATE TABLE words AS SELECT i, (SELECT string_agg(chr(97 + floor(random()*26)::int), '') FROM generate_series(1, 3 + (i % 7))) || CASE WHEN i % 50 = 0 THEN 'co' ELSE '' END AS w FROM generate_series(1,4000) i;
INSERT INTO words VALUES (4001,'costco'),(4002,'comcast'),(4003,'coffee'),(4004,'bank'),(4005,'grocery');
CREATE TABLE payees AS SELECT p, (SELECT string_agg(w, ' ') FROM (SELECT w FROM words ORDER BY random() + p*0 LIMIT 1 + (p % 3)) x) AS name FROM generate_series(1,3000) p;
CREATE TABLE ents (i int, id uuid, n int);
-- load(own, foreign): entity 0 (the caller's one seat) with `own` bank rows, 4 foreign entities sharing `foreign` rows; interleaved by date.
-- Each bank row: a draft; posted rows link an import entry with 2 lines; 1 in 50 entries is a hand entry instead; 1 in 300 rows stays unposted.
CREATE FUNCTION load(own int, frn int, mode text DEFAULT 'day') RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  INSERT INTO ents VALUES (0, gen_random_uuid(), own);
  INSERT INTO ents SELECT i, gen_random_uuid(), greatest(frn / 4, 1) FROM generate_series(1,4) i;
  INSERT INTO membership SELECT id, '11111111-1111-1111-1111-111111111111' FROM ents WHERE i = 0;
  INSERT INTO raw_transaction (entity_id, posted_date, amount, payee, status)
  SELECT e.id, DATE '2016-12-17' + (g::bigint * 3652 / e.n)::int, 1, (SELECT name FROM payees WHERE p = 1 + ((g * 7919 + e.i) % 3000)), CASE WHEN g % 300 = 0 THEN 'unposted' ELSE 'posted' END
    FROM ents e, generate_series(1, e.n) g ORDER BY CASE mode WHEN 'mixed' THEN random()::text WHEN 'batch30' THEN lpad(((DATE '2016-12-17' + (g::bigint * 3652 / e.n)::int - DATE '2016-12-17') / 30)::text, 6, '0') || lpad(e.i::text, 3, '0') ELSE '' END, 2, e.i;
  INSERT INTO journal_entry (id, entity_id, journal_number, posting_date, description, source_ref)
  SELECT gen_random_uuid(), r.entity_id, row_number() OVER (PARTITION BY r.entity_id ORDER BY r.posted_date, r.id), r.posted_date, r.payee,
         CASE WHEN row_number() OVER (ORDER BY r.id) % 50 = 0 THEN 'manual' ELSE 'import' END
    FROM raw_transaction r WHERE r.status = 'posted' ORDER BY r.ctid;
  INSERT INTO draft (entity_id, raw_transaction_id, entry_id)
  SELECT r.entity_id, r.id, j.id FROM (SELECT r.*, r.ctid AS rc, row_number() OVER (PARTITION BY r.entity_id ORDER BY r.posted_date, r.id) n FROM raw_transaction r WHERE r.status = 'posted') r
    JOIN journal_entry j ON j.entity_id = r.entity_id AND j.journal_number = r.n AND j.source_ref = 'import' ORDER BY r.rc;
  INSERT INTO draft (entity_id, raw_transaction_id) SELECT entity_id, id FROM raw_transaction WHERE status = 'unposted';
  INSERT INTO journal_line (entry_id, line_no, entity_id, account_id, native_amount, base_amount, memo)
  SELECT j.id, k, j.entity_id, gen_random_uuid(), CASE k WHEN 1 THEN 1 ELSE -1 END, CASE k WHEN 1 THEN 1 ELSE -1 END,
         CASE WHEN k = 2 AND random() < 0.08 THEN 'paid by card' END
    FROM journal_entry j, generate_series(1,2) k ORDER BY j.ctid, k;
END $$;
