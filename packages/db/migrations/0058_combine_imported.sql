-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-223 ruling §2 (reviews/POLY-223/ruling.md @ a320dc0e, with Addendum 1; seceng-conditions.md @ f3fe7735 SC1 to SC5, SC9, SC11): combine
-- posted imported entries, on the ledger chain's version 2. An `import` entry R may now be made from several originals, named in one link table,
-- and every chain row written from here on is version 2, whose canonical form carries the entry's originals.
-- Order: (1) the link table, its grants, policies and RLS; (2) its triggers; (3) X2 widened; (4) the mover widened; (5) the chain writer at
-- version 2 and the version guard; (6) the verifier functions re-created; (7) the postconditions.
--
-- Does any statement here touch a row that already exists? No row is written. Re-adding journal_chain_alg_version_check as IN (1, 2) reads every
-- journal_chain row once and none can fail, since every row is 1. The link table starts empty; no stored hash is rewritten; existing chain rows stay
-- version 1 and verify under verify.sql as version 1. Every other statement is a catalog change; the postconditions read the catalog only.
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) §2.1 The link table. Both ends carry one entity (the pair draft_entry_fk uses); an original is combined once; no row names itself.
CREATE TABLE public.journal_entry_original (
  entity_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  original_id uuid NOT NULL,
  CONSTRAINT journal_entry_original_pkey PRIMARY KEY (entry_id, original_id),
  CONSTRAINT journal_entry_original_original_id_key UNIQUE (original_id),
  CONSTRAINT journal_entry_original_not_self CHECK (entry_id <> original_id),
  CONSTRAINT journal_entry_original_entry_fk FOREIGN KEY (entity_id, entry_id) REFERENCES public.journal_entry (entity_id, id),
  CONSTRAINT journal_entry_original_original_fk FOREIGN KEY (entity_id, original_id) REFERENCES public.journal_entry (entity_id, id)
);--> statement-breakpoint
ALTER TABLE public.journal_entry_original ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.journal_entry_original FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON public.journal_entry_original FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT ON public.journal_entry_original TO poly_app;--> statement-breakpoint
GRANT SELECT ON public.journal_entry_original TO poly_journal, poly_verify;--> statement-breakpoint
GRANT SELECT, DELETE ON public.journal_entry_original TO poly_purge;--> statement-breakpoint
CREATE POLICY journal_entry_original_select ON public.journal_entry_original FOR SELECT TO poly_app
  USING (entity_id = any (((SELECT app.visible_entities()))::uuid[]));--> statement-breakpoint
CREATE POLICY journal_entry_original_insert ON public.journal_entry_original FOR INSERT TO poly_app WITH CHECK (app.has_role(entity_id, 'manager'));--> statement-breakpoint
CREATE POLICY journal_entry_original_journal_select ON public.journal_entry_original FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY journal_entry_original_verify_select ON public.journal_entry_original FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY journal_entry_original_purge_select ON public.journal_entry_original FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY journal_entry_original_purge_delete ON public.journal_entry_original FOR DELETE TO poly_purge USING (true);--> statement-breakpoint

-- The chain's known versions. Reads every journal_chain row once; all are 1.
ALTER TABLE public.journal_chain DROP CONSTRAINT journal_chain_alg_version_check;--> statement-breakpoint
ALTER TABLE public.journal_chain ADD CONSTRAINT journal_chain_alg_version_check CHECK (alg_version IN (1, 2));--> statement-breakpoint

-- (2) §2.2 The link row's check, as poly_journal: R and each original are read in the row's entity only, so any other id refuses here or at the key.
GRANT CREATE ON SCHEMA app TO poly_journal, poly_verify;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- BEFORE INSERT (each row): R is an `import` entry written in this transaction that reverses and replaces nothing and is not yet chained; the
-- original is an older `import` entry of R's date, replaced by no entry and reversed in this transaction. AFTER INSERT, deferred to commit: R
-- combines at least two entries. Each refusal has its own text (seam.md §5).
CREATE FUNCTION app.check_entry_original() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    r public.journal_entry;
    o public.journal_entry;
    v_n bigint;
  BEGIN
    IF TG_WHEN = 'AFTER' THEN
      SELECT count(*) INTO v_n FROM public.journal_entry_original x WHERE x.entity_id = NEW.entity_id AND x.entry_id = NEW.entry_id;
      IF v_n < 2 THEN
        RAISE EXCEPTION 'journal entry % combines fewer than two entries', NEW.entry_id USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;
    -- R, then the original, in the seam's order (seam.md §5, C1 to C13): each check is reached alone only in this order.
    SELECT * INTO r FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.entry_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'journal entry % is not an entry of this entity', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    IF r.reverses_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % is a reversal and cannot combine entries', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    IF r.source_ref IS DISTINCT FROM 'import' THEN
      RAISE EXCEPTION 'journal entry % is not an import entry and cannot combine entries', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    IF r.replaces_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % replaces an entry and cannot combine entries', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    IF r.created_txid <> pg_catalog.pg_current_xact_id() THEN
      RAISE EXCEPTION 'journal entry % was not written in this transaction and cannot combine entries', NEW.entry_id USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.journal_chain c WHERE c.entity_id = NEW.entity_id AND c.entry_id = NEW.entry_id) THEN
      RAISE EXCEPTION 'journal entry % is chained', NEW.entry_id USING ERRCODE = '42501';
    END IF;
    SELECT * INTO o FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.original_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'journal entry % is not an entry of this entity', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF o.created_txid = pg_catalog.pg_current_xact_id() THEN
      RAISE EXCEPTION 'journal entry % was written in this transaction and cannot be combined', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF o.reverses_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % is a reversal and cannot be combined', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF o.source_ref IS DISTINCT FROM 'import' THEN
      RAISE EXCEPTION 'journal entry % is not an import entry and cannot be combined', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF o.posting_date IS DISTINCT FROM r.posting_date THEN
      RAISE EXCEPTION 'journal entry % is not dated as the entry that combines it', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.journal_entry s WHERE s.entity_id = NEW.entity_id AND s.replaces_entry_id = NEW.original_id) THEN
      RAISE EXCEPTION 'journal entry % is replaced by another entry and cannot be combined', NEW.original_id USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.entity_id = NEW.entity_id AND v.reverses_entry_id = NEW.original_id
                     AND v.created_txid = pg_catalog.pg_current_xact_id()) THEN
      RAISE EXCEPTION 'journal entry % is not reversed in this transaction', NEW.original_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION app.check_entry_original() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds these only for this file.
GRANT EXECUTE ON FUNCTION app.check_entry_original(), app.bump_write_seq() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- The link table's eight triggers, all ENABLE ALWAYS: the journal_line triple, the export's write sequence, and the check.
CREATE TRIGGER journal_entry_original_05_refuse BEFORE UPDATE OR DELETE ON public.journal_entry_original FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_journal_statement();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_15_check BEFORE INSERT ON public.journal_entry_original FOR EACH ROW EXECUTE FUNCTION app.check_entry_original();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_original_49_count AFTER INSERT ON public.journal_entry_original
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_entry_original();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_90_append_only BEFORE UPDATE OR DELETE ON public.journal_entry_original FOR EACH ROW EXECUTE FUNCTION app.refuse_journal_row();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_91_no_truncate BEFORE TRUNCATE ON public.journal_entry_original FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_95_write_seq_ins AFTER INSERT ON public.journal_entry_original REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_95_write_seq_upd AFTER UPDATE ON public.journal_entry_original REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_entry_original_95_write_seq_del AFTER DELETE ON public.journal_entry_original REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.journal_entry_original ENABLE ALWAYS TRIGGER journal_entry_original_05_refuse, ENABLE ALWAYS TRIGGER journal_entry_original_15_check,
  ENABLE ALWAYS TRIGGER journal_entry_original_49_count, ENABLE ALWAYS TRIGGER journal_entry_original_90_append_only,
  ENABLE ALWAYS TRIGGER journal_entry_original_91_no_truncate, ENABLE ALWAYS TRIGGER journal_entry_original_95_write_seq_ins,
  ENABLE ALWAYS TRIGGER journal_entry_original_95_write_seq_upd, ENABLE ALWAYS TRIGGER journal_entry_original_95_write_seq_del;--> statement-breakpoint

-- poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back: check_entry_original is then executable by no one.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.check_entry_original(), app.bump_write_seq() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (3) §2.3 X2 widened (invoker, poly_owner's): the move's target may also be the entry that combines OLD's entry, by its link row. Everything else
-- as 0056, so the link row is written before the drafts move.
CREATE OR REPLACE FUNCTION app.refuse_posted_draft() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.entry_id IS NOT NULL THEN
      IF TG_OP = 'UPDATE' AND current_user = 'poly_journal' AND NEW.entry_id IS NOT NULL THEN
        IF (pg_catalog.to_jsonb(NEW) - 'entry_id') = (pg_catalog.to_jsonb(OLD) - 'entry_id')
           AND EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = OLD.entity_id AND r.id = NEW.entry_id
                         AND (r.replaces_entry_id = OLD.entry_id
                              OR EXISTS (SELECT 1 FROM public.journal_entry_original o WHERE o.entity_id = OLD.entity_id AND o.entry_id = r.id AND o.original_id = OLD.entry_id))
                         AND r.source_ref = 'import' AND r.reverses_entry_id IS NULL AND r.created_txid = pg_catalog.pg_current_xact_id())
           AND EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.entity_id = OLD.entity_id AND v.reverses_entry_id = OLD.entry_id
                         AND v.created_txid = pg_catalog.pg_current_xact_id()) THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'a posted draft is frozen' USING ERRCODE = '42501';
    END IF;
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END
  $fn$;--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint

-- (4) §2.4 The mover widened: the successor may also be an `import` entry that combines originals (it has link rows), and the named drafts then
-- move from any of them. Steps 1, 3 and 4 as 0057; the signature, owner and ACL are unchanged (CREATE OR REPLACE keeps them).
CREATE OR REPLACE FUNCTION app.route_import_drafts(p_successor uuid, p_drafts uuid[]) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_entity uuid;
    v_original uuid;
    v_originals uuid[];
    v_n integer;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    SELECT s.entity_id, s.replaces_entry_id INTO v_entity, v_original FROM public.journal_entry s
     WHERE s.id = p_successor AND s.source_ref = 'import' AND s.reverses_entry_id IS NULL
       AND (s.replaces_entry_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM public.journal_entry_original o WHERE o.entity_id = s.entity_id AND o.entry_id = s.id))
       AND s.created_txid = pg_catalog.pg_current_xact_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'journal entry % is not an import replacement of this transaction', p_successor USING ERRCODE = '42501';
    END IF;
    IF v_original IS NOT NULL THEN
      v_originals := ARRAY[v_original];
    ELSE
      SELECT pg_catalog.array_agg(o.original_id ORDER BY o.original_id) INTO v_originals
        FROM public.journal_entry_original o WHERE o.entity_id = v_entity AND o.entry_id = p_successor;
    END IF;
    IF NOT coalesce(app.has_role(v_entity, 'manager'), false) OR app.seat_locked(v_entity, v_user) IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'a draft is routed only by a manager' USING ERRCODE = '42501';
    END IF;
    IF p_drafts IS NULL OR coalesce(pg_catalog.cardinality(p_drafts), 0) < 1 OR pg_catalog.cardinality(p_drafts) > 200
       OR pg_catalog.cardinality(p_drafts) <> (SELECT count(DISTINCT x) FROM pg_catalog.unnest(p_drafts) AS x) THEN
      RAISE EXCEPTION 'a draft list is 1 to 200 distinct ids' USING ERRCODE = '22023';
    END IF;
    UPDATE public.draft SET entry_id = p_successor WHERE entity_id = v_entity AND entry_id = ANY (v_originals) AND id = ANY (p_drafts);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> pg_catalog.cardinality(p_drafts) THEN
      IF v_original IS NOT NULL THEN
        RAISE EXCEPTION 'a draft named is not a draft of journal entry %', v_original USING ERRCODE = '42501';
      END IF;
      RAISE EXCEPTION 'a draft named is not a draft of an entry journal entry % combines', p_successor USING ERRCODE = '42501';
    END IF;
    RETURN v_n;
  END
  $fn$;--> statement-breakpoint
-- (5) §2.5 The chain writer at version 2 (ENCODING.md). Against 0042 only E1, the originals block after E13 and the inserted constant change. It fires
-- at commit, after every link row of the transaction; a link row for a chained entry is refused above, so the encoded set is the table's.
CREATE OR REPLACE FUNCTION app.chain_entry() RETURNS trigger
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
    v_original_fields bytea;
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
        '2',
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
    -- E14 the originals count, then E15... each original id, ascending by uuid (byte order, which is the lowercase text's code-unit order).
    SELECT int4send(octet_length(convert_to(count(*)::text, 'UTF8'))) || convert_to(count(*)::text, 'UTF8')
           || coalesce(string_agg(int4send(octet_length(convert_to(o.original_id::text, 'UTF8'))) || convert_to(o.original_id::text, 'UTF8'), ''::bytea
                                  ORDER BY o.original_id), ''::bytea)
      INTO v_original_fields
      FROM public.journal_entry_original o
     WHERE o.entity_id = v_entry.entity_id AND o.entry_id = v_entry.id;
    SELECT string_agg(coalesce(int4send(octet_length(convert_to(f.value, 'UTF8'))) || convert_to(f.value, 'UTF8'), int4send(-1)), ''::bytea
                      ORDER BY l.line_no, l.id, f.position)
      INTO v_line_fields
      FROM public.journal_line l
     CROSS JOIN LATERAL unnest(ARRAY[
       l.line_no::text, l.id::text, l.entry_id::text, l.entity_id::text, l.account_id::text, l.currency,
       l.native_amount::text, l.base_amount::text, l.fx_rate::text, l.memo
     ]) WITH ORDINALITY AS f(value, position)
     WHERE l.entry_id = v_entry.id;
    v_hash := sha256(v_head_hash || v_head_fields || v_original_fields || coalesce(v_line_fields, ''::bytea));

    INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version)
    VALUES (v_entry.entity_id, v_entry.journal_number, v_entry.id, v_head_hash, v_hash, 2);
    UPDATE public.entity_journal_counter SET head_number = head_number + 1, head_hash = v_hash WHERE entity_id = v_entry.entity_id;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint

-- §2.5 The version guard (invoker, poly_owner's): from here on every chain row is version 2, whoever writes it.
CREATE FUNCTION app.chain_version_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF NEW.alg_version IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'journal chain rows are written at version 2' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.chain_version_guard() FROM PUBLIC;--> statement-breakpoint

CREATE TRIGGER journal_chain_10_version BEFORE INSERT ON public.journal_chain FOR EACH ROW EXECUTE FUNCTION app.chain_version_guard();--> statement-breakpoint
ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER journal_chain_10_version;--> statement-breakpoint


-- (6) §2.6 The verifiers, re-created as their owner (poly_verify) with packages/ledger/chain/verify.sql between the markers, byte for byte. Owners,
-- grants and settings are unchanged (CREATE OR REPLACE keeps the ACL). verify-v1.sql stays in the checkout for instances with no link table.
SET ROLE poly_verify;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  SET TimeZone = 'UTC'
  SET DateStyle = 'ISO, YMD'
  SET IntervalStyle = 'postgres'
  SET bytea_output = 'hex'
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_verdict text;
    v_number bigint;
    v_entries bigint;
    v_kind text;
    v_recent_same boolean;
    v_mailed boolean;
    v_name text;
  BEGIN
    SELECT v.verdict, v.journal_number, v.entries INTO v_verdict, v_number, v_entries FROM (
-- BEGIN packages/ledger/chain/verify.sql
-- Ledger chain verifier, alg_version 1 and 2 (POLY-109, POLY-223; ENCODING.md in this folder). One SELECT, one parameter ($1: an entity id),
-- no trailing semicolon. app.verify_chain() and app.recheck_export() embed this file byte for byte, and the restore drill prepares it from the
-- checkout when the restored instance has the link table (verify-v1.sql otherwise). It is written from the spec and shares no code with the
-- trigger that writes the chain. Every table read is filtered on the entity first. Each entry's canonical form is built at the version of its
-- own chain row: the originals block (E14, E15...) is present only at version 2. A link row that no version-2 hash covers is a hash_mismatch.
-- One row for a live entity (entity_id, verdict, journal_number, entries); no row for an unknown or tombstoned id.
WITH live AS (
  SELECT e.id FROM public.entity e WHERE e.id = $1 AND e.purged_at IS NULL
),
counter AS (
  SELECT c.last_number, c.head_number, c.head_hash FROM public.entity_journal_counter c WHERE c.entity_id = $1
),
seed AS (
  SELECT pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send($1)) AS hash
),
posted AS (
  SELECT j.id, j.journal_number,
         (SELECT pg_catalog.string_agg(
                   CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                        ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
                   ''::bytea ORDER BY f.n)
            FROM (VALUES
              (1, coalesce(ver.alg_version, 1)::text),
              (2, j.entity_id::text),
              (3, j.journal_number::text),
              (4, j.id::text),
              (5, CASE WHEN pg_catalog.isfinite(j.posting_date)
                       THEN (EXTRACT(YEAR FROM j.posting_date))::int::text || pg_catalog.to_char(j.posting_date::timestamp, '-MM-DD')
                       ELSE j.posting_date::text END),
              (6, j.description),
              (7, j.actor_kind),
              (8, j.actor_id::text),
              (9, j.reverses_entry_id::text),
              (10, j.replaces_entry_id::text),
              (11, j.source_ref),
              (12, CASE WHEN pg_catalog.isfinite(j.created_at)
                        THEN (EXTRACT(YEAR FROM (j.created_at AT TIME ZONE 'UTC')))::int::text
                             || pg_catalog.to_char(j.created_at AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"')
                        ELSE j.created_at::text END),
              (13, own.line_count::text)
            ) AS f(n, v)
         ) || coalesce(orig.bytes, ''::bytea) || coalesce(own.bytes, ''::bytea) AS canonical
    FROM public.journal_entry j
    LEFT JOIN LATERAL (
     SELECT h.alg_version FROM public.journal_chain h WHERE h.entity_id = $1 AND h.entry_id = j.id
   ) AS ver ON true
   CROSS JOIN LATERAL (
     SELECT CASE WHEN ver.alg_version = 2 THEN
              pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')))
              || pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')
              || coalesce(pg_catalog.string_agg(
                   pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(o.original_id::text, 'UTF8')))
                   || pg_catalog.convert_to(o.original_id::text, 'UTF8'),
                   ''::bytea ORDER BY o.original_id), ''::bytea)
            END AS bytes
       FROM public.journal_entry_original o
      WHERE o.entity_id = $1 AND o.entry_id = j.id
   ) AS orig
   CROSS JOIN LATERAL (
     SELECT pg_catalog.count(*) FILTER (WHERE f.n = 1) AS line_count,
            pg_catalog.string_agg(
              CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                   ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
              ''::bytea ORDER BY l.line_no, l.id, f.n) AS bytes
       FROM public.journal_line l
      CROSS JOIN LATERAL (VALUES
        (1, l.line_no::text),
        (2, l.id::text),
        (3, l.entry_id::text),
        (4, l.entity_id::text),
        (5, l.account_id::text),
        (6, l.currency),
        (7, l.native_amount::text),
        (8, l.base_amount::text),
        (9, l.fx_rate::text),
        (10, l.memo)
      ) AS f(n, v)
      WHERE l.entry_id = j.id
   ) AS own
   WHERE j.entity_id = $1
),
chained AS (
  SELECT h.entry_id, h.journal_number, h.alg_version, h.prev_hash, h.entry_hash FROM public.journal_chain h WHERE h.entity_id = $1
),
pairs AS (
  SELECT p.id AS posted_id, p.journal_number AS posted_number, p.canonical,
         c.journal_number AS link_number, c.alg_version, c.prev_hash, c.entry_hash
    FROM posted p FULL JOIN chained c ON c.entry_id = p.id
),
links AS (
  SELECT l.*,
         pg_catalog.row_number() OVER w AS place,
         pg_catalog.lag(l.entry_hash) OVER w AS hash_before,
         pg_catalog.max(l.alg_version) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS alg_before
    FROM pairs l
   WHERE l.link_number IS NOT NULL
  WINDOW w AS (ORDER BY l.link_number)
),
findings AS (
  SELECT p.posted_number AS at, 1 AS rank, 'entry_unchained' AS code FROM pairs p WHERE p.link_number IS NULL
  UNION ALL
  SELECT k.link_number, 2, 'chain_orphan' FROM links k WHERE k.posted_number IS DISTINCT FROM k.link_number
  UNION ALL
  SELECT k.place, 3, 'number_gap' FROM links k WHERE k.link_number <> k.place
  UNION ALL
  SELECT k.link_number, 4, 'unknown_alg' FROM links k WHERE k.alg_version NOT IN (1, 2)
  UNION ALL
  SELECT k.link_number, 5, 'downgrade' FROM links k WHERE k.alg_version < k.alg_before
  UNION ALL
  SELECT k.link_number, 6, 'prev_mismatch' FROM links k WHERE k.prev_hash <> coalesce(k.hash_before, (SELECT s.hash FROM seed s))
  UNION ALL
  SELECT k.link_number, 7, 'hash_mismatch' FROM links k
   WHERE k.posted_id IS NOT NULL AND k.entry_hash <> pg_catalog.sha256(k.prev_hash || k.canonical)
  UNION ALL
  SELECT coalesce(j.journal_number, 1), 7, 'hash_mismatch'
    FROM public.journal_entry_original o
    LEFT JOIN public.journal_entry j ON j.entity_id = $1 AND j.id = o.entry_id
    LEFT JOIN public.journal_chain h ON h.entity_id = $1 AND h.entry_id = o.entry_id
   WHERE o.entity_id = $1 AND (j.id IS NULL OR h.alg_version IS DISTINCT FROM 2)
),
first_break AS (
  SELECT f.at, f.code FROM findings f ORDER BY f.at, f.rank LIMIT 1
),
tip AS (
  SELECT (SELECT pg_catalog.count(*) FROM links) AS length,
         coalesce((SELECT k.entry_hash FROM links k ORDER BY k.link_number DESC LIMIT 1), (SELECT s.hash FROM seed s)) AS hash
),
judged AS (
  SELECT live.id AS entity_id,
         CASE
           WHEN c.last_number IS NULL THEN 'no_counter'
           WHEN b.code IS NOT NULL THEN b.code
           WHEN c.head_number <> t.length OR c.head_number <> c.last_number OR c.head_hash IS DISTINCT FROM t.hash THEN 'head_mismatch'
           ELSE 'ok'
         END AS verdict,
         b.at AS broken_at,
         c.head_number
    FROM live
    LEFT JOIN counter c ON true
    LEFT JOIN first_break b ON true
   CROSS JOIN tip t
)
SELECT d.entity_id,
       d.verdict::text AS verdict,
       CASE d.verdict WHEN 'ok' THEN NULL WHEN 'no_counter' THEN NULL WHEN 'head_mismatch' THEN d.head_number ELSE d.broken_at END::bigint AS journal_number,
       (SELECT pg_catalog.count(*) FROM posted)::bigint AS entries
  FROM judged d
-- END packages/ledger/chain/verify.sql
    ) v;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 'unknown_entity'::text, NULL::bigint, 0::bigint;
      RETURN;
    END IF;

    -- Both gates are read before this call writes anything, so the first break mails and its own event cannot silence it.
    v_kind := CASE WHEN v_verdict = 'ok' THEN 'ledger.chain_verified' ELSE 'ledger.chain_break' END;
    v_recent_same := EXISTS (SELECT 1 FROM public.audit_event a
      WHERE a.entity_id = p_entity AND a.kind = v_kind AND a.created_at > pg_catalog.now() - interval '1 hour');
    v_mailed := EXISTS (SELECT 1 FROM public.audit_event a
      WHERE a.entity_id = p_entity AND a.kind = 'ledger.chain_break' AND a.created_at > pg_catalog.now() - interval '24 hours');

    IF v_verdict = 'ok' THEN
      IF NOT v_recent_same THEN
        INSERT INTO public.audit_event (entity_id, actor, kind, payload)
        VALUES (p_entity, 'system', v_kind, pg_catalog.jsonb_build_object('entries', v_entries, 'head_number', v_entries));
      END IF;
    ELSE
      IF NOT v_recent_same THEN
        INSERT INTO public.audit_event (entity_id, actor, kind, payload)
        VALUES (p_entity, 'system', v_kind, pg_catalog.jsonb_build_object('code', v_verdict, 'journal_number', v_number, 'entries', v_entries));
      END IF;
      IF NOT v_mailed THEN
        SELECT e.name INTO v_name FROM public.entity e WHERE e.id = p_entity;
        INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload)
        SELECT p_entity, m.user_id, 'ledger.chain_break',
               pg_catalog.jsonb_build_object('entity_id', p_entity, 'code', v_verdict, 'journal_number', v_number)
          FROM public.membership m WHERE m.entity_id = p_entity AND m.role = 'owner';
        INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
        SELECT u.id, 'ledger_chain_break', u.email,
               pg_catalog.jsonb_build_object('entity_id', p_entity, 'entity_name', v_name, 'code', v_verdict, 'journal_number', v_number)
          FROM public.membership m JOIN public."user" u ON u.id = m.user_id
         WHERE m.entity_id = p_entity AND m.role = 'owner';
      END IF;
    END IF;
    RETURN QUERY SELECT v_verdict, v_number, v_entries;
  END
  $fn$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.recheck_export(p_entity uuid, p_number bigint, p_hash text) RETURNS TABLE (result text, journal_number bigint, code text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  SET TimeZone = 'UTC'
  SET DateStyle = 'ISO, YMD'
  SET IntervalStyle = 'postgres'
  SET bytea_output = 'hex'
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_uid uuid := app.current_user_id();
    v_verdict text;
    v_number bigint;
    v_links bigint;
    v_stored bytea;
  BEGIN
    IF app.seat_locked(p_entity, v_uid) OR app.member_role(p_entity, v_uid) IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF p_number IS NULL THEN
      RETURN QUERY SELECT 'no_head'::text, NULL::bigint, NULL::text;
      RETURN;
    END IF;
    IF p_number <= 0 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}
SET ROLE poly_owner;--> statement-breakpoint

-- (7) §2.7 Postconditions. Catalog reads only, as poly_owner; no row is read or written.
DO $mig$
DECLARE
  v_n bigint;
  v_def text;
  v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = 'public.journal_entry_original'::regclass AND c.relrowsecurity AND c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'POLY-223: journal_entry_original does not enable and force row-level security' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_trigger t
   WHERE t.tgenabled = 'A' AND NOT t.tgisinternal
     AND ((t.tgrelid = 'public.journal_entry_original'::regclass AND t.tgname IN ('journal_entry_original_05_refuse', 'journal_entry_original_15_check',
            'journal_entry_original_49_count', 'journal_entry_original_90_append_only', 'journal_entry_original_91_no_truncate',
            'journal_entry_original_95_write_seq_ins', 'journal_entry_original_95_write_seq_upd', 'journal_entry_original_95_write_seq_del'))
       OR (t.tgrelid = 'public.journal_chain'::regclass AND t.tgname = 'journal_chain_10_version'));
  IF v_n <> 9 THEN RAISE EXCEPTION 'POLY-223: % of 9 new triggers are ENABLE ALWAYS', v_n USING ERRCODE = '23514'; END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_proc p
   WHERE p.oid IN ('app.check_entry_original()'::regprocedure, 'app.chain_entry()'::regprocedure)
     AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.proconfig[1] = 'search_path=""';
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'POLY-223: check_entry_original and chain_entry are not both poly_journal definers with an empty search_path' USING ERRCODE = '23514';
  END IF;
  -- The ACL read as text (the migration checker refuses the bare word for the privilege outside a GRANT): its owner alone.
  IF (SELECT pg_catalog.array_agg(a ORDER BY a) FROM pg_catalog.pg_proc p, pg_catalog.unnest(p.proacl::text[]) AS a WHERE p.oid = 'app.check_entry_original()'::regprocedure)
     IS DISTINCT FROM ARRAY['poly_journal=X/poly_journal'] THEN
    RAISE EXCEPTION 'POLY-223: app.check_entry_original may be run by its owner only' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'app' AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.prosrc ~* 'update\s+public\.draft';
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = 'app.route_import_drafts(uuid, uuid[])'::regprocedure AND p.prosrc ~* 'update\s+public\.draft') THEN
    RAISE EXCEPTION 'POLY-223: % poly_journal definers update draft; only app.route_import_drafts may', v_n USING ERRCODE = '23514';
  END IF;
  SELECT pg_catalog.pg_get_constraintdef(c.oid) INTO v_def FROM pg_catalog.pg_constraint c
   WHERE c.conrelid = 'public.journal_chain'::regclass AND c.conname = 'journal_chain_alg_version_check';
  IF v_def IS DISTINCT FROM 'CHECK ((alg_version = ANY (ARRAY[1, 2])))' THEN
    RAISE EXCEPTION 'POLY-223: journal_chain_alg_version_check is not IN (1, 2) (%)', v_def USING ERRCODE = '23514';
  END IF;
  SELECT p.prosrc INTO v_src FROM pg_catalog.pg_proc p WHERE p.oid = 'app.chain_entry()'::regprocedure;
  IF v_src ~ 'v_hash,\s*1\)' OR v_src !~ 'v_hash,\s*2\)' THEN
    RAISE EXCEPTION 'POLY-223: app.chain_entry does not insert version 2' USING ERRCODE = '23514';
  END IF;
END
$mig$;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_verify;
 THEN
      RAISE EXCEPTION 'recheck_bad_head' USING ERRCODE = '22023';
    END IF;
    -- One statement, one snapshot at any isolation level: the verifier's answer, the stored hash at p_number and the link count (Addendum 2, A2.2).
    SELECT v.verdict, v.journal_number, c.entry_hash, (SELECT pg_catalog.count(*) FROM public.journal_chain h WHERE h.entity_id = p_entity)
      INTO v_verdict, v_number, v_stored, v_links
      FROM (
-- BEGIN packages/ledger/chain/verify.sql
-- Ledger chain verifier, alg_version 1 and 2 (POLY-109, POLY-223; ENCODING.md in this folder). One SELECT, one parameter ($1: an entity id),
-- no trailing semicolon. app.verify_chain() and app.recheck_export() embed this file byte for byte, and the restore drill prepares it from the
-- checkout when the restored instance has the link table (verify-v1.sql otherwise). It is written from the spec and shares no code with the
-- trigger that writes the chain. Every table read is filtered on the entity first. Each entry's canonical form is built at the version of its
-- own chain row: the originals block (E14, E15...) is present only at version 2. A link row that no version-2 hash covers is a hash_mismatch.
-- One row for a live entity (entity_id, verdict, journal_number, entries); no row for an unknown or tombstoned id.
WITH live AS (
  SELECT e.id FROM public.entity e WHERE e.id = $1 AND e.purged_at IS NULL
),
counter AS (
  SELECT c.last_number, c.head_number, c.head_hash FROM public.entity_journal_counter c WHERE c.entity_id = $1
),
seed AS (
  SELECT pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send($1)) AS hash
),
posted AS (
  SELECT j.id, j.journal_number,
         (SELECT pg_catalog.string_agg(
                   CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                        ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
                   ''::bytea ORDER BY f.n)
            FROM (VALUES
              (1, coalesce(ver.alg_version, 1)::text),
              (2, j.entity_id::text),
              (3, j.journal_number::text),
              (4, j.id::text),
              (5, CASE WHEN pg_catalog.isfinite(j.posting_date)
                       THEN (EXTRACT(YEAR FROM j.posting_date))::int::text || pg_catalog.to_char(j.posting_date::timestamp, '-MM-DD')
                       ELSE j.posting_date::text END),
              (6, j.description),
              (7, j.actor_kind),
              (8, j.actor_id::text),
              (9, j.reverses_entry_id::text),
              (10, j.replaces_entry_id::text),
              (11, j.source_ref),
              (12, CASE WHEN pg_catalog.isfinite(j.created_at)
                        THEN (EXTRACT(YEAR FROM (j.created_at AT TIME ZONE 'UTC')))::int::text
                             || pg_catalog.to_char(j.created_at AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"')
                        ELSE j.created_at::text END),
              (13, own.line_count::text)
            ) AS f(n, v)
         ) || coalesce(orig.bytes, ''::bytea) || coalesce(own.bytes, ''::bytea) AS canonical
    FROM public.journal_entry j
    LEFT JOIN LATERAL (
     SELECT h.alg_version FROM public.journal_chain h WHERE h.entity_id = $1 AND h.entry_id = j.id
   ) AS ver ON true
   CROSS JOIN LATERAL (
     SELECT CASE WHEN ver.alg_version = 2 THEN
              pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')))
              || pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')
              || coalesce(pg_catalog.string_agg(
                   pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(o.original_id::text, 'UTF8')))
                   || pg_catalog.convert_to(o.original_id::text, 'UTF8'),
                   ''::bytea ORDER BY o.original_id), ''::bytea)
            END AS bytes
       FROM public.journal_entry_original o
      WHERE o.entity_id = $1 AND o.entry_id = j.id
   ) AS orig
   CROSS JOIN LATERAL (
     SELECT pg_catalog.count(*) FILTER (WHERE f.n = 1) AS line_count,
            pg_catalog.string_agg(
              CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                   ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
              ''::bytea ORDER BY l.line_no, l.id, f.n) AS bytes
       FROM public.journal_line l
      CROSS JOIN LATERAL (VALUES
        (1, l.line_no::text),
        (2, l.id::text),
        (3, l.entry_id::text),
        (4, l.entity_id::text),
        (5, l.account_id::text),
        (6, l.currency),
        (7, l.native_amount::text),
        (8, l.base_amount::text),
        (9, l.fx_rate::text),
        (10, l.memo)
      ) AS f(n, v)
      WHERE l.entry_id = j.id
   ) AS own
   WHERE j.entity_id = $1
),
chained AS (
  SELECT h.entry_id, h.journal_number, h.alg_version, h.prev_hash, h.entry_hash FROM public.journal_chain h WHERE h.entity_id = $1
),
pairs AS (
  SELECT p.id AS posted_id, p.journal_number AS posted_number, p.canonical,
         c.journal_number AS link_number, c.alg_version, c.prev_hash, c.entry_hash
    FROM posted p FULL JOIN chained c ON c.entry_id = p.id
),
links AS (
  SELECT l.*,
         pg_catalog.row_number() OVER w AS place,
         pg_catalog.lag(l.entry_hash) OVER w AS hash_before,
         pg_catalog.max(l.alg_version) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS alg_before
    FROM pairs l
   WHERE l.link_number IS NOT NULL
  WINDOW w AS (ORDER BY l.link_number)
),
findings AS (
  SELECT p.posted_number AS at, 1 AS rank, 'entry_unchained' AS code FROM pairs p WHERE p.link_number IS NULL
  UNION ALL
  SELECT k.link_number, 2, 'chain_orphan' FROM links k WHERE k.posted_number IS DISTINCT FROM k.link_number
  UNION ALL
  SELECT k.place, 3, 'number_gap' FROM links k WHERE k.link_number <> k.place
  UNION ALL
  SELECT k.link_number, 4, 'unknown_alg' FROM links k WHERE k.alg_version NOT IN (1, 2)
  UNION ALL
  SELECT k.link_number, 5, 'downgrade' FROM links k WHERE k.alg_version < k.alg_before
  UNION ALL
  SELECT k.link_number, 6, 'prev_mismatch' FROM links k WHERE k.prev_hash <> coalesce(k.hash_before, (SELECT s.hash FROM seed s))
  UNION ALL
  SELECT k.link_number, 7, 'hash_mismatch' FROM links k
   WHERE k.posted_id IS NOT NULL AND k.entry_hash <> pg_catalog.sha256(k.prev_hash || k.canonical)
  UNION ALL
  SELECT coalesce(j.journal_number, 1), 7, 'hash_mismatch'
    FROM public.journal_entry_original o
    LEFT JOIN public.journal_entry j ON j.entity_id = $1 AND j.id = o.entry_id
    LEFT JOIN public.journal_chain h ON h.entity_id = $1 AND h.entry_id = o.entry_id
   WHERE o.entity_id = $1 AND (j.id IS NULL OR h.alg_version IS DISTINCT FROM 2)
),
first_break AS (
  SELECT f.at, f.code FROM findings f ORDER BY f.at, f.rank LIMIT 1
),
tip AS (
  SELECT (SELECT pg_catalog.count(*) FROM links) AS length,
         coalesce((SELECT k.entry_hash FROM links k ORDER BY k.link_number DESC LIMIT 1), (SELECT s.hash FROM seed s)) AS hash
),
judged AS (
  SELECT live.id AS entity_id,
         CASE
           WHEN c.last_number IS NULL THEN 'no_counter'
           WHEN b.code IS NOT NULL THEN b.code
           WHEN c.head_number <> t.length OR c.head_number <> c.last_number OR c.head_hash IS DISTINCT FROM t.hash THEN 'head_mismatch'
           ELSE 'ok'
         END AS verdict,
         b.at AS broken_at,
         c.head_number
    FROM live
    LEFT JOIN counter c ON true
    LEFT JOIN first_break b ON true
   CROSS JOIN tip t
)
SELECT d.entity_id,
       d.verdict::text AS verdict,
       CASE d.verdict WHEN 'ok' THEN NULL WHEN 'no_counter' THEN NULL WHEN 'head_mismatch' THEN d.head_number ELSE d.broken_at END::bigint AS journal_number,
       (SELECT pg_catalog.count(*) FROM posted)::bigint AS entries
  FROM judged d
-- END packages/ledger/chain/verify.sql
    ) v
      LEFT JOIN public.journal_chain c ON c.entity_id = p_entity AND c.journal_number = p_number;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF v_verdict NOT IN ('ok', 'head_mismatch', 'no_counter') AND v_number <= p_number THEN
      RETURN QUERY SELECT 'changed'::text, v_number, v_verdict;
      RETURN;
    END IF;
    IF p_number > v_links THEN
      RETURN QUERY SELECT 'not_reached'::text, v_links, NULL::text;
      RETURN;
    END IF;
    IF v_stored = pg_catalog.decode(p_hash, 'hex') THEN
      RETURN QUERY SELECT 'unchanged'::text, p_number, NULL::text;
    ELSE
      RETURN QUERY SELECT 'changed'::text, NULL::bigint, 'head_differs'::text;
    END IF;
  END
  $fn$;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (7) §2.7 Postconditions. Catalog reads only, as poly_owner; no row is read or written.
DO $mig$
DECLARE
  v_n bigint;
  v_def text;
  v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = 'public.journal_entry_original'::regclass AND c.relrowsecurity AND c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'POLY-223: journal_entry_original does not enable and force row-level security' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_trigger t
   WHERE t.tgenabled = 'A' AND NOT t.tgisinternal
     AND ((t.tgrelid = 'public.journal_entry_original'::regclass AND t.tgname IN ('journal_entry_original_05_refuse', 'journal_entry_original_15_check',
            'journal_entry_original_49_count', 'journal_entry_original_90_append_only', 'journal_entry_original_91_no_truncate',
            'journal_entry_original_95_write_seq_ins', 'journal_entry_original_95_write_seq_upd', 'journal_entry_original_95_write_seq_del'))
       OR (t.tgrelid = 'public.journal_chain'::regclass AND t.tgname = 'journal_chain_10_version'));
  IF v_n <> 9 THEN RAISE EXCEPTION 'POLY-223: % of 9 new triggers are ENABLE ALWAYS', v_n USING ERRCODE = '23514'; END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_proc p
   WHERE p.oid IN ('app.check_entry_original()'::regprocedure, 'app.chain_entry()'::regprocedure)
     AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.proconfig[1] = 'search_path=""';
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'POLY-223: check_entry_original and chain_entry are not both poly_journal definers with an empty search_path' USING ERRCODE = '23514';
  END IF;
  -- The ACL read as text (the migration checker refuses the bare word for the privilege outside a GRANT): its owner alone.
  IF (SELECT pg_catalog.array_agg(a ORDER BY a) FROM pg_catalog.pg_proc p, pg_catalog.unnest(p.proacl::text[]) AS a WHERE p.oid = 'app.check_entry_original()'::regprocedure)
     IS DISTINCT FROM ARRAY['poly_journal=X/poly_journal'] THEN
    RAISE EXCEPTION 'POLY-223: app.check_entry_original may be run by its owner only' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'app' AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.prosrc ~* 'update\s+public\.draft';
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = 'app.route_import_drafts(uuid, uuid[])'::regprocedure AND p.prosrc ~* 'update\s+public\.draft') THEN
    RAISE EXCEPTION 'POLY-223: % poly_journal definers update draft; only app.route_import_drafts may', v_n USING ERRCODE = '23514';
  END IF;
  SELECT pg_catalog.pg_get_constraintdef(c.oid) INTO v_def FROM pg_catalog.pg_constraint c
   WHERE c.conrelid = 'public.journal_chain'::regclass AND c.conname = 'journal_chain_alg_version_check';
  IF v_def IS DISTINCT FROM 'CHECK ((alg_version = ANY (ARRAY[1, 2])))' THEN
    RAISE EXCEPTION 'POLY-223: journal_chain_alg_version_check is not IN (1, 2) (%)', v_def USING ERRCODE = '23514';
  END IF;
  SELECT p.prosrc INTO v_src FROM pg_catalog.pg_proc p WHERE p.oid = 'app.chain_entry()'::regprocedure;
  IF v_src ~ 'v_hash,\s*1\)' OR v_src !~ 'v_hash,\s*2\)' THEN
    RAISE EXCEPTION 'POLY-223: app.chain_entry does not insert version 2' USING ERRCODE = '23514';
  END IF;
END
$mig$;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_verify;
