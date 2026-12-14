-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-219 ruling §2 (reviews/POLY-219/ruling.md @ cc08f004; seceng preconditions X1 to X7, M1, X5a to X5c; conditions SC2 to SC4, SC10, SC11):
-- correcting an imported entry. The database moves every draft of the corrected entry to its replacement by itself; the app never issues that UPDATE.
-- Order: (1) poly_journal's one grant and policy, (2) D14's exception in app.refuse_posted_draft (invoker, poly_owner), (3) the two definers as
-- poly_journal, (4) their triggers, ENABLE ALWAYS, (5) the postconditions.
--
-- Does any statement here touch a row that already exists? No. Every statement is a catalog change; the postcondition reads the catalog only. A trigger
-- reads no existing row when it is added: drafts already linked to a reversed entry are not found here (staging read 0, POLY-219.md @ 6727fba3).
-- check_manual_entry (0055) is not replaced: S1 and R1 stay byte for byte (M2). M1 for an `import` replacement is held in app.repoint_import_drafts.
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) X5b: poly_journal gains UPDATE of draft.entry_id and one UPDATE policy, and nothing else. Its SELECT on draft (0040) is unchanged.
GRANT UPDATE (entry_id) ON public.draft TO poly_journal;--> statement-breakpoint
CREATE POLICY draft_journal_update ON public.draft FOR UPDATE TO poly_journal USING (true) WITH CHECK (true);--> statement-breakpoint

-- (2) D14 (0040) with one exception (X1 to X3, X5c): as poly_journal only, a posted draft moves from E to its replacement R when only entry_id changes,
-- R is the `import` replacement of E made in this transaction, and E's reversal was written in this transaction. The role test is the outer IF, so the
-- reads of created_txid run only as poly_journal. DELETE and NULL as NEW stay refused for every role. Invoker, poly_owner's; trigger draft_90_frozen unchanged.
CREATE OR REPLACE FUNCTION app.refuse_posted_draft() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $fn$
  BEGIN
    IF OLD.entry_id IS NOT NULL THEN
      IF TG_OP = 'UPDATE' AND current_user = 'poly_journal' AND NEW.entry_id IS NOT NULL THEN
        IF (pg_catalog.to_jsonb(NEW) - 'entry_id') = (pg_catalog.to_jsonb(OLD) - 'entry_id')
           AND EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = OLD.entity_id AND r.id = NEW.entry_id AND r.replaces_entry_id = OLD.entry_id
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

-- (3) poly_journal's definers.
GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- X5, X5a, M1: when an `import` replacement R of E is inserted, E must be `import` and reversed in this transaction; then every draft of E moves to R
-- (A2: the caller cannot choose which). Immediate, so it runs before any line of R and before the deferred import checks see R.
CREATE FUNCTION app.repoint_import_drafts() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_src text;
    v_n bigint;
  BEGIN
    SELECT e.source_ref INTO v_src FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.replaces_entry_id;
    IF v_src IS DISTINCT FROM 'import' THEN
      RAISE EXCEPTION 'journal entry % does not keep the source of the entry it replaces', NEW.id USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.entity_id = NEW.entity_id AND v.reverses_entry_id = NEW.replaces_entry_id
                     AND v.created_txid = pg_catalog.pg_current_xact_id()) THEN
      RAISE EXCEPTION 'journal entry % replaces an entry that is not reversed in this transaction', NEW.id USING ERRCODE = '23514';
    END IF;
    UPDATE public.draft SET entry_id = NEW.id WHERE entity_id = NEW.entity_id AND entry_id = NEW.replaces_entry_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n < 1 THEN
      RAISE EXCEPTION 'journal entry % replaces an entry that links no draft', NEW.id USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- X4: at commit, no draft links an entry that has a reversal. Scoped to the entry each event touches: (a) a reversal's insert checks the reversed
-- entry; (b) a draft's move checks OLD's entry and the draft's entry as it is now, re-read. Every event that can break the invariant queues its own
-- check, so an early fire under SET CONSTRAINTS ALL IMMEDIATE refuses (fails closed) rather than passing and being undone.
CREATE FUNCTION app.check_draft_entry_live() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_entries uuid[];
    v_entry uuid;
    v_draft uuid;
  BEGIN
    IF TG_TABLE_NAME = 'journal_entry' THEN
      v_entries := ARRAY[NEW.reverses_entry_id];
    ELSE
      v_entries := ARRAY[OLD.entry_id, (SELECT d.entry_id FROM public.draft d WHERE d.entity_id = NEW.entity_id AND d.id = NEW.id)];
    END IF;
    FOREACH v_entry IN ARRAY v_entries LOOP
      CONTINUE WHEN v_entry IS NULL;
      IF EXISTS (SELECT 1 FROM public.journal_entry r WHERE r.entity_id = NEW.entity_id AND r.reverses_entry_id = v_entry) THEN
        SELECT d.id INTO v_draft FROM public.draft d WHERE d.entity_id = NEW.entity_id AND d.entry_id = v_entry ORDER BY d.id LIMIT 1;
        IF FOUND THEN
          RAISE EXCEPTION 'journal entry % is reversed but draft % still links it', v_entry, v_draft USING ERRCODE = '23514';
        END IF;
      END IF;
    END LOOP;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.repoint_import_drafts(), app.check_draft_entry_live() FROM PUBLIC;--> statement-breakpoint
-- CREATE TRIGGER needs EXECUTE for its creator; poly_owner holds it only for this file.
GRANT EXECUTE ON FUNCTION app.repoint_import_drafts(), app.check_draft_entry_live() TO poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (4) The triggers. journal_entry_41 is immediate; the two _49 are deferred constraint triggers.
CREATE TRIGGER journal_entry_41_import_repoint AFTER INSERT ON public.journal_entry
  FOR EACH ROW WHEN (NEW.source_ref = 'import' AND NEW.replaces_entry_id IS NOT NULL) EXECUTE FUNCTION app.repoint_import_drafts();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_49_reversed_drafts AFTER INSERT ON public.journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.reverses_entry_id IS NOT NULL) EXECUTE FUNCTION app.check_draft_entry_live();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER draft_49_entry_live AFTER UPDATE OF entry_id ON public.draft
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_draft_entry_live();--> statement-breakpoint

SET ROLE poly_journal;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.repoint_import_drafts(), app.check_draft_entry_live() FROM poly_owner;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_41_import_repoint, ENABLE ALWAYS TRIGGER journal_entry_49_reversed_drafts;--> statement-breakpoint
ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_49_entry_live;--> statement-breakpoint

-- (5) Postconditions (§2.5, SC10). Catalog reads only, so they need no row access and run as poly_owner; no row is read or written.
DO $mig$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(*) INTO v_n FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND t.tgenabled = 'A'
     AND (c.relname, t.tgname) IN (('journal_entry', 'journal_entry_41_import_repoint'), ('journal_entry', 'journal_entry_49_reversed_drafts'), ('draft', 'draft_49_entry_live'));
  IF v_n <> 3 THEN RAISE EXCEPTION 'POLY-219: % of 3 new triggers are ENABLE ALWAYS', v_n USING ERRCODE = '23514'; END IF;
  IF NOT pg_catalog.has_column_privilege('poly_journal', 'public.draft', 'entry_id', 'UPDATE') THEN
    RAISE EXCEPTION 'POLY-219: poly_journal cannot update draft.entry_id' USING ERRCODE = '23514';
  END IF;
  IF pg_catalog.has_table_privilege('poly_journal', 'public.draft', 'INSERT') OR pg_catalog.has_table_privilege('poly_journal', 'public.draft', 'DELETE')
     OR pg_catalog.has_column_privilege('poly_journal', 'public.draft', 'memo', 'UPDATE') THEN
    RAISE EXCEPTION 'POLY-219: poly_journal holds more than UPDATE (entry_id) on draft' USING ERRCODE = '23514';
  END IF;
  IF NOT (pg_catalog.has_column_privilege('poly_app', 'public.draft', 'memo', 'UPDATE') AND pg_catalog.has_column_privilege('poly_app', 'public.draft', 'entry_id', 'UPDATE')) THEN
    RAISE EXCEPTION 'POLY-219: poly_app''s UPDATE (memo, entry_id) on draft changed' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'draft' AND 'poly_journal' = ANY (p.roles);
  IF v_n <> 2 THEN RAISE EXCEPTION 'POLY-219: poly_journal has % policies on draft, not 2 (select, update)', v_n USING ERRCODE = '23514'; END IF;
END
$mig$;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
