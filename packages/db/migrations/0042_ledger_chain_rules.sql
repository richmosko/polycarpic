-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-109 (architect-ruling §2, §4, §5): the ledger hash chain over the table and columns of 0041.
-- Order: (1) journal_chain's RLS and grants, (2) the counter's head, (3) the append-only guards, (4) poly_verify and its two definers,
-- (5) poly_journal's functions, (6) the backfill, (7) the triggers, (8) the mail kind, (9) the EXECUTE hand-backs.
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) Born forced. Only poly_journal inserts; nobody updates; poly_purge deletes a tombstoned entity's links (the row trigger below).
ALTER TABLE public.journal_chain FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.journal_chain FROM PUBLIC;--> statement-breakpoint
GRANT SELECT ON public.journal_chain TO poly_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.journal_chain TO poly_journal;--> statement-breakpoint
GRANT SELECT, DELETE ON public.journal_chain TO poly_purge;--> statement-breakpoint
CREATE POLICY journal_chain_select ON public.journal_chain FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY journal_chain_journal_insert ON public.journal_chain FOR INSERT TO poly_journal WITH CHECK (true);--> statement-breakpoint
CREATE POLICY journal_chain_journal_select ON public.journal_chain FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY journal_chain_purge_select ON public.journal_chain FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY journal_chain_purge_delete ON public.journal_chain FOR DELETE TO poly_purge USING (true);--> statement-breakpoint

-- (2) The head moves with the chain. A new counter starts at 0 with the entity's own seed.
GRANT UPDATE (head_number, head_hash) ON public.entity_journal_counter TO poly_journal;--> statement-breakpoint
DROP POLICY counter_journal_insert ON public.entity_journal_counter;--> statement-breakpoint
CREATE POLICY counter_journal_insert ON public.entity_journal_counter FOR INSERT TO poly_journal
  WITH CHECK (last_number = 0 AND head_number = 0 AND head_hash = pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send(entity_id)));--> statement-breakpoint

-- (3) The row guard gains the head's rules; every other branch is as 0034 wrote it.
CREATE OR REPLACE FUNCTION app.refuse_journal_row() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      IF current_user = 'poly_purge'
         AND EXISTS (SELECT 1 FROM public.entity e WHERE e.id = OLD.entity_id AND e.purged_at IS NOT NULL) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
    END IF;
    IF TG_TABLE_NAME = 'entity_journal_counter' AND current_user = 'poly_journal' THEN
      -- This file's own seeding of a counter that predates the chain: the head hash is filled once, with the seed, and nothing else moves.
      IF OLD.head_hash IS NULL THEN
        IF NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.last_number IS DISTINCT FROM OLD.last_number
           OR NEW.head_number IS DISTINCT FROM OLD.head_number
           OR NEW.head_hash IS DISTINCT FROM pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send(OLD.entity_id)) THEN
          RAISE EXCEPTION 'journal chain seed is fixed' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.entity_id IS DISTINCT FROM OLD.entity_id
         OR (NEW.last_number IS DISTINCT FROM OLD.last_number AND NEW.last_number IS DISTINCT FROM OLD.last_number + 1) THEN
        RAISE EXCEPTION 'journal counter moves by one' USING ERRCODE = '42501';
      END IF;
      IF NEW.head_number IS DISTINCT FROM OLD.head_number AND NEW.head_number IS DISTINCT FROM OLD.head_number + 1 THEN
        RAISE EXCEPTION 'journal chain head moves by one' USING ERRCODE = '42501';
      END IF;
      IF (NEW.head_hash IS DISTINCT FROM OLD.head_hash) <> (NEW.head_number IS DISTINCT FROM OLD.head_number) THEN
        RAISE EXCEPTION 'journal chain head hash moves with its number' USING ERRCODE = '42501';
      END IF;
      IF NEW.head_number > NEW.last_number THEN
        RAISE EXCEPTION 'journal chain head is past the last number' USING ERRCODE = '42501';
      END IF;
      IF (NEW.last_number IS DISTINCT FROM OLD.last_number) = (NEW.head_number IS DISTINCT FROM OLD.head_number) THEN
        RAISE EXCEPTION 'journal counter moves by one' USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'journal rows are append-only' USING ERRCODE = '42501';
  END
  $fn$;--> statement-breakpoint
CREATE TRIGGER journal_chain_05_refuse BEFORE UPDATE OR DELETE ON public.journal_chain FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER journal_chain_90_append_only BEFORE UPDATE OR DELETE ON public.journal_chain FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER journal_chain_91_no_truncate BEFORE TRUNCATE ON public.journal_chain FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER journal_chain_05_refuse, ENABLE ALWAYS TRIGGER journal_chain_90_append_only, ENABLE ALWAYS TRIGGER journal_chain_91_no_truncate;--> statement-breakpoint

-- (5) poly_journal's functions.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.create_journal_counter() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    INSERT INTO public.entity_journal_counter (entity_id, last_number, head_number, head_hash)
    VALUES (NEW.id, 0, 0, pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send(NEW.id)));
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.journal_entry_stamp() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_kind text;
    v_user uuid;
    v_number bigint;
  BEGIN
    SELECT t.kind, t.user_id INTO v_kind, v_user
      FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    IF v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'journal entries need a signed-in user' USING ERRCODE = '42501';
    END IF;
    IF NOT coalesce(app.has_role(NEW.entity_id, 'manager'), false) THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "journal_entry"' USING ERRCODE = '42501';
    END IF;
    IF NOT app.posting_date_allowed(NEW.entity_id, NEW.posting_date) THEN
      RAISE EXCEPTION 'posting date not allowed' USING ERRCODE = '23514';
    END IF;
    IF (NEW.reverses_entry_id IS NOT NULL OR NEW.replaces_entry_id IS NOT NULL) AND EXISTS (
         SELECT 1 FROM public.journal_entry o
         WHERE o.id IN (NEW.reverses_entry_id, NEW.replaces_entry_id) AND o.entity_id = NEW.entity_id
           AND o.reverses_entry_id IS NOT NULL) THEN
      RAISE EXCEPTION 'a reversal cannot be corrected' USING ERRCODE = '23514';
    END IF;
    UPDATE public.entity_journal_counter SET last_number = last_number + 1
      WHERE entity_id = NEW.entity_id RETURNING last_number INTO v_number;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no journal counter for entity %', NEW.entity_id USING ERRCODE = 'P0002';
    END IF;
    NEW.description := normalize(NEW.description, NFC);
    NEW.source_ref := normalize(NEW.source_ref, NFC);
    NEW.journal_number := v_number;
    NEW.actor_kind := 'user';
    NEW.actor_id := v_user;
    NEW.created_txid := pg_catalog.pg_current_xact_id();
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

-- Hashes one entry at commit and moves the head, under the counter lock (packages/ledger/chain/ENCODING.md). It takes the entry's id and
-- entity from the row it fires on and reads everything else itself. The backfill below fires it through a table of (id, entity_id).
CREATE FUNCTION app.chain_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET TimeZone = 'UTC'
  SET DateStyle = 'ISO, YMD'
  SET IntervalStyle = 'postgres'
  SET bytea_output = 'hex'
  AS $fn$
  DECLARE
    v_head_number bigint;
    v_head_hash bytea;
    v_entry public.journal_entry;
    v_line_count bigint;
    v_head_fields bytea;
    v_line_fields bytea;
    v_hash bytea;
  BEGIN
    SELECT c.head_number, c.head_hash INTO v_head_number, v_head_hash
      FROM public.entity_journal_counter c WHERE c.entity_id = NEW.entity_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no journal counter for entity %', NEW.entity_id USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.journal_chain c WHERE c.entry_id = NEW.id) THEN
      RAISE EXCEPTION 'journal entry % is already chained', NEW.id USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_entry FROM public.journal_entry e WHERE e.id = NEW.id AND e.entity_id = NEW.entity_id;
    IF v_entry.journal_number IS DISTINCT FROM v_head_number + 1 THEN
      RAISE EXCEPTION 'journal entry % is out of chain order', NEW.id USING ERRCODE = '23514';
    END IF;

    -- A field is its byte length (int4) and its UTF-8 bytes; NULL is the length -1 and nothing.
    SELECT count(*) INTO v_line_count FROM public.journal_line l WHERE l.entry_id = v_entry.id;
    SELECT string_agg(coalesce(int4send(octet_length(convert_to(f.value, 'UTF8'))) || convert_to(f.value, 'UTF8'), int4send(-1)), ''::bytea ORDER BY f.position)
      INTO v_head_fields
      FROM unnest(ARRAY[
        '1',
        v_entry.entity_id::text,
        v_entry.journal_number::text,
        v_entry.id::text,
        CASE WHEN isfinite(v_entry.posting_date)
             THEN extract(year FROM v_entry.posting_date)::int::text || to_char(v_entry.posting_date::timestamp, '-MM-DD')
             ELSE v_entry.posting_date::text END,
        v_entry.description,
        v_entry.actor_kind,
        v_entry.actor_id::text,
        v_entry.reverses_entry_id::text,
        v_entry.replaces_entry_id::text,
        v_entry.source_ref,
        CASE WHEN isfinite(v_entry.created_at)
             THEN extract(year FROM v_entry.created_at AT TIME ZONE 'UTC')::int::text
                  || to_char(v_entry.created_at AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"')
             ELSE v_entry.created_at::text END,
        v_line_count::text
      ]) WITH ORDINALITY AS f(value, position);
    SELECT string_agg(coalesce(int4send(octet_length(convert_to(f.value, 'UTF8'))) || convert_to(f.value, 'UTF8'), int4send(-1)), ''::bytea
                      ORDER BY l.line_no, l.id, f.position)
      INTO v_line_fields
      FROM public.journal_line l
     CROSS JOIN LATERAL unnest(ARRAY[
       l.line_no::text, l.id::text, l.entry_id::text, l.entity_id::text, l.account_id::text, l.currency,
       l.native_amount::text, l.base_amount::text, l.fx_rate::text, l.memo
     ]) WITH ORDINALITY AS f(value, position)
     WHERE l.entry_id = v_entry.id;
    v_hash := sha256(v_head_hash || v_head_fields || coalesce(v_line_fields, ''::bytea));

    INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version)
    VALUES (v_entry.entity_id, v_entry.journal_number, v_entry.id, v_head_hash, v_hash, 1);
    UPDATE public.entity_journal_counter SET head_number = head_number + 1, head_hash = v_hash WHERE entity_id = v_entry.entity_id;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- No line joins a chained entry, even inside the transaction that posted it. The lookup is limited to the line's own entity, so another
-- entity's entry id is left to the foreign key. The memo is normalized here, once, because the hash covers the stored bytes.
CREATE FUNCTION app.journal_line_chain_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF EXISTS (SELECT 1 FROM public.journal_chain c WHERE c.entity_id = NEW.entity_id AND c.entry_id = NEW.entry_id) THEN
      RAISE EXCEPTION 'journal entry % is chained', NEW.entry_id USING ERRCODE = '42501';
    END IF;
    NEW.memo := normalize(NEW.memo, NFC);
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.chain_entry(), app.journal_line_chain_guard() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.chain_entry(), app.journal_line_chain_guard() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (6) The backfill (§4.4): every entry already posted is chained, in number order, by the function new postings use. poly_journal reads,
-- because FORCE row level security leaves poly_owner no rows here.
LOCK TABLE public.journal_entry, public.journal_line IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
CREATE TABLE app.chain_backfill (id uuid NOT NULL, entity_id uuid NOT NULL);--> statement-breakpoint
REVOKE ALL ON app.chain_backfill FROM PUBLIC;--> statement-breakpoint
GRANT INSERT ON app.chain_backfill TO poly_journal;--> statement-breakpoint
CREATE TRIGGER chain_backfill_50_chain AFTER INSERT ON app.chain_backfill FOR EACH ROW EXECUTE FUNCTION app.chain_entry();--> statement-breakpoint
GRANT SELECT (id, purged_at) ON public.entity TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_chain_backfill ON public.entity FOR SELECT TO poly_journal USING (purged_at IS NULL);--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM public.journal_entry e LEFT JOIN public.journal_line l ON l.entry_id = e.id
              GROUP BY e.id HAVING count(l.id) < 2 OR coalesce(sum(l.base_amount), 0) <> 0) THEN
    RAISE EXCEPTION 'chain backfill: the ledger is not consistent (lines)' USING ERRCODE = '23514';
  END IF;
  -- Numbers are unique and at least 1, so they run 1..N exactly when the highest equals the count.
  IF EXISTS (SELECT 1 FROM public.journal_entry e GROUP BY e.entity_id HAVING max(e.journal_number) <> count(*)) THEN
    RAISE EXCEPTION 'chain backfill: the ledger is not consistent (numbering)' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entity en LEFT JOIN public.entity_journal_counter c ON c.entity_id = en.id
              WHERE en.purged_at IS NULL
                AND (c.entity_id IS NULL OR c.last_number <> (SELECT count(*) FROM public.journal_entry e WHERE e.entity_id = en.id))) THEN
    RAISE EXCEPTION 'chain backfill: the ledger is not consistent (counter)' USING ERRCODE = '23514';
  END IF;
END
$check$;--> statement-breakpoint
UPDATE public.entity_journal_counter SET head_hash = pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send(entity_id)) WHERE head_hash IS NULL;--> statement-breakpoint
DO $backfill$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT e.id, e.entity_id FROM public.journal_entry e ORDER BY e.entity_id, e.journal_number LOOP
    INSERT INTO app.chain_backfill (id, entity_id) VALUES (r.id, r.entity_id);
  END LOOP;
  -- The postcondition: a backfill that read nothing, or wrote nothing, aborts the migration here.
  IF EXISTS (SELECT 1 FROM public.entity en JOIN public.entity_journal_counter c ON c.entity_id = en.id
              WHERE en.purged_at IS NULL AND c.head_number <> c.last_number)
     OR (SELECT count(*) FROM public.journal_chain) <> (SELECT count(*) FROM public.journal_entry) THEN
    RAISE EXCEPTION 'chain backfill: the chain does not cover the ledger' USING ERRCODE = '23514';
  END IF;
END
$backfill$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP TRIGGER chain_backfill_50_chain ON app.chain_backfill;--> statement-breakpoint
DROP TABLE app.chain_backfill;--> statement-breakpoint
DROP POLICY entity_chain_backfill ON public.entity;--> statement-breakpoint
REVOKE SELECT (id, purged_at) ON public.entity FROM poly_journal;--> statement-breakpoint
ALTER TABLE public.entity_journal_counter ALTER COLUMN head_hash SET NOT NULL;--> statement-breakpoint

-- (7) The triggers. _50 fires after the entry's balance, mirror and import checks; _15 after the open-entry check, so a caller who does
-- not manage the entity gets that check's answer first. Both ALWAYS: replica mode does not skip them.
CREATE CONSTRAINT TRIGGER journal_entry_50_chain AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.chain_entry();--> statement-breakpoint
CREATE TRIGGER journal_line_15_chain_guard BEFORE INSERT ON public.journal_line
  FOR EACH ROW EXECUTE FUNCTION app.journal_line_chain_guard();--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_50_chain;--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_15_chain_guard;--> statement-breakpoint
DO $clean$
BEGIN
  IF to_regclass('app.chain_backfill') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
                 WHERE t.tgfoid = 'app.chain_entry()'::regprocedure AND t.tgrelid <> 'public.journal_entry'::regclass) THEN
    RAISE EXCEPTION 'chain backfill: cleanup incomplete' USING ERRCODE = 'P0001';
  END IF;
END
$clean$;--> statement-breakpoint

-- (9) poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.chain_entry(), app.journal_line_chain_guard() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;
