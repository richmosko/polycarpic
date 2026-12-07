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

-- (4) poly_verify (§5.3): the role that judges the chain, never the one that writes it.
GRANT USAGE ON SCHEMA app TO poly_verify;--> statement-breakpoint
GRANT SELECT ON public.journal_entry, public.journal_line, public.journal_chain, public.entity_journal_counter TO poly_verify;--> statement-breakpoint
GRANT SELECT (id, name, purged_at) ON public.entity TO poly_verify;--> statement-breakpoint
GRANT SELECT (entity_id, user_id, role) ON public.membership TO poly_verify;--> statement-breakpoint
-- public."user" has no row-level security (a sign-in table, C-13's exemption), so this column grant has no policy beside it.
GRANT SELECT (id, email) ON public."user" TO poly_verify;--> statement-breakpoint
GRANT SELECT (entity_id, kind, created_at) ON public.audit_event TO poly_verify;--> statement-breakpoint
GRANT INSERT (entity_id, actor, kind, payload) ON public.audit_event TO poly_verify;--> statement-breakpoint
GRANT INSERT (entity_id, recipient_user_id, kind, payload) ON public.notification TO poly_verify;--> statement-breakpoint
GRANT INSERT (user_id, kind, to_address, payload) ON app.mail_outbox TO poly_verify;--> statement-breakpoint
CREATE POLICY journal_entry_verify_select ON public.journal_entry FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY journal_line_verify_select ON public.journal_line FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY journal_chain_verify_select ON public.journal_chain FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY counter_verify_select ON public.entity_journal_counter FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY entity_verify_select ON public.entity FOR SELECT TO poly_verify USING (true);--> statement-breakpoint
CREATE POLICY membership_verify_select ON public.membership FOR SELECT TO poly_verify USING (role = 'owner');--> statement-breakpoint
CREATE POLICY audit_event_verify_select ON public.audit_event FOR SELECT TO poly_verify
  USING (kind IN ('ledger.chain_break', 'ledger.chain_verified'));--> statement-breakpoint
CREATE POLICY audit_event_verify_insert ON public.audit_event FOR INSERT TO poly_verify
  WITH CHECK (actor = 'system' AND entity_id IS NOT NULL AND kind IN ('ledger.chain_break', 'ledger.chain_verified'));--> statement-breakpoint
CREATE POLICY notification_verify_insert ON public.notification FOR INSERT TO poly_verify
  WITH CHECK (kind = 'ledger.chain_break' AND EXISTS (
    SELECT 1 FROM public.membership m
     WHERE m.entity_id = notification.entity_id AND m.user_id = notification.recipient_user_id AND m.role = 'owner'));--> statement-breakpoint
CREATE POLICY mail_outbox_verify_insert ON app.mail_outbox FOR INSERT TO poly_verify
  WITH CHECK (kind = 'ledger_chain_break'
    AND to_address = (SELECT u.email FROM public."user" u WHERE u.id = mail_outbox.user_id)
    AND EXISTS (
      SELECT 1 FROM public.membership m
       WHERE m.user_id = mail_outbox.user_id AND m.role = 'owner' AND m.entity_id::text = mail_outbox.payload ->> 'entity_id'));--> statement-breakpoint

GRANT CREATE ON SCHEMA app TO poly_verify;--> statement-breakpoint
SET ROLE poly_verify;--> statement-breakpoint

-- The ids of the live entities and nothing else.
CREATE FUNCTION app.verify_targets() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  SET TimeZone = 'UTC'
  SET DateStyle = 'ISO, YMD'
  SET IntervalStyle = 'postgres'
  SET bytea_output = 'hex'
  AS $fn$ SELECT e.id FROM public.entity e WHERE e.purged_at IS NULL ORDER BY e.id $fn$;--> statement-breakpoint

-- One entity: recompute, then record the verdict. The query between the markers is the repository's file, byte for byte.
CREATE FUNCTION app.verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint)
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
-- BEGIN packages/ledger/chain/verify-v1.sql
-- Ledger chain verifier, alg_version 1 (POLY-109; ENCODING.md in this folder). One SELECT, one parameter ($1: an entity id), no trailing
-- semicolon. app.verify_chain() embeds this file byte for byte, and the restore drill prepares it from the checkout. It is written from the
-- spec and shares no code with the trigger that writes the chain. Every table read is filtered on the entity first.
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
              (1, '1'),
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
         ) || coalesce(own.bytes, ''::bytea) AS canonical
    FROM public.journal_entry j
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
  SELECT k.link_number, 4, 'unknown_alg' FROM links k WHERE k.alg_version <> 1
  UNION ALL
  SELECT k.link_number, 5, 'downgrade' FROM links k WHERE k.alg_version < k.alg_before
  UNION ALL
  SELECT k.link_number, 6, 'prev_mismatch' FROM links k WHERE k.prev_hash <> coalesce(k.hash_before, (SELECT s.hash FROM seed s))
  UNION ALL
  SELECT k.link_number, 7, 'hash_mismatch' FROM links k
   WHERE k.posted_id IS NOT NULL AND k.entry_hash <> pg_catalog.sha256(k.prev_hash || k.canonical)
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
-- END packages/ledger/chain/verify-v1.sql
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
REVOKE EXECUTE ON FUNCTION app.verify_targets(), app.verify_chain(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.verify_targets(), app.verify_chain(uuid) TO poly_worker;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_verify;--> statement-breakpoint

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

-- (8) The owners' mail about a broken chain.
ALTER TABLE app.mail_outbox DROP CONSTRAINT mail_outbox_kind_check;--> statement-breakpoint
ALTER TABLE app.mail_outbox ADD CONSTRAINT mail_outbox_kind_check CHECK (kind IN ('method_added','method_removed','backup_codes_replaced','backup_code_used','password_changed','provider_linked','provider_unlinked','second_step_reset','invitation','role_offer','ledger_chain_break'));--> statement-breakpoint

-- (9) poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.chain_entry(), app.journal_line_chain_guard() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal;
