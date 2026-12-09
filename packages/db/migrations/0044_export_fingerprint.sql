-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-110 (arch-ruling R4, R5; seceng S1-S31, Addenda A-C, RV1-RV7): the export. It touches rows that already exist in one place: the
-- backfill of app.entity_write_seq (one row at 0 per live entity, as 0034 did for the counter). Everything else is objects.
-- Order: (1) the write sequence, (2) bump_write_seq and the triggers on the exported tables, the entity trigger and the backfill,
-- (3) export_begun and poly_govern's reads, (4) begin_export, complete_export, export_mail_actor, (5) recheck_export.
-- Ends on poly_owner, with CREATE on app revoked.

GRANT CREATE ON SCHEMA app TO poly_journal, poly_govern, poly_verify;--> statement-breakpoint

-- (1) R4: the per-entity write sequence. poly_journal is its only writer; no login role holds anything on it (B4).
CREATE TABLE app.entity_write_seq (
  entity_id uuid PRIMARY KEY REFERENCES public.entity(id),
  seq       bigint NOT NULL DEFAULT 0 CONSTRAINT entity_write_seq_seq_check CHECK (seq >= 0)
);--> statement-breakpoint
ALTER TABLE app.entity_write_seq ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.entity_write_seq FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.entity_write_seq FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT ON app.entity_write_seq TO poly_journal;--> statement-breakpoint
GRANT UPDATE (seq) ON app.entity_write_seq TO poly_journal;--> statement-breakpoint
GRANT SELECT ON app.entity_write_seq TO poly_govern;--> statement-breakpoint
GRANT SELECT, DELETE ON app.entity_write_seq TO poly_purge;--> statement-breakpoint
CREATE POLICY entity_write_seq_journal_select ON app.entity_write_seq FOR SELECT TO poly_journal USING (true);--> statement-breakpoint
CREATE POLICY entity_write_seq_journal_insert ON app.entity_write_seq FOR INSERT TO poly_journal WITH CHECK (seq = 0);--> statement-breakpoint
CREATE POLICY entity_write_seq_journal_update ON app.entity_write_seq FOR UPDATE TO poly_journal USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY entity_write_seq_govern_select ON app.entity_write_seq FOR SELECT TO poly_govern USING (true);--> statement-breakpoint
CREATE POLICY entity_write_seq_purge_select ON app.entity_write_seq FOR SELECT TO poly_purge USING (true);--> statement-breakpoint
CREATE POLICY entity_write_seq_purge_delete ON app.entity_write_seq FOR DELETE TO poly_purge USING (true);--> statement-breakpoint
CREATE TRIGGER entity_write_seq_91_no_truncate BEFORE TRUNCATE ON app.entity_write_seq FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
ALTER TABLE app.entity_write_seq ENABLE ALWAYS TRIGGER entity_write_seq_91_no_truncate;--> statement-breakpoint

-- (2) poly_journal's two functions.
SET ROLE poly_journal;--> statement-breakpoint

-- The row's creator, as create_journal_counter is for the counter. A trigger function: no login role can call it.
CREATE FUNCTION app.create_write_seq() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    INSERT INTO app.entity_write_seq (entity_id, seq) VALUES (NEW.id, 0);
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- The only bump. One call per statement: the distinct entity ids of the old and new rows are locked in ascending order, then raised by one.
-- A statement trigger with transition tables takes one event, so there is one trigger per event; each branch names only the table that exists.
CREATE FUNCTION app.bump_write_seq() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF TG_OP = 'INSERT' THEN
      PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id IN (SELECT x.entity_id FROM n x) ORDER BY s.entity_id FOR UPDATE;
      UPDATE app.entity_write_seq s SET seq = s.seq + 1 WHERE s.entity_id IN (SELECT x.entity_id FROM n x);
    ELSIF TG_OP = 'DELETE' THEN
      PERFORM 1 FROM app.entity_write_seq s WHERE s.entity_id IN (SELECT x.entity_id FROM o x) ORDER BY s.entity_id FOR UPDATE;
      UPDATE app.entity_write_seq s SET seq = s.seq + 1 WHERE s.entity_id IN (SELECT x.entity_id FROM o x);
    ELSE
      PERFORM 1 FROM app.entity_write_seq s
       WHERE s.entity_id IN (SELECT x.entity_id FROM o x UNION SELECT y.entity_id FROM n y) ORDER BY s.entity_id FOR UPDATE;
      UPDATE app.entity_write_seq s SET seq = s.seq + 1
       WHERE s.entity_id IN (SELECT x.entity_id FROM o x UNION SELECT y.entity_id FROM n y);
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.create_write_seq(), app.bump_write_seq() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.create_write_seq(), app.bump_write_seq() TO poly_owner;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint

CREATE TRIGGER entity_89_write_seq AFTER INSERT ON public.entity
  FOR EACH ROW EXECUTE FUNCTION app.create_write_seq();--> statement-breakpoint
ALTER TABLE public.entity ENABLE ALWAYS TRIGGER entity_89_write_seq;--> statement-breakpoint

-- One trigger per exported table and event, ENABLE ALWAYS so a session in replica mode bumps too. The catalog test holds this list equal to
-- the derived export list, both ways (B4).
CREATE TRIGGER journal_entry_95_write_seq_ins AFTER INSERT ON public.journal_entry REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_entry_95_write_seq_upd AFTER UPDATE ON public.journal_entry REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_entry_95_write_seq_del AFTER DELETE ON public.journal_entry REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_95_write_seq_ins, ENABLE ALWAYS TRIGGER journal_entry_95_write_seq_upd, ENABLE ALWAYS TRIGGER journal_entry_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER journal_line_95_write_seq_ins AFTER INSERT ON public.journal_line REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_line_95_write_seq_upd AFTER UPDATE ON public.journal_line REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_line_95_write_seq_del AFTER DELETE ON public.journal_line REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_95_write_seq_ins, ENABLE ALWAYS TRIGGER journal_line_95_write_seq_upd, ENABLE ALWAYS TRIGGER journal_line_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER journal_chain_95_write_seq_ins AFTER INSERT ON public.journal_chain REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_chain_95_write_seq_upd AFTER UPDATE ON public.journal_chain REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER journal_chain_95_write_seq_del AFTER DELETE ON public.journal_chain REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER journal_chain_95_write_seq_ins, ENABLE ALWAYS TRIGGER journal_chain_95_write_seq_upd, ENABLE ALWAYS TRIGGER journal_chain_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_95_write_seq_ins AFTER INSERT ON public.entity_journal_counter REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_95_write_seq_upd AFTER UPDATE ON public.entity_journal_counter REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER entity_journal_counter_95_write_seq_del AFTER DELETE ON public.entity_journal_counter REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.entity_journal_counter ENABLE ALWAYS TRIGGER entity_journal_counter_95_write_seq_ins, ENABLE ALWAYS TRIGGER entity_journal_counter_95_write_seq_upd, ENABLE ALWAYS TRIGGER entity_journal_counter_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER ledger_account_95_write_seq_ins AFTER INSERT ON public.ledger_account REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER ledger_account_95_write_seq_upd AFTER UPDATE ON public.ledger_account REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER ledger_account_95_write_seq_del AFTER DELETE ON public.ledger_account REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_95_write_seq_ins, ENABLE ALWAYS TRIGGER ledger_account_95_write_seq_upd, ENABLE ALWAYS TRIGGER ledger_account_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER custodial_account_95_write_seq_ins AFTER INSERT ON public.custodial_account REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER custodial_account_95_write_seq_upd AFTER UPDATE ON public.custodial_account REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER custodial_account_95_write_seq_del AFTER DELETE ON public.custodial_account REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.custodial_account ENABLE ALWAYS TRIGGER custodial_account_95_write_seq_ins, ENABLE ALWAYS TRIGGER custodial_account_95_write_seq_upd, ENABLE ALWAYS TRIGGER custodial_account_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER raw_transaction_95_write_seq_ins AFTER INSERT ON public.raw_transaction REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER raw_transaction_95_write_seq_upd AFTER UPDATE ON public.raw_transaction REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER raw_transaction_95_write_seq_del AFTER DELETE ON public.raw_transaction REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.raw_transaction ENABLE ALWAYS TRIGGER raw_transaction_95_write_seq_ins, ENABLE ALWAYS TRIGGER raw_transaction_95_write_seq_upd, ENABLE ALWAYS TRIGGER raw_transaction_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER raw_transaction_payload_95_write_seq_ins AFTER INSERT ON public.raw_transaction_payload REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER raw_transaction_payload_95_write_seq_upd AFTER UPDATE ON public.raw_transaction_payload REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER raw_transaction_payload_95_write_seq_del AFTER DELETE ON public.raw_transaction_payload REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.raw_transaction_payload ENABLE ALWAYS TRIGGER raw_transaction_payload_95_write_seq_ins, ENABLE ALWAYS TRIGGER raw_transaction_payload_95_write_seq_upd, ENABLE ALWAYS TRIGGER raw_transaction_payload_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER import_batch_95_write_seq_ins AFTER INSERT ON public.import_batch REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER import_batch_95_write_seq_upd AFTER UPDATE ON public.import_batch REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER import_batch_95_write_seq_del AFTER DELETE ON public.import_batch REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.import_batch ENABLE ALWAYS TRIGGER import_batch_95_write_seq_ins, ENABLE ALWAYS TRIGGER import_batch_95_write_seq_upd, ENABLE ALWAYS TRIGGER import_batch_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER provider_account_95_write_seq_ins AFTER INSERT ON public.provider_account REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_account_95_write_seq_upd AFTER UPDATE ON public.provider_account REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_account_95_write_seq_del AFTER DELETE ON public.provider_account REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.provider_account ENABLE ALWAYS TRIGGER provider_account_95_write_seq_ins, ENABLE ALWAYS TRIGGER provider_account_95_write_seq_upd, ENABLE ALWAYS TRIGGER provider_account_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER provider_connection_95_write_seq_ins AFTER INSERT ON public.provider_connection REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_connection_95_write_seq_upd AFTER UPDATE ON public.provider_connection REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER provider_connection_95_write_seq_del AFTER DELETE ON public.provider_connection REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.provider_connection ENABLE ALWAYS TRIGGER provider_connection_95_write_seq_ins, ENABLE ALWAYS TRIGGER provider_connection_95_write_seq_upd, ENABLE ALWAYS TRIGGER provider_connection_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER draft_95_write_seq_ins AFTER INSERT ON public.draft REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER draft_95_write_seq_upd AFTER UPDATE ON public.draft REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER draft_95_write_seq_del AFTER DELETE ON public.draft REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_95_write_seq_ins, ENABLE ALWAYS TRIGGER draft_95_write_seq_upd, ENABLE ALWAYS TRIGGER draft_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER draft_line_95_write_seq_ins AFTER INSERT ON public.draft_line REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER draft_line_95_write_seq_upd AFTER UPDATE ON public.draft_line REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER draft_line_95_write_seq_del AFTER DELETE ON public.draft_line REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.draft_line ENABLE ALWAYS TRIGGER draft_line_95_write_seq_ins, ENABLE ALWAYS TRIGGER draft_line_95_write_seq_upd, ENABLE ALWAYS TRIGGER draft_line_95_write_seq_del;--> statement-breakpoint
CREATE TRIGGER rule_95_write_seq_ins AFTER INSERT ON public.rule REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER rule_95_write_seq_upd AFTER UPDATE ON public.rule REFERENCING OLD TABLE AS o NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
CREATE TRIGGER rule_95_write_seq_del AFTER DELETE ON public.rule REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app.bump_write_seq();--> statement-breakpoint
ALTER TABLE public.rule ENABLE ALWAYS TRIGGER rule_95_write_seq_ins, ENABLE ALWAYS TRIGGER rule_95_write_seq_upd, ENABLE ALWAYS TRIGGER rule_95_write_seq_del;--> statement-breakpoint

-- The backfill: one row at 0 for every live entity, written by poly_journal through its own INSERT policy. The temporary read of entity is
-- column-exact, limited to live rows, and gone again in this file. A clash fails the migration loudly.
GRANT SELECT (id, purged_at) ON public.entity TO poly_journal;--> statement-breakpoint
CREATE POLICY entity_write_seq_backfill ON public.entity FOR SELECT TO poly_journal USING (purged_at IS NULL);--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
INSERT INTO app.entity_write_seq (entity_id, seq) SELECT e.id, 0 FROM public.entity e WHERE e.purged_at IS NULL;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
DROP POLICY entity_write_seq_backfill ON public.entity;--> statement-breakpoint
REVOKE SELECT (id, purged_at) ON public.entity FROM poly_journal;--> statement-breakpoint

-- poly_journal granted poly_owner its EXECUTE, so poly_journal takes it back.
SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.create_write_seq(), app.bump_write_seq() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (3) R5.2, R5.3: the begin evidence, and poly_govern's read of the head (RV4: exactly these columns).
CREATE TABLE app.export_begun (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  xid       xid8 NOT NULL UNIQUE,
  user_id   uuid NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  for_entity uuid NOT NULL REFERENCES public.entity(id),
  marker    bigint NOT NULL,
  head      jsonb
);--> statement-breakpoint
ALTER TABLE app.export_begun ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.export_begun FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON app.export_begun FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON app.export_begun TO poly_govern;--> statement-breakpoint
CREATE POLICY export_begun_read ON app.export_begun FOR SELECT TO poly_govern USING (true);--> statement-breakpoint
CREATE POLICY export_begun_insert ON app.export_begun FOR INSERT TO poly_govern WITH CHECK (true);--> statement-breakpoint
CREATE POLICY export_begun_delete ON app.export_begun FOR DELETE TO poly_govern USING (true);--> statement-breakpoint
CREATE TRIGGER export_begun_no_truncate BEFORE TRUNCATE ON app.export_begun FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_truncate();--> statement-breakpoint
-- Addendum I: no begun export survives a commit. Owned by poly_govern, no login role may execute it.
SET ROLE poly_govern;--> statement-breakpoint
CREATE FUNCTION app.refuse_open_export() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  BEGIN
    IF EXISTS (SELECT 1 FROM app.export_begun b WHERE b.xid = NEW.xid) THEN
      RAISE EXCEPTION 'export_not_completed' USING ERRCODE = '55000';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_open_export() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only until the trigger exists.
GRANT EXECUTE ON FUNCTION app.refuse_open_export() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER export_begun_90_completed_by_commit AFTER INSERT ON app.export_begun
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.refuse_open_export();--> statement-breakpoint
SET ROLE poly_govern;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.refuse_open_export() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
GRANT SELECT (entity_id, head_number) ON public.entity_journal_counter TO poly_govern;--> statement-breakpoint
GRANT SELECT (entity_id, journal_number, entry_hash, alg_version) ON public.journal_chain TO poly_govern;--> statement-breakpoint
CREATE POLICY counter_govern_select ON public.entity_journal_counter FOR SELECT TO poly_govern USING (true);--> statement-breakpoint
CREATE POLICY journal_chain_govern_select ON public.journal_chain FOR SELECT TO poly_govern USING (true);--> statement-breakpoint

-- complete_export mails every owner (Addendum H1): poly_govern reads the owner rows of the entity whose export the marker user began in this transaction, and nothing else.
CREATE POLICY membership_govern_export_owners ON public.membership FOR SELECT TO poly_govern
  USING (role = 'owner' AND EXISTS (
    SELECT 1 FROM app.export_begun b
     WHERE b.xid = pg_catalog.pg_current_xact_id_if_assigned()
       AND b.for_entity = membership.entity_id
       AND b.user_id = app.current_user_id()));--> statement-breakpoint

-- (4) R5.3, R5.4, R8a: poly_govern's three definers.
SET ROLE poly_govern;--> statement-breakpoint

-- S1's order, as issue_invitation's: the lock, the step-up, the role. Nothing of the entity is read before the third check.
CREATE FUNCTION app.begin_export(p_entity uuid) RETURNS TABLE (marker text, journal_number text, entry_hash text, alg_version smallint, exported_at text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  #variable_conflict use_column
  DECLARE
    v_uid uuid := app.current_user_id();
    v_seq bigint;
    v_number bigint;
    v_hash bytea;
    v_alg smallint;
  BEGIN
    IF app.seat_locked(p_entity, v_uid) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF NOT app.recent_auth_ok() THEN
      RAISE EXCEPTION 'step_up_required' USING ERRCODE = '42501';
    END IF;
    IF app.member_role(p_entity, v_uid) IS DISTINCT FROM 'owner' THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    IF pg_catalog.current_setting('transaction_isolation') NOT IN ('repeatable read', 'serializable') THEN
      RAISE EXCEPTION 'export_needs_snapshot' USING ERRCODE = '42501';
    END IF;
    IF NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('polycarpic.export.' || p_entity::text, 0)) THEN
      RAISE EXCEPTION 'export_in_progress' USING ERRCODE = '55P03';
    END IF;
    IF EXISTS (SELECT 1 FROM app.export_begun b WHERE b.xid = pg_catalog.pg_current_xact_id()) THEN
      RAISE EXCEPTION 'export_begun' USING ERRCODE = '42501';
    END IF;
    SELECT s.seq INTO v_seq FROM app.entity_write_seq s WHERE s.entity_id = p_entity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001';
    END IF;
    SELECT h.journal_number, h.entry_hash, h.alg_version INTO v_number, v_hash, v_alg
      FROM public.entity_journal_counter c
      JOIN public.journal_chain h ON h.entity_id = c.entity_id AND h.journal_number = c.head_number
     WHERE c.entity_id = p_entity;
    INSERT INTO app.export_begun (xid, user_id, for_entity, marker, head)
    VALUES (pg_catalog.pg_current_xact_id(), v_uid, p_entity, v_seq,
            CASE WHEN v_number IS NULL THEN NULL
                 ELSE pg_catalog.jsonb_build_object('journal_number', v_number::text, 'entry_hash', pg_catalog.encode(v_hash, 'hex'), 'alg_version', v_alg) END);
    -- now() is fixed for the transaction, so this is the instant complete_export's event row carries as created_at (Addendum 1, item 9).
    RETURN QUERY SELECT v_seq::text, v_number::text, pg_catalog.encode(v_hash, 'hex'), v_alg,
      pg_catalog.to_char(pg_catalog.now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  END
  $fn$;--> statement-breakpoint

-- The only function that writes the export's receipt: it needs the begin row of this transaction, this user and this entity (S15), and
-- consumes it. The event is the receipt (S14, C2). One mail row per owner, the exporter included (A4); none carries the exporter's name (C1).
CREATE FUNCTION app.complete_export(p_entity uuid, p_sha256 text, p_bytes bigint) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_uid uuid := app.current_user_id();
    v_marker bigint;
    v_head jsonb;
    v_id uuid;
    v_at timestamptz;
    v_name text;
  BEGIN
    SELECT b.marker, b.head INTO v_marker, v_head FROM app.export_begun b
     WHERE b.xid = pg_catalog.pg_current_xact_id() AND b.user_id = v_uid AND b.for_entity = p_entity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'export_not_begun' USING ERRCODE = '42501';
    END IF;
    IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'export_bad_sha256' USING ERRCODE = '22023';
    END IF;
    IF p_bytes IS NULL OR p_bytes <= 0 THEN
      RAISE EXCEPTION 'export_bad_bytes' USING ERRCODE = '22023';
    END IF;
    v_id := pg_catalog.gen_random_uuid();
    v_at := pg_catalog.now();
    INSERT INTO public.audit_event (id, entity_id, actor_user_id, actor, kind, payload)
    VALUES (v_id, p_entity, v_uid, 'user', 'export.completed',
            pg_catalog.jsonb_build_object('sha256', p_sha256, 'bytes', p_bytes, 'format_version', 1, 'marker', v_marker::text, 'head', v_head));
    SELECT e.name INTO v_name FROM public.entity e WHERE e.id = p_entity;
    INSERT INTO app.mail_outbox (user_id, kind, to_address, payload)
    SELECT u.id, 'export_completed', u.email,
           pg_catalog.jsonb_build_object('event_id', v_id, 'exporter_user_id', v_uid, 'at', v_at, 'entity_name', v_name, 'head', v_head, 'sha256', p_sha256)
      FROM public.membership m JOIN public."user" u ON u.id = m.user_id
     WHERE m.entity_id = p_entity AND m.role = 'owner';
    -- the owners are read above, while the begun row exists (Addendum H1); now it is consumed
    DELETE FROM app.export_begun b WHERE b.xid = pg_catalog.pg_current_xact_id();
    RETURN v_id;
  END
  $fn$;--> statement-breakpoint

-- R8a: the exporter's display name, read when the mail is sent. Zero rows for any other kind and for an unknown id (RV5). The stripping is
-- C1's: control characters, the bidi marks and the bidi isolates; then a cap of 64 characters ending in an ellipsis. Never the address.
CREATE FUNCTION app.export_mail_actor(p_outbox uuid) RETURNS TABLE (is_exporter boolean, name text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
    SELECT (o.user_id::text = o.payload ->> 'exporter_user_id') AS is_exporter,
           (SELECT CASE WHEN pg_catalog.char_length(c.s) = 0 THEN NULL
                        WHEN pg_catalog.char_length(c.s) > 64 THEN pg_catalog.left(c.s, 63) || pg_catalog.chr(8230)
                        ELSE c.s END
              FROM (SELECT pg_catalog.regexp_replace(coalesce(u.name, ''), '[\u0001-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]', '', 'g') AS s) c) AS name
      FROM app.mail_outbox o
      LEFT JOIN public."user" u ON u.id::text = o.payload ->> 'exporter_user_id'
     WHERE o.id = p_outbox AND o.kind = 'export_completed'
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.begin_export(uuid), app.complete_export(uuid, text, bigint), app.export_mail_actor(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.begin_export(uuid), app.complete_export(uuid, text, bigint) TO poly_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.export_mail_actor(uuid) TO poly_worker;--> statement-breakpoint

-- The owners' export mail is a new outbox kind.
SET ROLE poly_owner;--> statement-breakpoint
ALTER TABLE app.mail_outbox DROP CONSTRAINT mail_outbox_kind_check;--> statement-breakpoint
ALTER TABLE app.mail_outbox ADD CONSTRAINT mail_outbox_kind_check CHECK (kind IN ('method_added','method_removed','backup_codes_replaced','backup_code_used','password_changed','provider_linked','provider_unlinked','second_step_reset','invitation','role_offer','ledger_chain_break','export_completed'));--> statement-breakpoint

-- (5) R5.5: the caller checks poly_verify needs for the re-check, granted by name by their owners.
SET ROLE poly_authz;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.seat_locked(uuid, uuid), app.member_role(uuid, uuid) TO poly_verify;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_user_id() TO poly_verify;--> statement-breakpoint
-- app.current_user_id() reads the identity marker as its caller.
GRANT SELECT ON app.tx_identity TO poly_verify;--> statement-breakpoint
ALTER POLICY tx_identity_own ON app.tx_identity
  TO poly_app, poly_worker, poly_auth, poly_authz, poly_purge, poly_rollup, poly_graph, poly_stake, poly_govern, poly_journal, poly_verify;--> statement-breakpoint
SET ROLE poly_verify;--> statement-breakpoint

-- The re-check: lock, then role (no step-up, A9), then the verifier's query between the markers (the repository's file, byte for byte), then the
-- answer of S21. The verifier reports the lowest-numbered finding anywhere, so a break above n cannot mask one at or below n (Addendum 1, RV1).
CREATE FUNCTION app.recheck_export(p_entity uuid, p_number bigint, p_hash text) RETURNS TABLE (result text, journal_number bigint, code text)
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
    IF p_number <= 0 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'recheck_bad_head' USING ERRCODE = '22023';
    END IF;
    -- One statement, one snapshot at any isolation level: the verifier's answer, the stored hash at p_number and the link count (Addendum 2, A2.2).
    SELECT v.verdict, v.journal_number, c.entry_hash, (SELECT pg_catalog.count(*) FROM public.journal_chain h WHERE h.entity_id = p_entity)
      INTO v_verdict, v_number, v_stored, v_links
      FROM (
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
REVOKE EXECUTE ON FUNCTION app.recheck_export(uuid, bigint, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.recheck_export(uuid, bigint, text) TO poly_app;--> statement-breakpoint

SET ROLE poly_owner;--> statement-breakpoint
REVOKE CREATE ON SCHEMA app FROM poly_journal, poly_govern, poly_verify;
