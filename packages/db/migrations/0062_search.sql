-- Generated DDL (steps 1 to 4), then custom SQL. Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-225 ruling §2 (reviews/POLY-225/ruling.md @ c5a0a87f5; security.md SC3): header search. (1)-(3) the derived search text of payee,
-- description and memo, `simple` configuration, computed by Postgres as the table owner on every write and at this rewrite; (4) Not posted
-- yet's partial index; (5) the one grant; (6) app.refuse_raw_change without the generated column in its compare. No index on a *_search
-- column, no table, definer, policy or role.
ALTER TABLE "raw_transaction" ADD COLUMN "payee_search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, payee)) STORED;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "description_search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description)) STORED;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "memo_search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, memo)) STORED;--> statement-breakpoint
CREATE INDEX "raw_transaction_unposted_idx" ON "raw_transaction" USING btree ("entity_id","posted_date" DESC NULLS LAST) WHERE status = 'unposted';--> statement-breakpoint

-- (5) journal_entry is column-granted; raw_transaction and journal_line carry table-level SELECT, so their new columns need no grant.
GRANT SELECT (description_search) ON public.journal_entry TO poly_app;--> statement-breakpoint

-- (6) 0040's body word for word, the one compare without payee_search: in a BEFORE UPDATE trigger a stored generated column reads NULL in
-- NEW, so the whole-row compare would refuse every post of a bank row (seceng S8). payee_search is a function of payee, which the compare
-- still covers. Owner, search_path, grants and raw_transaction_80_change are unchanged.
CREATE OR REPLACE FUNCTION app.refuse_raw_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.status = 'posted' THEN RETURN NEW; END IF;
    IF (pg_catalog.to_jsonb(NEW) - 'status' - 'payee_search') IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - 'status' - 'payee_search')
       OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'unposted' AND NEW.status = 'posted')) THEN
      RAISE EXCEPTION 'a raw transaction changes only from unposted to posted' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END
  $fn$;
