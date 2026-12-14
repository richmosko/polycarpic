-- Custom migration (generate --custom). Runs as session_user poly_migrator with SET ROLE poly_owner active (src/migrate.ts).
-- POLY-222 ruling §2 (reviews/POLY-222/ruling.md @ c3ba985c; seceng-conditions.md SC1 to SC3, SC9, SC10): ungroup a posted imported entry.
-- An `import` original may now have several `import` successors, and the drafts move to them only through one definer the app calls by name.
-- Order: (1) the key, (2) X5 narrowed, (3) the mover, (4) the postconditions. The definers are poly_journal's, as in 0056.
--
-- Does any statement here touch a row that already exists? No. Building the index reads every journal_entry row and none can fail, since the full
-- unique key it replaces held. Every other statement is a catalog change; the postconditions read the catalog only.
-- Ends on poly_owner, with CREATE on app revoked.

-- (1) §2.1 The key keeps its name and becomes a partial unique index: replacements of an `import` original are many (an ungroup), every other replacement,
-- a NULL marker included ("IS DISTINCT FROM"), stays one per original. A NULL marker cannot be inserted anyway (journal_entry_marked, 0054).
ALTER TABLE public.journal_entry DROP CONSTRAINT journal_entry_replaces_entry_id_key;--> statement-breakpoint
CREATE UNIQUE INDEX journal_entry_replaces_entry_id_key ON public.journal_entry USING btree (replaces_entry_id) WHERE source_ref IS DISTINCT FROM 'import';--> statement-breakpoint

GRANT CREATE ON SCHEMA app TO poly_journal;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint

-- (2) §2.2 X5 narrowed (A3): steps 1 and 2 byte for byte as 0056; steps 3 and 4 (the move of every draft) are gone. The drafts move by
-- app.route_import_drafts below, and X4 (draft_49_entry_live, journal_entry_49_reversed_drafts) still refuses at commit a draft left on the original.
-- Name, owner, trigger journal_entry_41_import_repoint, its WHEN and ENABLE ALWAYS are unchanged; CREATE OR REPLACE keeps the ACL.
CREATE OR REPLACE FUNCTION app.repoint_import_drafts() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_src text;
  BEGIN
    SELECT e.source_ref INTO v_src FROM public.journal_entry e WHERE e.entity_id = NEW.entity_id AND e.id = NEW.replaces_entry_id;
    IF v_src IS DISTINCT FROM 'import' THEN
      RAISE EXCEPTION 'journal entry % does not keep the source of the entry it replaces', NEW.id USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.entity_id = NEW.entity_id AND v.reverses_entry_id = NEW.replaces_entry_id
                     AND v.created_txid = pg_catalog.pg_current_xact_id()) THEN
      RAISE EXCEPTION 'journal entry % replaces an entry that is not reversed in this transaction', NEW.id USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END
  $fn$;--> statement-breakpoint

-- (3) §2.3 The mover (P9, A4): the named drafts of an `import` original move to its successor written in this transaction, as a manager of the entity
-- in a session. The entity is the successor's and the UPDATE matches only that entity's drafts of that original, so any other id refuses at step 5.
-- refuse_posted_draft (0056, unchanged) still holds X1 to X3 at each row.
CREATE FUNCTION app.route_import_drafts(p_successor uuid, p_drafts uuid[]) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = ''
  AS $fn$
  DECLARE
    v_user uuid := app.current_user_id();
    v_kind text;
    v_entity uuid;
    v_original uuid;
    v_n integer;
  BEGIN
    SELECT t.kind INTO v_kind FROM app.tx_identity t WHERE t.xid = pg_catalog.pg_current_xact_id_if_assigned();
    IF v_user IS NULL OR v_kind IS DISTINCT FROM 'session' THEN
      RAISE EXCEPTION 'no user in context' USING ERRCODE = '42501';
    END IF;
    SELECT s.entity_id, s.replaces_entry_id INTO v_entity, v_original FROM public.journal_entry s
     WHERE s.id = p_successor AND s.source_ref = 'import' AND s.reverses_entry_id IS NULL AND s.replaces_entry_id IS NOT NULL
       AND s.created_txid = pg_catalog.pg_current_xact_id();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'journal entry % is not an import replacement of this transaction', p_successor USING ERRCODE = '42501';
    END IF;
    IF NOT coalesce(app.has_role(v_entity, 'manager'), false) OR app.seat_locked(v_entity, v_user) IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'a draft is routed only by a manager' USING ERRCODE = '42501';
    END IF;
    IF p_drafts IS NULL OR coalesce(pg_catalog.cardinality(p_drafts), 0) < 1 OR pg_catalog.cardinality(p_drafts) > 200
       OR pg_catalog.cardinality(p_drafts) <> (SELECT count(DISTINCT x) FROM pg_catalog.unnest(p_drafts) AS x) THEN
      RAISE EXCEPTION 'a draft list is 1 to 200 distinct ids' USING ERRCODE = '22023';
    END IF;
    UPDATE public.draft SET entry_id = p_successor WHERE entity_id = v_entity AND entry_id = v_original AND id = ANY (p_drafts);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> pg_catalog.cardinality(p_drafts) THEN
      RAISE EXCEPTION 'a draft named is not a draft of journal entry %', v_original USING ERRCODE = '42501';
    END IF;
    RETURN v_n;
  END
  $fn$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.route_import_drafts(uuid, uuid[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.route_import_drafts(uuid, uuid[]) TO poly_app;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint

-- (4) §2.4 Postconditions. Catalog reads only, as poly_owner; no row is read or written.
DO $mig$
DECLARE
  v_n bigint;
  v_def text;
  v_fn oid := 'app.route_import_drafts(uuid, uuid[])'::regprocedure;
BEGIN
  SELECT pg_catalog.pg_get_indexdef(i.indexrelid) INTO v_def FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = 'journal_entry_replaces_entry_id_key' AND i.indisunique;
  IF v_def IS NULL OR v_def NOT LIKE '%WHERE (source_ref IS DISTINCT FROM ''import''::text)' THEN
    RAISE EXCEPTION 'POLY-222: journal_entry_replaces_entry_id_key is not the partial unique index (%)', v_def USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid = 'public.journal_entry'::regclass AND conname = 'journal_entry_replaces_entry_id_key') THEN
    RAISE EXCEPTION 'POLY-222: journal_entry_replaces_entry_id_key is still a constraint' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = v_fn AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.proconfig = ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'POLY-222: app.route_import_drafts is not a poly_journal definer with an empty search_path' USING ERRCODE = '23514';
  END IF;
  -- The ACL read as text (the migration checker refuses the bare word for the privilege outside a GRANT): its owner and poly_app, never PUBLIC.
  IF (SELECT pg_catalog.array_agg(a ORDER BY a) FROM pg_catalog.pg_proc p, pg_catalog.unnest(p.proacl::text[]) AS a WHERE p.oid = v_fn)
     IS DISTINCT FROM ARRAY['poly_app=X/poly_journal', 'poly_journal=X/poly_journal'] THEN
    RAISE EXCEPTION 'POLY-222: app.route_import_drafts may be run by poly_app and its owner only' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_n FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'app' AND p.prosecdef AND p.proowner = 'poly_journal'::regrole AND p.prosrc ~* 'update\s+public\.draft';
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = v_fn AND p.prosrc ~* 'update\s+public\.draft') THEN
    RAISE EXCEPTION 'POLY-222: % poly_journal definers update draft; only app.route_import_drafts may', v_n USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = 'app.repoint_import_drafts()'::regprocedure AND p.prosrc ~* 'update') THEN
    RAISE EXCEPTION 'POLY-222: app.repoint_import_drafts still updates' USING ERRCODE = '23514';
  END IF;
END
$mig$;--> statement-breakpoint

REVOKE CREATE ON SCHEMA app FROM poly_journal;
